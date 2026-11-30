// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { posix, win32 } from 'node:path';
import { ConnectorHostPlatform } from './ConnectorHost.js';
import { ExecutionMachineBoundary as Boundary } from '../execution/ExecutionMachineBoundary.js';
import { McpStdioEnvironment } from './McpStdioEnvironment.js';
const WorkspaceVariable = {
    Directory: 'workspaceFolder',
    Name: 'workspaceFolderBasename',
    Separator: 'pathSeparator',
    ShortSeparator: '/',
};
/** Shared launch substitution and device envelope for private MCP stdio. */
export class McpStdioLaunch {
    static deviceExecutable = 'nerva-connector:mcp-stdio';
    static envelopeEnvironmentEntries = 2;
    static #program = 'NERVA_CONNECTOR_MCP_PROGRAM';
    // Omit the original program key so earlier devices reject envelopes with removals.
    static #programWithUnset = 'NERVA_CONNECTOR_MCP_PROGRAM_WITH_UNSET';
    static #programWithInheritance = 'NERVA_CONNECTOR_MCP_PROGRAM_WITH_INHERITANCE';
    static #directory = 'NERVA_CONNECTOR_MCP_DIRECTORY';
    static #maximumBytes = 65536;
    /** Test the same grammar used on the device. Ordinary launches can still run on older clients. */
    static needsDeviceEnvironment(fields) {
        if (fields.inheritEnvironment !== undefined)
            return true;
        const values = [
            fields.command,
            ...fields.args,
            ...Object.values(fields.env),
            ...(fields.cwd === null ? [] : [fields.cwd]),
        ];
        for (const value of values) {
            if (value === null)
                return true;
            for (const part of this.#parts(value)) {
                if (typeof part !== 'string' && 'name' in part) {
                    return true;
                }
            }
        }
        return false;
    }
    /** Keep argv intact and place only unresolved metadata into the already signed native start request. */
    static deviceEnvelope(fields, workspace) {
        const names = Object.keys(fields.env).sort();
        // A flag for each sorted name keeps the metadata bounded for long Unicode names.
        const unset = names
            .map((name) => (fields.env[name] === null ? '1' : '0'))
            .join('');
        const removes = unset.includes('1');
        const inherit = fields.inheritEnvironment;
        const programKey = inherit === undefined
            ? removes
                ? this.#programWithUnset
                : this.#program
            : this.#programWithInheritance;
        if (Object.hasOwn(fields.env, this.#program) ||
            Object.hasOwn(fields.env, this.#directory) ||
            Object.hasOwn(fields.env, programKey) ||
            (inherit !== undefined && Object.hasOwn(fields.env, this.#programWithUnset))) {
            throw new Error('MCP configuration uses a reserved Connector environment key');
        }
        return {
            command: this.deviceExecutable,
            args: fields.args,
            env: {
                ...Object.fromEntries(names.map((name) => [
                    name,
                    fields.env[name] ?? '',
                ])),
                [programKey]: inherit !== undefined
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
    static readDeviceEnvelope(envelope) {
        const { [this.#program]: program, [this.#directory]: cwd, ...values } = envelope.env;
        const extended = program === undefined && Object.hasOwn(values, this.#programWithUnset)
            ? values[this.#programWithUnset]
            : undefined;
        const inheritance = program === undefined &&
            extended === undefined &&
            Object.hasOwn(values, this.#programWithInheritance)
            ? values[this.#programWithInheritance]
            : undefined;
        const decoded = inheritance === undefined ? [] : JSON.parse(inheritance);
        const metadata = Boundary.array(decoded, 3);
        const separator = extended?.indexOf('\n') ?? -1;
        const command = inheritance === undefined
            ? (program ?? extended?.slice(separator + 1))
            : Boundary.text(metadata[1], 4096);
        if (envelope.command !== this.deviceExecutable ||
            envelope.cwd === null ||
            command === undefined ||
            command === '') {
            throw new Error('Invalid Connector MCP launch envelope');
        }
        if (extended === undefined && inheritance === undefined) {
            return {
                workspace: envelope.cwd,
                fields: { command, args: envelope.args, cwd: cwd ?? null, env: values },
            };
        }
        const programKey = inheritance === undefined ? this.#programWithUnset : this.#programWithInheritance;
        const names = Object.keys(values)
            .filter((name) => name !== programKey)
            .sort();
        const unset = inheritance === undefined
            ? (extended ?? '').slice(0, separator)
            : Boundary.data(metadata[0], 128);
        if (unset.length !== names.length ||
            (inheritance === undefined && (separator < 0 || !unset.includes('1')))) {
            throw new Error('Invalid Connector MCP environment removals');
        }
        const env = Object.fromEntries(names.map((name, index) => {
            const value = values[name] ?? '';
            const bit = unset[index];
            if (bit === '1' && value === '')
                return [name, null];
            if (bit === '0')
                return [name, value];
            throw new Error('Invalid Connector MCP environment removals');
        }));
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
    static resolve(fields, workspace, readEnvironment) {
        const path = this.#path(workspace);
        const inherit = fields.inheritEnvironment;
        const expand = inherit === undefined
            ? this.#expander(path, workspace, readEnvironment)
            : (value) => value;
        const env = [];
        const unsetEnvironment = [];
        for (const [name, value] of Object.entries(fields.env)) {
            if (value === null || (inherit !== undefined && McpStdioEnvironment.excluded(name)))
                unsetEnvironment.push(name);
            else
                env.push([name, expand(value)]);
        }
        return {
            command: expand(fields.command),
            args: fields.args.map(expand),
            env: Object.fromEntries(env),
            unsetEnvironment,
            ...(inherit === undefined
                ? {}
                : { inheritEnvironment: McpStdioEnvironment.names(workspace.platform, inherit) }),
            cwd: fields.cwd === null
                ? workspace.directory
                : this.#workingDirectory(path, workspace.directory, expand(fields.cwd)),
        };
    }
    /** Resolve the workspace and inherited variables in a local path with the launch grammar. */
    static path(value, workspace, readEnvironment) {
        const path = this.#path(workspace);
        const expanded = this.#expander(path, workspace, readEnvironment)(value);
        if (expanded.trim() === '') {
            throw new Error('The MCP environment file path is empty after expansion');
        }
        return this.#workingDirectory(path, workspace.directory, expanded);
    }
    static #path(workspace) {
        return workspace.platform === ConnectorHostPlatform.Windows ? win32 : posix;
    }
    static #expander(path, workspace, readEnvironment) {
        const variables = {
            [WorkspaceVariable.Directory]: workspace.directory,
            [WorkspaceVariable.Name]: path.basename(workspace.directory),
            [WorkspaceVariable.Separator]: path.sep,
            [WorkspaceVariable.ShortSeparator]: path.sep,
        };
        const budget = { remaining: this.#maximumBytes };
        return (value) => {
            let result = '';
            for (const part of this.#parts(value)) {
                const text = typeof part === 'string'
                    ? part
                    : 'workspace' in part
                        ? variables[part.workspace]
                        : (readEnvironment?.(part.name) ?? part.fallback);
                if (text === undefined) {
                    throw new Error('A required MCP environment variable is missing on this connector');
                }
                budget.remaining -= Buffer.byteLength(text);
                if (budget.remaining < 0) {
                    throw new Error('The MCP launch configuration is too large after expanding variables');
                }
                result += text;
            }
            return result;
        };
    }
    static *#parts(value) {
        let cursor = 0;
        while (cursor < value.length) {
            const dollar = value.indexOf('${', cursor);
            const environment = value.indexOf('{env:', cursor);
            const start = dollar === -1
                ? environment
                : environment === -1
                    ? dollar
                    : Math.min(dollar, environment);
            const end = start === -1 ? -1 : value.indexOf('}', start + 2);
            if (end === -1) {
                yield value.slice(cursor);
                return;
            }
            const part = this.#reference(value.slice(start + (start === dollar ? 2 : 5), end), start === dollar);
            if (part === null) {
                yield value.slice(cursor, end + 1);
            }
            else {
                if (start > cursor) {
                    yield value.slice(cursor, start);
                }
                yield part;
            }
            cursor = end + 1;
        }
    }
    static #reference(expression, dollar) {
        if (dollar) {
            const workspace = Object.values(WorkspaceVariable).find((candidate) => candidate === expression);
            if (workspace !== undefined) {
                return { workspace };
            }
        }
        const variable = expression.startsWith('env:') ? expression.slice(4) : expression;
        const fallback = variable.indexOf(':-');
        const name = fallback === -1 ? variable : variable.slice(0, fallback);
        if (!this.#isEnvironmentName(name)) {
            return null;
        }
        return fallback === -1 ? { name } : { name, fallback: variable.slice(fallback + 2) };
    }
    static #isEnvironmentName(name) {
        if (name.length === 0 || name.length > 256) {
            return false;
        }
        for (let index = 0; index < name.length; index++) {
            const code = name.charCodeAt(index);
            if (code !== 95 &&
                !(code >= 65 && code <= 90) &&
                !(code >= 97 && code <= 122) &&
                !(index > 0 && code >= 48 && code <= 57)) {
                return false;
            }
        }
        return true;
    }
    static #workingDirectory(path, workspace, configured) {
        const root = path.parse(configured).root;
        if (root === '' || (path === win32 && root.length === 1)) {
            return path.resolve(workspace, configured);
        }
        if (path === win32 && !path.isAbsolute(configured)) {
            const drive = path.parse(workspace).root.slice(0, 2);
            if (root.toLowerCase() === drive.toLowerCase()) {
                return path.resolve(workspace, configured.slice(root.length));
            }
        }
        return configured;
    }
}
