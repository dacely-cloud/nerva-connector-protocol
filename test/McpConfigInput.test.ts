// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { McpConfigInput, type McpConfigEntries } from '../dist/protocol/McpConfigInput.js';

// The output is safe to re-import from the same mcpServers envelope an older Connector reads.
test('normalizes a portable catalog and keeps argv, credentials and effective per-server policy', (): void => {
    const result: McpConfigEntries = McpConfigInput.read({
        $schema: 'https://opencode.ai/config.json',
        mcp: {
            timeout: { startup: 15000, execution: 120000 },
            servers: {
                local: {
                    type: 'local',
                    command: ['node', 'with spaces.mjs', ''],
                    environment: { TOKEN: '{env:SECRET}' },
                    cwd: '.',
                    disabled: true,
                    timeout: { startup: 20000 },
                },
                remote: {
                    type: 'remote',
                    headers: { Authorization: 'Bearer ${env:SESSION}' },
                    url: 'https://example.invalid/mcp',
                    protocol: 'legacy',
                },
            },
        },
    });
    assert.deepEqual(result, {
        local: {
            command: 'node',
            args: ['with spaces.mjs', ''],
            cwd: '.',
            env: { TOKEN: '{env:SECRET}' },
            disabled: true,
            timeout: { startup: 20000, execution: 120000 },
        },
        remote: {
            url: 'https://example.invalid/mcp',
            transport: 'http',
            headers: { authorization: 'Bearer ${env:SESSION}' },
            protocol: 'legacy',
            timeout: { startup: 15000, execution: 120000 },
        },
    });
    assert.deepEqual(McpConfigInput.read({ mcpServers: result }), result);
});

test('keeps a server named servers distinct from the nested catalog wrapper', (): void => {
    assert.deepEqual(McpConfigInput.read({ mcp: { servers: { command: 'node' } } }), {
        servers: { command: 'node' },
    });
});

test('refuses ambiguous configuration, injected ownership and client-specific credential inputs', (): void => {
    for (const raw of [
        { servers: { copy: { command: ['node'], args: ['app.js'] } } },
        { servers: { copy: { command: 'node', environmentId: 'device' } } },
        { servers: { copy: { command: 'node', env: { 'bad=env': '1' } } } },
        {
            servers: {
                copy: {
                    url: 'https://example.invalid/mcp',
                    headers: { Authorization: '${input:token}' },
                },
            },
        },
        {
            servers: {
                copy: { url: 'https://example.invalid/mcp', headers: { 'MCP-Method': '${TOKEN}' } },
            },
        },
        { servers: { copy: { url: 'wss://example.invalid/mcp', transport: 'http' } } },
        { servers: {}, mcpServers: {} },
    ]) {
        assert.throws((): McpConfigEntries => McpConfigInput.read(raw));
    }
});

test('rejects getter-backed commands without invoking the getter', (): void => {
    let called: boolean = false;
    const command: string[] = ['node'];
    Object.defineProperty(command, 0, {
        get: (): string => {
            called = true;
            return 'node';
        },
        enumerable: true,
    });
    assert.throws((): McpConfigEntries =>
        McpConfigInput.read({ mcpServers: { fixture: { command } } }),
    );
    assert.equal(called, false);
});
