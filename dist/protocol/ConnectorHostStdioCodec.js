// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { Boundary } from './Boundary.js';
import { ExecutionMachineBoundary as Data } from '../execution/ExecutionMachineBoundary.js';
import { ConnectorDeviceCodec } from './ConnectorDeviceCodec.js';
import { ConnectorEnrollmentCodec as Identity } from './ConnectorEnrollmentCodec.js';
import { IdentityLengths } from '../identity/IdentityFormat.js';
import { ConnectorHostStdioControllerKind as ControllerKind, ConnectorHostStdioDeviceKind as DeviceKind, ConnectorHostStdioStream as Stream, ConnectorHostStdioCloseReason as CloseReason, ConnectorHostStdioClosedReason as ClosedReason, ConnectorHostProcessFailure as ProcessFailure, ConnectorHostStdioLimits as Limits, } from './ConnectorHostStdio.js';
/**
 * Strict decoding of stdio channel permits and frames; Node-only.
 *
 * @remarks
 * Every record must hold exactly its declared own data fields, so a missing, extra, inherited or accessor field is
 * refused. Exact quantities are canonical decimal strings on the wire and `bigint` once decoded. Decoding checks
 * shape and self-consistency only; signatures, freshness and channel state belong to `ConnectorHostStdioProof` and
 * the receiver.
 */
export class ConnectorHostStdioCodec {
    static #maximumInteger = 9223372036854775807n;
    static #maximumTimeMs = 8640000000000000n;
    static #maximumExitCode = 4294967295;
    static #payloadBase64 = Math.ceil(Limits.payloadBytes / 3) * 4;
    static #permitFields = [
        'authorityId',
        'channelId',
        'generation',
        'environmentId',
        'enrollmentId',
        'slot',
        'leaseId',
        'devicePublicKey',
        'accountSha256',
        'grantId',
        'grantRevision',
        'startJobId',
        'startSequence',
        'startRequestHash',
        'startResponseHash',
        'processId',
        'controllerPublicKey',
        'stdinWindowBytes',
        'outputWindowBytes',
        'issuedAtMs',
        'expiresAtMs',
    ];
    static #header = [
        'kind',
        'channelId',
        'generation',
        'seq',
        'issuedAtMs',
    ];
    static #controllerKinds = Object.values(ControllerKind);
    static #deviceKinds = Object.values(DeviceKind);
    static #streams = Object.values(Stream);
    static #closeReasons = Object.values(CloseReason);
    static #closedReasons = Object.values(ClosedReason);
    static #failures = Object.values(ProcessFailure);
    /** A signed channel permit whose lifetime and windows are inside their bounds. */
    static permit(raw) {
        const value = Data.record(raw, [
            ...this.#permitFields,
            'signature',
        ]);
        const issuedAtMs = this.#time(value['issuedAtMs']);
        const expiresAtMs = this.#time(value['expiresAtMs']);
        const devicePublicKey = Identity.binary(value['devicePublicKey'], IdentityLengths.publicKey);
        const controllerPublicKey = Identity.binary(value['controllerPublicKey'], IdentityLengths.publicKey);
        if (expiresAtMs <= issuedAtMs || expiresAtMs - issuedAtMs > Limits.permitMs) {
            throw new Error('Invalid host stdio permit lifetime');
        }
        if (controllerPublicKey === devicePublicKey) {
            throw new Error('A host stdio controller key cannot be the device key');
        }
        return Object.freeze({
            authorityId: Boundary.id(value['authorityId']),
            channelId: ConnectorDeviceCodec.nonce(value['channelId']),
            generation: this.#positive(value['generation']),
            environmentId: Boundary.id(value['environmentId']),
            enrollmentId: Identity.id(value['enrollmentId']),
            slot: ConnectorDeviceCodec.slot(value['slot']),
            leaseId: ConnectorDeviceCodec.nonce(value['leaseId']),
            devicePublicKey,
            accountSha256: Identity.digest(value['accountSha256']),
            grantId: Identity.digest(value['grantId']),
            grantRevision: this.#positive(value['grantRevision']),
            startJobId: Boundary.id(value['startJobId']),
            startSequence: this.#positive(value['startSequence']),
            startRequestHash: Identity.digest(value['startRequestHash']),
            startResponseHash: Identity.digest(value['startResponseHash']),
            processId: Boundary.id(value['processId']),
            controllerPublicKey,
            stdinWindowBytes: this.#window(value['stdinWindowBytes'], Limits.stdinWindowBytes),
            outputWindowBytes: this.#window(value['outputWindowBytes'], Limits.outputWindowBytes),
            issuedAtMs,
            expiresAtMs,
            signature: this.#signature(value['signature']),
        });
    }
    /** A typed permit body together with `signature`, checked by the same rules as a decoded permit. */
    static capturePermit(value, signature) {
        Data.record(value, this.#permitFields);
        return this.permit({ ...this.#wire(value), signature });
    }
    /**
     * One controller frame.
     *
     * @remarks
     * `open` must have `seq` 1 and every other kind at least 2. An embedded permit must name the frame's own channel
     * and generation.
     */
    static controller(raw) {
        const kind = this.#kind(raw, this.#controllerKinds);
        switch (kind) {
            case ControllerKind.Open: {
                const value = Data.record(raw, [
                    ...this.#header,
                    'permit',
                    'stdinOffset',
                    'resume',
                    'signature',
                ]);
                const header = this.#frameHeader(value, 1n, 1n);
                return Object.freeze({
                    kind,
                    ...header,
                    permit: this.#bound(this.permit(value['permit']), header),
                    stdinOffset: Boundary.integer(value['stdinOffset']),
                    resume: value['resume'] === null ? null : this.#offsets(value['resume']),
                    signature: this.#signature(value['signature']),
                });
            }
            case ControllerKind.Input: {
                const value = Data.record(raw, [
                    ...this.#header,
                    'offset',
                    'bytesBase64',
                    'end',
                    'signature',
                ]);
                const end = Boundary.boolean(value['end']);
                const payload = this.#payload(value['bytesBase64']);
                if (payload.byteLength === 0 && !end) {
                    throw new Error('Empty host stdio input must end stdin');
                }
                return Object.freeze({
                    kind,
                    ...this.#frameHeader(value, 2n, this.#maximumInteger),
                    offset: this.#range(value['offset'], payload.byteLength),
                    bytesBase64: payload.base64,
                    end,
                    signature: this.#signature(value['signature']),
                });
            }
            case ControllerKind.Credit: {
                const value = Data.record(raw, [
                    ...this.#header,
                    'stdoutOffset',
                    'stderrOffset',
                    'signature',
                ]);
                return Object.freeze({
                    kind,
                    ...this.#frameHeader(value, 2n, this.#maximumInteger),
                    stdoutOffset: Boundary.integer(value['stdoutOffset']),
                    stderrOffset: Boundary.integer(value['stderrOffset']),
                    signature: this.#signature(value['signature']),
                });
            }
            case ControllerKind.Renew: {
                const value = Data.record(raw, [
                    ...this.#header,
                    'permit',
                    'signature',
                ]);
                const header = this.#frameHeader(value, 2n, this.#maximumInteger);
                return Object.freeze({
                    kind,
                    ...header,
                    permit: this.#bound(this.permit(value['permit']), header),
                    signature: this.#signature(value['signature']),
                });
            }
            case ControllerKind.Close: {
                const value = Data.record(raw, [
                    ...this.#header,
                    'reason',
                    'signature',
                ]);
                return Object.freeze({
                    kind,
                    ...this.#frameHeader(value, 2n, this.#maximumInteger),
                    reason: this.#member(value['reason'], this.#closeReasons),
                    signature: this.#signature(value['signature']),
                });
            }
        }
    }
    /**
     * One device frame.
     *
     * @remarks
     * `opened` must have `seq` 1, `closed` at least 1 (it may refuse an open) and every other kind at least 2.
     */
    static device(raw) {
        const kind = this.#kind(raw, this.#deviceKinds);
        switch (kind) {
            case DeviceKind.Opened: {
                const value = this.#deviceRecord(raw, [
                    'stdout',
                    'stderr',
                    'running',
                ]);
                return Object.freeze({
                    kind,
                    ...this.#deviceHeader(value, 1n, 1n),
                    stdout: this.#retention(value['stdout']),
                    stderr: this.#retention(value['stderr']),
                    running: Boundary.boolean(value['running']),
                    signature: this.#signature(value['signature']),
                });
            }
            case DeviceKind.Output: {
                const value = this.#deviceRecord(raw, [
                    'stream',
                    'offset',
                    'bytesBase64',
                ]);
                const payload = this.#payload(value['bytesBase64']);
                if (payload.byteLength === 0) {
                    throw new Error('Empty host stdio output');
                }
                return Object.freeze({
                    kind,
                    ...this.#deviceHeader(value, 2n, this.#maximumInteger),
                    stream: this.#member(value['stream'], this.#streams),
                    offset: this.#range(value['offset'], payload.byteLength),
                    bytesBase64: payload.base64,
                    signature: this.#signature(value['signature']),
                });
            }
            case DeviceKind.Accepted: {
                const value = this.#deviceRecord(raw, []);
                return Object.freeze({
                    kind,
                    ...this.#deviceHeader(value, 2n, this.#maximumInteger),
                    signature: this.#signature(value['signature']),
                });
            }
            case DeviceKind.Lost: {
                const value = this.#deviceRecord(raw, [
                    'stream',
                    'requestedOffset',
                    'retainedOffset',
                ]);
                const requestedOffset = Boundary.integer(value['requestedOffset']);
                const retainedOffset = Boundary.integer(value['retainedOffset']);
                if (retainedOffset <= requestedOffset) {
                    throw new Error('Host stdio output is lost only before the retained offset');
                }
                return Object.freeze({
                    kind,
                    ...this.#deviceHeader(value, 2n, this.#maximumInteger),
                    stream: this.#member(value['stream'], this.#streams),
                    requestedOffset,
                    retainedOffset,
                    signature: this.#signature(value['signature']),
                });
            }
            case DeviceKind.Exit: {
                const value = this.#deviceRecord(raw, [
                    'exitCode',
                    'signal',
                    'failure',
                    'stdoutFinalBytes',
                    'stderrFinalBytes',
                    'treeRunning',
                ]);
                return Object.freeze({
                    kind,
                    ...this.#deviceHeader(value, 2n, this.#maximumInteger),
                    exitCode: value['exitCode'] === null
                        ? null
                        : Boundary.count(value['exitCode'], this.#maximumExitCode),
                    signal: value['signal'] === null ? null : this.#processSignal(value['signal']),
                    failure: value['failure'] === null
                        ? null
                        : this.#member(value['failure'], this.#failures),
                    stdoutFinalBytes: Boundary.integer(value['stdoutFinalBytes']),
                    stderrFinalBytes: Boundary.integer(value['stderrFinalBytes']),
                    treeRunning: value['treeRunning'] === null
                        ? null
                        : Boundary.boolean(value['treeRunning']),
                    signature: this.#signature(value['signature']),
                });
            }
            case DeviceKind.Closed: {
                const value = this.#deviceRecord(raw, [
                    'reason',
                ]);
                return Object.freeze({
                    kind,
                    ...this.#deviceHeader(value, 1n, this.#maximumInteger),
                    reason: this.#member(value['reason'], this.#closedReasons),
                    signature: this.#signature(value['signature']),
                });
            }
        }
    }
    /** A typed controller frame together with `signature`, checked by the same rules as a decoded one. */
    static captureController(value, signature) {
        return this.controller(this.#signed(value, signature));
    }
    /** A typed device frame together with `signature`, checked by the same rules as a decoded one. */
    static captureDevice(value, signature) {
        return this.device(this.#signed(value, signature));
    }
    /** Bounds the text to {@link ConnectorHostStdioLimits.frameBytes} before parsing one controller frame. */
    static decodeController(json) {
        return this.controller(this.#parse(json));
    }
    /** Bounds the text to {@link ConnectorHostStdioLimits.frameBytes} before parsing one device frame. */
    static decodeDevice(json) {
        return this.device(this.#parse(json));
    }
    /**
     * The wire text of a decoded frame or permit, with exact quantities as decimal strings.
     *
     * @throws {Error} When the text exceeds {@link ConnectorHostStdioLimits.frameBytes}
     */
    static encode(value) {
        const json = JSON.stringify(value, (_key, entry) => typeof entry === 'bigint' ? entry.toString() : entry);
        if (Buffer.byteLength(json) > Limits.frameBytes) {
            throw new Error('Host stdio frame exceeds its bound');
        }
        return json;
    }
    /** The raw bytes of a checked `input` or `output` frame, signed or not; its base64 is already canonical and bounded. */
    static payload(frame) {
        return Buffer.from(frame.bytesBase64, 'base64');
    }
    /**
     * The renewal permit when it keeps the current permit's channel binding.
     *
     * @remarks
     * Only the lease, issue time and expiry may change, and neither time may move backwards.
     *
     * @throws {Error} When any other binding differs or a time moves backwards
     */
    static renewal(current, next) {
        if (next.authorityId !== current.authorityId ||
            next.channelId !== current.channelId ||
            next.generation !== current.generation ||
            next.environmentId !== current.environmentId ||
            next.enrollmentId !== current.enrollmentId ||
            next.slot !== current.slot ||
            next.devicePublicKey !== current.devicePublicKey ||
            next.accountSha256 !== current.accountSha256 ||
            next.grantId !== current.grantId ||
            next.grantRevision !== current.grantRevision ||
            next.startJobId !== current.startJobId ||
            next.startSequence !== current.startSequence ||
            next.startRequestHash !== current.startRequestHash ||
            next.startResponseHash !== current.startResponseHash ||
            next.processId !== current.processId ||
            next.controllerPublicKey !== current.controllerPublicKey ||
            next.stdinWindowBytes !== current.stdinWindowBytes ||
            next.outputWindowBytes !== current.outputWindowBytes ||
            next.issuedAtMs < current.issuedAtMs ||
            next.expiresAtMs < current.expiresAtMs) {
            throw new Error('A host stdio renewal must keep the channel binding');
        }
        return next;
    }
    static #signed(value, signature) {
        const wire = this.#wire(value);
        if (Object.hasOwn(wire, 'signature')) {
            throw new Error('A typed host stdio frame to sign cannot carry a signature');
        }
        return { ...wire, signature };
    }
    static #parse(json) {
        if (typeof json !== 'string' ||
            json.length > Limits.frameBytes ||
            Buffer.byteLength(json) > Limits.frameBytes) {
            throw new Error('Host stdio frame exceeds its bound');
        }
        return JSON.parse(json);
    }
    static #kind(raw, kinds) {
        if (typeof raw !== 'object' ||
            raw === null ||
            Object.getPrototypeOf(raw) !== Object.prototype) {
            throw new Error('Invalid host stdio frame');
        }
        const descriptor = Object.getOwnPropertyDescriptor(raw, 'kind');
        if (descriptor === undefined ||
            descriptor.enumerable !== true ||
            !Object.hasOwn(descriptor, 'value')) {
            throw new Error('A host stdio frame kind must be an own data field');
        }
        const kind = descriptor.value;
        return this.#member(kind, kinds);
    }
    static #member(raw, values) {
        const value = values.find((entry) => entry === raw);
        if (value === undefined) {
            throw new Error('Unsupported host stdio value');
        }
        return value;
    }
    static #deviceRecord(raw, fields) {
        return Data.record(raw, [...this.#header, 'stdinOffset', ...fields, 'signature']);
    }
    static #frameHeader(value, minimumSeq, maximumSeq) {
        const seq = Boundary.integer(value['seq']);
        if (seq < minimumSeq || seq > maximumSeq) {
            throw new Error('Invalid host stdio frame sequence for its kind');
        }
        return {
            channelId: ConnectorDeviceCodec.nonce(value['channelId']),
            generation: this.#positive(value['generation']),
            seq,
            issuedAtMs: this.#time(value['issuedAtMs']),
        };
    }
    static #deviceHeader(value, minimumSeq, maximumSeq) {
        return {
            ...this.#frameHeader(value, minimumSeq, maximumSeq),
            stdinOffset: Boundary.integer(value['stdinOffset']),
        };
    }
    static #bound(permit, header) {
        if (permit.channelId !== header.channelId || permit.generation !== header.generation) {
            throw new Error('A host stdio permit must name its frame channel and generation');
        }
        return permit;
    }
    static #offsets(raw) {
        const value = Data.record(raw, ['stdout', 'stderr']);
        return Object.freeze({
            stdout: Boundary.integer(value['stdout']),
            stderr: Boundary.integer(value['stderr']),
        });
    }
    static #retention(raw) {
        const value = Data.record(raw, [
            'retainedOffset',
            'endOffset',
        ]);
        const retainedOffset = Boundary.integer(value['retainedOffset']);
        const endOffset = Boundary.integer(value['endOffset']);
        if (retainedOffset > endOffset) {
            throw new Error('A host stdio retained offset cannot pass its end offset');
        }
        return Object.freeze({ retainedOffset, endOffset });
    }
    /**
     * Canonical padded base64 of at most {@link ConnectorHostStdioLimits.payloadBytes} bytes.
     *
     * @remarks
     * The length bound precedes decoding. Only text the native encoder reproduces exactly is canonical, which also
     * refuses other alphabets, whitespace, missing padding and nonzero trailing bits; that round trip measured ten
     * times faster than an equivalent regular expression on a full payload.
     */
    static #payload(raw) {
        if (typeof raw !== 'string' || raw.length > this.#payloadBase64) {
            throw new Error('Host stdio payload exceeds its bound');
        }
        const bytes = Buffer.from(raw, 'base64');
        if (bytes.byteLength > Limits.payloadBytes) {
            throw new Error('Host stdio payload exceeds its bound');
        }
        if (bytes.toString('base64') !== raw) {
            throw new Error('Noncanonical host stdio payload base64');
        }
        return { base64: raw, byteLength: bytes.byteLength };
    }
    static #range(raw, byteLength) {
        const offset = Boundary.integer(raw);
        if (offset > this.#maximumInteger - BigInt(byteLength)) {
            throw new Error('Host stdio byte range exceeds its offset bound');
        }
        return offset;
    }
    static #window(raw, maximum) {
        const value = Boundary.integer(raw);
        if (value < BigInt(Limits.payloadBytes) || value > maximum) {
            throw new Error('Invalid host stdio window');
        }
        return value;
    }
    static #positive(raw) {
        const value = Boundary.integer(raw);
        if (value === 0n) {
            throw new Error('Positive host stdio counter required');
        }
        return value;
    }
    static #time(raw) {
        const value = Boundary.integer(raw);
        if (value > this.#maximumTimeMs) {
            throw new Error('Invalid host stdio time');
        }
        return value;
    }
    static #processSignal(raw) {
        if (typeof raw !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_+-]{0,63}$/u.test(raw)) {
            throw new Error('Invalid host process signal');
        }
        return raw;
    }
    static #signature(raw) {
        return Identity.binary(raw, IdentityLengths.signature);
    }
    /**
     * Copies a typed value into its wire form, turning each exact quantity into its decimal text.
     *
     * @remarks
     * Only own enumerable data fields of plain objects are read, so a getter never runs; anything else is refused.
     */
    static #wire(value) {
        if (typeof value !== 'object' ||
            value === null ||
            Object.getPrototypeOf(value) !== Object.prototype) {
            throw new Error('Invalid typed host stdio record');
        }
        const result = {};
        for (const key of Reflect.ownKeys(value)) {
            const descriptor = typeof key === 'string' ? Object.getOwnPropertyDescriptor(value, key) : undefined;
            if (typeof key !== 'string' ||
                descriptor === undefined ||
                descriptor.enumerable !== true ||
                !Object.hasOwn(descriptor, 'value')) {
                throw new Error('Typed host stdio fields must be own data fields');
            }
            const entry = descriptor.value;
            result[key] =
                typeof entry === 'bigint'
                    ? entry.toString()
                    : typeof entry === 'object' && entry !== null
                        ? this.#wire(entry)
                        : entry;
        }
        return result;
    }
}
