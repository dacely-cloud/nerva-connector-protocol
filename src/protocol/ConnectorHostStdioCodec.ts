// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { Boundary } from './Boundary.js';
import { ExecutionMachineBoundary as Data } from '../execution/ExecutionMachineBoundary.js';
import { ConnectorDeviceCodec } from './ConnectorDeviceCodec.js';
import { ConnectorEnrollmentCodec as Identity } from './ConnectorEnrollmentCodec.js';
import { IdentityLengths } from '../identity/IdentityFormat.js';
import {
    ConnectorHostStdioControllerKind as ControllerKind,
    ConnectorHostStdioDeviceKind as DeviceKind,
    ConnectorHostStdioStream as Stream,
    ConnectorHostStdioCloseReason as CloseReason,
    ConnectorHostStdioClosedReason as ClosedReason,
    ConnectorHostProcessFailure as ProcessFailure,
    ConnectorHostStdioLimits as Limits,
    type ConnectorHostStdioPermit as Permit,
    type ConnectorHostStdioPermitBody as PermitBody,
    type ConnectorHostStdioControllerFrame as ControllerFrame,
    type ConnectorHostStdioDeviceFrame as DeviceFrame,
    type ConnectorHostStdioInput as Input,
    type ConnectorHostStdioOutput as Output,
    type ConnectorHostStdioOffsets as Offsets,
    type ConnectorHostStdioRetention as Retention,
    type ConnectorHostStdioUnsigned as Unsigned,
} from './ConnectorHostStdio.js';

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
    static readonly #maximumInteger: bigint = 9223372036854775807n;
    static readonly #maximumTimeMs: bigint = 8640000000000000n;
    static readonly #maximumExitCode: number = 4294967295;
    static readonly #payloadBase64: number = Math.ceil(Limits.payloadBytes / 3) * 4;
    static readonly #permitFields: readonly string[] = [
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
    static readonly #header: readonly string[] = [
        'kind',
        'channelId',
        'generation',
        'seq',
        'issuedAtMs',
    ];
    static readonly #controllerKinds: readonly ControllerKind[] = Object.values(ControllerKind);
    static readonly #deviceKinds: readonly DeviceKind[] = Object.values(DeviceKind);
    static readonly #streams: readonly Stream[] = Object.values(Stream);
    static readonly #closeReasons: readonly CloseReason[] = Object.values(CloseReason);
    static readonly #closedReasons: readonly ClosedReason[] = Object.values(ClosedReason);
    static readonly #failures: readonly ProcessFailure[] = Object.values(ProcessFailure);

    /** A signed channel permit whose lifetime and windows are inside their bounds. */
    public static permit(raw: unknown): Permit {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, [
            ...this.#permitFields,
            'signature',
        ]);
        const issuedAtMs: bigint = this.#time(value['issuedAtMs']);
        const expiresAtMs: bigint = this.#time(value['expiresAtMs']);
        const devicePublicKey: string = Identity.binary(
            value['devicePublicKey'],
            IdentityLengths.publicKey,
        );
        const controllerPublicKey: string = Identity.binary(
            value['controllerPublicKey'],
            IdentityLengths.publicKey,
        );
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
    public static capturePermit(value: PermitBody, signature: string): Permit {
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
    public static controller(raw: unknown): ControllerFrame {
        const kind: ControllerKind = this.#kind(raw, this.#controllerKinds);
        switch (kind) {
            case ControllerKind.Open: {
                const value: Readonly<Record<string, unknown>> = Data.record(raw, [
                    ...this.#header,
                    'permit',
                    'stdinOffset',
                    'resume',
                    'signature',
                ]);
                const header: Header = this.#frameHeader(value, 1n, 1n);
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
                const value: Readonly<Record<string, unknown>> = Data.record(raw, [
                    ...this.#header,
                    'offset',
                    'bytesBase64',
                    'end',
                    'signature',
                ]);
                const end: boolean = Boundary.boolean(value['end']);
                const payload: Payload = this.#payload(value['bytesBase64']);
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
                const value: Readonly<Record<string, unknown>> = Data.record(raw, [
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
                const value: Readonly<Record<string, unknown>> = Data.record(raw, [
                    ...this.#header,
                    'permit',
                    'signature',
                ]);
                const header: Header = this.#frameHeader(value, 2n, this.#maximumInteger);
                return Object.freeze({
                    kind,
                    ...header,
                    permit: this.#bound(this.permit(value['permit']), header),
                    signature: this.#signature(value['signature']),
                });
            }
            case ControllerKind.Close: {
                const value: Readonly<Record<string, unknown>> = Data.record(raw, [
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
    public static device(raw: unknown): DeviceFrame {
        const kind: DeviceKind = this.#kind(raw, this.#deviceKinds);
        switch (kind) {
            case DeviceKind.Opened: {
                const value: Readonly<Record<string, unknown>> = this.#deviceRecord(raw, [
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
                const value: Readonly<Record<string, unknown>> = this.#deviceRecord(raw, [
                    'stream',
                    'offset',
                    'bytesBase64',
                ]);
                const payload: Payload = this.#payload(value['bytesBase64']);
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
                const value: Readonly<Record<string, unknown>> = this.#deviceRecord(raw, []);
                return Object.freeze({
                    kind,
                    ...this.#deviceHeader(value, 2n, this.#maximumInteger),
                    signature: this.#signature(value['signature']),
                });
            }
            case DeviceKind.Lost: {
                const value: Readonly<Record<string, unknown>> = this.#deviceRecord(raw, [
                    'stream',
                    'requestedOffset',
                    'retainedOffset',
                ]);
                const requestedOffset: bigint = Boundary.integer(value['requestedOffset']);
                const retainedOffset: bigint = Boundary.integer(value['retainedOffset']);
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
                const value: Readonly<Record<string, unknown>> = this.#deviceRecord(raw, [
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
                    exitCode:
                        value['exitCode'] === null
                            ? null
                            : Boundary.count(value['exitCode'], this.#maximumExitCode),
                    signal: value['signal'] === null ? null : this.#processSignal(value['signal']),
                    failure:
                        value['failure'] === null
                            ? null
                            : this.#member(value['failure'], this.#failures),
                    stdoutFinalBytes: Boundary.integer(value['stdoutFinalBytes']),
                    stderrFinalBytes: Boundary.integer(value['stderrFinalBytes']),
                    treeRunning:
                        value['treeRunning'] === null
                            ? null
                            : Boundary.boolean(value['treeRunning']),
                    signature: this.#signature(value['signature']),
                });
            }
            case DeviceKind.Closed: {
                const value: Readonly<Record<string, unknown>> = this.#deviceRecord(raw, [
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
    public static captureController(
        value: Unsigned<ControllerFrame>,
        signature: string,
    ): ControllerFrame {
        return this.controller(this.#signed(value, signature));
    }

    /** A typed device frame together with `signature`, checked by the same rules as a decoded one. */
    public static captureDevice(value: Unsigned<DeviceFrame>, signature: string): DeviceFrame {
        return this.device(this.#signed(value, signature));
    }

    /** Bounds the text to {@link ConnectorHostStdioLimits.frameBytes} before parsing one controller frame. */
    public static decodeController(json: string): ControllerFrame {
        return this.controller(this.#parse(json));
    }

    /** Bounds the text to {@link ConnectorHostStdioLimits.frameBytes} before parsing one device frame. */
    public static decodeDevice(json: string): DeviceFrame {
        return this.device(this.#parse(json));
    }

    /**
     * The wire text of a decoded frame or permit, with exact quantities as decimal strings.
     *
     * @throws {Error} When the text exceeds {@link ConnectorHostStdioLimits.frameBytes}
     */
    public static encode(value: ControllerFrame | DeviceFrame | Permit): string {
        const json: string = JSON.stringify(value, (_key: string, entry: unknown): unknown =>
            typeof entry === 'bigint' ? entry.toString() : entry,
        );
        if (Buffer.byteLength(json) > Limits.frameBytes) {
            throw new Error('Host stdio frame exceeds its bound');
        }
        return json;
    }

    /** The raw bytes of a checked `input` or `output` frame, signed or not; its base64 is already canonical and bounded. */
    public static payload(frame: Unsigned<Input> | Unsigned<Output>): Buffer {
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
    public static renewal(current: Permit, next: Permit): Permit {
        if (
            next.authorityId !== current.authorityId ||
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
            next.expiresAtMs < current.expiresAtMs
        ) {
            throw new Error('A host stdio renewal must keep the channel binding');
        }
        return next;
    }

    static #signed(value: unknown, signature: string): Record<string, unknown> {
        const wire: Record<string, unknown> = this.#wire(value);
        if (Object.hasOwn(wire, 'signature')) {
            throw new Error('A typed host stdio frame to sign cannot carry a signature');
        }
        return { ...wire, signature };
    }

    static #parse(json: string): unknown {
        if (
            typeof json !== 'string' ||
            json.length > Limits.frameBytes ||
            Buffer.byteLength(json) > Limits.frameBytes
        ) {
            throw new Error('Host stdio frame exceeds its bound');
        }
        return JSON.parse(json);
    }

    static #kind<Kind extends string>(raw: unknown, kinds: readonly Kind[]): Kind {
        if (
            typeof raw !== 'object' ||
            raw === null ||
            Object.getPrototypeOf(raw) !== Object.prototype
        ) {
            throw new Error('Invalid host stdio frame');
        }
        const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
            raw,
            'kind',
        );
        if (
            descriptor === undefined ||
            descriptor.enumerable !== true ||
            !Object.hasOwn(descriptor, 'value')
        ) {
            throw new Error('A host stdio frame kind must be an own data field');
        }
        const kind: unknown = descriptor.value;
        return this.#member(kind, kinds);
    }

    static #member<Value extends string>(raw: unknown, values: readonly Value[]): Value {
        const value: Value | undefined = values.find((entry: Value): boolean => entry === raw);
        if (value === undefined) {
            throw new Error('Unsupported host stdio value');
        }
        return value;
    }

    static #deviceRecord(
        raw: unknown,
        fields: readonly string[],
    ): Readonly<Record<string, unknown>> {
        return Data.record(raw, [...this.#header, 'stdinOffset', ...fields, 'signature']);
    }

    static #frameHeader(
        value: Readonly<Record<string, unknown>>,
        minimumSeq: bigint,
        maximumSeq: bigint,
    ): Header {
        const seq: bigint = Boundary.integer(value['seq']);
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

    static #deviceHeader(
        value: Readonly<Record<string, unknown>>,
        minimumSeq: bigint,
        maximumSeq: bigint,
    ): DeviceHeader {
        return {
            ...this.#frameHeader(value, minimumSeq, maximumSeq),
            stdinOffset: Boundary.integer(value['stdinOffset']),
        };
    }

    static #bound(permit: Permit, header: Header): Permit {
        if (permit.channelId !== header.channelId || permit.generation !== header.generation) {
            throw new Error('A host stdio permit must name its frame channel and generation');
        }
        return permit;
    }

    static #offsets(raw: unknown): Offsets {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, ['stdout', 'stderr']);
        return Object.freeze({
            stdout: Boundary.integer(value['stdout']),
            stderr: Boundary.integer(value['stderr']),
        });
    }

    static #retention(raw: unknown): Retention {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, [
            'retainedOffset',
            'endOffset',
        ]);
        const retainedOffset: bigint = Boundary.integer(value['retainedOffset']);
        const endOffset: bigint = Boundary.integer(value['endOffset']);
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
    static #payload(raw: unknown): Payload {
        if (typeof raw !== 'string' || raw.length > this.#payloadBase64) {
            throw new Error('Host stdio payload exceeds its bound');
        }
        const bytes: Buffer = Buffer.from(raw, 'base64');
        if (bytes.byteLength > Limits.payloadBytes) {
            throw new Error('Host stdio payload exceeds its bound');
        }
        if (bytes.toString('base64') !== raw) {
            throw new Error('Noncanonical host stdio payload base64');
        }
        return { base64: raw, byteLength: bytes.byteLength };
    }

    static #range(raw: unknown, byteLength: number): bigint {
        const offset: bigint = Boundary.integer(raw);
        if (offset > this.#maximumInteger - BigInt(byteLength)) {
            throw new Error('Host stdio byte range exceeds its offset bound');
        }
        return offset;
    }

    static #window(raw: unknown, maximum: bigint): bigint {
        const value: bigint = Boundary.integer(raw);
        if (value < BigInt(Limits.payloadBytes) || value > maximum) {
            throw new Error('Invalid host stdio window');
        }
        return value;
    }

    static #positive(raw: unknown): bigint {
        const value: bigint = Boundary.integer(raw);
        if (value === 0n) {
            throw new Error('Positive host stdio counter required');
        }
        return value;
    }

    static #time(raw: unknown): bigint {
        const value: bigint = Boundary.integer(raw);
        if (value > this.#maximumTimeMs) {
            throw new Error('Invalid host stdio time');
        }
        return value;
    }

    static #processSignal(raw: unknown): string {
        if (typeof raw !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_+-]{0,63}$/u.test(raw)) {
            throw new Error('Invalid host process signal');
        }
        return raw;
    }

    static #signature(raw: unknown): string {
        return Identity.binary(raw, IdentityLengths.signature);
    }

    /**
     * Copies a typed value into its wire form, turning each exact quantity into its decimal text.
     *
     * @remarks
     * Only own enumerable data fields of plain objects are read, so a getter never runs; anything else is refused.
     */
    static #wire(value: unknown): Record<string, unknown> {
        if (
            typeof value !== 'object' ||
            value === null ||
            Object.getPrototypeOf(value) !== Object.prototype
        ) {
            throw new Error('Invalid typed host stdio record');
        }
        const result: Record<string, unknown> = {};
        for (const key of Reflect.ownKeys(value)) {
            const descriptor: PropertyDescriptor | undefined =
                typeof key === 'string' ? Object.getOwnPropertyDescriptor(value, key) : undefined;
            if (
                typeof key !== 'string' ||
                descriptor === undefined ||
                descriptor.enumerable !== true ||
                !Object.hasOwn(descriptor, 'value')
            ) {
                throw new Error('Typed host stdio fields must be own data fields');
            }
            const entry: unknown = descriptor.value;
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

/** Header fields of every decoded frame except its signature. */
interface Header {
    readonly channelId: string;
    readonly generation: bigint;
    readonly seq: bigint;
    readonly issuedAtMs: bigint;
}

/** Header fields of every decoded device frame except its signature. */
interface DeviceHeader extends Header {
    readonly stdinOffset: bigint;
}

/** A checked payload with its raw byte count. */
interface Payload {
    readonly base64: string;
    readonly byteLength: number;
}
