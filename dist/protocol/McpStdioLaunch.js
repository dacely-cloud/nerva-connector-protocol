// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { posix, win32 } from 'node:path';
import { ConnectorHostPlatform } from './ConnectorHost.js';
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
    static #directory = 'NERVA_CONNECTOR_MCP_DIRECTORY';
    static #maximumBytes = 65536;
    /** Test the same grammar used on the device. Ordinary launches can still run on older clients. */
    static needsDeviceEnvironment(fields) {
        const values = [
            fields.command,
            ...fields.args,
            ...Object.values(fields.env),
            ...(fields.cwd === null ? [] : [fields.cwd]),
        ];
        for (const value of values) {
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
        if (Object.hasOwn(fields.env, this.#program) ||
            Object.hasOwn(fields.env, this.#directory)) {
            throw new Error('MCP configuration uses a reserved Connector environment key');
        }
        return {
            command: this.deviceExecutable,
            args: fields.args,
            env: {
                ...fields.env,
                [this.#program]: fields.command,
                ...(fields.cwd === null ? {} : { [this.#directory]: fields.cwd }),
            },
            cwd: workspace,
        };
    }
    /** Decode before authorization of the effective directory. Metadata never reaches the child environment. */
    static readDeviceEnvelope(envelope) {
        const command = Object.hasOwn(envelope.env, this.#program)
            ? envelope.env[this.#program]
            : undefined;
        if (envelope.command !== this.deviceExecutable ||
            command === undefined ||
            command === '' ||
            envelope.cwd === null) {
            throw new Error('Invalid Connector MCP launch envelope');
        }
        return {
            workspace: envelope.cwd,
            fields: {
                command,
                args: envelope.args,
                cwd: Object.hasOwn(envelope.env, this.#directory)
                    ? (envelope.env[this.#directory] ?? null)
                    : null,
                env: Object.fromEntries(Object.entries(envelope.env).filter(([key]) => key !== this.#program && key !== this.#directory)),
            },
        };
    }
    /** Expand once, so text inserted from a path or credential cannot become another reference. */
    static resolve(fields, workspace, readEnvironment) {
        const path = this.#path(workspace);
        const expand = this.#expander(path, workspace, readEnvironment);
        return {
            command: expand(fields.command),
            args: fields.args.map(expand),
            env: Object.fromEntries(Object.entries(fields.env).map(([name, value]) => [
                name,
                expand(value),
            ])),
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
