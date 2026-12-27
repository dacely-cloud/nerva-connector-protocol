// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import {
    createHash,
    createPublicKey,
    generateKeyPairSync,
    sign,
    verify,
    type KeyObject,
} from 'node:crypto';
import { test } from 'node:test';
import { fileDownloadChecks } from './ConnectorFileDownload.ts';
import { IdentityCodec } from '../dist/identity/IdentityCodec.js';
import { IdentityLengths, SignaturePurpose } from '../dist/identity/IdentityFormat.js';
import type { PurposeSigner, PurposeVerifier } from '../dist/identity/PurposeSignature.js';
import {
    ConnectorHostStdioControllerKind as ControllerKind,
    ConnectorHostStdioDeviceKind as DeviceKind,
    ConnectorHostStdioLimits as Limits,
    ConnectorHostStdioRoute,
    ConnectorHostStdioProtocol,
    type ConnectorHostStdioPermit as Permit,
    type ConnectorHostStdioPermitBody as PermitBody,
    type ConnectorHostStdioControllerFrame as ControllerFrame,
    type ConnectorHostStdioDeviceFrame as DeviceFrame,
    type ConnectorHostStdioUnsigned as Unsigned,
} from '../dist/protocol/ConnectorHostStdio.js';
import { ConnectorHostStdioCodec as Codec } from '../dist/protocol/ConnectorHostStdioCodec.js';
import { ConnectorHostStdioProof as Proof } from '../dist/protocol/ConnectorHostStdioProof.js';
import {
    ConnectorHostCapabilities,
    ConnectorHostCapability,
} from '../dist/system/ConnectorHostCapability.js';

/** A composite ML-DSA-44 and Ed25519 key with the connector's exact wire format, generated per test run. */
class CompositeKey implements PurposeSigner {
    static readonly #context: Buffer = Buffer.from('nerva-connector:dual-signature');
    readonly #mlDsa: KeyObject;
    readonly #ed25519: KeyObject;
    readonly #publicBytes: Buffer;

    public constructor() {
        const { publicKey: mlDsaPublic, privateKey: mlDsaPrivate } =
            generateKeyPairSync('ml-dsa-44');
        const { publicKey: ed25519Public, privateKey: ed25519Private } =
            generateKeyPairSync('ed25519');
        this.#mlDsa = mlDsaPrivate;
        this.#ed25519 = ed25519Private;
        this.#publicBytes = Buffer.concat([
            mlDsaPublic.export({ format: 'raw-public' }),
            ed25519Public.export({ format: 'raw-public' }),
        ]);
    }

    /** The composite public identity, canonical base64url. */
    public get publicKey(): string {
        return this.#publicBytes.toString('base64url');
    }

    /** Signs the purpose-bound transcript with both components. */
    public sign(purpose: SignaturePurpose, payload: Uint8Array): string {
        const transcript: Buffer = IdentityCodec.transcript(purpose, this.#publicBytes, payload);
        return Buffer.concat([
            sign(null, transcript, { key: this.#mlDsa, context: CompositeKey.#context }),
            sign(null, transcript, this.#ed25519),
        ]).toString('base64url');
    }
}

/** Verifies both composite components under the receiver-selected purpose and key. */
class CompositeVerifier implements PurposeVerifier {
    static readonly #context: Buffer = Buffer.from('nerva-connector:dual-signature');

    /** True only when both components verify. */
    public verify(
        purpose: SignaturePurpose,
        publicKey: string,
        payload: Uint8Array,
        signature: string,
    ): boolean {
        const keyBytes: Buffer = IdentityCodec.publicKey(publicKey);
        const signatureBytes: Buffer = IdentityCodec.signature(signature);
        const transcript: Buffer = IdentityCodec.transcript(purpose, keyBytes, payload);
        const mlDsa: KeyObject = createPublicKey({
            key: keyBytes.subarray(0, IdentityLengths.mlDsaPublicKey),
            format: 'raw-public',
            asymmetricKeyType: 'ml-dsa-44',
        });
        const ed25519: KeyObject = createPublicKey({
            key: keyBytes.subarray(IdentityLengths.mlDsaPublicKey),
            format: 'raw-public',
            asymmetricKeyType: 'ed25519',
        });
        return (
            verify(
                null,
                transcript,
                { key: mlDsa, context: CompositeVerifier.#context },
                signatureBytes.subarray(0, IdentityLengths.mlDsaSignature),
            ) &&
            verify(
                null,
                transcript,
                ed25519,
                signatureBytes.subarray(IdentityLengths.mlDsaSignature),
            )
        );
    }
}

/** Signs whatever it is asked under one fixed purpose, to prove purposes never cross. */
class FixedPurposeSigner implements PurposeSigner {
    readonly #key: CompositeKey;
    readonly #purpose: SignaturePurpose;

    public constructor(key: CompositeKey, purpose: SignaturePurpose) {
        this.#key = key;
        this.#purpose = purpose;
    }

    /** The wrapped key's identity. */
    public get publicKey(): string {
        return this.#key.publicKey;
    }

    /** Ignores the requested purpose. */
    public sign(_purpose: SignaturePurpose, payload: Uint8Array): string {
        return this.#key.sign(this.#purpose, payload);
    }
}

const authority: CompositeKey = new CompositeKey();
const device: CompositeKey = new CompositeKey();
const controller: CompositeKey = new CompositeKey();
const verifier: CompositeVerifier = new CompositeVerifier();
fileDownloadChecks(authority, device, verifier);
const issuedAtMs: bigint = 1_800_000_000_000n;
const placeholder: string = 'A'.repeat(3312);

/** A canonical base64url value of `bytes` repeated bytes. */
function filled(bytes: number, fill: number): string {
    return Buffer.alloc(bytes, fill).toString('base64url');
}

/** The SHA-256 of a transcript, the form golden vectors pin. */
function digest(value: Buffer): string {
    return createHash('sha256').update(value).digest('hex');
}

/** A permit body with fixed values and the given keys. */
function body(
    devicePublicKey: string,
    controllerPublicKey: string,
    overrides: Partial<PermitBody> = {},
): PermitBody {
    return {
        authorityId: 'nerva-authority',
        channelId: filled(32, 1),
        generation: 3n,
        environmentId: 'env_0123',
        enrollmentId: 'conn_' + 'b'.repeat(64),
        slot: 0,
        leaseId: filled(32, 2),
        devicePublicKey,
        accountSha256: 'a'.repeat(64),
        grantId: 'c'.repeat(64),
        grantRevision: 7n,
        startJobId: 'job_42',
        startSequence: 1n,
        startRequestHash: 'd'.repeat(64),
        startResponseHash: 'e'.repeat(64),
        processId: '0b6f5c8e-3f0a-4d39-9b8a-6e2f4f1a7c55',
        controllerPublicKey,
        stdinWindowBytes: 262144n,
        outputWindowBytes: 1048576n,
        issuedAtMs,
        expiresAtMs: issuedAtMs + 10000n,
        ...overrides,
    };
}

/** The golden permit: fixed filler keys and a placeholder signature. */
const golden: Permit = Codec.capturePermit(
    body(filled(1344, 3), filled(1344, 4)),
    placeholder,
);
/** The live permit signed by the test authority. */
const permit: Permit = Proof.signPermit(authority, body(device.publicKey, controller.publicKey));

/** Header fields every unsigned frame carries. */
interface Header {
    readonly channelId: string;
    readonly generation: bigint;
    readonly seq: bigint;
    readonly issuedAtMs: bigint;
}

/** Header fields shared by every frame of one fixture list. */
interface ChannelFields {
    readonly channelId: string;
    readonly generation: bigint;
    readonly issuedAtMs: bigint;
}

/** Header fields shared by every device frame of one fixture list. */
interface DeviceChannelFields extends ChannelFields {
    readonly stdinOffset: bigint;
}

/** Header fields of a frame on the live permit's channel. */
function header(seq: bigint, at: bigint = issuedAtMs + 100n): Header {
    return { channelId: permit.channelId, generation: permit.generation, seq, issuedAtMs: at };
}

/** One frame of every controller kind on `forPermit`'s channel. */
function controllerFrames(forPermit: Permit): readonly Unsigned<ControllerFrame>[] {
    const at: bigint = issuedAtMs + 100n;
    const base: ChannelFields = {
        channelId: forPermit.channelId,
        generation: forPermit.generation,
        issuedAtMs: at,
    };
    return [
        {
            kind: ControllerKind.Open,
            ...base,
            seq: 1n,
            permit: forPermit,
            stdinOffset: 0n,
            resume: { stdout: 10n, stderr: 0n },
        },
        {
            kind: ControllerKind.Input,
            ...base,
            seq: 2n,
            offset: 5n,
            bytesBase64: Buffer.from('ls -la\n').toString('base64'),
            end: false,
        },
        { kind: ControllerKind.Credit, ...base, seq: 3n, stdoutOffset: 4096n, stderrOffset: 12n },
        { kind: ControllerKind.Renew, ...base, seq: 4n, permit: forPermit },
        { kind: ControllerKind.Close, ...base, seq: 5n, reason: 'detach' },
    ];
}

/** One frame of every device kind on `forPermit`'s channel. */
function deviceFrames(forPermit: Permit): readonly Unsigned<DeviceFrame>[] {
    const base: DeviceChannelFields = {
        channelId: forPermit.channelId,
        generation: forPermit.generation,
        issuedAtMs: issuedAtMs + 200n,
        stdinOffset: 12n,
    };
    return [
        {
            kind: DeviceKind.Opened,
            ...base,
            seq: 1n,
            stdout: { retainedOffset: 0n, endOffset: 10n },
            stderr: { retainedOffset: 0n, endOffset: 0n },
            running: true,
        },
        {
            kind: DeviceKind.Output,
            ...base,
            seq: 2n,
            stream: 'stdout',
            offset: 10n,
            bytesBase64: Buffer.from('total 0\n').toString('base64'),
        },
        { kind: DeviceKind.Accepted, ...base, seq: 3n },
        {
            kind: DeviceKind.Lost,
            ...base,
            seq: 4n,
            stream: 'stderr',
            requestedOffset: 0n,
            retainedOffset: 4096n,
        },
        {
            kind: DeviceKind.Exit,
            ...base,
            seq: 5n,
            exitCode: null,
            signal: 'SIGKILL',
            failure: 'signal',
            stdoutFinalBytes: 18n,
            stderrFinalBytes: 0n,
            treeRunning: false,
        },
        { kind: DeviceKind.Closed, ...base, seq: 6n, reason: 'requested' },
    ];
}

/** The wire record of a value, as a peer would send it. */
function wire(value: ControllerFrame | DeviceFrame | Permit): Record<string, unknown> {
    const parsed: unknown = JSON.parse(Codec.encode(value));
    assert.ok(typeof parsed === 'object' && parsed !== null);
    return { ...parsed };
}

test('golden transcripts pin every signed byte of the permit and each frame kind', (): void => {
    assert.equal(
        digest(Proof.permitTranscript(golden)),
        '4a18f43c91a24310025a7eb7e17ac050dde5eb21740fc1669d9b7b8c5a2ff30b',
    );
    assert.equal(
        Proof.permitSha256(golden),
        '0ad2b920cd3262e2344b009e93a70b0a86109e2fa8eb72a14afbfb3896793d44',
    );
    assert.deepEqual(
        controllerFrames(golden).map((frame: Unsigned<ControllerFrame>): string =>
            digest(Proof.controllerTranscript(frame)),
        ),
        [
            '896ce7fc0df65f29204a6af3408abeb0bb7ce9f76d7a864ff269a54276365317',
            'b8af01f7bd72ac288d414dffe5840a0f996ad7a0f51f2ea83865565aaea10722',
            'd58c8fbcb68fb1dc80498eebe3f05e01911e3ece095ae74ddf335591f1c3a46e',
            'b81f464695e4dd644e8a4f33dbf9875c23111190432c375a61547f66c930b4b4',
            '4360ee7d8fc37b79e5d5e31ad4b787c5acee6ec1720721803ae53ded0f376d60',
        ],
    );
    assert.deepEqual(
        deviceFrames(golden).map((frame: Unsigned<DeviceFrame>): string =>
            digest(Proof.deviceTranscript(frame)),
        ),
        [
            'b8ab7e5f2f2abf7e0b2158dadd3589571c4418f8dc8c55c101b7322097cfda41',
            '02d46fcc1ff84b1f85afee4757dd0679fc107b898116e400e41181801d7aa282',
            '3af6dd85a4fdcad63c0efddf02b9599db9790c2a318243e0d8bf19730baf8edd',
            '9cfa8c88eb256e4d6a316796bd208a08456b539fc6b566bfcaa6893cdf1bb675',
            '5366e6202f89ce458088cc228e1cc03b1b3c3d62d6d3b1ea23a9216e01291f86',
            '50c363cf662a949b0ec989c98018fdeeef5d6cda549b797dec6d6e5de8e346d5',
        ],
    );
});

test('signed purposes, routes and the capability are the published names', (): void => {
    assert.equal(SignaturePurpose.HostStdioPermit, 'authority:host:stdio:permit');
    assert.equal(SignaturePurpose.HostStdioControllerFrame, 'controller:host:stdio:frame');
    assert.equal(SignaturePurpose.HostStdioDeviceFrame, 'device:host:stdio:frame');
    assert.deepEqual(ConnectorHostStdioRoute, {
        Permit: '/v1/connector/device/host/stdio/permit',
        Account: '/v1/environments/:id/connector-host-stdio',
        Relay: '/v1/connector/host/stdio/relay',
    });
    assert.deepEqual(ConnectorHostStdioProtocol, {
        Account: 'nerva-host-stdio-v1',
        Relay: 'nerva-host-stdio-relay-v1',
    });
    assert.deepEqual(
        ConnectorHostCapabilities.read(['process-stdio-channel', 'process-output-wait', 'later']),
        [ConnectorHostCapability.ProcessStdioChannel, ConnectorHostCapability.ProcessOutputWait],
    );
});

test('every frame kind signs, encodes, decodes and verifies with its own key', (): void => {
    const now: bigint = issuedAtMs + 1000n;
    assert.equal(Proof.verifyPermit(verifier, authority.publicKey, permit, now), permit);
    for (const value of controllerFrames(permit)) {
        const frame: ControllerFrame = Proof.signController(controller, value);
        const decoded: ControllerFrame = Codec.decodeController(Codec.encode(frame));
        assert.deepEqual(decoded, frame);
        const payload: Buffer = Proof.verifyController(verifier, permit, decoded, now);
        assert.equal(
            payload.toString(),
            decoded.kind === ControllerKind.Input ? 'ls -la\n' : '',
        );
    }
    for (const value of deviceFrames(permit)) {
        const frame: DeviceFrame = Proof.signDevice(device, value);
        const decoded: DeviceFrame = Codec.decodeDevice(Codec.encode(frame));
        assert.deepEqual(decoded, frame);
        const payload: Buffer = Proof.verifyDevice(verifier, permit, decoded, now);
        assert.equal(payload.toString(), decoded.kind === DeviceKind.Output ? 'total 0\n' : '');
    }
});

test('a signature never verifies under another purpose or key', (): void => {
    const now: bigint = issuedAtMs + 1000n;
    const credit: Unsigned<ControllerFrame> = {
        kind: ControllerKind.Credit,
        ...header(2n),
        stdoutOffset: 1n,
        stderrOffset: 0n,
    };
    const wrongPurpose: ControllerFrame = Proof.signController(
        new FixedPurposeSigner(controller, SignaturePurpose.HostStdioDeviceFrame),
        credit,
    );
    assert.throws(
        (): unknown => Proof.verifyController(verifier, permit, wrongPurpose, now),
        /controller frame rejected/u,
    );
    const accepted: Unsigned<DeviceFrame> = { kind: DeviceKind.Accepted, ...header(2n), stdinOffset: 0n };
    const byController: DeviceFrame = Proof.signDevice(controller, accepted);
    assert.throws(
        (): unknown => Proof.verifyDevice(verifier, permit, byController, now),
        /device frame rejected/u,
    );
    const forged: Permit = Proof.signPermit(device, body(device.publicKey, controller.publicKey));
    assert.throws(
        (): unknown => Proof.verifyPermit(verifier, authority.publicKey, forged, now),
        /permit rejected/u,
    );
    const permitAsFrame: Permit = Proof.signPermit(
        new FixedPurposeSigner(authority, SignaturePurpose.HostStdioControllerFrame),
        body(device.publicKey, controller.publicKey),
    );
    assert.throws(
        (): unknown => Proof.verifyPermit(verifier, authority.publicKey, permitAsFrame, now),
        /permit rejected/u,
    );
});

test('tampered payload bytes, offsets or permits fail verification', (): void => {
    const now: bigint = issuedAtMs + 1000n;
    const input: ControllerFrame = Proof.signController(controller, {
        kind: ControllerKind.Input,
        ...header(2n),
        offset: 0n,
        bytesBase64: Buffer.from('rm -rf a').toString('base64'),
        end: false,
    });
    const swapped: ControllerFrame = Codec.controller({
        ...wire(input),
        bytesBase64: Buffer.from('rm -rf /').toString('base64'),
    });
    assert.throws(
        (): unknown => Proof.verifyController(verifier, permit, swapped, now),
        /controller frame rejected/u,
    );
    const moved: ControllerFrame = Codec.controller({ ...wire(input), offset: '1' });
    assert.throws((): unknown => Proof.verifyController(verifier, permit, moved, now));
    const tamperedPermit: Permit = Codec.permit({ ...wire(permit), grantRevision: '8' });
    assert.throws(
        (): unknown => Proof.verifyPermit(verifier, authority.publicKey, tamperedPermit, now),
        /permit rejected/u,
    );
});

test('frames must belong to the current channel, be fresh, and controller frames need a live permit', (): void => {
    const credit: ControllerFrame = Proof.signController(controller, {
        kind: ControllerKind.Credit,
        ...header(2n),
        stdoutOffset: 1n,
        stderrOffset: 0n,
    });
    assert.throws(
        (): unknown => Proof.verifyController(verifier, permit, credit, issuedAtMs + 100n + 30001n),
        /does not belong/u,
    );
    assert.throws(
        (): unknown => Proof.verifyController(verifier, permit, credit, issuedAtMs + 100n - 5001n),
        /does not belong/u,
    );
    assert.throws(
        (): unknown => Proof.verifyController(verifier, permit, credit, permit.expiresAtMs),
        /permit expired/u,
    );
    const late: DeviceFrame = Proof.signDevice(device, {
        kind: DeviceKind.Accepted,
        ...header(2n, permit.expiresAtMs - 1n),
        stdinOffset: 0n,
    });
    assert.equal(Proof.verifyDevice(verifier, permit, late, permit.expiresAtMs + 1000n).byteLength, 0);
    const other: Permit = Proof.signPermit(
        authority,
        body(device.publicKey, controller.publicKey, { channelId: filled(32, 9) }),
    );
    assert.throws(
        (): unknown => Proof.verifyController(verifier, other, credit, issuedAtMs + 1000n),
        /does not belong/u,
    );
    assert.throws(
        (): unknown => Proof.verifyPermit(verifier, authority.publicKey, permit, permit.expiresAtMs),
        /permit rejected/u,
    );
    assert.throws(
        (): unknown => Proof.verifyPermit(verifier, authority.publicKey, permit, issuedAtMs - 5001n),
        /permit rejected/u,
    );
});

test('an open verifies only under its own permit and a renewal must keep the channel binding', (): void => {
    const now: bigint = issuedAtMs + 1000n;
    const open: ControllerFrame = Proof.signController(controller, {
        kind: ControllerKind.Open,
        ...header(1n),
        permit,
        stdinOffset: 0n,
        resume: null,
    });
    const reissued: Permit = Proof.signPermit(authority, body(device.publicKey, controller.publicKey));
    assert.throws(
        (): unknown => Proof.verifyController(verifier, reissued, open, now),
        /its own permit/u,
    );
    const next: Permit = Proof.signPermit(
        authority,
        body(device.publicKey, controller.publicKey, {
            leaseId: filled(32, 5),
            issuedAtMs: issuedAtMs + 5000n,
            expiresAtMs: issuedAtMs + 15000n,
        }),
    );
    const renew: ControllerFrame = Proof.signController(controller, {
        kind: ControllerKind.Renew,
        ...header(2n),
        permit: next,
    });
    assert.equal(Proof.verifyController(verifier, permit, renew, now).byteLength, 0);
    assert.equal(Codec.renewal(permit, next), next);
    for (const change of [
        { processId: 'another-process' },
        { generation: 4n },
        { grantRevision: 8n },
        { stdinWindowBytes: 65536n },
        { expiresAtMs: permit.expiresAtMs - 1n, issuedAtMs: permit.issuedAtMs - 1n },
    ]) {
        const changed: Permit = Codec.capturePermit(
            body(device.publicKey, controller.publicKey, change),
            placeholder,
        );
        assert.throws((): unknown => Codec.renewal(permit, changed), /channel binding/u);
    }
    assert.throws(
        (): unknown =>
            Proof.signController(new CompositeKey(), {
                kind: ControllerKind.Renew,
                ...header(2n),
                permit: next,
            }),
        /another controller key/u,
    );
});

test('payloads are canonical padded base64 within the payload bound', (): void => {
    const base: Record<string, unknown> = wire(
        Codec.captureController(
            {
                kind: ControllerKind.Input,
                ...header(2n),
                offset: 0n,
                bytesBase64: '',
                end: true,
            },
            placeholder,
        ),
    );
    const full: string = Buffer.alloc(Limits.payloadBytes, 0xff).toString('base64');
    const largest: ControllerFrame = Codec.controller({ ...base, bytesBase64: full, end: false });
    assert.ok(Buffer.byteLength(Codec.encode(largest)) <= Limits.frameBytes);
    assert.equal(
        Codec.payload(largest as Extract<ControllerFrame, { readonly kind: 'input' }>).byteLength,
        Limits.payloadBytes,
    );
    for (const bytesBase64 of [
        Buffer.alloc(Limits.payloadBytes + 1).toString('base64'),
        'abc',
        'QQ',
        'QR==',
        'QQ=A',
        'Q Q=',
        '-_8=',
        'QQ==\n',
        42,
        null,
    ]) {
        assert.throws(
            (): unknown => Codec.controller({ ...base, bytesBase64, end: false }),
            /payload/u,
        );
    }
    assert.throws(
        (): unknown => Codec.controller({ ...base, bytesBase64: '', end: false }),
        /must end stdin/u,
    );
    assert.throws((): unknown =>
        Codec.controller({ ...base, offset: '9223372036854775807', bytesBase64: 'QQ==', end: false }),
    );
    assert.equal(
        (Codec.controller({ ...base, offset: '9223372036854775807' }) as { offset: bigint }).offset,
        9223372036854775807n,
    );
    const output: Record<string, unknown> = wire(
        Codec.captureDevice(deviceFrames(permit)[1] as Unsigned<DeviceFrame>, placeholder),
    );
    assert.throws((): unknown => Codec.device({ ...output, bytesBase64: '' }), /Empty host stdio output/u);
});

test('sequence numbers and offsets have the shape their kind requires', (): void => {
    const [open, input] = controllerFrames(permit).map(
        (frame: Unsigned<ControllerFrame>): Record<string, unknown> =>
            wire(Codec.captureController(frame, placeholder)),
    );
    assert.ok(open !== undefined && input !== undefined);
    assert.throws((): unknown => Codec.controller({ ...open, seq: '2' }), /sequence/u);
    assert.throws((): unknown => Codec.controller({ ...input, seq: '1' }), /sequence/u);
    assert.throws((): unknown => Codec.controller({ ...input, seq: '0' }), /sequence/u);
    assert.throws((): unknown => Codec.controller({ ...input, seq: 2 }));
    assert.throws((): unknown => Codec.controller({ ...input, seq: '02' }));
    assert.throws((): unknown => Codec.controller({ ...input, offset: '-1' }));
    assert.throws((): unknown => Codec.controller({ ...input, generation: '0' }));
    const [opened, output, accepted, lost, , closed] = deviceFrames(permit).map(
        (frame: Unsigned<DeviceFrame>): Record<string, unknown> =>
            wire(Codec.captureDevice(frame, placeholder)),
    );
    assert.ok(
        opened !== undefined &&
            output !== undefined &&
            accepted !== undefined &&
            lost !== undefined &&
            closed !== undefined,
    );
    assert.throws((): unknown => Codec.device({ ...opened, seq: '2' }), /sequence/u);
    assert.throws((): unknown => Codec.device({ ...output, seq: '1' }), /sequence/u);
    assert.throws((): unknown => Codec.device({ ...accepted, seq: '1' }), /sequence/u);
    assert.equal(Codec.device({ ...closed, seq: '1' }).seq, 1n);
    assert.throws(
        (): unknown =>
            Codec.device({ ...opened, stdout: { retainedOffset: '11', endOffset: '10' } }),
        /retained offset/u,
    );
    assert.throws(
        (): unknown => Codec.device({ ...lost, requestedOffset: '4096', retainedOffset: '4096' }),
        /lost only before/u,
    );
    assert.throws(
        (): unknown =>
            Codec.controller({
                ...open,
                permit: wire(
                    Codec.capturePermit(
                        body(device.publicKey, controller.publicKey, { generation: 4n }),
                        placeholder,
                    ),
                ),
            }),
        /channel and generation/u,
    );
});

test('unknown, missing, inherited and accessor fields are refused', (): void => {
    const credit: Record<string, unknown> = wire(
        Codec.captureController(controllerFrames(permit)[2] as Unsigned<ControllerFrame>, placeholder),
    );
    assert.throws((): unknown => Codec.controller({ ...credit, extra: 1 }));
    const { stderrOffset: _omitted, ...missing } = credit;
    assert.throws((): unknown => Codec.controller(missing));
    assert.throws((): unknown => Codec.controller(Object.assign(Object.create(credit), {})));
    assert.throws(
        (): unknown =>
            Codec.controller(
                Object.defineProperty({ ...credit }, 'kind', {
                    get: (): string => 'credit',
                    enumerable: true,
                }),
            ),
        /own data field/u,
    );
    assert.throws((): unknown => Codec.controller({ ...credit, kind: 'output' }), /Unsupported/u);
    assert.throws((): unknown => Codec.device({ ...credit }), /Unsupported/u);
    const opened: Record<string, unknown> = wire(
        Codec.captureDevice(deviceFrames(permit)[0] as Unsigned<DeviceFrame>, placeholder),
    );
    assert.throws(
        (): unknown =>
            Codec.device({ ...opened, stdout: { retainedOffset: '0', endOffset: '1', more: '0' } }),
    );
    assert.throws((): unknown => Codec.permit({ ...wire(permit), outputComplete: true }));
    assert.throws(
        (): unknown =>
            Codec.captureController(
                Object.assign({}, controllerFrames(permit)[2] as Unsigned<ControllerFrame>, {
                    signature: placeholder,
                }),
                placeholder,
            ),
        /cannot carry a signature/u,
    );
});

test('permits bound their lifetime, windows and keys', (): void => {
    const signed: (overrides: Partial<PermitBody>) => Permit = (
        overrides: Partial<PermitBody>,
    ): Permit =>
        Codec.capturePermit(body(device.publicKey, controller.publicKey, overrides), placeholder);
    assert.throws((): unknown => signed({ expiresAtMs: issuedAtMs + 10001n }), /lifetime/u);
    assert.throws((): unknown => signed({ expiresAtMs: issuedAtMs }), /lifetime/u);
    assert.throws((): unknown => signed({ stdinWindowBytes: 65535n }), /window/u);
    assert.throws((): unknown => signed({ stdinWindowBytes: Limits.stdinWindowBytes + 1n }), /window/u);
    assert.throws((): unknown => signed({ outputWindowBytes: Limits.outputWindowBytes + 1n }), /window/u);
    assert.throws((): unknown => signed({ controllerPublicKey: device.publicKey }), /device key/u);
    assert.throws((): unknown => signed({ channelId: filled(16, 1) }));
    assert.throws((): unknown => signed({ grantRevision: 0n }), /Positive/u);
    assert.equal(signed({ stdinWindowBytes: 65536n }).stdinWindowBytes, 65536n);
});

test('frame text is bounded before it is parsed', (): void => {
    assert.throws(
        (): unknown => Codec.decodeController(' '.repeat(Limits.frameBytes + 1)),
        /exceeds its bound/u,
    );
    assert.throws(
        (): unknown => Codec.decodeDevice('"' + 'é'.repeat(Limits.frameBytes / 2) + '"'),
        /exceeds its bound/u,
    );
});
