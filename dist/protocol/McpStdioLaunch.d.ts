import { ConnectorHostPlatform } from './ConnectorHost.js';
/** Stdio configuration uses an argument vector and never evaluates shell code. */
export interface McpStdioFields<Value extends string | null = string> {
    readonly command: string;
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, Value>>;
    readonly cwd: string | null;
    /** Platform startup variables plus these names, using literal process values. */
    readonly inheritEnvironment?: readonly string[];
}
export interface McpStdioWorkspace {
    readonly directory: string;
    readonly platform: ConnectorHostPlatform;
}
export interface McpStdioDeviceLaunch {
    readonly fields: McpStdioFields<string | null>;
    readonly workspace: string;
}
export interface McpStdioResolvedLaunch extends McpStdioFields {
    readonly unsetEnvironment: readonly string[];
}
export type McpEnvironmentRead = (name: string) => string | undefined;
/** Shared launch substitution and device envelope for private MCP stdio. */
export declare class McpStdioLaunch {
    #private;
    static readonly deviceExecutable: string;
    static readonly envelopeEnvironmentEntries: number;
    /** Test the same grammar used on the device. Ordinary launches can still run on older clients. */
    static needsDeviceEnvironment(fields: McpStdioFields<string | null>): boolean;
    /** Keep argv intact and place only unresolved metadata into the already signed native start request. */
    static deviceEnvelope(fields: McpStdioFields<string | null>, workspace: string): McpStdioFields;
    /** Decode before authorization of the effective directory. Metadata never reaches the child environment. */
    static readDeviceEnvelope(envelope: McpStdioFields): McpStdioDeviceLaunch;
    /** Expand once, so text inserted from a path or credential cannot become another reference. */
    static resolve(fields: McpStdioFields<string | null>, workspace: McpStdioWorkspace, readEnvironment?: McpEnvironmentRead): McpStdioResolvedLaunch;
    /** Resolve the workspace and inherited variables in a local path with the launch grammar. */
    static path(value: string, workspace: McpStdioWorkspace, readEnvironment?: McpEnvironmentRead): string;
}
