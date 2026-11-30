// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    ConnectorHostErrorCode,
    ConnectorHostOutcome,
    ConnectorHostTool,
    type ConnectorHostResponse,
} from '../dist/protocol/ConnectorHost.js';
import { ConnectorHostCodec } from '../dist/protocol/ConnectorHostCodec.js';
import { ConnectorHostArgumentContracts } from '../dist/protocol/ConnectorHostArgumentContract.js';
import { ConnectorHostArgumentValidation } from '../dist/protocol/ConnectorHostArgumentValidation.js';
import { ConnectorHostLogs, ConnectorHostLogLimits } from '../dist/protocol/ConnectorHostLogs.js';
import { ConnectorContextFingerprint } from '../dist/protocol/ConnectorContextFingerprint.js';
import {
    ConnectorInventoryTrust,
    ConnectorPresence,
    type ConnectorInventoryView,
} from '../dist/protocol/ConnectorInventory.js';
import { ConnectorEnrollmentPhase } from '../dist/protocol/ConnectorEnrollment.js';
import { McpConfigInput } from '../dist/protocol/McpConfigInput.js';
import { McpServerSummaries } from '../dist/system/McpServerSummary.js';
import { SystemSpecificationCodec } from '../dist/system/SystemSpecificationCodec.js';
import type { SystemSpecification } from '../dist/system/SystemSpecification.js';

const failed: ConnectorHostResponse = {
    outcome: ConnectorHostOutcome.Failed,
    resultJson: null,
    errorCode: ConnectorHostErrorCode.InvalidRequest,
};

test('a failed response carries the connector reason and detail while older shapes stay exact', (): void => {
    assert.deepEqual(ConnectorHostCodec.response({ ...failed }), failed);
    assert.deepEqual(Object.keys(ConnectorHostCodec.response({ ...failed })), [
        'outcome',
        'errorCode',
        'resultJson',
    ]);
    const explained: ConnectorHostResponse = ConnectorHostCodec.response({
        ...failed,
        reason: 'Windows input needs the intended windowTarget from a fresh snapshot or verified application launch. No input was sent.',
        detail: 'keyboard-target-required',
    });
    assert.equal(explained.detail, 'keyboard-target-required');
    assert.match(explained.reason ?? '', /windowTarget/u);
    assert.deepEqual(
        ConnectorHostCodec.response({
            outcome: ConnectorHostOutcome.Indeterminate,
            resultJson: null,
            errorCode: ConnectorHostErrorCode.OperationFailed,
            reason: 'Windows rejected process creation',
        }).reason,
        'Windows rejected process creation',
    );
});

test('a response explanation is refused on success and when it is not one bounded plain line', (): void => {
    assert.throws(() =>
        ConnectorHostCodec.response({
            outcome: ConnectorHostOutcome.Succeeded,
            resultJson: '{}',
            errorCode: null,
            reason: 'never on success',
        }),
    );
    for (const reason of [
        '',
        'two\nlines',
        'tab\tinside',
        'bidi \u202e override',
        'x'.repeat(1001),
        '\ud800',
        7,
    ]) {
        assert.throws(() => ConnectorHostCodec.response({ ...failed, reason }), String(reason));
    }
    assert.equal(
        ConnectorHostCodec.response({ ...failed, reason: 'x'.repeat(1000) }).reason?.length,
        1000,
    );
    for (const detail of ['', '-leading', 'has space', 'x'.repeat(65), 'a/b']) {
        assert.throws(() => ConnectorHostCodec.response({ ...failed, detail }), detail);
    }
    assert.equal(ConnectorHostCodec.response({ ...failed, detail: 'ENOENT' }).detail, 'ENOENT');
});

test('the response commitment keeps the original transcript and binds a present explanation', (): void => {
    assert.equal(
        ConnectorHostCodec.responseCommitment(failed),
        JSON.stringify([failed.outcome, failed.errorCode, failed.resultJson]),
    );
    const reason: string = ConnectorHostCodec.responseCommitment({
        ...failed,
        reason: 'Windows rejected process creation',
    });
    const detail: string = ConnectorHostCodec.responseCommitment({ ...failed, detail: 'ENOENT' });
    assert.equal(
        reason,
        JSON.stringify([
            'failed',
            'invalid-request',
            null,
            'Windows rejected process creation',
            null,
        ]),
    );
    assert.notEqual(reason, detail);
    assert.notEqual(reason, ConnectorHostCodec.responseCommitment(failed));
});

test('a log request rides on computer_info and needs file_read beside it', (): void => {
    assert.equal(
        ConnectorHostLogs.permitted([ConnectorHostTool.ComputerInfo, ConnectorHostTool.FileRead]),
        true,
    );
    assert.equal(ConnectorHostLogs.permitted([ConnectorHostTool.ComputerInfo]), false);
    assert.equal(ConnectorHostLogs.permitted([ConnectorHostTool.FileRead]), false);
    assert.equal(
        Object.values(ConnectorHostTool).includes('connector_logs' as ConnectorHostTool),
        false,
    );
    const encoded = ConnectorHostLogs.arguments({
        sinceMs: 1764547200000n,
        maximumLines: 50,
        failuresOnly: true,
        jobId: 'conn_' + 'a'.repeat(64) + ':host:0000000000000000007',
    });
    assert.deepEqual(encoded, {
        connectorLogs: {
            sinceMs: '1764547200000',
            maximumLines: 50,
            failuresOnly: true,
            jobId: 'conn_' + 'a'.repeat(64) + ':host:0000000000000000007',
        },
    });
    assert.equal(ConnectorHostLogs.requested(encoded), true);
    assert.equal(ConnectorHostLogs.requested({}), false);
    assert.deepEqual(ConnectorHostLogs.request(JSON.parse(JSON.stringify(encoded))), {
        sinceMs: 1764547200000n,
        maximumLines: 50,
        failuresOnly: true,
        jobId: 'conn_' + 'a'.repeat(64) + ':host:0000000000000000007',
    });
    assert.deepEqual(ConnectorHostLogs.request({ connectorLogs: {} }), {
        sinceMs: null,
        maximumLines: ConnectorHostLogLimits.defaultLines,
        failuresOnly: false,
        jobId: null,
    });
    for (const [raw, message] of [
        [{ connectorLogs: { maximumLines: 0 } }, /maximumLines/u],
        [{ connectorLogs: { maximumLines: ConnectorHostLogLimits.lines + 1 } }, /maximumLines/u],
        [{ connectorLogs: { sinceMs: 5 } }, /sinceMs/u],
        [{ connectorLogs: { path: 'C:\\Windows' } }, /no field "path"/u],
        [{ connectorLogs: {}, extra: true }, /no field "extra"/u],
        [{ connectorLogs: null }, /connectorLogs must be a JSON object/u],
        [{ connectorLogs: { jobId: 'a b' } }, /jobId/u],
    ] as const) {
        assert.throws(() => ConnectorHostLogs.request(raw), message);
    }
    assert.equal(
        ConnectorHostArgumentValidation.check(
            ConnectorHostTool.ComputerInfo,
            encoded,
            ConnectorHostArgumentContracts.paired,
        ).valid,
        false,
    );
});

test('diagnostic redaction removes secret-looking values and keeps identifiers readable', (): void => {
    const cases: readonly (readonly [string, string])[] = [
        ['Authorization: Bearer abcdefghijklmnop', 'Authorization: [redacted]'],
        ['retry with token=s3cr3t-value&page=2', 'retry with token=[redacted]&page=2'],
        ['{"apiKey":"abc","event":"x"}', '{"apiKey":[redacted],"event":"x"}'],
        ['GET https://user:pa55@example.com/mcp', 'GET https://[redacted]example.com/mcp'],
        ['key nvk1ABCDEFGHIJKLMNOPQRSTUV end', 'key [redacted] end'],
        ['ghp_' + 'A'.repeat(36), '[redacted]'],
        [
            'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c',
            'jwt [redacted]',
        ],
        ['.ROBLOSECURITY=_|WARNING:-DO-NOT-SHARE-THIS|_ABC123', '.ROBLOSECURITY=[redacted]'],
    ];
    for (const [input, expected] of cases) {
        assert.equal(ConnectorHostLogs.redact(input).text, expected, input);
        assert.ok(ConnectorHostLogs.redact(input).redactions > 0, input);
    }
    const job: string = 'conn_' + 'ab12'.repeat(16) + ':host:0000000000000000042';
    const environment: string = 'env_connector_' + '0f'.repeat(32);
    assert.equal(ConnectorHostLogs.redact(environment).text, environment);
    assert.equal(ConnectorHostLogs.redact('x'.repeat(10) + 'Q'.repeat(40)).text, '[redacted]');
    assert.deepEqual(
        ConnectorHostLogs.redact(`"jobId":"${job}","reason":"Windows rejected process creation"`),
        {
            text: `"jobId":"${job}","reason":"Windows rejected process creation"`,
            redactions: 0,
        },
    );
    assert.deepEqual(ConnectorHostLogs.redact('value hunter2-secret here', ['hunter2-secret']), {
        text: 'value [redacted] here',
        redactions: 1,
    });
    assert.equal(ConnectorHostLogs.redact('short abc here', ['abc']).text, 'short abc here');
});

test('returned log lines are single bounded lines and results validate their shape', (): void => {
    assert.equal(ConnectorHostLogs.line(' a\r\nb\u0000c\u202e '), 'a b c');
    const long: string = ConnectorHostLogs.line('x'.repeat(5000));
    assert.equal(long.length, ConnectorHostLogLimits.lineLength);
    assert.ok(long.endsWith('…'));
    const result = {
        lines: [
            { source: 'connection', time: '2026-11-30T12:00:00.000Z', text: '{"event":"started"}' },
            { source: 'supervisor', time: '2026-11-30T12:00:00.1234567Z', text: 'start' },
            { source: 'mcp-stderr', time: null, server: 'Roblox_Studio', text: 'listening' },
        ],
        truncated: false,
        redactions: 0,
        sources: [
            { source: 'connection', available: true },
            { source: 'mcp-stderr', available: true },
        ],
    };
    assert.deepEqual(ConnectorHostLogs.result(result), result);
    assert.throws(() =>
        ConnectorHostLogs.result({
            ...result,
            lines: [{ source: 'connection', time: null, server: 'X', text: 'a' }],
        }),
    );
    assert.throws(() =>
        ConnectorHostLogs.result({
            ...result,
            lines: [{ source: 'connection', time: null, text: 'a\nb' }],
        }),
    );
    assert.throws(() => ConnectorHostLogs.result({ ...result, extra: 1 }));
});

const specification: SystemSpecification = {
    observedAtMs: '1764547200000',
    platform: 'windows',
    architecture: 'x64',
    osRelease: '10.0.26100',
    cpuModel: 'Test processor',
    logicalCpuCount: 8,
    totalMemoryBytes: '34359738368',
    availableMemoryBytes: '17179869184',
    gpuState: 'unavailable',
    gpus: [],
} as SystemSpecification;

test('saved MCP servers are summarized by name, transport and state only', (): void => {
    const entries = McpConfigInput.read({
        mcpServers: {
            Roblox_Studio: {
                command: 'C:\\Tools\\rbx-mcp.exe',
                args: ['--port', '1'],
                env: { TOKEN: 'x' },
            },
            remote: {
                url: 'https://example.com/mcp',
                headers: { Authorization: 'Bearer y' },
                disabled: true,
            },
            events: { url: 'https://example.com/sse', type: 'sse' },
            socket: { url: 'wss://example.com/ws' },
        },
    });
    const summaries = McpServerSummaries.of(entries);
    assert.deepEqual(summaries, [
        { name: 'Roblox_Studio', transport: 'stdio', enabled: true },
        { name: 'events', transport: 'sse', enabled: true },
        { name: 'remote', transport: 'http', enabled: false },
        { name: 'socket', transport: 'ws', enabled: true },
    ]);
    assert.doesNotMatch(JSON.stringify(summaries), /rbx-mcp|example\.com|Bearer|TOKEN/u);
    const read: SystemSpecification = SystemSpecificationCodec.read({
        ...specification,
        mcpServers: summaries,
    });
    assert.deepEqual(read.mcpServers, summaries);
    assert.equal('mcpServers' in SystemSpecificationCodec.read(specification), false);
    assert.throws(() =>
        SystemSpecificationCodec.read({
            ...specification,
            mcpServers: [{ name: 'a', transport: 'stdio', enabled: true, command: 'x' }],
        }),
    );
    assert.throws(() =>
        SystemSpecificationCodec.read({
            ...specification,
            mcpServers: [
                { name: 'a', transport: 'stdio', enabled: true },
                { name: 'a', transport: 'http', enabled: true },
            ],
        }),
    );
    assert.throws(() =>
        SystemSpecificationCodec.read({
            ...specification,
            mcpServers: [{ name: 'bad name', transport: 'stdio', enabled: true }],
        }),
    );
});

test('the context fingerprint adds saved MCP servers without changing records that have none', async (): Promise<void> => {
    const entry: ConnectorInventoryView<string> = {
        enrollment: {
            id: 'conn_' + '1'.padStart(64, '0'),
            environmentId: 'env_connector_' + '1'.padStart(64, '0'),
            name: 'Windows Studio 1',
            phase: ConnectorEnrollmentPhase.EnrolledOffline,
        } as ConnectorInventoryView<string>['enrollment'],
        presence: ConnectorPresence.Online,
        trust: ConnectorInventoryTrust.CustomerReported,
        specification,
        receivedAtMs: '1764547200000',
        instructions: '',
        instructionsRevision: '0',
        host: null,
    };
    const plain: string = ConnectorContextFingerprint.payload([entry]);
    assert.doesNotMatch(plain, /mcpServers/u);
    assert.equal(
        plain,
        JSON.stringify([
            {
                metadata: {
                    enrollmentId: entry.enrollment.id,
                    environmentId: entry.enrollment.environmentId,
                    name: 'Windows Studio 1',
                    presence: 'online',
                    specification: {
                        platform: 'windows',
                        architecture: 'x64',
                        osRelease: '10.0.26100',
                        cpuModel: 'Test processor',
                        logicalCpuCount: 8,
                        totalMemoryBytes: '34359738368',
                        gpuState: 'unavailable',
                        gpus: [],
                    },
                    host: null,
                },
                instructions: '',
                instructionsRevision: null,
            },
        ]),
    );
    const saved: ConnectorInventoryView<string> = {
        ...entry,
        specification: {
            ...specification,
            mcpServers: [
                { name: 'b', transport: 'http', enabled: false },
                { name: 'Roblox_Studio', transport: 'stdio', enabled: true },
            ],
        },
    };
    const [record] = ConnectorContextFingerprint.normalize([saved]);
    assert.deepEqual(record?.mcpServers, [
        { name: 'Roblox_Studio', transport: 'stdio', enabled: true },
        { name: 'b', transport: 'http', enabled: false },
    ]);
    assert.notEqual(
        await ConnectorContextFingerprint.version([saved]),
        await ConnectorContextFingerprint.version([entry]),
    );
});
