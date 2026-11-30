import { ConnectorHostPlatform } from './ConnectorHost.js';
/** Device-local environment inheritance for a stdio configuration imported from Codex. */
export declare class McpStdioEnvironment {
    #private;
    static read(raw: unknown): readonly string[];
    static excluded(name: string): boolean;
    static names(platform: ConnectorHostPlatform, additional: readonly string[]): readonly string[];
}
