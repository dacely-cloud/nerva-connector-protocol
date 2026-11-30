import { type McpConfigEntries } from '../protocol/McpConfigInput.js';
/** How a saved MCP server is reached. */
export declare const McpServerTransport: {
    /** A program the connector starts, speaking MCP over its standard input and output. */
    readonly Stdio: 'stdio';
    /** Streamable HTTP, including an address whose transport is negotiated. */
    readonly Http: 'http';
    /** Legacy server-sent events. */
    readonly Sse: 'sse';
    /** WebSocket. */
    readonly WebSocket: 'ws';
};
/** Allowed values derive from the current runtime mapping. */
export type McpServerTransport = (typeof McpServerTransport)[keyof typeof McpServerTransport];
/**
 * One MCP server saved in a connector's `/mcp`.
 *
 * @remarks
 * Only the name the person chose, how it is reached and whether it is turned on. Commands, arguments, addresses,
 * headers, environment values and sign-in state never appear here.
 */
export interface McpServerSummary {
    readonly name: string;
    readonly transport: McpServerTransport;
    readonly enabled: boolean;
}
/** Derives and validates the account-visible summary of a saved MCP catalog. */
export declare class McpServerSummaries {
    #private;
    /**
     * The summary of a validated catalog, ordered by name.
     *
     * @param entries - Servers read by {@link McpConfigInput.read}
     * @returns One summary per server
     */
    static of(entries: McpConfigEntries): readonly McpServerSummary[];
    /**
     * Validates a reported summary list.
     *
     * @throws {Error} When an entry is malformed, a name repeats or the list exceeds the catalog bound
     */
    static read(raw: unknown): readonly McpServerSummary[];
}
