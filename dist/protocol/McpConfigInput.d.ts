import { type McpConfigOAuthOptions } from './McpConfigOAuth.js';
/** Saved device configuration and pasted configuration use the same finite bounds. */
export declare const McpConfigLimits: {
    /** Definitions in one catalog, independent of concurrent runtime admissions. */
    readonly Servers: 64;
    readonly Tools: 1024;
    readonly Bytes: 65536;
    readonly TimeoutMs: 3600000;
};
export declare const McpConfigVersions: readonly ['2026-07-28', '2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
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
export declare const McpConfigTransport: {
    readonly Http: 'http';
    readonly Sse: 'sse';
    readonly Socket: 'ws';
};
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
export declare class McpToolSelection {
    #private;
    constructor(allow?: readonly string[], exclude?: readonly string[]);
    get restricted(): boolean;
    allows(name: string): boolean;
}
/** Validate the portable MCP configuration before it is saved or used on a selected device. */
export declare class McpConfigInput {
    #private;
    static read(raw: unknown, allowEmpty?: boolean): McpConfigEntries;
    /** One existing or pasted definition, without consulting local credentials or starting a process. */
    static server(raw: unknown, defaults?: McpConfigTimeouts, timeoutInSeconds?: boolean): McpConfigServer;
    static url(value: unknown): URL;
    /** Decode Copilot's exact raw tool names. A wildcard selects the whole server catalog. */
    static toolAllowlist(raw: unknown): readonly string[] | undefined;
    /** Settings which omit tools by exact name survive serialization and re-import. */
    static toolExclusions(raw: unknown): readonly string[] | undefined;
    static timeouts(raw: unknown): McpConfigTimeouts;
    /** Normalize numeric editor values to the strings that native processes receive. */
    static environment(raw: unknown): McpConfigEnvironment;
    static serverId(raw: unknown): string;
}
export {};
