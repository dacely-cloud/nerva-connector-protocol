// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { ExecutionMachineBoundary as Machine } from '../execution/ExecutionMachineBoundary.js';
import { Boundary } from './Boundary.js';
import { McpConfigHeaderEnvironment } from './McpConfigHeaderEnvironment.js';
import { McpConfigCodex } from './McpConfigCodex.js';
import { McpStdioEnvironment } from './McpStdioEnvironment.js';
import {
    McpConfigOAuth,
    type McpConfigOAuthOptions,
    McpOAuthClientAuth,
} from './McpConfigOAuth.js';

/** Saved device configuration and pasted configuration use the same finite bounds. */
export const McpConfigLimits = {
    /** Definitions in one catalog, independent of concurrent runtime admissions. */
    Servers: 64,
    Tools: 1024,
    Bytes: 65536,
    TimeoutMs: 3600000,
} as const;

export const McpConfigVersions = [
    '2026-07-28',
    '2025-11-25',
    '2025-06-18',
    '2025-03-26',
    '2024-11-05',
] as const;
export type McpConfigVersion = (typeof McpConfigVersions)[number];

export interface McpConfigTimeouts {
    readonly startup?: number;
    readonly catalog?: number;
    readonly execution?: number;
}

interface McpConfigSettings {
    readonly protocolVersion?: McpConfigVersion;
    readonly protocol?: 'legacy';
    readonly enabled?: boolean;
    readonly disabled?: boolean;
    readonly timeout?: McpConfigTimeouts;
    /** A present empty list exposes zero tools. An omitted list exposes all advertised tools. */
    readonly tools?: readonly string[];
    readonly excludeTools?: readonly string[];
}

/** Null explicitly removes an inherited or file-provided environment variable. */
export type McpConfigEnvironment = Readonly<Record<string, string | null>>;

export interface McpConfigStdio extends McpConfigSettings {
    readonly command: string;
    readonly args?: readonly string[];
    readonly env?: McpConfigEnvironment;
    readonly inheritEnvironment?: readonly string[];
    readonly envFile?: string;
    readonly cwd?: string;
}

export const McpConfigTransport = {
    Http: 'http',
    Sse: 'sse',
    Socket: 'ws',
} as const;
export type McpConfigTransport = (typeof McpConfigTransport)[keyof typeof McpConfigTransport];

export interface McpConfigNetwork extends McpConfigSettings {
    readonly url: string;
    readonly transport?: McpConfigTransport;
    readonly headers?: Readonly<Record<string, string>>;
    readonly oauth?: true | McpConfigOAuthOptions;
    readonly protocols?: readonly string[];
}

export type McpConfigServer = McpConfigStdio | McpConfigNetwork;
export type McpConfigEntries = Readonly<Record<string, McpConfigServer>>;

/** Portable MCP selectors use raw names. Exclusions take precedence. */
export class McpToolSelection {
    readonly #allow: ReadonlySet<string> | undefined;
    readonly #exclude: ReadonlySet<string>;

    public constructor(allow?: readonly string[], exclude?: readonly string[]) {
        this.#allow = allow === undefined ? undefined : new Set(allow);
        this.#exclude = new Set(exclude);
    }

    public get restricted(): boolean {
        return this.#allow !== undefined || this.#exclude.size > 0;
    }

    public allows(name: string): boolean {
        return (this.#allow?.has(name) ?? true) && !this.#exclude.has(name);
    }
}

/** Validate the portable MCP configuration before it is saved or used on a selected device. */
export class McpConfigInput {
    public static read(raw: unknown, allowEmpty: boolean = false): McpConfigEntries {
        const root: Readonly<Record<string, unknown>> = this.#fields(raw, [
            'mcpServers',
            'servers',
            'mcp',
            'context_servers',
            'context_server_timeout',
            'mcp_servers',
            '$schema',
        ]);
        const catalogs: readonly unknown[] = [
            root['mcpServers'],
            root['servers'],
            root['mcp'],
            root['context_servers'],
            root['mcp_servers'],
        ].filter((value: unknown): boolean => value !== undefined);
        if (catalogs.length !== 1) {
            throw new Error('Provide one MCP server catalog');
        }
        if (root['$schema'] !== undefined) {
            Machine.text(root['$schema'], 4096);
        }
        let catalog: Readonly<Record<string, unknown>> = this.#record(
            catalogs[0],
            McpConfigLimits.Servers,
        );
        const zed: boolean = root['context_servers'] !== undefined;
        const codex: boolean = root['mcp_servers'] !== undefined;
        const zedTimeout: unknown = root['context_server_timeout'];
        if (!zed && zedTimeout !== undefined) {
            throw new Error('context_server_timeout requires a context_servers catalog');
        }
        let timeout: McpConfigTimeouts =
            zedTimeout === undefined ? {} : this.timeouts(this.#zedTimeout(zedTimeout));
        if (root['mcp'] !== undefined && this.#nested(catalog['servers'])) {
            const mcp: Readonly<Record<string, unknown>> = this.#fields(catalog, [
                'servers',
                'timeout',
            ]);
            catalog = this.#record(mcp['servers'], McpConfigLimits.Servers);
            timeout = this.timeouts(mcp['timeout']);
        }
        if (!allowEmpty && Object.keys(catalog).length === 0) {
            throw new Error('Configure at least one MCP server');
        }
        const entries: McpConfigEntries = Object.fromEntries(
            Object.entries(catalog).map(
                ([id, rawServer]: [string, unknown]): readonly [string, McpConfigServer] => [
                    this.serverId(id),
                    this.server(codex ? McpConfigCodex.server(rawServer) : rawServer, timeout, zed),
                ],
            ),
        );
        Machine.data(JSON.stringify({ mcpServers: entries }), McpConfigLimits.Bytes);
        return entries;
    }

    /** A catalog can contain a server actually named `servers`. Only a dictionary of entries is a wrapper. */
    static #nested(raw: unknown): boolean {
        if (
            raw === null ||
            typeof raw !== 'object' ||
            Array.isArray(raw) ||
            Object.getPrototypeOf(raw) !== Object.prototype
        ) {
            return false;
        }
        return Object.keys(raw).every((key: string): boolean => {
            const member: unknown = Object.getOwnPropertyDescriptor(raw, key)?.value;
            return member !== null && typeof member === 'object' && !Array.isArray(member);
        });
    }

    /** One existing or pasted definition, without consulting local credentials or starting a process. */
    public static server(
        raw: unknown,
        defaults: McpConfigTimeouts = {},
        timeoutInSeconds: boolean = false,
    ): McpConfigServer {
        const fields: Readonly<Record<string, unknown>> = this.#fields(raw, [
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
        const oauth: true | McpConfigOAuthOptions | undefined = this.#oauth(fields);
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
        const settings: McpConfigSettings = this.#settings(fields, defaults, timeoutInSeconds);
        if (fields['httpUrl'] !== undefined) {
            // Gemini gives Streamable HTTP precedence over SSE and stdio.
            const transport: McpConfigTransport | undefined = this.#transport(fields['transport']);
            if (transport !== undefined && transport !== McpConfigTransport.Http) {
                throw new Error('httpUrl requires Streamable HTTP');
            }
            return this.#network(
                {
                    url: fields['httpUrl'],
                    transport: McpConfigTransport.Http,
                    type: fields['type'],
                    headers: fields['headers'],
                    protocols: fields['protocols'],
                },
                settings,
                oauth,
            );
        }
        return fields['url'] === undefined
            ? this.#stdio(fields, settings, oauth)
            : this.#network(fields, settings, oauth);
    }

    static #stdio(
        fields: Readonly<Record<string, unknown>>,
        settings: McpConfigSettings,
        oauth: true | McpConfigOAuthOptions | undefined,
    ): McpConfigStdio {
        const {
            type,
            transport,
            command,
            args,
            env,
            envFile,
            environment,
            inheritEnvironment,
            cwd,
            headers,
            protocols,
        }: Readonly<Record<string, unknown>> = fields;
        if (
            (type !== undefined && type !== 'local' && type !== 'stdio') ||
            (transport !== undefined && transport !== 'stdio') ||
            headers !== undefined ||
            oauth !== undefined ||
            fields['oauth'] !== undefined ||
            protocols !== undefined
        ) {
            throw new Error('A connector MCP server needs a stdio command or a server URL');
        }
        if (env !== undefined && environment !== undefined) {
            throw new Error('Use one connector MCP environment field');
        }
        if (Array.isArray(command) && args !== undefined) {
            throw new Error('A connector MCP command array already includes its arguments');
        }
        const argv: readonly unknown[] = Array.isArray(command)
            ? this.#array(command, 257)
            : [command, ...(args === undefined ? [] : this.#array(args, 256))];
        const executable: string = this.#nativeText(argv[0], 4096);
        if (executable.trim() === '') {
            throw new Error('An MCP stdio server requires an executable');
        }
        const variables: unknown = env ?? environment;
        const file: string | undefined =
            envFile === undefined ? undefined : this.#nativeText(envFile, 16384);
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
                          .map((item: unknown): string => this.#nativeText(item, 32767, true)),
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

    static #network(
        fields: Readonly<Record<string, unknown>>,
        settings: McpConfigSettings,
        oauth: true | McpConfigOAuthOptions | undefined,
    ): McpConfigNetwork {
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
        const { type, transport, url, headers, protocols }: Readonly<Record<string, unknown>> =
            fields;
        const declared: McpConfigTransport | undefined = this.#transport(
            type === 'remote' ? McpConfigTransport.Http : type,
        );
        const alternate: McpConfigTransport | undefined = this.#transport(transport);
        if (declared !== undefined && alternate !== undefined && declared !== alternate) {
            throw new Error('Conflicting connector MCP transports');
        }
        const address: URL = this.url(url);
        const socket: boolean = address.protocol === 'ws:' || address.protocol === 'wss:';
        const selected: McpConfigTransport | undefined = declared ?? alternate;
        if (selected !== undefined && socket !== (selected === McpConfigTransport.Socket)) {
            throw new Error('Connector MCP URL does not match its transport');
        }
        const requestedProtocols: readonly string[] | undefined =
            protocols === undefined
                ? undefined
                : this.#array(protocols, 16).map((item: unknown): string => {
                      const name: string = Machine.text(item, 128);
                      new Headers([[name, '']]);
                      return name;
                  });
        if (
            requestedProtocols !== undefined &&
            (!socket || new Set(requestedProtocols).size !== requestedProtocols.length)
        ) {
            throw new Error('Connector MCP WebSocket subprotocols must be distinct');
        }
        const requestHeaders: Headers = new Headers();
        if (headers != null) {
            for (const [name, field] of Object.entries(this.#record(headers, 128))) {
                const key: string = name.toLowerCase();
                if (
                    socket &&
                    (key.startsWith('sec-websocket-') ||
                        [
                            'host',
                            'connection',
                            'upgrade',
                            'content-length',
                            'transfer-encoding',
                        ].includes(key))
                ) {
                    throw new Error('MCP WebSocket handshake headers are transport-controlled');
                }
                requestHeaders.set(key, Machine.text(field, 16384));
            }
            for (const [name, field] of requestHeaders) {
                if (
                    McpConfigHeaderEnvironment.parts(field) !== null &&
                    McpConfigHeaderEnvironment.controlled(name)
                ) {
                    throw new Error(
                        'Connector MCP environment values cannot replace transport-controlled headers',
                    );
                }
            }
        }
        if (
            oauth !== undefined &&
            (socket ||
                requestHeaders.has('authorization') ||
                address.search !== '' ||
                (address.protocol !== 'https:' &&
                    !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)))
        ) {
            throw new Error(
                'Paired MCP OAuth requires HTTPS or loopback and manages its own Authorization header',
            );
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

    static #oauth(
        fields: Readonly<Record<string, unknown>>,
    ): true | McpConfigOAuthOptions | undefined {
        const {
            oauth,
            oauthClientId,
            oauthScopes,
            oauthPublicClient,
            oauthGrantType,
        }: Readonly<Record<string, unknown>> = fields;
        const portable: boolean = [
            oauthClientId,
            oauthScopes,
            oauthPublicClient,
            oauthGrantType,
        ].some((value: unknown): boolean => value !== undefined);
        if (portable) {
            if (
                oauth !== undefined ||
                oauthClientId === undefined ||
                (oauthPublicClient !== undefined && typeof oauthPublicClient !== 'boolean')
            ) {
                throw new Error('Configure one OAuth client');
            }
            return McpConfigOAuth.read({
                clientId: oauthClientId,
                ...(oauthPublicClient === false ? { clientAuth: McpOAuthClientAuth.Secret } : {}),
                ...(oauthGrantType === undefined ? {} : { grantType: oauthGrantType }),
                ...(oauthScopes === undefined ? {} : { scope: McpConfigOAuth.scopes(oauthScopes) }),
            });
        }
        if (oauth === undefined || oauth === false) return undefined;
        return oauth === true ? true : McpConfigOAuth.read(oauth);
    }

    public static url(value: unknown): URL {
        const address: URL | null = URL.parse(Machine.text(value, 16384));
        if (
            address === null ||
            !['http:', 'https:', 'ws:', 'wss:'].includes(address.protocol) ||
            address.username ||
            address.password ||
            address.hash
        ) {
            throw new Error(
                'Enter an HTTP or WebSocket MCP URL without embedded credentials or a fragment',
            );
        }
        return address;
    }

    static #transport(raw: unknown): McpConfigTransport | undefined {
        if (
            raw === undefined ||
            raw === McpConfigTransport.Http ||
            raw === McpConfigTransport.Sse ||
            raw === McpConfigTransport.Socket
        ) {
            return raw;
        }
        if (raw === 'streamable-http') return McpConfigTransport.Http;
        if (raw === 'websocket') return McpConfigTransport.Socket;
        throw new Error('Unsupported connector MCP URL transport');
    }

    static #settings(
        fields: Readonly<Record<string, unknown>>,
        defaults: McpConfigTimeouts,
        timeoutInSeconds: boolean,
    ): McpConfigSettings {
        const protocol: unknown = fields['protocol'];
        const version: McpConfigVersion | undefined =
            fields['protocolVersion'] === undefined
                ? undefined
                : McpConfigVersions.find(
                      (candidate: McpConfigVersion): boolean =>
                          candidate === fields['protocolVersion'],
                  );
        if (version === undefined && fields['protocolVersion'] !== undefined) {
            throw new Error('Unsupported connector MCP protocolVersion');
        }
        const modern: McpConfigVersion = McpConfigVersions[0];
        if (
            protocol !== undefined &&
            (version !== undefined ||
                (protocol !== 'auto' && protocol !== 'legacy' && protocol !== modern))
        ) {
            throw new Error('Conflicting or unsupported connector MCP protocol settings');
        }
        const enabled: boolean | undefined =
            fields['enabled'] === undefined ? undefined : Boundary.boolean(fields['enabled']);
        const disabled: boolean | undefined =
            fields['disabled'] === undefined ? undefined : Boundary.boolean(fields['disabled']);
        if (enabled !== undefined && disabled !== undefined && enabled === disabled) {
            throw new Error('Conflicting connector MCP enabled settings');
        }
        const protocolVersion: McpConfigVersion | undefined =
            protocol === modern ? modern : version;
        const rawTimeout: unknown = fields['timeout'];
        const timeout: McpConfigTimeouts = {
            ...defaults,
            ...this.timeouts(
                timeoutInSeconds && rawTimeout !== undefined
                    ? this.#zedTimeout(rawTimeout)
                    : rawTimeout,
            ),
        };
        const exact: readonly string[] | undefined = this.#toolNames(fields['includeTools']);
        if (exact !== undefined && (fields['tools'] !== undefined || exact.includes('*'))) {
            throw new Error('Configure one exact MCP tool allowlist');
        }
        const tools: readonly string[] | undefined = exact ?? this.toolAllowlist(fields['tools']);
        const excludeTools: readonly string[] | undefined = this.toolExclusions(
            fields['excludeTools'],
        );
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
    public static toolAllowlist(raw: unknown): readonly string[] | undefined {
        const names: readonly string[] | undefined = this.#toolNames(raw);
        return names?.includes('*') === true ? undefined : names;
    }

    /** Settings which omit tools by exact name survive serialization and re-import. */
    public static toolExclusions(raw: unknown): readonly string[] | undefined {
        const names: readonly string[] | undefined = this.#toolNames(raw);
        return names?.length === 0 ? undefined : names;
    }

    static #toolNames(raw: unknown): readonly string[] | undefined {
        if (raw === undefined) {
            return undefined;
        }
        const names: Set<string> = new Set(
            this.#array(raw, McpConfigLimits.Tools).map((entry: unknown): string => {
                const name: string = Machine.text(entry, 256);
                if (name.length === 0) {
                    throw new Error('Invalid MCP tool name');
                }
                return name;
            }),
        );
        return Object.freeze(Array.from(names).sort());
    }

    static #zedTimeout(raw: unknown): number {
        return Math.min(600, Machine.count(raw, 1, Number.MAX_SAFE_INTEGER)) * 1000;
    }

    public static timeouts(raw: unknown): McpConfigTimeouts {
        if (raw === undefined) return {};
        if (typeof raw === 'number') {
            const limit: number = Machine.count(raw, 1, McpConfigLimits.TimeoutMs);
            return { catalog: limit, execution: limit };
        }
        const { startup, catalog, execution }: Readonly<Record<string, unknown>> = this.#fields(
            raw,
            ['startup', 'catalog', 'execution'],
        );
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

    static #nativeText(raw: unknown, maximum: number, empty: boolean = false): string {
        const value: string = empty ? Machine.data(raw, maximum) : Machine.text(raw, maximum);
        if (value.includes('\0')) throw new Error('Invalid MCP process text');
        return value;
    }

    /** Normalize numeric editor values to the strings that native processes receive. */
    public static environment(raw: unknown): McpConfigEnvironment {
        const fields: Readonly<Record<string, unknown>> = this.#record(raw, 128);
        return Object.fromEntries(
            Object.keys(fields)
                .sort()
                .map((key: string): readonly [string, string | null] => {
                    if (
                        key.length === 0 ||
                        key.length > 256 ||
                        !key.isWellFormed() ||
                        key.includes('=') ||
                        key.includes('\0')
                    ) {
                        throw new Error('Invalid MCP environment key');
                    }
                    const value: unknown = fields[key];
                    if (value === null) return [key, null];
                    return [
                        key,
                        this.#nativeText(
                            typeof value === 'number' && Number.isFinite(value)
                                ? String(value)
                                : value,
                            32767,
                            true,
                        ),
                    ];
                }),
        );
    }

    static #fields(raw: unknown, allowed: readonly string[]): Readonly<Record<string, unknown>> {
        const fields: Readonly<Record<string, unknown>> = this.#record(raw, allowed.length);
        if (Object.keys(fields).some((key: string): boolean => !allowed.includes(key))) {
            throw new Error('Unsupported connector MCP configuration field');
        }
        return fields;
    }

    static #record(raw: unknown, maximum: number): Readonly<Record<string, unknown>> {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw))
            throw new Error('Expected an MCP configuration object');
        const keys: readonly string[] = Object.keys(raw);
        if (keys.length > maximum) throw new Error('MCP configuration has too many entries');
        return Machine.record(raw, keys);
    }

    static #array(raw: unknown, maximum: number): readonly unknown[] {
        const array: readonly unknown[] = Machine.array(raw, maximum);
        return Array.from({ length: array.length }, (_: unknown, index: number): unknown => {
            const descriptor: PropertyDescriptor | undefined = Object.getOwnPropertyDescriptor(
                array,
                index,
            );
            if (descriptor === undefined || !Object.hasOwn(descriptor, 'value')) {
                throw new Error('MCP command arguments must be plain data');
            }
            return descriptor.value;
        });
    }

    public static serverId(raw: unknown): string {
        if (typeof raw !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(raw)) {
            throw new Error(
                'MCP server names must use up to 64 letters, numbers, hyphens or underscores',
            );
        }
        return raw;
    }
}
