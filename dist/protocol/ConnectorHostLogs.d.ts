import { ConnectorHostTool } from './ConnectorHost.js';
/** Where one returned diagnostic line was written. */
export declare const ConnectorHostLogSource: {
    /** The connector's connection and operation log, one JSON object per line. */
    readonly Connection: 'connection';
    /** The Windows launcher's start, stop and update log. */
    readonly Supervisor: 'supervisor';
    /** The update supervisor's log. */
    readonly Updater: 'updater';
    /** Standard error of an MCP server this connector started from its saved `/mcp` configuration. */
    readonly McpStderr: 'mcp-stderr';
};
/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostLogSource = (typeof ConnectorHostLogSource)[keyof typeof ConnectorHostLogSource];
/** Bounds of one connector log request and its result. */
export declare class ConnectorHostLogLimits {
    /** Most lines one request returns. */
    static readonly lines: number;
    /** Lines returned when a request names no maximum. */
    static readonly defaultLines: number;
    /** Longest returned line, in UTF-16 code units; a longer one is cut and marked with `…`. */
    static readonly lineLength: number;
    /** Most bytes read from the end of one log file. */
    static readonly fileBytes: number;
    /** Most MCP servers whose standard error one result includes. */
    static readonly servers: number;
}
/** One redacted diagnostic line. */
export interface ConnectorHostLogLine {
    readonly source: ConnectorHostLogSource;
    /** When the line was written, as ISO-8601 UTC, or null when the source records no time. */
    readonly time: string | null;
    /**
     * Whose standard error this is; present only for `mcp-stderr`.
     *
     * @remarks
     * The saved `/mcp` name when the launch matches exactly one saved server, otherwise the program's file name.
     */
    readonly server?: string;
    /** The line, with secret-looking values replaced by `[redacted]`. */
    readonly text: string;
}
/** Whether one source could be read. */
export interface ConnectorHostLogSourceState {
    readonly source: ConnectorHostLogSource;
    readonly available: boolean;
}
/** The result of `connector_logs`. */
export interface ConnectorHostLogsResult {
    /** The newest matching lines, oldest first. */
    readonly lines: readonly ConnectorHostLogLine[];
    /** Whether older matching lines were left out by the line or byte bound. */
    readonly truncated: boolean;
    /** How many values were replaced by `[redacted]` in the returned lines. */
    readonly redactions: number;
    /** Every source this connector keeps, and whether it was readable. */
    readonly sources: readonly ConnectorHostLogSourceState[];
}
/** One redacted line and how many values it lost. */
export interface ConnectorHostRedactedText {
    readonly text: string;
    readonly redactions: number;
}
/** What one connector log request asks for; every filter is optional. */
export interface ConnectorHostLogRequest {
    /** Only lines written at or after this time, in milliseconds since the epoch. */
    readonly sinceMs: bigint | null;
    /** How many of the newest matching lines to return. */
    readonly maximumLines: number;
    /** Only failures, refusals, stalls and disconnects, plus MCP standard error. */
    readonly failuresOnly: boolean;
    /** Only the connection-log lines of this host job. */
    readonly jobId: string | null;
}
/**
 * Asks for and validates the connector's own diagnostic logs, and removes secret-looking values from them.
 *
 * @remarks
 * A `computer_info` request whose only argument is {@link ConnectorHostLogs.field} asks for the logs instead of the
 * system summary. It is not a separate tool: a connector older than this request refuses the unknown argument as a
 * definite `invalid-request`, so the caller learns it needs an update, whereas an unknown tool name would make it
 * refuse the delivered permit itself and leave that original undelivered on every reconnect. Because the logs are
 * files the connector writes, which an approved `file_read` could already read in full, the request also needs
 * `file_read` in the approval ({@link ConnectorHostLogs.permitted}); no new local approval is asked for.
 *
 * Connector logs are written to carry no keys, tokens or file contents, but MCP servers print what they like on
 * standard error and a local error message can quote a URL. Redaction therefore runs on every returned line before
 * it leaves the computer. Long hexadecimal runs, bare or after a short lowercase prefix such as `conn_`, are kept: in
 * these logs they are digests and identifiers, such as the enrollment inside a host job id, which a reader needs to
 * match a failure to its request.
 */
export declare class ConnectorHostLogs {
    #private;
    /** The `computer_info` argument that carries a log request. */
    static readonly field: string;
    /**
     * Whether an approval's tools allow a log request.
     *
     * @param tools - The tools of the signed profile; its separate `enabled` flag is checked by the caller
     * @returns True when both `computer_info` and `file_read` are approved
     */
    static permitted(tools: readonly ConnectorHostTool[]): boolean;
    /**
     * Whether `computer_info` arguments ask for the connector's logs.
     *
     * @param argumentsValue - The parsed `computer_info` arguments
     */
    static requested(argumentsValue: Readonly<Record<string, unknown>>): boolean;
    /**
     * The `computer_info` arguments of one log request, in canonical order.
     *
     * @param request - The filters; null fields are left out
     */
    static arguments(request: ConnectorHostLogRequest): Readonly<Record<string, unknown>>;
    /**
     * Validates the `computer_info` arguments of a log request.
     *
     * @throws {Error} With the offending field named when an argument is unknown, missing or out of bounds
     */
    static request(argumentsValue: unknown): ConnectorHostLogRequest;
    /**
     * Replaces secret-looking values, and every exact occurrence of the given known secrets, with `[redacted]`.
     *
     * @param text - One line
     * @param secrets - Values known to be secret on this computer, such as saved MCP environment values; values shorter than eight characters are ignored
     * @returns The redacted line and how many replacements were made
     */
    static redact(text: string, secrets?: readonly string[]): ConnectorHostRedactedText;
    /**
     * One returned line: control and format characters become spaces and a long line is cut.
     *
     * @param text - Raw text of one line
     * @returns Single-line text of at most {@link ConnectorHostLogLimits.lineLength} code units
     */
    static line(text: string): string;
    /**
     * Validates a `connector_logs` result received from a computer.
     *
     * @throws {Error} When a field is missing, unknown or out of bounds
     */
    static result(raw: unknown): ConnectorHostLogsResult;
}
