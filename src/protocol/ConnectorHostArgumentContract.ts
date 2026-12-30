// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { ConnectorHostLimits, ConnectorHostTool } from './ConnectorHost.js';
import {
    ConnectorHostByteEncoding,
    ConnectorHostHttpMethod,
    ConnectorHostKeyAction,
    ConnectorHostPointerAction,
    ConnectorHostPointerButton,
    ConnectorHostShell,
    ConnectorHostWriteMode,
} from './ConnectorHostArgumentChoices.js';
import {
    ConnectorHostArgumentKind as Kind,
    type ConnectorHostArgumentField,
    type ConnectorHostArgumentFields,
    type ConnectorHostBooleanArgument,
    type ConnectorHostChoiceArgument,
    type ConnectorHostDataArgument,
    type ConnectorHostDecimalArgument,
    type ConnectorHostIntegerArgument,
    type ConnectorHostRecordArgument,
    type ConnectorHostTextArgument,
    type ConnectorHostTextListArgument,
} from './ConnectorHostArgumentField.js';

/** One way of satisfying a mode group: the fields that select it and those it then requires. */
export interface ConnectorHostArgumentAlternative {
    /** Setting any of these fields selects this alternative. */
    readonly fields: readonly string[];
    /** Fields a selected alternative must set. */
    readonly required: readonly string[];
}

/**
 * Mutually exclusive field groups, such as executable with arguments versus shell with command.
 *
 * @remarks
 * A field is set when it is present and neither `null` nor an empty list. At most one alternative may be selected;
 * when `required` is true, exactly one must be.
 */
export interface ConnectorHostArgumentModes {
    readonly required: boolean;
    readonly alternatives: readonly ConnectorHostArgumentAlternative[];
}

/** Checks that relate several fields and do not fit a single field's kind. */
export const ConnectorHostArgumentRule = {
    /** `data` holds UTF-8 text or canonical base64 per `encoding`, and fits one transport chunk. */
    Bytes: 'bytes',
    /** The pages of all requested directories together fit one transport page. */
    DirectoryPage: 'directory-page',
    /** Reads of multiple files share one output window and cannot use a single-file snapshot. */
    FileReadWindow: 'file-read-window',
    /** `key` is one key, or a modifier chord when `action` is press. */
    KeyChord: 'key-chord',
    /** An `offset` other than `"0"` is accepted only with mode `update`. */
    WriteOffset: 'write-offset',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostArgumentRule =
    (typeof ConnectorHostArgumentRule)[keyof typeof ConnectorHostArgumentRule];

/** The complete argument object of one native host tool. Unknown fields are always refused. */
export interface ConnectorHostArgumentContract {
    readonly tool: ConnectorHostTool;
    readonly fields: ConnectorHostArgumentFields;
    readonly required: readonly string[];
    readonly modes: ConnectorHostArgumentModes | null;
    readonly rules: readonly ConnectorHostArgumentRule[];
}

/** Transport bounds that size chunk and directory-page arguments. */
export interface ConnectorHostArgumentBounds {
    /** Largest `maximumBytes` and largest decoded `data` payload. */
    readonly chunkBytes: number;
    /** Largest directory page and largest number of paths in one listing, stat or read request. */
    readonly directoryEntries: number;
    /** Output window for a process stream or a group of file reads. Defaults to {@link chunkBytes}. */
    readonly outputBytes?: number;
}

/**
 * The argument contract of every native host tool, shared by the connector that executes them and every client that
 * submits them.
 *
 * @remarks
 * A client checks arguments with these contracts before submitting, so a malformed call fails at once with the field
 * named instead of after a round trip to the computer. The connector checks the same contracts again, because a
 * client is never trusted to have done so.
 */
export class ConnectorHostArgumentContracts {
    /** Bounds of the paired account relay, which every remote client submits through. */
    public static readonly paired: ConnectorHostArgumentBounds = Object.freeze({
        chunkBytes: ConnectorHostLimits.chunkBytes,
        directoryEntries: ConnectorHostLimits.directoryEntries,
    });
    /** Bounds of the paired account relay toward a connector that reports `process-output-wide`. */
    public static readonly pairedWide: ConnectorHostArgumentBounds = Object.freeze({
        chunkBytes: ConnectorHostLimits.chunkBytes,
        directoryEntries: ConnectorHostLimits.directoryEntries,
        outputBytes: ConnectorHostLimits.outputBytes,
    });
    /** Longest text a native argument carries; process limits bound launch text further. */
    public static readonly textLength: number = 196608;
    /** Longest program, argument, environment value or working directory a launch accepts. */
    public static readonly nativeTextLength: number = 32767;

    /** Paths, identifiers and other required text; one shared declaration keeps the table small in every bundle. */
    static readonly #nonEmpty: ConnectorHostTextArgument = this.#text(1, this.textLength);
    static readonly #anyText: ConnectorHostTextArgument = this.#text(0, this.textLength);
    static readonly #nativeText: ConnectorHostTextArgument = this.#text(1, this.nativeTextLength);
    static readonly #decimal: ConnectorHostDecimalArgument = {
        kind: Kind.Decimal,
        nullable: false,
    };
    static readonly #boolean: ConnectorHostBooleanArgument = {
        kind: Kind.Boolean,
        nullable: false,
    };
    static readonly #payload: ConnectorHostDataArgument = {
        kind: Kind.Data,
        nullable: false,
        maxLength: this.textLength,
    };
    static readonly #encoding: ConnectorHostChoiceArgument =
        this.#choice(ConnectorHostByteEncoding);
    /** A process read or write may wait up to {@link ConnectorHostLimits.outputWaitMs} for new output. */
    static readonly #outputWait: ConnectorHostIntegerArgument = this.#integer(
        0,
        ConnectorHostLimits.outputWaitMs,
    );

    /** The window selector field names, all optional. */
    static readonly #windowFields: readonly string[] = ['target', 'application', 'active'];

    /** At most one window selector applies to one capture. */
    static readonly #windowModes: ConnectorHostArgumentModes = {
        required: false,
        alternatives: [
            { fields: ['target'], required: ['target'] },
            { fields: ['application'], required: ['application'] },
            { fields: ['active'], required: ['active'] },
        ],
    };

    /**
     * Default entries per directory for a validated request, counting the first path.
     * Multiple paths share one transport page equally. A single directory keeps its original default.
     */
    public static directoryPageSize(
        bounds: ConnectorHostArgumentBounds,
        pathCount: number,
    ): number {
        return pathCount === 1
            ? Math.min(100, bounds.directoryEntries)
            : Math.floor(bounds.directoryEntries / pathCount);
    }

    /**
     * Largest byte window per file for a validated path count, including the first file.
     * A grouped read shares the transport's output window and keeps the ordinary per-file limit.
     */
    public static fileReadLimit(bounds: ConnectorHostArgumentBounds, pathCount: number): number {
        if (pathCount === 1) {
            return bounds.chunkBytes;
        }
        const total: number = bounds.outputBytes ?? bounds.chunkBytes;
        return Math.min(bounds.chunkBytes, Math.floor(total / pathCount));
    }

    /** The contract of one tool under the given transport bounds. */
    public static of(
        tool: ConnectorHostTool,
        bounds: ConnectorHostArgumentBounds,
    ): ConnectorHostArgumentContract {
        const chunk: ConnectorHostIntegerArgument = this.#integer(1, bounds.chunkBytes);
        const output: ConnectorHostIntegerArgument = this.#integer(
            1,
            bounds.outputBytes ?? bounds.chunkBytes,
        );
        switch (tool) {
            case ConnectorHostTool.ComputerInfo:
                return this.#contract(tool, {});
            case ConnectorHostTool.DesktopInfo:
                return this.#contract(
                    tool,
                    { windows: { kind: Kind.True, nullable: false } },
                    ['windows'],
                );
            case ConnectorHostTool.DesktopSnapshot:
                return this.#contract(tool, this.#window(), this.#windowFields, this.#windowModes);
            case ConnectorHostTool.NetworkResolve:
                return this.#contract(tool, { hostname: this.#text(1, 253) });
            case ConnectorHostTool.HttpOpen:
                return this.#contract(
                    tool,
                    {
                        url: this.#text(1, 16384),
                        address: this.#text(1, 64),
                        method: this.#choice(ConnectorHostHttpMethod),
                        headers: {
                            kind: Kind.TextMap,
                            nullable: false,
                            key: this.#nonEmpty,
                            value: this.#anyText,
                            maxEntries: 8,
                        },
                        maximumBytes: this.#decimal,
                        timeoutMs: this.#integer(1000, 900000),
                        idleTimeoutMs: this.#integer(1000, 30000),
                    },
                    [],
                );
            case ConnectorHostTool.HttpRead:
                return this.#contract(
                    tool,
                    {
                        transferId: this.#nonEmpty,
                        offset: this.#decimal,
                        maximumBytes: chunk,
                    },
                    [],
                );
            case ConnectorHostTool.HttpClose:
                return this.#contract(tool, { transferId: this.#nonEmpty });
            case ConnectorHostTool.EnvironmentInspect:
                return this.#contract(
                    tool,
                    {
                        programs: this.#names('/\\', ['.', '..']),
                        variables: this.#names('=', []),
                    },
                    [],
                );
            case ConnectorHostTool.FilePublish:
            case ConnectorHostTool.FileRename:
                return this.#contract(
                    tool,
                    {
                        source: this.#nonEmpty,
                        destination: this.#nonEmpty,
                    },
                    [],
                );
            case ConnectorHostTool.FileChmod:
                return this.#contract(
                    tool,
                    { path: this.#nonEmpty, mode: this.#integer(0, 0o7777) },
                    [],
                );
            case ConnectorHostTool.DesktopScreenshot:
                return this.#contract(
                    tool,
                    {
                        path: this.#nonEmpty,
                        mode: this.#choice([
                            ConnectorHostWriteMode.Create,
                            ConnectorHostWriteMode.Replace,
                        ]),
                        maximumWidth: this.#integer(1, 4096),
                        maximumHeight: this.#integer(1, 4096),
                        ...this.#window(),
                    },
                    ['maximumWidth', 'maximumHeight', ...this.#windowFields],
                    this.#windowModes,
                );
            case ConnectorHostTool.ApplicationOpen:
                return this.#contract(
                    tool,
                    {
                        name: { ...this.#text(1, 4096), excludes: '\r\n' },
                        url: this.#text(8, 4096),
                        workspaceFile: this.#nonEmpty,
                    },
                    ['url', 'workspaceFile'],
                    {
                        required: false,
                        alternatives: [
                            this.#alternative(['url']),
                            this.#alternative(['workspaceFile']),
                        ],
                    },
                );
            case ConnectorHostTool.DesktopPointer:
                return this.#contract(
                    tool,
                    {
                        x: this.#integer(-1000000, 1000000),
                        y: this.#integer(-1000000, 1000000),
                        action: this.#choice(ConnectorHostPointerAction),
                        button: this.#nullable(this.#choice(ConnectorHostPointerButton)),
                        image: this.#image(),
                    },
                    ['button', 'image'],
                );
            case ConnectorHostTool.DesktopKey:
                return this.#contract(
                    tool,
                    {
                        key: this.#text(1, 64),
                        action: this.#choice(ConnectorHostKeyAction),
                        target: this.#text(1, 60),
                    },
                    ['target'],
                    null,
                    [ConnectorHostArgumentRule.KeyChord],
                );
            case ConnectorHostTool.DesktopText:
                return this.#contract(
                    tool,
                    {
                        text: this.#anyText,
                        target: this.#text(1, 60),
                        field: this.#text(1, 256),
                        replace: { kind: Kind.True, nullable: false },
                    },
                    ['target', 'field', 'replace'],
                    {
                        required: false,
                        alternatives: [this.#alternative(['field', 'replace'])],
                    },
                );
            case ConnectorHostTool.FileRead:
                return this.#contract(
                    tool,
                    {
                        path: this.#nonEmpty,
                        additionalPaths: this.#additionalPaths(bounds),
                        offset: this.#decimal,
                        maximumBytes: chunk,
                        snapshot: this.#snapshot(),
                        inspectAndRead: this.#boolean,
                    },
                    ['additionalPaths', 'offset', 'maximumBytes', 'snapshot', 'inspectAndRead'],
                    null,
                    [ConnectorHostArgumentRule.FileReadWindow],
                );
            case ConnectorHostTool.FileDigest:
                return this.#contract(tool, { path: this.#nonEmpty, snapshot: this.#snapshot() });
            case ConnectorHostTool.FileWrite:
                return this.#contract(
                    tool,
                    {
                        path: this.#nonEmpty,
                        data: this.#payload,
                        encoding: this.#encoding,
                        mode: this.#choice(ConnectorHostWriteMode),
                        offset: this.#decimal,
                    },
                    ['offset'],
                    null,
                    [ConnectorHostArgumentRule.Bytes, ConnectorHostArgumentRule.WriteOffset],
                );
            case ConnectorHostTool.FileStat:
                return this.#contract(
                    tool,
                    {
                        path: this.#nonEmpty,
                        additionalPaths: this.#additionalPaths(bounds),
                        follow: this.#boolean,
                    },
                    ['additionalPaths', 'follow'],
                );
            case ConnectorHostTool.DirectoryList:
                return this.#contract(
                    tool,
                    {
                        path: this.#nonEmpty,
                        additionalPaths: this.#additionalPaths(bounds),
                        offset: this.#integer(0, 1000000),
                        maximumEntries: this.#integer(1, bounds.directoryEntries),
                    },
                    ['additionalPaths', 'offset', 'maximumEntries'],
                    null,
                    [ConnectorHostArgumentRule.DirectoryPage],
                );
            case ConnectorHostTool.DirectoryCreate:
            case ConnectorHostTool.FileRemove:
                return this.#contract(
                    tool,
                    {
                        path: this.#nonEmpty,
                        recursive: this.#boolean,
                    },
                    [],
                );
            case ConnectorHostTool.ProcessStart:
                return this.#launch(tool, {});
            case ConnectorHostTool.TerminalStart:
                return this.#launch(tool, {
                    cols: this.#integer(2, 500),
                    rows: this.#integer(1, 200),
                });
            case ConnectorHostTool.ProcessRead:
                return this.#contract(
                    tool,
                    {
                        processId: this.#nonEmpty,
                        stdoutOffset: this.#decimal,
                        stderrOffset: this.#decimal,
                        maximumBytes: output,
                        waitMs: this.#outputWait,
                    },
                    ['stdoutOffset', 'stderrOffset', 'maximumBytes', 'waitMs'],
                );
            case ConnectorHostTool.ProcessWrite:
                return this.#contract(
                    tool,
                    {
                        processId: this.#nonEmpty,
                        data: this.#payload,
                        encoding: this.#encoding,
                        end: this.#boolean,
                        awaitOutputMs: this.#outputWait,
                        stdoutOffset: this.#decimal,
                        stderrOffset: this.#decimal,
                        maximumBytes: output,
                    },
                    ['awaitOutputMs', 'stdoutOffset', 'stderrOffset', 'maximumBytes'],
                    null,
                    [ConnectorHostArgumentRule.Bytes],
                );
            case ConnectorHostTool.TerminalRead:
                return this.#contract(
                    tool,
                    {
                        processId: this.#nonEmpty,
                        offset: this.#decimal,
                        maximumBytes: chunk,
                    },
                    ['offset', 'maximumBytes'],
                );
            case ConnectorHostTool.TerminalWrite:
                return this.#contract(
                    tool,
                    {
                        processId: this.#nonEmpty,
                        data: this.#payload,
                        encoding: this.#encoding,
                    },
                    [],
                    null,
                    [ConnectorHostArgumentRule.Bytes],
                );
            case ConnectorHostTool.TerminalResize:
                return this.#contract(
                    tool,
                    {
                        processId: this.#nonEmpty,
                        cols: this.#integer(2, 500),
                        rows: this.#integer(1, 200),
                    },
                    [],
                );
            case ConnectorHostTool.ProcessStop:
            case ConnectorHostTool.ProcessRelease:
            case ConnectorHostTool.TerminalStop:
            case ConnectorHostTool.TerminalRelease:
                return this.#contract(tool, { processId: this.#nonEmpty });
            default:
                throw new Error('Unknown host tool');
        }
    }

    /**
     * Program and terminal launches choose executable with arguments, or shell with command.
     *
     * @remarks
     * `null` means absent for every launch field except the durations, and an empty `arguments` list selects
     * nothing, matching how the computer has always read a launch.
     */
    static #launch(
        tool: ConnectorHostTool,
        extra: ConnectorHostArgumentFields,
    ): ConnectorHostArgumentContract {
        return this.#contract(
            tool,
            {
                executable: this.#nullable(this.#nativeText),
                arguments: {
                    kind: Kind.TextList,
                    nullable: true,
                    item: this.#text(0, this.nativeTextLength),
                    maxItems: 256,
                    unique: false,
                },
                shell: this.#nullable(this.#choice(ConnectorHostShell)),
                command: this.#nullable(this.#nonEmpty),
                directory: this.#nullable(this.#nativeText),
                environment: {
                    kind: Kind.TextMap,
                    nullable: true,
                    key: { ...this.#text(1, 256), excludes: '=' },
                    value: this.#text(0, this.nativeTextLength),
                    maxEntries: 256,
                },
                timeoutMs: this.#integer(1, 604800000),
                retentionAfterTimeoutMs: this.#integer(1000, 86400000),
                ...extra,
            },
            [
                'executable',
                'arguments',
                'shell',
                'command',
                'directory',
                'environment',
                'retentionAfterTimeoutMs',
            ],
            {
                required: true,
                alternatives: [
                    this.#alternative(['executable', 'arguments'], ['executable']),
                    this.#alternative(['shell', 'command']),
                ],
            },
        );
    }

    /** The required first path already uses one place in the transport's directory budget. */
    static #additionalPaths(bounds: ConnectorHostArgumentBounds): ConnectorHostTextListArgument {
        return {
            kind: Kind.TextList,
            nullable: false,
            item: this.#nonEmpty,
            maxItems: bounds.directoryEntries - 1,
            unique: false,
        };
    }

    /** Snapshot preconditions name an opened file's identity, exact size and modification time. */
    static #snapshot(): ConnectorHostRecordArgument {
        return this.#record({
            identity: this.#text(1, 256),
            size: this.#decimal,
            modifiedAtNs: { kind: Kind.SignedDecimal, nullable: false, maxLength: 40 },
        });
    }

    /** Screenshot geometry maps image pixels to the physical desktop the image depicts. */
    static #image(): ConnectorHostRecordArgument {
        return this.#record({
            width: this.#integer(1, 4096),
            height: this.#integer(1, 4096),
            sourceX: this.#integer(-65535, 65535),
            sourceY: this.#integer(-65535, 65535),
            sourceWidth: this.#integer(1, 65535),
            sourceHeight: this.#integer(1, 65535),
        });
    }

    /** A nested object whose fields are all required. */
    static #record(fields: ConnectorHostArgumentFields): ConnectorHostRecordArgument {
        return { kind: Kind.Record, nullable: false, fields, required: Object.keys(fields) };
    }

    /** Bare program or variable names: unique, well-formed and at most 255 code points each. */
    static #names(excludes: string, reserved: readonly string[]): ConnectorHostArgumentField {
        return {
            kind: Kind.TextList,
            nullable: false,
            item: { ...this.#text(1, 510), excludes, maxCodePoints: 255, reserved },
            maxItems: 256,
            unique: true,
        };
    }

    /** One mode alternative; unless stated otherwise it requires every field that selects it. */
    /**
     * Optional selectors that narrow a desktop capture to one application window.
     *
     * @remarks
     * `target` is an opaque window identity from `desktop_info` with `windows: true` or an earlier capture's
     * `windowTarget`; `application` names an application by its program or window title; `active` selects the
     * foreground window. Without any of them the whole desktop is captured.
     */
    static #window(): ConnectorHostArgumentFields {
        return {
            target: this.#text(1, 60),
            application: { ...this.#text(1, 256), excludes: '\r\n' },
            active: { kind: Kind.True, nullable: false },
        };
    }

    static #alternative(
        fields: readonly string[],
        required: readonly string[] = fields,
    ): ConnectorHostArgumentAlternative {
        return { fields, required };
    }

    /** The same field with `null` read as absent. */
    static #nullable<Field extends ConnectorHostArgumentField>(field: Field): Field {
        return { ...field, nullable: true };
    }

    static #text(minLength: number, maxLength: number): ConnectorHostTextArgument {
        return {
            kind: Kind.Text,
            nullable: false,
            minLength,
            maxLength,
            excludes: '',
            maxCodePoints: null,
            reserved: [],
        };
    }

    static #integer(minimum: number, maximum: number): ConnectorHostIntegerArgument {
        return { kind: Kind.Integer, nullable: false, minimum, maximum };
    }

    static #choice(
        values: Readonly<Record<string, string>> | readonly string[],
    ): ConnectorHostChoiceArgument {
        return { kind: Kind.Choice, nullable: false, values: Object.values(values) };
    }

    /** Every field is required unless it is named in `optional`. */
    static #contract(
        tool: ConnectorHostTool,
        fields: ConnectorHostArgumentFields,
        optional: readonly string[] = [],
        modes: ConnectorHostArgumentModes | null = null,
        rules: readonly ConnectorHostArgumentRule[] = [],
    ): ConnectorHostArgumentContract {
        return {
            tool,
            fields,
            required: Object.keys(fields).filter(
                (name: string): boolean => !optional.includes(name),
            ),
            modes,
            rules,
        };
    }
}
