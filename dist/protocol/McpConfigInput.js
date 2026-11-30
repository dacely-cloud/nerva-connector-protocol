// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { ExecutionMachineBoundary as Machine } from '../execution/ExecutionMachineBoundary.js';
import { Boundary } from './Boundary.js';
import { McpConfigHeaderEnvironment } from './McpConfigHeaderEnvironment.js';
import { McpConfigCodex } from './McpConfigCodex.js';
import { McpStdioEnvironment } from './McpStdioEnvironment.js';
import { McpConfigOAuth, McpOAuthClientAuth, } from './McpConfigOAuth.js';
/** Saved device configuration and pasted configuration use the same finite bounds. */
export const McpConfigLimits = {
    /** Definitions in one catalog, independent of concurrent runtime admissions. */
    Servers: 64,
    Tools: 1024,
    Bytes: 65536,
    TimeoutMs: 3600000,
};
export const McpConfigVersions = [
    '2026-07-28',
    '2025-11-25',
    '2025-06-18',
    '2025-03-26',
    '2024-11-05',
];
export const McpConfigTransport = {
    Http: 'http',
    Sse: 'sse',
    Socket: 'ws',
};
/** Portable MCP selectors use raw names. Exclusions take precedence. */
export class McpToolSelection {
    #allow;
    #exclude;
    constructor(allow, exclude) {
        this.#allow = allow === undefined ? undefined : new Set(allow);
        this.#exclude = new Set(exclude);
    }
    get restricted() {
        return this.#allow !== undefined || this.#exclude.size > 0;
    }
    allows(name) {
        return (this.#allow?.has(name) ?? true) && !this.#exclude.has(name);
    }
}
/** Validate the portable MCP configuration before it is saved or used on a selected device. */
export class McpConfigInput {
    static read(raw, allowEmpty = false) {
        const root = this.#fields(raw, [
            'mcpServers',
            'servers',
            'mcp',
            'context_servers',
            'context_server_timeout',
            'mcp_servers',
            '$schema',
        ]);
        const catalogs = [
            root['mcpServers'],
            root['servers'],
            root['mcp'],
            root['context_servers'],
            root['mcp_servers'],
        ].filter((value) => value !== undefined);
        if (catalogs.length !== 1) {
            throw new Error('Provide one MCP server catalog');
        }
        if (root['$schema'] !== undefined) {
            Machine.text(root['$schema'], 4096);
        }
        let catalog = this.#record(catalogs[0], McpConfigLimits.Servers);
        const zed = root['context_servers'] !== undefined;
        const codex = root['mcp_servers'] !== undefined;
        const zedTimeout = root['context_server_timeout'];
        if (!zed && zedTimeout !== undefined) {
            throw new Error('context_server_timeout requires a context_servers catalog');
        }
        let timeout = zedTimeout === undefined ? {} : this.timeouts(this.#zedTimeout(zedTimeout));
        if (root['mcp'] !== undefined && this.#nested(catalog['servers'])) {
            const mcp = this.#fields(catalog, [
                'servers',
                'timeout',
            ]);
            catalog = this.#record(mcp['servers'], McpConfigLimits.Servers);
            timeout = this.timeouts(mcp['timeout']);
        }
        if (!allowEmpty && Object.keys(catalog).length === 0) {
            throw new Error('Configure at least one MCP server');
        }
        const entries = Object.fromEntries(Object.entries(catalog).map(([id, rawServer]) => [
            this.serverId(id),
            this.server(codex ? McpConfigCodex.server(rawServer) : rawServer, timeout, zed),
        ]));
        Machine.data(JSON.stringify({ mcpServers: entries }), McpConfigLimits.Bytes);
        return entries;
    }
    /** A catalog can contain a server actually named `servers`. Only a dictionary of entries is a wrapper. */
    static #nested(raw) {
        if (raw === null ||
            typeof raw !== 'object' ||
            Array.isArray(raw) ||
            Object.getPrototypeOf(raw) !== Object.prototype) {
            return false;
        }
        return Object.keys(raw).every((key) => {
            const member = Object.getOwnPropertyDescriptor(raw, key)?.value;
            return member !== null && typeof member === 'object' && !Array.isArray(member);
        });
    }
    /** One existing or pasted definition, without consulting local credentials or starting a process. */
    static server(raw, defaults = {}, timeoutInSeconds = false) {
        const fields = this.#fields(raw, [
            'type',
            'transport',
            'command',
            'args',
            'env',
            'envFile',
            'environment',
            'inheritEnvironment',
            'cwd',
            'url',
            'httpUrl',
            'headers',
            'protocolVersion',
            'protocol',
            'enabled',
            'disabled',
            'timeout',
            'oauth',
            'oauthClientId',
            'oauthScopes',
            'oauthPublicClient',
            'oauthGrantType',
            'tools',
            'includeTools',
            'excludeTools',
            'description',
            'trust',
            'protocols',
            'codemode',
            'pool',
        ]);
        const oauth = this.#oauth(fields);
        if (fields['codemode'] !== undefined) {
            Boundary.boolean(fields['codemode']);
        }
        if (fields['pool'] !== undefined && fields['pool'] !== false) {
            throw new Error('MCP configuration requests connection sharing across workspaces');
        }
        if (fields['trust'] !== undefined) {
            Boundary.boolean(fields['trust']);
        }
        if (fields['description'] !== undefined) {
            Machine.data(fields['description'], 4096);
        }
        const settings = this.#settings(fields, defaults, timeoutInSeconds);
        if (fields['httpUrl'] !== undefined) {
            // Gemini gives Streamable HTTP precedence over SSE and stdio.
            const transport = this.#transport(fields['transport']);
            if (transport !== undefined && transport !== McpConfigTransport.Http) {
                throw new Error('httpUrl requires Streamable HTTP');
            }
            return this.#network({
                url: fields['httpUrl'],
                transport: McpConfigTransport.Http,
                type: fields['type'],
                headers: fields['headers'],
                protocols: fields['protocols'],
            }, settings, oauth);
        }
        return fields['url'] === undefined
            ? this.#stdio(fields, settings, oauth)
            : this.#network(fields, settings, oauth);
    }
    static #stdio(fields, settings, oauth) {
        const { type, transport, command, args, env, envFile, environment, inheritEnvironment, cwd, headers, protocols, } = fields;
        if ((type !== undefined && type !== 'local' && type !== 'stdio') ||
            (transport !== undefined && transport !== 'stdio') ||
            headers !== undefined ||
            oauth !== undefined ||
            fields['oauth'] !== undefined ||
            protocols !== undefined) {
            throw new Error('A connector MCP server needs a stdio command or a server URL');
        }
        if (env !== undefined && environment !== undefined) {
            throw new Error('Use one connector MCP environment field');
        }
        if (Array.isArray(command) && args !== undefined) {
            throw new Error('A connector MCP command array already includes its arguments');
        }
        const argv = Array.isArray(command)
            ? this.#array(command, 257)
            : [command, ...(args === undefined ? [] : this.#array(args, 256))];
        const executable = this.#nativeText(argv[0], 4096);
        if (executable.trim() === '') {
            throw new Error('An MCP stdio server requires an executable');
        }
        const variables = env ?? environment;
        const file = envFile === undefined ? undefined : this.#nativeText(envFile, 16384);
        if (file !== undefined && inheritEnvironment !== undefined) {
            throw new Error('A literal MCP environment cannot load an envFile');
        }
        if (file?.trim() === '') {
            throw new Error('An MCP environment file requires a path');
        }
        return {
            command: executable,
            ...(argv.length <= 1
                ? {}
                : {
                    args: argv
                        .slice(1)
                        .map((item) => this.#nativeText(item, 32767, true)),
                }),
            ...(variables === undefined ? {} : { env: this.environment(variables) }),
            ...(inheritEnvironment === undefined
                ? {}
                : { inheritEnvironment: McpStdioEnvironment.read(inheritEnvironment) }),
            ...(file === undefined ? {} : { envFile: file }),
            ...(cwd === undefined ? {} : { cwd: this.#nativeText(cwd, 16384) }),
            ...settings,
        };
    }
    static #network(fields, settings, oauth) {
        for (const field of [
            'command',
            'args',
            'env',
            'envFile',
            'environment',
            'inheritEnvironment',
            'cwd',
        ]) {
            if (fields[field] !== undefined) {
                throw new Error('A connector MCP URL cannot include native executable options');
            }
        }
        const { type, transport, url, headers, protocols } = fields;
        const declared = this.#transport(type === 'remote' ? McpConfigTransport.Http : type);
        const alternate = this.#transport(transport);
        if (declared !== undefined && alternate !== undefined && declared !== alternate) {
            throw new Error('Conflicting connector MCP transports');
        }
        const address = this.url(url);
        const socket = address.protocol === 'ws:' || address.protocol === 'wss:';
        const selected = declared ?? alternate;
        if (selected !== undefined && socket !== (selected === McpConfigTransport.Socket)) {
            throw new Error('Connector MCP URL does not match its transport');
        }
        const requestedProtocols = protocols === undefined
            ? undefined
            : this.#array(protocols, 16).map((item) => {
                const name = Machine.text(item, 128);
                new Headers([[name, '']]);
                return name;
            });
        if (requestedProtocols !== undefined &&
            (!socket || new Set(requestedProtocols).size !== requestedProtocols.length)) {
            throw new Error('Connector MCP WebSocket subprotocols must be distinct');
        }
        const requestHeaders = new Headers();
        if (headers != null) {
            for (const [name, field] of Object.entries(this.#record(headers, 128))) {
                const key = name.toLowerCase();
                if (socket &&
                    (key.startsWith('sec-websocket-') ||
                        [
                            'host',
                            'connection',
                            'upgrade',
                            'content-length',
                            'transfer-encoding',
                        ].includes(key))) {
                    throw new Error('MCP WebSocket handshake headers are transport-controlled');
                }
                requestHeaders.set(key, Machine.text(field, 16384));
            }
            for (const [name, field] of requestHeaders) {
                if (McpConfigHeaderEnvironment.parts(field) !== null &&
                    McpConfigHeaderEnvironment.controlled(name)) {
                    throw new Error('Connector MCP environment values cannot replace transport-controlled headers');
                }
            }
        }
        if (oauth !== undefined &&
            (socket ||
                requestHeaders.has('authorization') ||
                address.search !== '' ||
                (address.protocol !== 'https:' &&
                    !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)))) {
            throw new Error('Paired MCP OAuth requires HTTPS or loopback and manages its own Authorization header');
        }
        return {
            url: address.href,
            ...(selected === undefined ? {} : { transport: selected }),
            ...(headers == null ? {} : { headers: Object.fromEntries(requestHeaders) }),
            ...(oauth === undefined ? {} : { oauth }),
            ...(requestedProtocols === undefined ? {} : { protocols: requestedProtocols }),
            ...settings,
        };
    }
    static #oauth(fields) {
        const { oauth, oauthClientId, oauthScopes, oauthPublicClient, oauthGrantType, } = fields;
        const portable = [
            oauthClientId,
            oauthScopes,
            oauthPublicClient,
            oauthGrantType,
        ].some((value) => value !== undefined);
        if (portable) {
            if (oauth !== undefined ||
                oauthClientId === undefined ||
                (oauthPublicClient !== undefined && typeof oauthPublicClient !== 'boolean')) {
                throw new Error('Configure one OAuth client');
            }
            return McpConfigOAuth.read({
                clientId: oauthClientId,
                ...(oauthPublicClient === false ? { clientAuth: McpOAuthClientAuth.Secret } : {}),
                ...(oauthGrantType === undefined ? {} : { grantType: oauthGrantType }),
                ...(oauthScopes === undefined ? {} : { scope: McpConfigOAuth.scopes(oauthScopes) }),
            });
        }
        if (oauth === undefined || oauth === false)
            return undefined;
        return oauth === true ? true : McpConfigOAuth.read(oauth);
    }
    static url(value) {
        const address = URL.parse(Machine.text(value, 16384));
        if (address === null ||
            !['http:', 'https:', 'ws:', 'wss:'].includes(address.protocol) ||
            address.username ||
            address.password ||
            address.hash) {
            throw new Error('Enter an HTTP or WebSocket MCP URL without embedded credentials or a fragment');
        }
        return address;
    }
    static #transport(raw) {
        if (raw === undefined ||
            raw === McpConfigTransport.Http ||
            raw === McpConfigTransport.Sse ||
            raw === McpConfigTransport.Socket) {
            return raw;
        }
        if (raw === 'streamable-http')
            return McpConfigTransport.Http;
        if (raw === 'websocket')
            return McpConfigTransport.Socket;
        throw new Error('Unsupported connector MCP URL transport');
    }
    static #settings(fields, defaults, timeoutInSeconds) {
        const protocol = fields['protocol'];
        const version = fields['protocolVersion'] === undefined
            ? undefined
            : McpConfigVersions.find((candidate) => candidate === fields['protocolVersion']);
        if (version === undefined && fields['protocolVersion'] !== undefined) {
            throw new Error('Unsupported connector MCP protocolVersion');
        }
        const modern = McpConfigVersions[0];
        if (protocol !== undefined &&
            (version !== undefined ||
                (protocol !== 'auto' && protocol !== 'legacy' && protocol !== modern))) {
            throw new Error('Conflicting or unsupported connector MCP protocol settings');
        }
        const enabled = fields['enabled'] === undefined ? undefined : Boundary.boolean(fields['enabled']);
        const disabled = fields['disabled'] === undefined ? undefined : Boundary.boolean(fields['disabled']);
        if (enabled !== undefined && disabled !== undefined && enabled === disabled) {
            throw new Error('Conflicting connector MCP enabled settings');
        }
        const protocolVersion = protocol === modern ? modern : version;
        const rawTimeout = fields['timeout'];
        const timeout = {
            ...defaults,
            ...this.timeouts(timeoutInSeconds && rawTimeout !== undefined
                ? this.#zedTimeout(rawTimeout)
                : rawTimeout),
        };
        const exact = this.#toolNames(fields['includeTools']);
        if (exact !== undefined && (fields['tools'] !== undefined || exact.includes('*'))) {
            throw new Error('Configure one exact MCP tool allowlist');
        }
        const tools = exact ?? this.toolAllowlist(fields['tools']);
        const excludeTools = this.toolExclusions(fields['excludeTools']);
        return {
            ...(tools === undefined ? {} : { tools }),
            ...(excludeTools === undefined ? {} : { excludeTools }),
            ...(protocolVersion === undefined ? {} : { protocolVersion }),
            ...(protocol === 'legacy' ? { protocol } : {}),
            ...(enabled === undefined ? {} : { enabled }),
            ...(disabled === undefined ? {} : { disabled }),
            ...(Object.keys(timeout).length === 0 ? {} : { timeout }),
        };
    }
    /** Decode Copilot's exact raw tool names. A wildcard selects the whole server catalog. */
    static toolAllowlist(raw) {
        const names = this.#toolNames(raw);
        return names?.includes('*') === true ? undefined : names;
    }
    /** Settings which omit tools by exact name survive serialization and re-import. */
    static toolExclusions(raw) {
        const names = this.#toolNames(raw);
        return names?.length === 0 ? undefined : names;
    }
    static #toolNames(raw) {
        if (raw === undefined) {
            return undefined;
        }
        const names = new Set(this.#array(raw, McpConfigLimits.Tools).map((entry) => {
            const name = Machine.text(entry, 256);
            if (name.length === 0) {
                throw new Error('Invalid MCP tool name');
            }
            return name;
        }));
        return Object.freeze(Array.from(names).sort());
    }
    static #zedTimeout(raw) {
        return Math.min(600, Machine.count(raw, 1, Number.MAX_SAFE_INTEGER)) * 1000;
    }
    static timeouts(raw) {
        if (raw === undefined)
            return {};
        if (typeof raw === 'number') {
            const limit = Machine.count(raw, 1, McpConfigLimits.TimeoutMs);
            return { catalog: limit, execution: limit };
        }
        const { startup, catalog, execution } = this.#fields(raw, ['startup', 'catalog', 'execution']);
        return {
            ...(startup === undefined
                ? {}
                : { startup: Machine.count(startup, 1, McpConfigLimits.TimeoutMs) }),
            ...(catalog === undefined
                ? {}
                : { catalog: Machine.count(catalog, 1, McpConfigLimits.TimeoutMs) }),
            ...(execution === undefined
                ? {}
                : {
                    execution: Machine.count(execution, 1, McpConfigLimits.TimeoutMs),
                }),
        };
    }
    static #nativeText(raw, maximum, empty = false) {
        const value = empty ? Machine.data(raw, maximum) : Machine.text(raw, maximum);
        if (value.includes('\0'))
            throw new Error('Invalid MCP process text');
        return value;
    }
    /** Normalize numeric editor values to the strings that native processes receive. */
    static environment(raw) {
        const fields = this.#record(raw, 128);
        return Object.fromEntries(Object.keys(fields)
            .sort()
            .map((key) => {
            if (key.length === 0 ||
                key.length > 256 ||
                !key.isWellFormed() ||
                key.includes('=') ||
                key.includes('\0')) {
                throw new Error('Invalid MCP environment key');
            }
            const value = fields[key];
            if (value === null)
                return [key, null];
            return [
                key,
                this.#nativeText(typeof value === 'number' && Number.isFinite(value)
                    ? String(value)
                    : value, 32767, true),
            ];
        }));
    }
    static #fields(raw, allowed) {
        const fields = this.#record(raw, allowed.length);
        if (Object.keys(fields).some((key) => !allowed.includes(key))) {
            throw new Error('Unsupported connector MCP configuration field');
        }
        return fields;
    }
    static #record(raw, maximum) {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
            throw new Error('Expected an MCP configuration object');
        const keys = Object.keys(raw);
        if (keys.length > maximum)
            throw new Error('MCP configuration has too many entries');
        return Machine.record(raw, keys);
    }
    static #array(raw, maximum) {
        const array = Machine.array(raw, maximum);
        return Array.from({ length: array.length }, (_, index) => {
            const descriptor = Object.getOwnPropertyDescriptor(array, index);
            if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
                throw new Error('MCP command arguments must be plain data');
            }
            return descriptor.value;
        });
    }
    static serverId(raw) {
        if (typeof raw !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(raw)) {
            throw new Error('MCP server names must use up to 64 letters, numbers, hyphens or underscores');
        }
        return raw;
    }
}
