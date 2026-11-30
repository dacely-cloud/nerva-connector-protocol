// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    McpConfigInput,
    McpConfigLimits,
    type McpConfigEntries,
    type McpConfigServer,
    type McpConfigStdio,
} from '../dist/protocol/McpConfigInput.js';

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
                copy: {
                    url: 'https://example.invalid/mcp',
                    headers: { 'MCP-Method': '${TOKEN}' },
                },
            },
        },
        {
            servers: {
                copy: { url: 'wss://example.invalid/mcp', transport: 'http' },
            },
        },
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

test('retains public OAuth settings from editor and CLI catalogs', (): void => {
    const url: string = 'https://example.invalid/mcp';
    const result: McpConfigEntries = McpConfigInput.read({
        mcpServers: {
            vscode: {
                type: 'http',
                url,
                oauth: {
                    clientId: 'editor-client',
                    redirectUri: 'http://127.0.0.1:33418',
                },
            },
            copilot: {
                type: 'sse',
                url,
                tools: ['*'],
                oauthClientId: 'cli-client',
                oauthPublicClient: true,
                oauthGrantType: 'authorization_code',
                oauthScopes: ['tools.read', 'tools.write'],
            },
        },
    });
    assert.deepEqual(result, {
        vscode: {
            url,
            transport: 'http',
            oauth: {
                clientId: 'editor-client',
                redirectUri: 'http://127.0.0.1:33418',
            },
        },
        copilot: {
            url,
            transport: 'sse',
            oauth: { clientId: 'cli-client', scope: 'tools.read tools.write' },
        },
    });
    assert.deepEqual(McpConfigInput.read({ mcpServers: result }), result);
});

test('imports confidential sign-in modes without accepting a client secret in the catalog', (): void => {
    const url: string = 'https://example.invalid/mcp';
    assert.deepEqual(
        McpConfigInput.read({
            mcpServers: {
                interactive: {
                    url,
                    oauth: { clientId: 'registered', clientAuth: 'client_secret_post' },
                },
                automation: {
                    url,
                    tools: ['*'],
                    oauthClientId: 'registered',
                    oauthPublicClient: false,
                    oauthGrantType: 'client_credentials',
                },
            },
        }),
        {
            interactive: {
                url,
                oauth: { clientId: 'registered', clientAuth: 'client_secret_post' },
            },
            automation: {
                url,
                oauth: {
                    clientId: 'registered',
                    clientAuth: 'client_secret',
                    grantType: 'client_credentials',
                },
            },
        },
    );
});

test('rejects credentials, conflicting settings and invalid public OAuth redirect options', (): void => {
    const url: string = 'https://example.invalid/mcp';
    for (const options of [
        { oauth: { clientSecret: 'private' } },
        { oauthClientId: 'client', oauthGrantType: 'client_credentials' },
        { oauth: { clientAuth: 'client_secret_post' } },
        { oauth: { clientId: 'client', clientAuth: 'private_key_jwt' } },
        {
            oauth: {
                clientId: 'client',
                clientAuth: 'client_secret',
                grantType: 'client_credentials',
                callbackPort: 4000,
            },
        },
        { oauth: true, oauthClientId: 'client' },
        { oauthClientId: 'client', oauthScopes: ['more than one'] },
        { oauth: { redirectUri: 'https://example.invalid/callback' } },
        { oauth: { redirectUri: 'http://127.0.0.1:33418', callbackPort: 33418 } },
        {
            oauth: { clientId: 'client' },
            headers: { Authorization: 'Bearer private' },
        },
        { tools: [false] },
    ]) {
        assert.throws((): McpConfigEntries =>
            McpConfigInput.read({ servers: { item: { url, ...options } } }),
        );
    }
});

test('imports exact tool restrictions from Copilot for every transport', (): void => {
    assert.deepEqual(
        McpConfigInput.read({
            mcpServers: {
                local: { command: 'node', tools: ['read.item', 'Read.item', 'read.item'] },
                http: { url: 'https://example.invalid/mcp', tools: [] },
                sse: { type: 'sse', url: 'https://example.invalid/events', tools: ['*'] },
                ws: { type: 'ws', url: 'wss://example.invalid/mcp', tools: ['read.item'] },
            },
        }),
        {
            local: { command: 'node', tools: ['Read.item', 'read.item'] },
            http: { url: 'https://example.invalid/mcp', tools: [] },
            sse: { url: 'https://example.invalid/events', transport: 'sse' },
            ws: {
                url: 'wss://example.invalid/mcp',
                transport: 'ws',
                tools: ['read.item'],
            },
        },
    );
    assert.throws((): readonly string[] | undefined => McpConfigInput.toolAllowlist(['*', '']));
});

test('imports a full bounded catalog without starting its servers', (): void => {
    const entries: McpConfigEntries = Object.fromEntries(
        Array.from(
            { length: McpConfigLimits.Servers },
            (_, index: number): [string, McpConfigStdio] => [
                'server-' + index.toString(),
                { command: 'node' },
            ],
        ),
    );
    assert.deepEqual(
        McpConfigInput.read({ mcp: { servers: entries, timeout: { startup: 2000 } } }),
        Object.fromEntries(
            Object.keys(entries).map((id: string): [string, McpConfigStdio] => [
                id,
                { command: 'node', timeout: { startup: 2000 } },
            ]),
        ),
    );
    assert.throws((): McpConfigEntries =>
        McpConfigInput.read({ mcpServers: { ...entries, overflow: { command: 'node' } } }),
    );
});

test('preserves envFile only on local MCP entries', (): void => {
    const envFile: string = '${workspaceFolder}/.env';
    assert.deepEqual(
        McpConfigInput.read({
            servers: { app: { type: 'stdio', command: 'node', envFile } },
        }),
        {
            app: { command: 'node', envFile },
        },
    );
    assert.throws((): McpConfigEntries =>
        McpConfigInput.read({
            servers: { app: { url: 'https://example.invalid/mcp', envFile } },
        }),
    );
});

test('normalizes numeric stdio environment values and retains explicit removals', (): void => {
    assert.deepEqual(
        McpConfigInput.read({
            servers: {
                app: { command: 'node', env: { CLEAR: null, EMPTY: '', PORT: 0, DELTA: -1.25 } },
            },
        }),
        { app: { command: 'node', env: { CLEAR: null, DELTA: '-1.25', EMPTY: '', PORT: '0' } } },
    );
    assert.throws(() => McpConfigInput.environment({ INVALID: true }));
    assert.throws(() => McpConfigInput.environment({ INVALID: Number.POSITIVE_INFINITY }));
});

test('imports Zed custom servers with default and per-server timeout seconds', (): void => {
    assert.deepEqual(
        McpConfigInput.read({
            context_server_timeout: 30,
            context_servers: {
                local: { command: 'node', args: ['server.js'], enabled: false },
                remote: { url: 'https://example.invalid/mcp', timeout: 2 },
            },
        }),
        {
            local: {
                command: 'node',
                args: ['server.js'],
                enabled: false,
                timeout: { catalog: 30000, execution: 30000 },
            },
            remote: {
                url: 'https://example.invalid/mcp',
                timeout: { catalog: 2000, execution: 2000 },
            },
        },
    );
    assert.throws(() =>
        McpConfigInput.read({
            context_server_timeout: 30,
            servers: { local: { command: 'node' } },
        }),
    );
});

test('imports Gemini Streamable HTTP without activating unused transport or approval settings', (): void => {
    const entry: McpConfigServer = McpConfigInput.server({
        httpUrl: 'https://example.invalid/mcp',
        url: 'https://example.invalid/sse',
        command: 'unused-command',
        headers: { 'X-Fixture': 'present' },
        timeout: 3000,
        trust: true,
        description: 'Fixture description',
        includeTools: ['inspect', 'remove'],
        excludeTools: ['remove', 'remove'],
    });
    assert.deepEqual(entry, {
        url: 'https://example.invalid/mcp',
        transport: 'http',
        headers: { 'x-fixture': 'present' },
        timeout: { catalog: 3000, execution: 3000 },
        tools: ['inspect', 'remove'],
        excludeTools: ['remove'],
    });
    assert.deepEqual(McpConfigInput.server(entry), entry);
    assert.throws(() =>
        McpConfigInput.server({ httpUrl: 'https://example.invalid/mcp', transport: 'sse' }),
    );
    assert.throws(() => McpConfigInput.server({ command: 'node', includeTools: ['*'] }));
});

test('normalizes portable Codex stdio and HTTP tables without resolving device secrets', (): void => {
    const entries: McpConfigEntries = McpConfigInput.read({
        mcp_servers: {
            local: {
                command: 'node',
                args: ['server file.js'],
                env_vars: ['DEVICE_KEY', { name: 'TOOL_SETTING', source: 'local' }],
                startup_timeout_sec: 1.25,
                tool_timeout_sec: 30,
            },
            network: {
                url: 'https://example.invalid/mcp',
                bearer_token_env_var: 'DEVICE_TOKEN',
                http_headers: { 'X-Fixture': 'static' },
                env_http_headers: { 'x-fixture': 'DEVICE_OVERRIDE' },
                enabled_tools: ['Read', 'Write'],
                disabled_tools: ['Write'],
                startup_timeout_ms: 500,
            },
        },
    });
    assert.deepEqual(entries, {
        local: {
            command: 'node',
            args: ['server file.js'],
            inheritEnvironment: ['DEVICE_KEY', 'TOOL_SETTING'],
            timeout: { startup: 1250, catalog: 1250, execution: 30000 },
        },
        network: {
            url: 'https://example.invalid/mcp',
            transport: 'http',
            headers: {
                authorization: 'Bearer {env:DEVICE_TOKEN}',
                'x-fixture': '{env:DEVICE_OVERRIDE:-static}',
            },
            timeout: { startup: 500, catalog: 500 },
            tools: ['Read', 'Write'],
            excludeTools: ['Write'],
        },
    });
    assert.deepEqual(McpConfigInput.read({ mcpServers: entries }), entries);
    assert.throws(() =>
        McpConfigInput.read({
            mcp_servers: {
                local: { command: 'node', env_vars: [{ name: 'TOKEN', source: 'remote' }] },
            },
        }),
    );
    assert.throws(() =>
        McpConfigInput.read({
            mcp_servers: {
                remote: { url: 'https://example.invalid/mcp', http_headers_helper: 'unused' },
            },
        }),
    );
});
