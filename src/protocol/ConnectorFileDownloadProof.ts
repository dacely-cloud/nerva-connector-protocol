// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { IdentityLengths, SignaturePurpose } from '../identity/IdentityFormat.js';
import type { PurposeSigner, PurposeVerifier } from '../identity/PurposeSignature.js';
import { ConnectorEnrollmentCodec as Identity } from './ConnectorEnrollmentCodec.js';
import {
    ConnectorFileDownloadKind as Kind,
    type ConnectorFileDownloadDeviceFrame as DeviceFrame,
    type ConnectorFileDownloadFailed as Failed,
    type ConnectorFileDownloadOpened as Opened,
    type ConnectorFileDownloadPermit as Permit,
    type ConnectorFileDownloadPermitBody as PermitBody,
    type ConnectorFileDownloadReceipt as Receipt,
    type ConnectorFileDownloadRequest as Request,
    type ConnectorFileDownloadUnsigned as Unsigned,
} from './ConnectorFileDownload.js';
import { ConnectorFileDownloadCodec as Codec } from './ConnectorFileDownloadCodec.js';
import { ConnectorFileProof } from './ConnectorFileProof.js';
import { ConnectorHostStdioLimits as Channel } from './ConnectorHostStdio.js';

/**
 * Purpose-bound authority permits and device proofs for one ordered read.
 * Only the original and terminal controls need signatures. The receiver hashes all binary
 * messages in order and compares both the size and the digest before publishing anything.
 */
export class ConnectorFileDownloadProof {
    static readonly #placeholder: string = 'A'.repeat(Math.ceil((IdentityLengths.signature * 4) / 3));

    /** Commit the complete validated request, including the original authorization and exact path. */
    public static requestHash(request: Request): string {
        return ConnectorFileProof.digest(JSON.stringify(Codec.request(request)));
    }

    /** Sign one authorized preparation or renewal. The caller retains ownership of the authority key. */
    public static signPermit(key: PurposeSigner, body: PermitBody): Permit {
        const checked: Permit = Codec.capturePermit(body, this.#placeholder);
        return Object.freeze({
            ...checked,
            signature: this.#sign(key, SignaturePurpose.FileDownloadPermit, this.#permit(checked)),
        });
    }

    /** Verify with the configured authority. The caller still checks its own live session and grant. */
    public static verifyPermit(
        verifier: PurposeVerifier,
        authorityPublicKey: string,
        value: Permit,
        nowMs: bigint,
    ): void {
        const permit: Permit = Codec.permitValue(value);
        if (
            typeof nowMs !== 'bigint' ||
            nowMs < 0n ||
            permit.issuedAtMs > nowMs + Channel.clockLeadMs ||
            permit.expiresAtMs <= nowMs ||
            !verifier.verify(
                SignaturePurpose.FileDownloadPermit,
                authorityPublicKey,
                this.#permit(permit),
                permit.signature,
            )
        ) {
            throw new Error('File download permit rejected');
        }
    }

    /** Compare two verified permits. A renewal may move to a newer lease of the same device. */
    public static verifyRenewal(current: Permit, next: Permit): void {
        if (
            next.authorityId !== current.authorityId ||
            next.transferId !== current.transferId ||
            next.accountSha256 !== current.accountSha256 ||
            next.enrollmentId !== current.enrollmentId ||
            next.slot !== current.slot ||
            next.devicePublicKey !== current.devicePublicKey ||
            next.jobId !== current.jobId ||
            next.issuedAtMs < current.issuedAtMs ||
            next.expiresAtMs < current.expiresAtMs ||
            this.requestHash(next.request) !== this.requestHash(current.request)
        ) {
            throw new Error('File download renewal changed the original binding');
        }
    }

    /** Bind the verified source descriptor size in bytes to this device and original lease. */
    public static signOpened(key: PurposeSigner, body: Unsigned<Opened>): Opened {
        const frame: DeviceFrame = Codec.captureDevice(body, this.#placeholder);
        if (frame.kind !== Kind.Opened) {
            throw new Error('Expected a file download opening');
        }
        return Object.freeze({
            ...frame,
            signature: this.#sign(key, SignaturePurpose.FileDownloadOpened, this.#device(frame)),
        });
    }

    /** Sign the exact byte count and digest after the source has passed its final freshness check. */
    public static signReceipt(key: PurposeSigner, body: Unsigned<Receipt>): Receipt {
        const frame: DeviceFrame = Codec.captureDevice(body, this.#placeholder);
        if (frame.kind !== Kind.Receipt) {
            throw new Error('Expected a file download receipt');
        }
        return Object.freeze({
            ...frame,
            signature: this.#sign(key, SignaturePurpose.FileDownloadReceipt, this.#device(frame)),
        });
    }

    /** Sign a terminal refusal under a separate purpose, also when no descriptor could be opened. */
    public static signFailed(key: PurposeSigner, body: Unsigned<Failed>): Failed {
        const frame: DeviceFrame = Codec.captureDevice(body, this.#placeholder);
        if (frame.kind !== Kind.Failed) {
            throw new Error('Expected a file download refusal');
        }
        return Object.freeze({
            ...frame,
            signature: this.#sign(key, SignaturePurpose.FileDownloadFailed, this.#device(frame)),
        });
    }

    /** The original verified permit is the source of the device key, request and lease. */
    public static verifyOpened(verifier: PurposeVerifier, original: Permit, frame: Opened): void {
        this.#verify(verifier, original, frame, Kind.Opened, SignaturePurpose.FileDownloadOpened);
    }

    /** Success also requires the consumer's own matching size and SHA-256 and an active current permit. */
    public static verifyReceipt(verifier: PurposeVerifier, original: Permit, frame: Receipt): void {
        this.#verify(verifier, original, frame, Kind.Receipt, SignaturePurpose.FileDownloadReceipt);
    }

    /** Reject a failure from another device, original lease or request. */
    public static verifyFailed(verifier: PurposeVerifier, original: Permit, frame: Failed): void {
        this.#verify(verifier, original, frame, Kind.Failed, SignaturePurpose.FileDownloadFailed);
    }

    static #verify(
        verifier: PurposeVerifier,
        original: Permit,
        wire: DeviceFrame,
        kind: DeviceFrame['kind'],
        purpose: SignaturePurpose,
    ): void {
        const frame: DeviceFrame = Codec.deviceValue(wire);
        if (
            frame.kind !== kind ||
            frame.transferId !== original.transferId ||
            frame.enrollmentId !== original.enrollmentId ||
            frame.leaseId !== original.leaseId ||
            frame.requestHash !== this.requestHash(original.request) ||
            !verifier.verify(purpose, original.devicePublicKey, this.#device(frame), frame.signature)
        ) {
            throw new Error('File download device proof rejected');
        }
    }

    static #sign(key: PurposeSigner, purpose: SignaturePurpose, payload: Buffer): string {
        return Identity.binary(key.sign(purpose, payload), IdentityLengths.signature);
    }

    static #permit(value: Permit): Buffer {
        return Buffer.from(JSON.stringify([
            'nerva-connector:files:download:permit:v1',
            value.authorityId,
            value.transferId,
            this.requestHash(value.request),
            value.accountSha256,
            value.enrollmentId,
            value.slot,
            value.leaseId,
            value.devicePublicKey,
            value.jobId,
            value.issuedAtMs.toString(),
            value.expiresAtMs.toString(),
        ]));
    }

    static #device(frame: DeviceFrame): Buffer {
        return Buffer.from(JSON.stringify([
            'nerva-connector:files:download:device:v1',
            frame.kind,
            frame.transferId,
            frame.enrollmentId,
            frame.leaseId,
            frame.requestHash,
            ...(frame.kind === Kind.Failed ? [] : [frame.size.toString()]),
            ...(frame.kind === Kind.Receipt ? [frame.sha256] : []),
        ]));
    }
}
