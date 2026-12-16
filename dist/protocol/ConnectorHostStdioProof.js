// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { createHash } from 'node:crypto';
import { IdentityLengths, SignaturePurpose } from '../identity/IdentityFormat.js';
import { ConnectorEnrollmentCodec as Identity } from './ConnectorEnrollmentCodec.js';
import { ConnectorHostStdioCodec as Codec } from './ConnectorHostStdioCodec.js';
import { ConnectorHostStdioControllerKind as ControllerKind, ConnectorHostStdioDeviceKind as DeviceKind, ConnectorHostStdioLimits as Limits, } from './ConnectorHostStdio.js';
/**
 * Canonical transcripts, signing and verification of stdio channel permits and frames; Node-only.
 *
 * @remarks
 * The authority signs permits under `authority:host:stdio:permit`, the controller signs its frames with the channel
 * key under `controller:host:stdio:frame`, and the device signs its frames with its enrolled key under
 * `device:host:stdio:frame`. Each verifier selects the purpose and the key from the authorized permit, never from
 * the frame. A frame transcript commits its payload by SHA-256 rather than carrying the bytes, which keeps the signed
 * message small: on a full 64 KiB payload the pure-JavaScript ML-DSA used by the connector measured 4.2 ms to sign and
 * 2.5 ms to verify over the bytes, against 2.4 ms and 0.6 ms over a digest.
 */
export class ConnectorHostStdioProof {
    static #placeholder = 'A'.repeat(Math.ceil((IdentityLengths.signature * 4) / 3));
    static #maximumTimeMs = 8640000000000000n;
    static #empty = Buffer.alloc(0);
    /** The exact bytes the authority signs for a permit. */
    static permitTranscript(value) {
        return Buffer.from(this.#permitText(value));
    }
    /** Commitment to one exact signed permit, which `open` and `renew` frames sign in its place. */
    static permitSha256(value) {
        return this.#sha256(this.#text([
            'nerva-connector:host:stdio:permit-commitment:v1',
            this.#permitText(value),
            value.signature,
        ]));
    }
    /** The exact bytes the controller signs for a frame; an `input` payload enters by its SHA-256. */
    static controllerTranscript(value) {
        return this.#controller(value, value.kind === ControllerKind.Input ? Codec.payload(value) : this.#empty);
    }
    /** The exact bytes the device signs for a frame; an `output` payload enters by its SHA-256. */
    static deviceTranscript(value) {
        return this.#device(value, value.kind === DeviceKind.Output ? Codec.payload(value) : this.#empty);
    }
    /** Checks a permit body and signs it with the authority key. */
    static signPermit(key, value) {
        const checked = Codec.capturePermit(value, this.#placeholder);
        return Object.freeze({
            ...checked,
            signature: this.#signature(key.sign(SignaturePurpose.HostStdioPermit, this.permitTranscript(checked))),
        });
    }
    /**
     * The permit, when the pinned authority signed it and it is current.
     *
     * @remarks
     * The receiver still checks the bindings it knows: the device its lease, enrollment and process, the controller
     * the environment, process and channel key it asked for.
     *
     * @param value - A permit decoded by `ConnectorHostStdioCodec`
     * @throws {Error} When it was issued too far ahead of `nowMs`, has expired, or its signature does not verify
     */
    static verifyPermit(verifier, authorityPublicKey, value, nowMs) {
        this.#now(nowMs);
        if (value.issuedAtMs > nowMs + Limits.clockLeadMs ||
            value.expiresAtMs <= nowMs ||
            !verifier.verify(SignaturePurpose.HostStdioPermit, authorityPublicKey, this.permitTranscript(value), value.signature)) {
            throw new Error('Host stdio permit rejected');
        }
        return value;
    }
    /**
     * Checks a controller frame and signs it with the channel key.
     *
     * @throws {Error} When the frame is invalid, or an `open` or `renew` permit binds another controller key
     */
    static signController(key, value) {
        const checked = Codec.captureController(value, this.#placeholder);
        if ((checked.kind === ControllerKind.Open || checked.kind === ControllerKind.Renew) &&
            checked.permit.controllerPublicKey !== key.publicKey) {
            throw new Error('A host stdio permit binds another controller key');
        }
        const payload = checked.kind === ControllerKind.Input ? Codec.payload(checked) : this.#empty;
        return Object.freeze({
            ...checked,
            signature: this.#signature(key.sign(SignaturePurpose.HostStdioControllerFrame, this.#controller(checked, payload))),
        });
    }
    /**
     * The payload of a controller frame the channel key signed under a current permit; empty for frames without one.
     *
     * @remarks
     * For `open`, pass the frame's own permit after {@link ConnectorHostStdioProof.verifyPermit}. For `renew`, pass
     * the current permit: the frame must keep its binding, and the caller then verifies the new permit. Input stops
     * when the permit expires, so every controller frame needs an unexpired permit. Sequence order is the caller's.
     *
     * @param frame - A frame decoded by `ConnectorHostStdioCodec`
     * @throws {Error} When the frame names another channel, is stale, the permit expired, or the signature fails
     */
    static verifyController(verifier, permit, frame, nowMs) {
        this.#context(permit, frame, nowMs);
        if (permit.expiresAtMs <= nowMs) {
            throw new Error('Host stdio permit expired');
        }
        if (frame.kind === ControllerKind.Open &&
            this.permitSha256(frame.permit) !== this.permitSha256(permit)) {
            throw new Error('A host stdio open is verified under its own permit');
        }
        if (frame.kind === ControllerKind.Renew) {
            Codec.renewal(permit, frame.permit);
        }
        const payload = frame.kind === ControllerKind.Input ? Codec.payload(frame) : this.#empty;
        if (!verifier.verify(SignaturePurpose.HostStdioControllerFrame, permit.controllerPublicKey, this.#controller(frame, payload), frame.signature)) {
            throw new Error('Host stdio controller frame rejected');
        }
        return payload;
    }
    /** Checks a device frame and signs it with the enrolled device key. */
    static signDevice(key, value) {
        const checked = Codec.captureDevice(value, this.#placeholder);
        const payload = checked.kind === DeviceKind.Output ? Codec.payload(checked) : this.#empty;
        return Object.freeze({
            ...checked,
            signature: this.#signature(key.sign(SignaturePurpose.HostStdioDeviceFrame, this.#device(checked, payload))),
        });
    }
    /**
     * The payload of a device frame the permit's device key signed; empty for frames without one.
     *
     * @remarks
     * Any permit of the channel serves, since renewals keep the device key. Output the device sent before the permit
     * expired may arrive after it, so expiry is not checked here. Sequence and offset order are the caller's.
     *
     * @param frame - A frame decoded by `ConnectorHostStdioCodec`
     * @throws {Error} When the frame names another channel, is stale, or the signature fails
     */
    static verifyDevice(verifier, permit, frame, nowMs) {
        this.#context(permit, frame, nowMs);
        const payload = frame.kind === DeviceKind.Output ? Codec.payload(frame) : this.#empty;
        if (!verifier.verify(SignaturePurpose.HostStdioDeviceFrame, permit.devicePublicKey, this.#device(frame, payload), frame.signature)) {
            throw new Error('Host stdio device frame rejected');
        }
        return payload;
    }
    static #permitText(value) {
        return this.#text([
            'nerva-connector:host:stdio:permit:v1',
            value.authorityId,
            value.channelId,
            value.generation,
            value.environmentId,
            value.enrollmentId,
            value.slot,
            value.leaseId,
            value.devicePublicKey,
            value.accountSha256,
            value.grantId,
            value.grantRevision,
            value.startJobId,
            value.startSequence,
            value.startRequestHash,
            value.startResponseHash,
            value.processId,
            value.controllerPublicKey,
            value.stdinWindowBytes,
            value.outputWindowBytes,
            value.issuedAtMs,
            value.expiresAtMs,
        ]);
    }
    static #controller(value, payload) {
        const header = [
            'nerva-connector:host:stdio:controller:v1',
            value.kind,
            value.channelId,
            value.generation,
            value.seq,
            value.issuedAtMs,
        ];
        switch (value.kind) {
            case ControllerKind.Open:
                return Buffer.from(this.#text([
                    ...header,
                    this.permitSha256(value.permit),
                    value.stdinOffset,
                    value.resume === null ? null : [value.resume.stdout, value.resume.stderr],
                ]));
            case ControllerKind.Input:
                return Buffer.from(this.#text([
                    ...header,
                    value.offset,
                    payload.byteLength,
                    this.#sha256(payload),
                    value.end,
                ]));
            case ControllerKind.Credit:
                return Buffer.from(this.#text([...header, value.stdoutOffset, value.stderrOffset]));
            case ControllerKind.Renew:
                return Buffer.from(this.#text([...header, this.permitSha256(value.permit)]));
            case ControllerKind.Close:
                return Buffer.from(this.#text([...header, value.reason]));
        }
    }
    static #device(value, payload) {
        const header = [
            'nerva-connector:host:stdio:device:v1',
            value.kind,
            value.channelId,
            value.generation,
            value.seq,
            value.issuedAtMs,
            value.stdinOffset,
        ];
        switch (value.kind) {
            case DeviceKind.Opened:
                return Buffer.from(this.#text([
                    ...header,
                    value.stdout.retainedOffset,
                    value.stdout.endOffset,
                    value.stderr.retainedOffset,
                    value.stderr.endOffset,
                    value.running,
                ]));
            case DeviceKind.Output:
                return Buffer.from(this.#text([
                    ...header,
                    value.stream,
                    value.offset,
                    payload.byteLength,
                    this.#sha256(payload),
                ]));
            case DeviceKind.Accepted:
                return Buffer.from(this.#text(header));
            case DeviceKind.Lost:
                return Buffer.from(this.#text([
                    ...header,
                    value.stream,
                    value.requestedOffset,
                    value.retainedOffset,
                ]));
            case DeviceKind.Exit:
                return Buffer.from(this.#text([
                    ...header,
                    value.exitCode,
                    value.signal,
                    value.failure,
                    value.stdoutFinalBytes,
                    value.stderrFinalBytes,
                    value.treeRunning,
                ]));
            case DeviceKind.Closed:
                return Buffer.from(this.#text([...header, value.reason]));
        }
    }
    static #context(permit, frame, nowMs) {
        this.#now(nowMs);
        if (frame.channelId !== permit.channelId ||
            frame.generation !== permit.generation ||
            frame.issuedAtMs > nowMs + Limits.clockLeadMs ||
            nowMs - frame.issuedAtMs > Limits.frameAgeMs) {
            throw new Error('Host stdio frame does not belong to this current channel');
        }
    }
    static #now(nowMs) {
        if (nowMs < 0n || nowMs > this.#maximumTimeMs) {
            throw new Error('Invalid host stdio verification time');
        }
    }
    static #signature(raw) {
        return Identity.binary(raw, IdentityLengths.signature);
    }
    static #sha256(value) {
        return createHash('sha256').update(value).digest('hex');
    }
    static #text(value) {
        return JSON.stringify(value, (_key, entry) => typeof entry === 'bigint' ? entry.toString() : entry);
    }
}
