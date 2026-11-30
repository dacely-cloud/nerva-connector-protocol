// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { Boundary } from './Boundary.js';
import { ConnectorHostTool } from './ConnectorHost.js';

/** Where one returned diagnostic line was written. */
export const ConnectorHostLogSource = {
    /** The connector's connection and operation log, one JSON object per line. */
    Connection: 'connection',
    /** The Windows launcher's start, stop and update log. */
    Supervisor: 'supervisor',
    /** The update supervisor's log. */
    Updater: 'updater',
    /** Standard error of an MCP server this connector started from its saved `/mcp` configuration. */
    McpStderr: 'mcp-stderr',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostLogSource =
    (typeof ConnectorHostLogSource)[keyof typeof ConnectorHostLogSource];

/** Bounds of one connector log request and its result. */
export class ConnectorHostLogLimits {
    /** Most lines one request returns. */
    public static readonly lines: number = 1000;
    /** Lines returned when a request names no maximum. */
    public static readonly defaultLines: number = 200;
    /** Longest returned line, in UTF-16 code units; a longer one is cut and marked with `…`. */
    public static readonly lineLength: number = 2000;
    /** Most bytes read from the end of one log file. */
    public static readonly fileBytes: number = 262144;
    /** Most MCP servers whose standard error one result includes. */
    public static readonly servers: number = 64;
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
export class ConnectorHostLogs {
    /** The `computer_info` argument that carries a log request. */
    public static readonly field: string = 'connectorLogs';
    static readonly #marker: string = '[redacted]';
    static readonly #sensitiveName: string =
        '[A-Za-z0-9_.-]*(?:token|secret|passw(?:or)?d|pwd|api[_-]?key|apikey|access[_-]?key|auth(?:orization)?|cookie|session|credential|private[_-]?key|signature|lease|permit|bearer|security)[A-Za-z0-9_.-]*';
    static readonly #patterns: readonly RegExp[] = [
        new RegExp(`("${ConnectorHostLogs.#sensitiveName}"\\s*:\\s*)"(?:[^"\\\\]|\\\\.)*"`, 'giu'),
        new RegExp(
            `(\\b${ConnectorHostLogs.#sensitiveName}\\s*[=:]\\s*)(?!\\[redacted\\])("[^"]*"|'[^']*'|(?:(?:Bearer|Basic|Token)\\s+)?[^\\s,;&"'}]+)`,
            'giu',
        ),
        /(\b(?:Bearer|Basic|Token)\s+)[A-Za-z0-9._~+/=-]{8,}/giu,
        /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+(?::[^\s/@]*)?@/giu,
        /()\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/gu,
        /()\b(?:nvk1[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|glpat-[A-Za-z0-9_-]{16,}|xox[abprs]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{30,}|ya29\.[A-Za-z0-9_-]{16,}|npm_[A-Za-z0-9]{30,})/gu,
        /()(?<![A-Za-z0-9+/_-])(?![a-z]{1,16}(?:_[a-z]{1,16}){0,3}_[0-9a-f]{32,}(?![A-Za-z0-9+/_=-]))(?=[A-Za-z0-9+/_-]*[G-Zg-z+/_])[A-Za-z0-9+/_-]{48,}={0,2}(?![A-Za-z0-9+/_=-])/gu,
    ];

    /**
     * Whether an approval's tools allow a log request.
     *
     * @param tools - The tools of the signed profile; its separate `enabled` flag is checked by the caller
     * @returns True when both `computer_info` and `file_read` are approved
     */
    public static permitted(tools: readonly ConnectorHostTool[]): boolean {
        return (
            tools.includes(ConnectorHostTool.ComputerInfo) &&
            tools.includes(ConnectorHostTool.FileRead)
        );
    }

    /**
     * Whether `computer_info` arguments ask for the connector's logs.
     *
     * @param argumentsValue - The parsed `computer_info` arguments
     */
    public static requested(argumentsValue: Readonly<Record<string, unknown>>): boolean {
        return Object.hasOwn(argumentsValue, this.field);
    }

    /**
     * The `computer_info` arguments of one log request, in canonical order.
     *
     * @param request - The filters; null fields are left out
     */
    public static arguments(request: ConnectorHostLogRequest): Readonly<Record<string, unknown>> {
        return {
            [this.field]: {
                ...(request.sinceMs === null ? {} : { sinceMs: request.sinceMs.toString() }),
                maximumLines: request.maximumLines,
                failuresOnly: request.failuresOnly,
                ...(request.jobId === null ? {} : { jobId: request.jobId }),
            },
        };
    }

    /**
     * Validates the `computer_info` arguments of a log request.
     *
     * @throws {Error} With the offending field named when an argument is unknown, missing or out of bounds
     */
    public static request(argumentsValue: unknown): ConnectorHostLogRequest {
        const outer: Readonly<Record<string, unknown>> = this.#fields(
            argumentsValue,
            [this.field],
            'arguments',
        );
        const value: Readonly<Record<string, unknown>> = this.#fields(
            outer[this.field],
            ['sinceMs', 'maximumLines', 'failuresOnly', 'jobId'],
            this.field,
        );
        const since: unknown = value['sinceMs'];
        const maximum: unknown = value['maximumLines'];
        const failures: unknown = value['failuresOnly'];
        const job: unknown = value['jobId'];
        if (
            since !== undefined &&
            (typeof since !== 'string' || !/^(0|[1-9][0-9]{0,15})$/u.test(since))
        ) {
            throw new Error(
                `${this.field}.sinceMs must be milliseconds since the epoch as a decimal string`,
            );
        }
        if (
            maximum !== undefined &&
            (typeof maximum !== 'number' ||
                !Number.isSafeInteger(maximum) ||
                maximum < 1 ||
                maximum > ConnectorHostLogLimits.lines)
        ) {
            throw new Error(
                `${this.field}.maximumLines must be an integer from 1 to ${ConnectorHostLogLimits.lines}`,
            );
        }
        if (failures !== undefined && typeof failures !== 'boolean') {
            throw new Error(`${this.field}.failuresOnly must be true or false`);
        }
        if (
            job !== undefined &&
            (typeof job !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/u.test(job))
        ) {
            throw new Error(`${this.field}.jobId must be a host job id`);
        }
        return {
            sinceMs: typeof since === 'string' ? BigInt(since) : null,
            maximumLines:
                typeof maximum === 'number' ? maximum : ConnectorHostLogLimits.defaultLines,
            failuresOnly: failures === true,
            jobId: typeof job === 'string' ? job : null,
        };
    }

    /**
     * Replaces secret-looking values, and every exact occurrence of the given known secrets, with `[redacted]`.
     *
     * @param text - One line
     * @param secrets - Values known to be secret on this computer, such as saved MCP environment values; values shorter than eight characters are ignored
     * @returns The redacted line and how many replacements were made
     */
    public static redact(text: string, secrets: readonly string[] = []): ConnectorHostRedactedText {
        let redactions: number = 0;
        let current: string = text;
        for (const secret of secrets) {
            if (secret.length >= 8 && current.includes(secret)) {
                const parts: readonly string[] = current.split(secret);
                redactions += parts.length - 1;
                current = parts.join(this.#marker);
            }
        }
        for (const pattern of this.#patterns) {
            current = current.replace(pattern, (_match: string, prefix: string): string => {
                redactions++;
                return prefix + this.#marker;
            });
        }
        return { text: current, redactions };
    }

    /**
     * One returned line: control and format characters become spaces and a long line is cut.
     *
     * @param text - Raw text of one line
     * @returns Single-line text of at most {@link ConnectorHostLogLimits.lineLength} code units
     */
    public static line(text: string): string {
        const clean: string = text
            .toWellFormed()
            .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
            .trim();
        return clean.length > ConnectorHostLogLimits.lineLength
            ? clean.slice(0, ConnectorHostLogLimits.lineLength - 1).toWellFormed() + '…'
            : clean;
    }

    /**
     * Validates a `connector_logs` result received from a computer.
     *
     * @throws {Error} When a field is missing, unknown or out of bounds
     */
    public static result(raw: unknown): ConnectorHostLogsResult {
        const value: Readonly<Record<string, unknown>> = Boundary.record(raw, [
            'lines',
            'truncated',
            'redactions',
            'sources',
        ]);
        const sources: readonly ConnectorHostLogSourceState[] = Boundary.array(
            value['sources'],
            Object.values(ConnectorHostLogSource).length,
        ).map((entry: unknown): ConnectorHostLogSourceState => {
            const state: Readonly<Record<string, unknown>> = Boundary.record(entry, [
                'source',
                'available',
            ]);
            return {
                source: this.#source(state['source']),
                available: Boundary.boolean(state['available']),
            };
        });
        if (
            new Set(sources.map((state: ConnectorHostLogSourceState): string => state.source))
                .size !== sources.length
        ) {
            throw new Error('Duplicate connector log source');
        }
        return {
            lines: Boundary.array(value['lines'], ConnectorHostLogLimits.lines).map(
                (entry: unknown): ConnectorHostLogLine => this.#line(entry),
            ),
            truncated: Boundary.boolean(value['truncated']),
            redactions: Boundary.count(value['redactions'], Number.MAX_SAFE_INTEGER),
            sources,
        };
    }

    static #line(raw: unknown): ConnectorHostLogLine {
        const value: Readonly<Record<string, unknown>> = Boundary.record(raw, [
            'source',
            'time',
            'server',
            'text',
        ]);
        const source: ConnectorHostLogSource = this.#source(value['source']);
        const time: unknown = value['time'];
        const text: unknown = value['text'];
        const server: unknown = value['server'];
        if (
            (time !== null &&
                (typeof time !== 'string' ||
                    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/u.test(time))) ||
            typeof text !== 'string' ||
            text.length > ConnectorHostLogLimits.lineLength ||
            text !== this.line(text) ||
            (source === ConnectorHostLogSource.McpStderr) !== (server !== undefined) ||
            (server !== undefined &&
                (typeof server !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/u.test(server)))
        ) {
            throw new Error('Invalid connector log line');
        }
        return {
            source,
            time,
            ...(typeof server === 'string' ? { server } : {}),
            text,
        };
    }

    static #fields(
        raw: unknown,
        allowed: readonly string[],
        owner: string,
    ): Readonly<Record<string, unknown>> {
        if (
            raw === null ||
            typeof raw !== 'object' ||
            Array.isArray(raw) ||
            Object.getPrototypeOf(raw) !== Object.prototype
        ) {
            throw new Error(`${owner} must be a JSON object`);
        }
        const unknown: string | undefined = Object.keys(raw).find(
            (key: string): boolean => !allowed.includes(key),
        );
        if (unknown !== undefined) {
            throw new Error(`${owner} has no field ${JSON.stringify(unknown.slice(0, 64))}`);
        }
        return raw as Readonly<Record<string, unknown>>;
    }

    static #source(raw: unknown): ConnectorHostLogSource {
        const source: ConnectorHostLogSource | undefined = Object.values(
            ConnectorHostLogSource,
        ).find((entry: ConnectorHostLogSource): boolean => entry === raw);
        if (source === undefined) {
            throw new Error('Unknown connector log source');
        }
        return source;
    }
}
