// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { posix, win32 } from 'node:path';
import { ConnectorHostPlatform } from './ConnectorHost.js';
import { ExecutionMachineBoundary as Boundary } from '../execution/ExecutionMachineBoundary.js';
import { McpStdioEnvironment } from './McpStdioEnvironment.js';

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

const WorkspaceVariable = {
    Directory: 'workspaceFolder',
    Name: 'workspaceFolderBasename',
    Separator: 'pathSeparator',
    ShortSeparator: '/',
} as const;
type WorkspaceVariable = (typeof WorkspaceVariable)[keyof typeof WorkspaceVariable];

interface WorkspaceReference {
    readonly workspace: WorkspaceVariable;
}

interface EnvironmentReference {
    readonly name: string;
    readonly fallback?: string;
}

type TemplatePart = string | WorkspaceReference | EnvironmentReference;

interface ExpansionBudget {
    remaining: number;
}

/** Shared launch substitution and device envelope for private MCP stdio. */
export class McpStdioLaunch {
    public static readonly deviceExecutable: string = 'nerva-connector:mcp-stdio';
    public static readonly envelopeEnvironmentEntries: number = 2;
    static readonly #program: string = 'NERVA_CONNECTOR_MCP_PROGRAM';
    // Omit the original program key so earlier devices reject envelopes with removals.
    static readonly #programWithUnset: string = 'NERVA_CONNECTOR_MCP_PROGRAM_WITH_UNSET';
    static readonly #programWithInheritance: string =
        'NERVA_CONNECTOR_MCP_PROGRAM_WITH_INHERITANCE';
    static readonly #directory: string = 'NERVA_CONNECTOR_MCP_DIRECTORY';
    static readonly #maximumBytes: number = 65536;

    /** Test the same grammar used on the device. Ordinary launches can still run on older clients. */
    public static needsDeviceEnvironment(fields: McpStdioFields<string | null>): boolean {
        if (fields.inheritEnvironment !== undefined) return true;
        const values: readonly (string | null)[] = [
            fields.command,
            ...fields.args,
            ...Object.values(fields.env),
            ...(fields.cwd === null ? [] : [fields.cwd]),
        ];
        for (const value of values) {
            if (value === null) return true;
            for (const part of this.#parts(value)) {
                if (typeof part !== 'string' && 'name' in part) {
                    return true;
                }
            }
        }
        return false;
    }

    /** Keep argv intact and place only unresolved metadata into the already signed native start request. */
    public static deviceEnvelope(
        fields: McpStdioFields<string | null>,
        workspace: string,
    ): McpStdioFields {
        const names: readonly string[] = Object.keys(fields.env).sort();
        // A flag for each sorted name keeps the metadata bounded for long Unicode names.
        const unset: string = names
            .map((name: string): string => (fields.env[name] === null ? '1' : '0'))
            .join('');
        const removes: boolean = unset.includes('1');
        const inherit: readonly string[] | undefined = fields.inheritEnvironment;
        const programKey: string =
            inherit === undefined
                ? removes
                    ? this.#programWithUnset
                    : this.#program
                : this.#programWithInheritance;
        if (
            Object.hasOwn(fields.env, this.#program) ||
            Object.hasOwn(fields.env, this.#directory) ||
            Object.hasOwn(fields.env, programKey) ||
            (inherit !== undefined && Object.hasOwn(fields.env, this.#programWithUnset))
        ) {
            throw new Error('MCP configuration uses a reserved Connector environment key');
        }
        return {
            command: this.deviceExecutable,
            args: fields.args,
            env: {
                ...Object.fromEntries(
                    names.map((name: string): readonly [string, string] => [
                        name,
                        fields.env[name] ?? '',
                    ]),
                ),
                [programKey]:
                    inherit !== undefined
                        ? JSON.stringify([unset, fields.command, inherit])
                        : removes
                          ? unset + '\n' + fields.command
                          : fields.command,
                ...(fields.cwd === null ? {} : { [this.#directory]: fields.cwd }),
            },
            cwd: workspace,
        };
    }

    /** Decode before authorization of the effective directory. Metadata never reaches the child environment. */
    public static readDeviceEnvelope(envelope: McpStdioFields): McpStdioDeviceLaunch {
        const { [this.#program]: program, [this.#directory]: cwd, ...values } = envelope.env;
        const extended: string | undefined =
            program === undefined && Object.hasOwn(values, this.#programWithUnset)
                ? values[this.#programWithUnset]
                : undefined;
        const inheritance: string | undefined =
            program === undefined &&
            extended === undefined &&
            Object.hasOwn(values, this.#programWithInheritance)
                ? values[this.#programWithInheritance]
                : undefined;
        const decoded: unknown = inheritance === undefined ? [] : JSON.parse(inheritance);
        const metadata: readonly unknown[] = Boundary.array(decoded, 3);
        const separator: number = extended?.indexOf('\n') ?? -1;
        const command: string | undefined =
            inheritance === undefined
                ? (program ?? extended?.slice(separator + 1))
                : Boundary.text(metadata[1], 4096);
        if (
            envelope.command !== this.deviceExecutable ||
            envelope.cwd === null ||
            command === undefined ||
            command === ''
        ) {
            throw new Error('Invalid Connector MCP launch envelope');
        }
        if (extended === undefined && inheritance === undefined) {
            return {
                workspace: envelope.cwd,
                fields: { command, args: envelope.args, cwd: cwd ?? null, env: values },
            };
        }
        const programKey: string =
            inheritance === undefined ? this.#programWithUnset : this.#programWithInheritance;
        const names: readonly string[] = Object.keys(values)
            .filter((name: string): boolean => name !== programKey)
            .sort();
        const unset: string =
            inheritance === undefined
                ? (extended ?? '').slice(0, separator)
                : Boundary.data(metadata[0], 128);
        if (
            unset.length !== names.length ||
            (inheritance === undefined && (separator < 0 || !unset.includes('1')))
        ) {
            throw new Error('Invalid Connector MCP environment removals');
        }
        const env: McpStdioFields<string | null>['env'] = Object.fromEntries(
            names.map((name: string, index: number): readonly [string, string | null] => {
                const value: string = values[name] ?? '';
                const bit: string | undefined = unset[index];
                if (bit === '1' && value === '') return [name, null];
                if (bit === '0') return [name, value];
                throw new Error('Invalid Connector MCP environment removals');
            }),
        );
        return {
            workspace: envelope.cwd,
            fields: {
                command,
                args: envelope.args,
                cwd: cwd ?? null,
                env,
                ...(inheritance === undefined
                    ? {}
                    : { inheritEnvironment: McpStdioEnvironment.read(metadata[2]) }),
            },
        };
    }

    /** Expand once, so text inserted from a path or credential cannot become another reference. */
    public static resolve(
        fields: McpStdioFields<string | null>,
        workspace: McpStdioWorkspace,
        readEnvironment?: McpEnvironmentRead,
    ): McpStdioResolvedLaunch {
        const path: typeof posix = this.#path(workspace);
        const inherit: readonly string[] | undefined = fields.inheritEnvironment;
        const expand: (value: string) => string =
            inherit === undefined
                ? this.#expander(path, workspace, readEnvironment)
                : (value: string): string => value;
        const env: [string, string][] = [];
        const unsetEnvironment: string[] = [];
        for (const [name, value] of Object.entries(fields.env)) {
            if (value === null || (inherit !== undefined && McpStdioEnvironment.excluded(name)))
                unsetEnvironment.push(name);
            else env.push([name, expand(value)]);
        }
        return {
            command: expand(fields.command),
            args: fields.args.map(expand),
            env: Object.fromEntries(env),
            unsetEnvironment,
            ...(inherit === undefined
                ? {}
                : { inheritEnvironment: McpStdioEnvironment.names(workspace.platform, inherit) }),
            cwd:
                fields.cwd === null
                    ? workspace.directory
                    : this.#workingDirectory(path, workspace.directory, expand(fields.cwd)),
        };
    }

    /** Resolve the workspace and inherited variables in a local path with the launch grammar. */
    public static path(
        value: string,
        workspace: McpStdioWorkspace,
        readEnvironment?: McpEnvironmentRead,
    ): string {
        const path: typeof posix = this.#path(workspace);
        const expanded: string = this.#expander(path, workspace, readEnvironment)(value);
        if (expanded.trim() === '') {
            throw new Error('The MCP environment file path is empty after expansion');
        }
        return this.#workingDirectory(path, workspace.directory, expanded);
    }

    static #path(workspace: McpStdioWorkspace): typeof posix {
        return workspace.platform === ConnectorHostPlatform.Windows ? win32 : posix;
    }

    static #expander(
        path: typeof posix,
        workspace: McpStdioWorkspace,
        readEnvironment?: McpEnvironmentRead,
    ): (value: string) => string {
        const variables: Readonly<Record<WorkspaceVariable, string>> = {
            [WorkspaceVariable.Directory]: workspace.directory,
            [WorkspaceVariable.Name]: path.basename(workspace.directory),
            [WorkspaceVariable.Separator]: path.sep,
            [WorkspaceVariable.ShortSeparator]: path.sep,
        };
        const budget: ExpansionBudget = { remaining: this.#maximumBytes };
        return (value: string): string => {
            let result: string = '';
            for (const part of this.#parts(value)) {
                const text: string | undefined =
                    typeof part === 'string'
                        ? part
                        : 'workspace' in part
                          ? variables[part.workspace]
                          : (readEnvironment?.(part.name) ?? part.fallback);
                if (text === undefined) {
                    throw new Error(
                        'A required MCP environment variable is missing on this connector',
                    );
                }
                budget.remaining -= Buffer.byteLength(text);
                if (budget.remaining < 0) {
                    throw new Error(
                        'The MCP launch configuration is too large after expanding variables',
                    );
                }
                result += text;
            }
            return result;
        };
    }

    static *#parts(value: string): IterableIterator<TemplatePart> {
        let cursor: number = 0;
        while (cursor < value.length) {
            const dollar: number = value.indexOf('${', cursor);
            const environment: number = value.indexOf('{env:', cursor);
            const start: number =
                dollar === -1
                    ? environment
                    : environment === -1
                      ? dollar
                      : Math.min(dollar, environment);
            const end: number = start === -1 ? -1 : value.indexOf('}', start + 2);
            if (end === -1) {
                yield value.slice(cursor);
                return;
            }
            const part: WorkspaceReference | EnvironmentReference | null = this.#reference(
                value.slice(start + (start === dollar ? 2 : 5), end),
                start === dollar,
            );
            if (part === null) {
                yield value.slice(cursor, end + 1);
            } else {
                if (start > cursor) {
                    yield value.slice(cursor, start);
                }
                yield part;
            }
            cursor = end + 1;
        }
    }

    static #reference(
        expression: string,
        dollar: boolean,
    ): WorkspaceReference | EnvironmentReference | null {
        if (dollar) {
            const workspace: WorkspaceVariable | undefined = Object.values(WorkspaceVariable).find(
                (candidate: WorkspaceVariable): boolean => candidate === expression,
            );
            if (workspace !== undefined) {
                return { workspace };
            }
        }
        const variable: string = expression.startsWith('env:') ? expression.slice(4) : expression;
        const fallback: number = variable.indexOf(':-');
        const name: string = fallback === -1 ? variable : variable.slice(0, fallback);
        if (!this.#isEnvironmentName(name)) {
            return null;
        }
        return fallback === -1 ? { name } : { name, fallback: variable.slice(fallback + 2) };
    }

    static #isEnvironmentName(name: string): boolean {
        if (name.length === 0 || name.length > 256) {
            return false;
        }
        for (let index: number = 0; index < name.length; index++) {
            const code: number = name.charCodeAt(index);
            if (
                code !== 95 &&
                !(code >= 65 && code <= 90) &&
                !(code >= 97 && code <= 122) &&
                !(index > 0 && code >= 48 && code <= 57)
            ) {
                return false;
            }
        }
        return true;
    }

    static #workingDirectory(path: typeof posix, workspace: string, configured: string): string {
        const root: string = path.parse(configured).root;
        if (root === '' || (path === win32 && root.length === 1)) {
            return path.resolve(workspace, configured);
        }
        if (path === win32 && !path.isAbsolute(configured)) {
            const drive: string = path.parse(workspace).root.slice(0, 2);
            if (root.toLowerCase() === drive.toLowerCase()) {
                return path.resolve(workspace, configured.slice(root.length));
            }
        }
        return configured;
    }
}
