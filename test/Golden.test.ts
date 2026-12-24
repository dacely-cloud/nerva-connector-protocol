// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ExecutionProof } from '../dist/execution/ExecutionProof.js';
import { ExecutionInputCodec } from '../dist/execution/ExecutionInputCodec.js';
import { ExecutionMachineRuleCodec } from '../dist/execution/ExecutionMachineRuleCodec.js';
import { ExecutionMachineInvocationCodec } from '../dist/execution/ExecutionMachineInvocationCodec.js';
import { ExecutionInteractiveRuleCodec } from '../dist/execution/ExecutionInteractiveRuleCodec.js';
import { ExecutionInteractiveLaunchCodec } from '../dist/execution/ExecutionInteractiveLaunchCodec.js';
import { ConnectorFileProof } from '../dist/protocol/ConnectorFileProof.js';
import { ConnectorAuthorizationProof } from '../dist/protocol/ConnectorAuthorizationProof.js';
import { ConnectorAdmissionMigrationProof } from '../dist/protocol/ConnectorAdmissionMigrationProof.js';
import { ConnectorHostCodec } from '../dist/protocol/ConnectorHostCodec.js';
import { ConnectorHostObservationCodec } from '../dist/protocol/ConnectorHostObservationCodec.js';
import { ConnectorHostObservedStartCodec } from '../dist/protocol/ConnectorHostObservedStartCodec.js';
import { ConnectorHostObservationCapabilityTranscript } from '../dist/protocol/ConnectorHostObservationCapabilityTranscript.js';
import { ConnectorDeviceCodec } from '../dist/protocol/ConnectorDeviceCodec.js';
import { ConnectorInventoryCodec } from '../dist/protocol/ConnectorInventoryCodec.js';
import { ConnectorUnpairCodec } from '../dist/protocol/ConnectorUnpair.js';
import { SystemSpecificationCodec } from '../dist/system/SystemSpecificationCodec.js';
import type { ConnectorInventoryPublication } from '../dist/protocol/ConnectorInventory.js';
import { ConnectorOperationSchema } from '../dist/protocol/ConnectorOperationSchema.js';
import { IdentityLengths } from '../dist/identity/IdentityFormat.js';
import { ConnectorHostCapability } from '../dist/system/ConnectorHostCapability.js';
import { GpuInventoryState, SystemPlatform } from '../dist/system/SystemSpecification.js';
import { JointWorkspaceProof } from '../dist/workspace/JointWorkspaceProof.js';
import { JointWorkspacePublicationProof } from '../dist/workspace/JointWorkspacePublicationProof.js';
import { JointWorkspaceReceiptProof } from '../dist/workspace/JointWorkspaceReceiptProof.js';
import { JointWorkspaceRetryProof } from '../dist/workspace/JointWorkspaceRetryProof.js';

/**
 * One call captured from the Nerva Connector test suite, with the digest of the result that both the Connector and
 * the Nerva backend produced before these modules were shared.
 *
 * @remarks
 * Arguments and results use a tagged JSON form: `{ "$bigint": "<decimal>" }` for exact integers and
 * `{ "$bytes": "<hex>" }` for byte arrays. `sha256` is the digest of the tagged result's `JSON.stringify` text, so
 * field order and every transcript byte are pinned. `throws` marks inputs both implementations rejected.
 */
interface GoldenCase {
    readonly call: string;
    readonly args: readonly unknown[];
    readonly sha256?: string;
    readonly throws?: true;
}

/** Every class whose transcripts or decoders are pinned by the golden cases. */
const owners: Readonly<Record<string, unknown>> = {
    ExecutionProof,
    ExecutionInputCodec,
    ExecutionMachineRuleCodec,
    ExecutionMachineInvocationCodec,
    ExecutionInteractiveRuleCodec,
    ExecutionInteractiveLaunchCodec,
    ConnectorFileProof,
    ConnectorAuthorizationProof,
    ConnectorAdmissionMigrationProof,
    ConnectorHostCodec,
    ConnectorHostObservationCodec,
    ConnectorHostObservedStartCodec,
    ConnectorHostObservationCapabilityTranscript,
    ConnectorInventoryCodec,
    JointWorkspaceProof,
    JointWorkspacePublicationProof,
    JointWorkspaceReceiptProof,
    JointWorkspaceRetryProof,
};

/** Restores exact integers and byte arrays from the tagged fixture form. */
function untag(value: unknown): unknown {
    if (Array.isArray(value)) {
        return value.map(untag);
    }
    if (typeof value === 'object' && value !== null) {
        const integer: unknown = Reflect.get(value, '$bigint');
        if (typeof integer === 'string') {
            return BigInt(integer);
        }
        const bytes: unknown = Reflect.get(value, '$bytes');
        if (typeof bytes === 'string') {
            return Buffer.from(bytes, 'hex');
        }
        const result: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value)) {
            result[key] = untag(entry);
        }
        return result;
    }
    return value;
}

/** Encodes a result in the same tagged form the fixture digests were computed over. */
function tag(value: unknown): unknown {
    if (typeof value === 'bigint') {
        return { $bigint: value.toString() };
    }
    if (value instanceof Uint8Array) {
        return { $bytes: Buffer.from(value).toString('hex') };
    }
    if (Array.isArray(value)) {
        return value.map(tag);
    }
    if (typeof value === 'object' && value !== null) {
        const result: Record<string, unknown> = {};
        for (const [key, entry] of Object.entries(value)) {
            if (entry !== undefined) {
                result[key] = tag(entry);
            }
        }
        return result;
    }
    if (value === undefined) {
        return { $undefined: true };
    }
    return value;
}

/** Calls one named static method with the decoded fixture arguments. */
function invoke(call: string, args: readonly unknown[]): unknown {
    const [ownerName, method]: readonly string[] = call.split('.');
    const owner: unknown = ownerName === undefined ? undefined : owners[ownerName];
    if (typeof owner !== 'function' || method === undefined) {
        throw new Error(`Unknown golden call ${call}`);
    }
    const target: unknown = Reflect.get(owner, method);
    if (typeof target !== 'function') {
        throw new Error(`Golden call ${call} is not a method`);
    }
    return Reflect.apply(target, owner, args.map(untag));
}

/** Fixture entries name a call, carry its arguments and pin either a result digest or a rejection. */
function isGoldenCase(value: unknown): value is GoldenCase {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const call: unknown = Reflect.get(value, 'call');
    const args: unknown = Reflect.get(value, 'args');
    const sha256: unknown = Reflect.get(value, 'sha256');
    const throws: unknown = Reflect.get(value, 'throws');
    return (
        typeof call === 'string' &&
        Array.isArray(args) &&
        ((typeof sha256 === 'string' && /^[a-f0-9]{64}$/u.test(sha256) && throws === undefined) ||
            (sha256 === undefined && throws === true))
    );
}

const parsed: unknown = JSON.parse(
    readFileSync(new URL('./golden/ConnectorTestCases.json', import.meta.url), 'utf8'),
);
if (!Array.isArray(parsed) || !parsed.every(isGoldenCase)) {
    throw new Error('Golden fixture has an invalid case');
}
const cases: readonly GoldenCase[] = parsed;

test('the shared codecs and proof transcripts reproduce the results both products computed before they were shared', (): void => {
    assert.ok(cases.length > 0);
    for (const [index, entry] of cases.entries()) {
        if (entry.throws === true) {
            assert.throws(
                (): unknown => invoke(entry.call, entry.args),
                `case ${index} ${entry.call}`,
            );
            continue;
        }
        const digest: string = createHash('sha256')
            .update(JSON.stringify(tag(invoke(entry.call, entry.args))))
            .digest('hex');
        assert.equal(digest, entry.sha256, `case ${index} ${entry.call}`);
    }
});

/** A word no current reader knows, as a newer connector could send it. */
const later: string = 'a-later-word';

/** Every copy of one message with the later word added in one place: as a field of an object or an entry of a word list. */
function extended(value: unknown): readonly unknown[] {
    if (Array.isArray(value)) {
        const entries: readonly unknown[] = value;
        const inner: readonly unknown[] = entries.flatMap(
            (entry: unknown, index: number): readonly unknown[] =>
                extended(entry).map((next: unknown): unknown => entries.with(index, next)),
        );
        return entries.every((entry: unknown): boolean => typeof entry === 'string')
            ? [...inner, [...entries, later]]
            : inner;
    }
    if (typeof value !== 'object' || value === null || value instanceof Uint8Array) {
        return [];
    }
    return [
        { ...value, [later]: later },
        ...Object.entries(value).flatMap(([key, entry]: [string, unknown]): readonly unknown[] =>
            extended(entry).map((next: unknown): unknown => ({ ...value, [key]: next })),
        ),
    ];
}

/** The readers a signed message passes before its signature is checked, with one valid message each. */
function signedMessages(): readonly (readonly [string, (raw: unknown) => unknown, unknown])[] {
    const publicKey: string = Buffer.alloc(IdentityLengths.publicKey, 1).toString('base64url');
    const signature: string = Buffer.alloc(IdentityLengths.signature, 2).toString('base64url');
    const nonce: string = Buffer.alloc(32, 3).toString('base64url');
    const enrollmentId: string = `conn_${'a'.repeat(64)}`;
    return [
        ...cases
            .filter(
                (entry: GoldenCase): boolean =>
                    entry.throws !== true &&
                    /^(?:ConnectorHostCodec|ConnectorHostObservationCodec|ConnectorInventoryCodec)\./u.test(
                        entry.call,
                    ) &&
                    typeof entry.args[0] === 'object' &&
                    entry.args[0] !== null &&
                    'signature' in entry.args[0],
            )
            .map((entry: GoldenCase): readonly [string, (raw: unknown) => unknown, unknown] => [
                entry.call,
                (raw: unknown): unknown => invoke(entry.call, [raw, ...entry.args.slice(1)]),
                entry.args[0],
            ]),
        [
            'ConnectorInventoryCodec.publication',
            (raw: unknown): unknown => ConnectorInventoryCodec.publication(raw),
            {
                authorityId: 'authority',
                environmentId: 'environment',
                enrollmentId,
                slot: 0,
                leaseId: nonce,
                leaseSha256: 'a'.repeat(64),
                specification: {
                    observedAtMs: '1',
                    platform: SystemPlatform.Linux,
                    architecture: 'x64',
                    osRelease: 'release',
                    cpuModel: 'model',
                    logicalCpuCount: 1,
                    totalMemoryBytes: '1',
                    availableMemoryBytes: '1',
                    gpuState: GpuInventoryState.Unavailable,
                    gpus: [],
                    mcpServers: [{ name: 'files', transport: 'stdio', enabled: true }],
                    hostCapabilities: [ConnectorHostCapability.ProcessOutputWait],
                },
                signature,
            },
        ],
        [
            'ConnectorDeviceCodec.hello',
            (raw: unknown): unknown => ConnectorDeviceCodec.hello(raw),
            {
                enrollmentId,
                slot: 0,
                operationSchema: ConnectorOperationSchema.ExplicitAdmission,
                authorityId: 'authority',
                environmentId: 'environment',
                publicKey,
                nonce,
                issuedAtMs: '1',
                signature,
            },
        ],
        [
            'ConnectorDeviceCodec.proof',
            (raw: unknown): unknown => ConnectorDeviceCodec.proof(raw),
            { enrollmentId, slot: 0, challengeId: nonce, signature },
        ],
        [
            'ConnectorUnpairCodec.read',
            (raw: unknown): unknown => ConnectorUnpairCodec.read(raw),
            { authorityId: 'authority', publicKey, signature },
        ],
    ];
}

test('a word this reader does not know is never taken out of a signed message before its signature is checked', (): void => {
    const messages: ReturnType<typeof signedMessages> = signedMessages();
    for (const [name, read, message] of messages) {
        assert.doesNotThrow((): unknown => read(message), name);
        for (const newer of extended(message)) {
            let kept: string;
            try {
                kept = JSON.stringify(tag(read(newer)));
            } catch {
                // Refusing the message outright is allowed: nothing is checked against a shortened text.
                continue;
            }
            assert.ok(kept.includes(later), `${name} drops an unknown word: ${JSON.stringify(newer)}`);
        }
    }
});

test('an inventory with unknown words keeps its signed text through every hop, and only known facts are read', (): void => {
    const [, , message] =
        signedMessages().find(([name]: readonly [string, unknown, unknown]): boolean =>
            name.startsWith('ConnectorInventoryCodec.'),
        ) ?? assert.fail('No inventory in the fixture');
    const sent: ConnectorInventoryPublication = ConnectorInventoryCodec.publication(message);
    const newer: ConnectorInventoryPublication = ConnectorInventoryCodec.publication(
        JSON.parse(
            JSON.stringify({
                ...sent,
                specification: {
                    [later]: { nested: [later] },
                    ...sent.specification,
                    hostCapabilities: [later, ConnectorHostCapability.ProcessOutputWait],
                },
            }),
        ),
    );
    const hop: ConnectorInventoryPublication = ConnectorInventoryCodec.publication(
        JSON.parse(JSON.stringify(newer)),
    );
    assert.equal(ConnectorInventoryCodec.payload(hop), ConnectorInventoryCodec.payload(newer));
    assert.equal(
        JSON.stringify(SystemSpecificationCodec.read(hop.specification)),
        JSON.stringify({
            ...SystemSpecificationCodec.read(sent.specification),
            hostCapabilities: [ConnectorHostCapability.ProcessOutputWait],
        }),
    );
});
