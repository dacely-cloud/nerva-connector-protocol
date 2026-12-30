// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    ConnectorHostErrorCode,
    ConnectorHostLimits,
    ConnectorHostOutcome,
    ConnectorHostPlatform,
    ConnectorHostTool,
    type ConnectorHostPathBatch,
    type ConnectorHostResponse,
} from '../dist/protocol/ConnectorHost.js';
import {
    ConnectorHostArgumentContracts,
    type ConnectorHostArgumentBounds,
} from '../dist/protocol/ConnectorHostArgumentContract.js';
import { ConnectorHostArgumentSchema } from '../dist/protocol/ConnectorHostArgumentSchema.js';
import { ConnectorHostArgumentShape } from '../dist/protocol/ConnectorHostArgumentShape.js';
import {
    ConnectorHostArgumentValidation,
    type ConnectorHostArgumentCheck,
} from '../dist/protocol/ConnectorHostArgumentValidation.js';
import { ConnectorHostCodec } from '../dist/protocol/ConnectorHostCodec.js';
import { ConnectorHostKeyChord } from '../dist/protocol/ConnectorHostKeyChord.js';
import { McpStdioLaunch, type McpStdioFields } from '../dist/protocol/McpStdioLaunch.js';
import {
    ConnectorHostCapabilities,
    ConnectorHostCapability,
} from '../dist/system/ConnectorHostCapability.js';

test('private stdio launch leaves credentials unresolved until a device supplies them', (): void => {
    const fields: McpStdioFields = {
        command: '${env:FIXTURE_PROGRAM}',
        args: [
            '${workspaceFolder}${/}folder with spaces',
            '{env:FIXTURE_VALUE}',
            '${input:editor-only}',
        ],
        env: {
            TOKEN: '${FIXTURE_VALUE}',
            DEFAULT: '${UNSET:-fallback}',
            EMPTY: '${EMPTY:-fallback}',
        },
        cwd: '${workspaceFolder}${pathSeparator}working',
    };
    const directory: string = 'C:\\A ${FIXTURE_VALUE}';
    assert.equal(McpStdioLaunch.needsDeviceEnvironment(fields), true);
    const encoded: McpStdioFields = McpStdioLaunch.deviceEnvelope(fields, directory);
    const values: ReadonlyMap<string, string> = new Map([
        ['FIXTURE_PROGRAM', 'cmd.exe'],
        ['FIXTURE_VALUE', '${OTHER}'],
        ['EMPTY', ''],
    ]);
    const decoded = McpStdioLaunch.readDeviceEnvelope(encoded);
    assert.deepEqual(decoded, { fields, workspace: directory });
    assert.deepEqual(
        McpStdioLaunch.resolve(
            decoded.fields,
            { directory, platform: ConnectorHostPlatform.Windows },
            (name: string): string | undefined => values.get(name),
        ),
        {
            command: 'cmd.exe',
            args: [directory + '\\folder with spaces', '${OTHER}', '${input:editor-only}'],
            env: { TOKEN: '${OTHER}', DEFAULT: 'fallback', EMPTY: '' },
            unsetEnvironment: [],
            cwd: directory + '\\working',
        },
    );
    assert.throws(
        (): McpStdioFields =>
            McpStdioLaunch.resolve(fields, {
                directory,
                platform: ConnectorHostPlatform.Windows,
            }),
        {
            message: 'A required MCP environment variable is missing on this connector',
        },
    );
});

test('device launches preserve removals independently of insertion order and empty strings', (): void => {
    const fields: McpStdioFields<string | null> = {
        command: 'node',
        args: [],
        env: { Z: '', '1': null, A: null, B: 'text' },
        cwd: null,
    };
    const directory: string = '/fixture';
    assert.equal(McpStdioLaunch.needsDeviceEnvironment(fields), true);
    const envelope: McpStdioFields = McpStdioLaunch.deviceEnvelope(fields, directory);
    assert.equal(Object.hasOwn(envelope.env, 'NERVA_CONNECTOR_MCP_PROGRAM'), false);
    const shuffled: McpStdioFields = {
        ...envelope,
        env: Object.fromEntries(Object.entries(envelope.env).reverse()),
    };
    const launch = McpStdioLaunch.readDeviceEnvelope(shuffled);
    assert.deepEqual(launch, { fields, workspace: directory });
    assert.deepEqual(
        McpStdioLaunch.resolve(launch.fields, {
            directory,
            platform: ConnectorHostPlatform.Linux,
        }),
        {
            command: 'node',
            args: [],
            cwd: directory,
            env: { Z: '', B: 'text' },
            unsetEnvironment: ['1', 'A'],
        },
    );
    assert.throws(() =>
        McpStdioLaunch.readDeviceEnvelope({
            ...envelope,
            env: { ...envelope.env, A: 'unexpected' },
        }),
    );
});

test('carries scoped stdio inheritance in a launch that older Connectors reject', (): void => {
    const workspace: string = '/fixture';
    const fields: McpStdioFields<string | null> = {
        command: 'node',
        args: ['${literal}'],
        env: { VISIBLE: '${literal}', ABSENT: null },
        cwd: null,
        inheritEnvironment: ['FIXTURE_TOKEN'],
    };
    assert.equal(McpStdioLaunch.needsDeviceEnvironment(fields), true);
    const envelope: McpStdioFields = McpStdioLaunch.deviceEnvelope(fields, workspace);
    assert.equal(Object.hasOwn(envelope.env, 'NERVA_CONNECTOR_MCP_PROGRAM'), false);
    assert.equal(Object.hasOwn(envelope.env, 'NERVA_CONNECTOR_MCP_PROGRAM_WITH_UNSET'), false);
    const decoded = McpStdioLaunch.readDeviceEnvelope(envelope);
    assert.deepEqual(decoded, { fields, workspace });
    const selected = McpStdioLaunch.resolve(decoded.fields, {
        directory: workspace,
        platform: ConnectorHostPlatform.Linux,
    });
    assert.deepEqual(selected.args, fields.args);
    assert.deepEqual(selected.env, { VISIBLE: '${literal}' });
    assert.deepEqual(selected.unsetEnvironment, ['ABSENT']);
    assert.equal(selected.inheritEnvironment?.includes('FIXTURE_TOKEN'), true);
    assert.equal(selected.inheritEnvironment?.includes('PATH'), true);
    assert.equal(selected.inheritEnvironment?.includes('UNLISTED'), false);
});

/** One argument object and the exact rejection it must produce, or null when it is accepted. */
interface ArgumentCase {
    readonly tool: ConnectorHostTool;
    readonly arguments: unknown;
    readonly rejection: string | null;
}

/** Calls a computer rejected after a full round trip, plus the forms it accepts. */
const cases: readonly ArgumentCase[] = [
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { command: 'dir', timeoutMs: 30000 },
        rejection: 'process_start requires shell with command',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { executable: 'cmd.exe', command: 'dir', timeoutMs: 30000 },
        rejection:
            'process_start takes executable with optional arguments or shell with command, not both',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { timeoutMs: 30000 },
        rejection: 'process_start needs executable with optional arguments or shell with command',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { shell: 'cmd', command: 'dir' },
        rejection: 'process_start requires timeoutMs',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { shell: 'cmd', command: 'dir', timeoutMs: 0 },
        rejection: 'timeoutMs must be a JSON integer from 1 to 604800000',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { shell: 'cmd', command: 'dir', timeoutMs: '30000' },
        rejection: 'timeoutMs must be a JSON integer from 1 to 604800000, not a string',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { cmd: 'dir', timeoutMs: 30000 },
        rejection: 'process_start does not take cmd',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { 'shell command': 'dir', timeoutMs: 30000 },
        rejection: 'process_start does not take one of the supplied fields',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { shell: 'cmd', command: 'dir', arguments: ['/c'], timeoutMs: 30000 },
        rejection:
            'process_start takes executable with optional arguments or shell with command, not both',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { executable: 'calc.exe', environment: { 'A=B': 'value' }, timeoutMs: 1 },
        rejection: 'each environment name must not contain "="',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { executable: 'calc.exe', environment: { KEY: 5 }, timeoutMs: 1 },
        rejection: 'environment.KEY must be a string, not a JSON number',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { executable: 'calc.exe', arguments: ['bad\0argument'], timeoutMs: 1 },
        rejection: 'arguments[0] must not contain NUL characters',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { shell: 'zsh', command: 'echo', timeoutMs: 1 },
        rejection: 'shell must be one of bash, sh, cmd, powershell, pwsh',
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: {
            executable: 'calc.exe',
            arguments: null,
            shell: null,
            command: null,
            directory: null,
            environment: null,
            timeoutMs: 30000,
        },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.ProcessStart,
        arguments: { shell: 'cmd', command: 'dir', arguments: [], executable: null, timeoutMs: 1 },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.TerminalStart,
        arguments: { shell: 'bash', command: 'ls', timeoutMs: 1000 },
        rejection: 'terminal_start requires cols',
    },
    {
        tool: ConnectorHostTool.FileRemove,
        arguments: { path: 'C:\\temp\\x' },
        rejection: 'file_remove requires recursive',
    },
    {
        tool: ConnectorHostTool.DirectoryCreate,
        arguments: { path: 'out', recursive: 'true' },
        rejection: 'recursive must be true or false, not a string',
    },
    {
        tool: ConnectorHostTool.EnvironmentInspect,
        arguments: { programs: ['node'] },
        rejection: 'environment_inspect requires variables',
    },
    {
        tool: ConnectorHostTool.EnvironmentInspect,
        arguments: { programs: ['node', 'node'], variables: [] },
        rejection: 'programs[1] repeats an earlier item',
    },
    {
        tool: ConnectorHostTool.EnvironmentInspect,
        arguments: { programs: ['bin/node'], variables: [] },
        rejection: 'programs[0] must not contain "/" or "\\"',
    },
    {
        tool: ConnectorHostTool.EnvironmentInspect,
        arguments: { programs: ['..'], variables: [] },
        rejection: 'programs[0] must not be "." or ".."',
    },
    {
        tool: ConnectorHostTool.ProcessRead,
        arguments: { processId: 'p1', stdoutOffset: 0 },
        rejection: 'stdoutOffset must be a decimal integer string such as "0", not a JSON number',
    },
    {
        tool: ConnectorHostTool.ProcessRead,
        arguments: { processId: 'p1', stdoutOffset: '0', stderrOffset: '12', maximumBytes: 32768 },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.ProcessRead,
        arguments: { processId: 'p1', maximumBytes: 32769 },
        rejection: 'maximumBytes must be a JSON integer from 1 to 32768',
    },
    {
        tool: ConnectorHostTool.FileRead,
        arguments: { path: 'a', offset: '9223372036854775808' },
        rejection: 'offset must be at most "9223372036854775807"',
    },
    {
        tool: ConnectorHostTool.FileRead,
        arguments: { path: 'a', snapshot: { identity: 'i', size: '1' } },
        rejection: 'snapshot requires modifiedAtNs',
    },
    {
        tool: ConnectorHostTool.FileDigest,
        arguments: { path: 'a', snapshot: { identity: 'i', size: '1', modifiedAtNs: '-5' } },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.FileStat,
        arguments: { path: 'a', follow: true, toolName: 'file_stat' },
        rejection: 'file_stat does not take toolName',
    },
    {
        tool: ConnectorHostTool.FileStat,
        arguments: [],
        rejection: 'file_stat arguments must be a JSON object, not an array',
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'QR==', encoding: 'base64', mode: 'create' },
        rejection: 'data must be canonical padded base64 when encoding is base64',
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'QUJ=', encoding: 'base64', mode: 'create' },
        rejection: 'data must be canonical padded base64 when encoding is base64',
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'QQ==QQ==', encoding: 'base64', mode: 'create' },
        rejection: 'data must be canonical padded base64 when encoding is base64',
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'QUJD/+8w', encoding: 'base64', mode: 'create' },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'QQ', encoding: 'base64', mode: 'create' },
        rejection: 'data must be canonical padded base64 when encoding is base64',
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'QUI=', encoding: 'base64', mode: 'update', offset: '4' },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'x\0y', encoding: 'utf8', mode: 'append', offset: '0' },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: '', encoding: 'utf8', mode: 'append', offset: '4' },
        rejection: 'an offset other than "0" needs mode update',
    },
    {
        tool: ConnectorHostTool.FileWrite,
        arguments: { path: 'a', data: 'é'.repeat(16385), encoding: 'utf8', mode: 'create' },
        rejection: 'data must be at most 32768 UTF-8 bytes; send larger content in several chunks',
    },
    {
        tool: ConnectorHostTool.ProcessWrite,
        arguments: { processId: 'p', data: 'AAAA'.repeat(10923), encoding: 'base64', end: false },
        rejection: 'data must decode to at most 32768 bytes; send larger content in several chunks',
    },
    {
        tool: ConnectorHostTool.DesktopKey,
        arguments: { key: 'ctrl+l', action: 'press' },
        rejection: `key must be a letter, a digit, F1 to F12 or one of Enter, Tab, Escape, Backspace, Delete, Insert, Home, End, PageUp, PageDown, Up, Down, Left, Right, Space, Control, Alt, Shift, Meta; for action press, distinct Control, Alt, Shift, Meta modifiers may precede it joined by +, such as Control+l`,
    },
    {
        tool: ConnectorHostTool.DesktopKey,
        arguments: { key: 'Control+l', action: 'down' },
        rejection: 'a key chord needs action press; down and up hold or release one key',
    },
    {
        tool: ConnectorHostTool.DesktopKey,
        arguments: { key: 'Control+Shift+F5', action: 'press', target: 'w'.repeat(60) },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopText,
        arguments: { text: '', field: 'Search' },
        rejection: 'desktop_text requires replace with field',
    },
    {
        tool: ConnectorHostTool.DesktopText,
        arguments: { text: 'hello', field: 'Search', replace: true },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopPointer,
        arguments: { x: 1, y: 2, action: 'move', button: null },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopPointer,
        arguments: { x: 1, y: 2, action: 'click', image: { width: 10, height: 10 } },
        rejection: 'image requires sourceX',
    },
    {
        tool: ConnectorHostTool.ApplicationOpen,
        arguments: { name: 'Chrome', url: 'https://example.com', workspaceFile: 'a.html' },
        rejection: 'application_open takes url or workspaceFile, not both',
    },
    {
        tool: ConnectorHostTool.ComputerInfo,
        arguments: {},
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopSnapshot,
        arguments: {},
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopSnapshot,
        arguments: { application: 'Roblox Studio' },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopSnapshot,
        arguments: { active: true },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopSnapshot,
        arguments: { target: 'x11:v1:0a00003c', application: 'Firefox' },
        rejection: 'desktop_snapshot takes target or application or active, not both',
    },
    {
        tool: ConnectorHostTool.DesktopSnapshot,
        arguments: { application: 'a\nb' },
        rejection: 'application must not contain carriage returns or line feeds',
    },
    {
        tool: ConnectorHostTool.DesktopScreenshot,
        arguments: { path: 'app.png', mode: 'create', target: 'w'.repeat(60) },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopInfo,
        arguments: { windows: true },
        rejection: null,
    },
    {
        tool: ConnectorHostTool.DesktopInfo,
        arguments: { windows: false },
        rejection: 'windows must be true',
    },
];

test('host arguments are refused with the field named, and accepted forms pass', (): void => {
    for (const entry of cases) {
        const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
            entry.tool,
            entry.arguments,
            ConnectorHostArgumentContracts.paired,
        );
        assert.equal(result.valid ? null : result.message, entry.rejection, entry.tool);
    }
});

test('list and stat preserve every path in order, including duplicates and empty batches', (): void => {
    const bounds: ConnectorHostArgumentBounds = {
        ...ConnectorHostArgumentContracts.paired,
        directoryEntries: 4,
    };
    for (const tool of [ConnectorHostTool.DirectoryList, ConnectorHostTool.FileStat]) {
        const options: Readonly<Record<string, number | boolean>> =
            tool === ConnectorHostTool.DirectoryList
                ? { offset: 7, maximumEntries: 1 }
                : { follow: false };
        for (const additionalPaths of [undefined, [], ['b', 'a', 'b']]) {
            const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
                tool,
                {
                    path: 'a',
                    ...options,
                    ...(additionalPaths === undefined ? {} : { additionalPaths }),
                },
                bounds,
            );
            assert.ok(result.valid);
            assert.equal(result.arguments.text('path'), 'a');
            assert.deepEqual(result.arguments.list('additionalPaths'), additionalPaths ?? []);
            assert.equal(
                result.arguments.present('additionalPaths'),
                additionalPaths !== undefined,
            );
        }
        assert.deepEqual(
            ConnectorHostArgumentValidation.check(tool, { additionalPaths: ['b'] }, bounds),
            {
                valid: false,
                message: `${tool} requires path`,
            },
        );
        assert.deepEqual(
            ConnectorHostArgumentValidation.check(
                tool,
                { path: 'a', additionalPaths: ['b', 'c', 'd', 'e'] },
                bounds,
            ),
            {
                valid: false,
                message: 'additionalPaths must hold at most 3 items',
            },
        );
        assert.deepEqual(ConnectorHostArgumentSchema.of(tool, bounds), {
            type: 'object',
            properties: {
                path: { type: 'string', minLength: 1 },
                additionalPaths: {
                    type: 'array',
                    items: { type: 'string', minLength: 1 },
                    maxItems: 3,
                },
                ...(tool === ConnectorHostTool.DirectoryList
                    ? {
                          offset: { type: 'integer', minimum: 0, maximum: 1000000 },
                          maximumEntries: {
                              type: 'integer',
                              minimum: 1,
                              maximum: bounds.directoryEntries,
                          },
                      }
                    : { follow: { type: 'boolean' } }),
            },
            required: ['path'],
            additionalProperties: false,
        });
    }
});

test('only list, stat and read accept additional paths with the original text contract', (): void => {
    const bounds: ConnectorHostArgumentBounds = ConnectorHostArgumentContracts.paired;
    for (const tool of Object.values(ConnectorHostTool)) {
        const supportsPaths: boolean =
            tool === ConnectorHostTool.DirectoryList ||
            tool === ConnectorHostTool.FileStat ||
            tool === ConnectorHostTool.FileRead;
        assert.equal(
            Object.hasOwn(
                ConnectorHostArgumentContracts.of(tool, bounds).fields,
                'additionalPaths',
            ),
            supportsPaths,
        );
        if (!supportsPaths) {
            continue;
        }
        for (const invalid of [
            null,
            'a',
            {},
            [1],
            ['b', ''],
            ['b', 'private\0name'],
            ['x'.repeat(ConnectorHostArgumentContracts.textLength + 1)],
        ]) {
            const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
                tool,
                { path: 'a', additionalPaths: invalid },
                bounds,
            );
            assert.ok(!result.valid);
            assert.ok(result.message.startsWith('additionalPaths'));
            assert.ok(!result.message.includes('private'));
        }
    }
});

test('directories share one transport page while scalar page sizes stay unchanged', (): void => {
    for (const directoryEntries of [ConnectorHostLimits.directoryEntries, 1000]) {
        const bounds: ConnectorHostArgumentBounds = {
            ...ConnectorHostArgumentContracts.paired,
            directoryEntries,
        };
        function check(
            fields: Readonly<Record<string, number | readonly string[]>>,
        ): ConnectorHostArgumentCheck {
            return ConnectorHostArgumentValidation.check(
                ConnectorHostTool.DirectoryList,
                { path: 'a', ...fields },
                bounds,
            );
        }
        assert.equal(
            ConnectorHostArgumentContracts.directoryPageSize(bounds, 1),
            Math.min(100, directoryEntries),
        );
        assert.ok(check({ maximumEntries: directoryEntries }).valid);
        assert.ok(check({ additionalPaths: [], maximumEntries: directoryEntries }).valid);
        const additionalPaths: readonly string[] = ['b', 'c'];
        const share: number = Math.floor(directoryEntries / 3);
        assert.equal(ConnectorHostArgumentContracts.directoryPageSize(bounds, 3), share);
        assert.ok(check({ additionalPaths }).valid);
        assert.ok(check({ additionalPaths, maximumEntries: share }).valid);
        assert.deepEqual(check({ additionalPaths, maximumEntries: share + 1 }), {
            valid: false,
            message: `maximumEntries must be at most ${share} per directory for this batch`,
        });
    }
});

test('a pinned read still accepts one path and refuses to reuse its snapshot across files', (): void => {
    const bounds: ConnectorHostArgumentBounds = ConnectorHostArgumentContracts.pairedWide;
    const tool: ConnectorHostTool = ConnectorHostTool.FileRead;
    const snapshot: Readonly<Record<string, string>> = {
        identity: 'fixture',
        size: '9007199254740993',
        modifiedAtNs: '-7',
    };
    for (const additionalPaths of [undefined, []]) {
        const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
            tool,
            {
                path: 'a',
                maximumBytes: bounds.chunkBytes,
                snapshot,
                ...(additionalPaths === undefined ? {} : { additionalPaths }),
            },
            bounds,
        );
        assert.ok(result.valid);
        assert.equal(result.arguments.record('snapshot').decimal('size'), 9007199254740993n);
        assert.deepEqual(result.arguments.list('additionalPaths'), []);
    }
    assert.deepEqual(
        ConnectorHostArgumentValidation.check(
            tool,
            { path: 'a', additionalPaths: ['a'], snapshot },
            bounds,
        ),
        { valid: false, message: 'snapshot cannot be used with nonempty additionalPaths' },
    );
    assert.equal(
        ConnectorHostArgumentShape.of(tool, bounds),
        '{path,additionalPaths?:[text],offset?:"n",maximumBytes?:n,snapshot?:{identity,size:"n",modifiedAtNs:"n"},inspectAndRead?:bool}',
    );
});

test('an inspected read captures its own generation from byte zero within the usual window', (): void => {
    const bounds: ConnectorHostArgumentBounds = ConnectorHostArgumentContracts.paired;
    const check = (args: Readonly<Record<string, unknown>>): ConnectorHostArgumentCheck =>
        ConnectorHostArgumentValidation.check(
            ConnectorHostTool.FileRead,
            {
                path: 'a',
                inspectAndRead: true,
                ...args,
            },
            bounds,
        );
    for (const additionalPaths of [[], ['b']]) {
        const result: ConnectorHostArgumentCheck = check({ offset: '0', additionalPaths });
        assert.ok(result.valid);
        assert.ok(result.arguments.optionalBoolean('inspectAndRead', false));
        assert.equal(check({ additionalPaths, offset: '1' }).valid, false);
        assert.equal(check({ additionalPaths, inspectAndRead: 'true' }).valid, false);
        assert.equal(
            check({ additionalPaths, snapshot: { identity: 'file', size: '1', modifiedAtNs: '2' } })
                .valid,
            false,
        );
        assert.equal(check({ additionalPaths, maximumBytes: bounds.chunkBytes + 1 }).valid, false);
    }
    assert.ok(check({}).valid);
    assert.ok(check({ inspectAndRead: false, offset: '18' }).valid);
    const additionalPaths: readonly string[] = Array.from({ length: 8 }, (): string => 'file');
    assert.equal(check({ additionalPaths, maximumBytes: bounds.chunkBytes }).valid, false);
});

test('file reads share an output window and retain the scalar byte limit and exact offset', (): void => {
    const tool: ConnectorHostTool = ConnectorHostTool.FileRead;
    for (const bounds of [
        ConnectorHostArgumentContracts.paired,
        ConnectorHostArgumentContracts.pairedWide,
    ]) {
        assert.equal(ConnectorHostArgumentContracts.fileReadLimit(bounds, 1), bounds.chunkBytes);
        for (const count of [2, 3, 8, 9, 42, bounds.directoryEntries]) {
            const additionalPaths: readonly string[] = Array.from(
                { length: count - 1 },
                (_item: unknown, index: number): string => String(index % 3),
            );
            const total: number = bounds.outputBytes ?? bounds.chunkBytes;
            const share: number = Math.min(bounds.chunkBytes, Math.floor(total / count));
            assert.equal(ConnectorHostArgumentContracts.fileReadLimit(bounds, count), share);
            for (const maximumBytes of [undefined, share, share + 1]) {
                const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
                    tool,
                    {
                        path: '0',
                        additionalPaths,
                        offset: '9007199254740993',
                        ...(maximumBytes === undefined ? {} : { maximumBytes }),
                    },
                    bounds,
                );
                if (maximumBytes === share + 1) {
                    assert.ok(!result.valid);
                    assert.ok(result.message.startsWith('maximumBytes'));
                    continue;
                }
                assert.ok(result.valid);
                assert.equal(result.arguments.decimal('offset'), 9007199254740993n);
                assert.deepEqual(result.arguments.list('additionalPaths'), additionalPaths);
                assert.equal(
                    result.arguments.optionalInteger('maximumBytes', undefined),
                    maximumBytes,
                );
            }
        }
        const tooMany: readonly string[] = Array<string>(bounds.directoryEntries).fill('a');
        assert.ok(
            !ConnectorHostArgumentValidation.check(
                tool,
                { path: 'a', additionalPaths: tooMany },
                bounds,
            ).valid,
        );
    }
    assert.deepEqual(
        ConnectorHostArgumentValidation.check(
            tool,
            { path: 'a', additionalPaths: ['b', 'c'] },
            { chunkBytes: 2, directoryEntries: 3 },
        ),
        { valid: false, message: 'additionalPaths must leave at least one byte per file' },
    );
});

test('the signed host response preserves indexed successes and public per-path errors', (): void => {
    const batch: ConnectorHostPathBatch<Readonly<Record<string, string>>> = {
        results: [
            { index: 0, value: { size: '9007199254740993' } },
            { index: 1, errorCode: ConnectorHostErrorCode.NotFound },
            { index: 2, value: { size: '9007199254740993' } },
        ],
    };
    const resultJson: string = JSON.stringify(batch);
    const response: ConnectorHostResponse = ConnectorHostCodec.response({
        outcome: ConnectorHostOutcome.Succeeded,
        errorCode: null,
        resultJson,
    });
    assert.equal(response.resultJson, resultJson);
    assert.equal(
        ConnectorHostCodec.responseCommitment(response),
        JSON.stringify([response.outcome, null, resultJson]),
    );
});

test('rejection messages never repeat supplied values', (): void => {
    const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
        ConnectorHostTool.ProcessStart,
        { executable: 'secret-program', command: 'secret-command', timeoutMs: 1 },
        ConnectorHostArgumentContracts.paired,
    );
    assert.equal(result.valid, false);
    assert.doesNotMatch(result.valid ? '' : result.message, /secret/u);
});

test('validated arguments read back as typed values with absent fields defaulted', (): void => {
    const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
        ConnectorHostTool.ProcessRead,
        { processId: 'p1', stdoutOffset: '9007199254740993' },
        ConnectorHostArgumentContracts.paired,
    );
    assert.ok(result.valid);
    assert.equal(result.arguments.text('processId'), 'p1');
    assert.equal(result.arguments.decimal('stdoutOffset'), 9007199254740993n);
    assert.equal(result.arguments.optionalDecimal('stderrOffset', 0n), 0n);
    assert.equal(result.arguments.optionalInteger('maximumBytes', 64), 64);
    assert.throws((): bigint => result.arguments.decimal('stderrOffset'));
});

test('every tool has a contract, a shape and a closed schema', (): void => {
    for (const tool of Object.values(ConnectorHostTool)) {
        const shape: string = ConnectorHostArgumentShape.of(
            tool,
            ConnectorHostArgumentContracts.paired,
        );
        assert.match(shape, /^\{.*\}$/u, tool);
        assert.equal(
            ConnectorHostArgumentSchema.of(tool, ConnectorHostArgumentContracts.paired)[
                'additionalProperties'
            ],
            false,
        );
    }
    assert.equal(
        ConnectorHostArgumentShape.of(
            ConnectorHostTool.ProcessStart,
            ConnectorHostArgumentContracts.paired,
        ),
        '{(executable,arguments?:[text]) or (shell:bash|sh|cmd|powershell|pwsh,command),directory?,environment?:{text},timeoutMs:n,retentionAfterTimeoutMs?:n}',
    );
    assert.match(
        ConnectorHostArgumentShape.catalog(
            Object.values(ConnectorHostTool),
            ConnectorHostArgumentContracts.paired,
        ),
        /terminal_start \{\.\.\.process_start,cols:n,rows:n\}/u,
    );
});

test('the schema keeps the bounds a schema-only client has always seen', (): void => {
    assert.deepEqual(
        ConnectorHostArgumentSchema.of(
            ConnectorHostTool.EnvironmentInspect,
            ConnectorHostArgumentContracts.paired,
        ),
        {
            type: 'object',
            properties: {
                programs: {
                    type: 'array',
                    items: {
                        type: 'string',
                        minLength: 1,
                        maxLength: 255,
                        pattern: '^[^/\\\\\\u0000]*$',
                    },
                    maxItems: 256,
                    uniqueItems: true,
                },
                variables: {
                    type: 'array',
                    items: {
                        type: 'string',
                        minLength: 1,
                        maxLength: 255,
                        pattern: '^[^=\\u0000]*$',
                    },
                    maxItems: 256,
                    uniqueItems: true,
                },
            },
            required: ['programs', 'variables'],
            additionalProperties: false,
        },
    );
});

test('key chords follow the closed grammar', (): void => {
    assert.equal(ConnectorHostKeyChord.accepts('Control+l', 'press'), true);
    assert.equal(ConnectorHostKeyChord.accepts('Control+l', 'down'), false);
    assert.equal(ConnectorHostKeyChord.accepts('Control+Control+l', 'press'), false);
    assert.equal(ConnectorHostKeyChord.accepts('Control+Shift', 'press'), false);
    assert.equal(ConnectorHostKeyChord.accepts('F12', 'down'), true);
    assert.equal(ConnectorHostKeyChord.single('Shift'), true);
    assert.equal(ConnectorHostKeyChord.single('F13'), false);
});

test('process reads and writes may wait a bounded time for output', (): void => {
    const accepted: readonly (readonly [ConnectorHostTool, Readonly<Record<string, unknown>>])[] = [
        [ConnectorHostTool.ProcessRead, { processId: 'p1', waitMs: 0 }],
        [ConnectorHostTool.ProcessRead, { processId: 'p1', stdoutOffset: '7', waitMs: 3000 }],
        [
            ConnectorHostTool.ProcessWrite,
            {
                processId: 'p1',
                data: 'e30K',
                encoding: 'base64',
                end: false,
                awaitOutputMs: 1500,
                stdoutOffset: '0',
                stderrOffset: '0',
                maximumBytes: 32768,
            },
        ],
        [ConnectorHostTool.ProcessWrite, { processId: 'p1', data: '', encoding: 'utf8', end: true }],
    ];
    for (const [tool, value] of accepted) {
        const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
            tool,
            value,
            ConnectorHostArgumentContracts.paired,
        );
        assert.equal(result.valid ? null : result.message, null, `${tool} ${JSON.stringify(value)}`);
    }
    const refused: readonly (readonly [ConnectorHostTool, Readonly<Record<string, unknown>>])[] = [
        [ConnectorHostTool.ProcessRead, { processId: 'p1', waitMs: 3001 }],
        [ConnectorHostTool.ProcessRead, { processId: 'p1', waitMs: -1 }],
        [
            ConnectorHostTool.ProcessWrite,
            { processId: 'p1', data: '', encoding: 'utf8', end: false, awaitOutputMs: 60000 },
        ],
    ];
    for (const [tool, value] of refused) {
        const result: ConnectorHostArgumentCheck = ConnectorHostArgumentValidation.check(
            tool,
            value,
            ConnectorHostArgumentContracts.paired,
        );
        assert.equal(result.valid, false, `${tool} ${JSON.stringify(value)}`);
    }
});

test('wide bounds increase process windows while one file keeps its ordinary chunk size', (): void => {
    const check = (
        tool: ConnectorHostTool,
        value: Readonly<Record<string, unknown>>,
        wide: boolean,
    ): boolean =>
        ConnectorHostArgumentValidation.check(
            tool,
            value,
            wide ? ConnectorHostArgumentContracts.pairedWide : ConnectorHostArgumentContracts.paired,
        ).valid;
    const read = (maximumBytes: number): Readonly<Record<string, unknown>> => ({
        processId: 'p1',
        maximumBytes,
    });
    const write = (maximumBytes: number): Readonly<Record<string, unknown>> => ({
        processId: 'p1',
        data: '',
        encoding: 'utf8',
        end: false,
        awaitOutputMs: 2000,
        stdoutOffset: '0',
        stderrOffset: '0',
        maximumBytes,
    });
    for (const [tool, value] of [
        [ConnectorHostTool.ProcessRead, read],
        [ConnectorHostTool.ProcessWrite, write],
    ] as const) {
        assert.equal(check(tool, value(ConnectorHostLimits.chunkBytes), false), true);
        assert.equal(check(tool, value(ConnectorHostLimits.chunkBytes + 1), false), false);
        assert.equal(check(tool, value(ConnectorHostLimits.outputBytes), true), true);
        assert.equal(check(tool, value(ConnectorHostLimits.outputBytes + 1), true), false);
    }
    assert.equal(
        check(
            ConnectorHostTool.FileRead,
            { path: 'a', offset: '0', maximumBytes: ConnectorHostLimits.chunkBytes + 1 },
            true,
        ),
        false,
    );
    assert.equal(
        2 * Math.ceil(ConnectorHostLimits.outputBytes / 3) * 4 < ConnectorHostLimits.resultBytes,
        true,
    );
    assert.deepEqual(
        ConnectorHostCapabilities.read([
            ConnectorHostCapability.ProcessOutputWait,
            ConnectorHostCapability.ProcessOutputWide,
        ]),
        [ConnectorHostCapability.ProcessOutputWait, ConnectorHostCapability.ProcessOutputWide],
    );
});

test('a capability report keeps known names and drops names this reader does not know', (): void => {
    assert.deepEqual(
        ConnectorHostCapabilities.read([
            'future-capability',
            ConnectorHostCapability.ProcessOutputWait,
        ]),
        [ConnectorHostCapability.ProcessOutputWait],
    );
    assert.deepEqual(ConnectorHostCapabilities.read([]), []);
    assert.throws((): unknown => ConnectorHostCapabilities.read(['Process Output']));
    assert.throws((): unknown =>
        ConnectorHostCapabilities.read([
            ConnectorHostCapability.ProcessOutputWait,
            ConnectorHostCapability.ProcessOutputWait,
        ]),
    );
    assert.throws((): unknown =>
        ConnectorHostCapabilities.read(
            Array.from({ length: 33 }, (_entry: unknown, index: number): string => `c${index}`),
        ),
    );
});
