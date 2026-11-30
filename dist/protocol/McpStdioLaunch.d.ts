import { ConnectorHostPlatform } from './ConnectorHost.js';
/** Stdio configuration uses an argument vector and never evaluates shell code. */
export interface McpStdioFields {
    readonly command: string;
    readonly args: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    readonly cwd: string | null;
}
export interface McpStdioWorkspace {
    readonly directory: string;
    readonly platform: ConnectorHostPlatform;
}
export interface McpStdioDeviceLaunch {
    readonly fields: McpStdioFields;
    readonly workspace: string;
}
export type McpEnvironmentRead = (name: string) => string | undefined;
/** Shared launch substitution and device envelope for private MCP stdio. */
export declare class McpStdioLaunch {
    #private;
    static readonly deviceExecutable: string;
    static readonly envelopeEnvironmentEntries: number;
    /** Test the same grammar used on the device. Ordinary launches can still run on older clients. */
    static needsDeviceEnvironment(fields: McpStdioFields): boolean;
    /** Keep argv intact and place only unresolved metadata into the already signed native start request. */
    static deviceEnvelope(fields: McpStdioFields, workspace: string): McpStdioFields;
    /** Decode before authorization of the effective directory. Metadata never reaches the child environment. */
    static readDeviceEnvelope(envelope: McpStdioFields): McpStdioDeviceLaunch;
    /** Expand once, so text inserted from a path or credential cannot become another reference. */
    static resolve(fields: McpStdioFields, workspace: McpStdioWorkspace, readEnvironment?: McpEnvironmentRead): McpStdioFields;
    /** Resolve the workspace and inherited variables in a local path with the launch grammar. */
    static path(value: string, workspace: McpStdioWorkspace, readEnvironment?: McpEnvironmentRead): string;
}
