// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { ExecutionMachineBoundary as Boundary } from '../execution/ExecutionMachineBoundary.js';
import { McpConfigHeaderEnvironment } from './McpConfigHeaderEnvironment.js';
import { McpStdioEnvironment } from './McpStdioEnvironment.js';

/** Translate the portable fields from a Codex MCP table before common validation. */
export class McpConfigCodex {
    public static server(raw: unknown): Readonly<Record<string, unknown>> {
        const fields: Readonly<Record<string, unknown>> = this.#record(raw, 22);
        const unsupported: boolean = Object.keys(fields).some(
            (key: string): boolean =>
                ![
                    'command',
                    'args',
                    'env',
                    'env_vars',
                    'cwd',
                    'url',
                    'bearer_token_env_var',
                    'http_headers',
                    'env_http_headers',
                    'startup_timeout_sec',
                    'startup_timeout_ms',
                    'tool_timeout_sec',
                    'enabled',
                    'required',
                    'enabled_tools',
                    'disabled_tools',
                    'environment_id',
                    'auth',
                    'oauth',
                    'scopes',
                ].includes(key),
        );
        if (
            unsupported ||
            (fields['required'] !== undefined && fields['required'] !== false) ||
            (fields['environment_id'] !== undefined && fields['environment_id'] !== 'local') ||
            (fields['auth'] !== undefined && fields['auth'] !== 'oauth')
        ) {
            throw new Error('Codex MCP configuration uses settings specific to the Codex host');
        }
        const startup: number | undefined =
            this.#milliseconds(fields['startup_timeout_sec']) ??
            (fields['startup_timeout_ms'] === undefined
                ? undefined
                : Boundary.count(fields['startup_timeout_ms'], 1, 3600000));
        const execution: number | undefined = this.#milliseconds(fields['tool_timeout_sec']);
        const settings: Readonly<Record<string, unknown>> = {
            ...(fields['enabled'] === undefined ? {} : { enabled: fields['enabled'] }),
            ...(fields['enabled_tools'] === undefined
                ? {}
                : { includeTools: fields['enabled_tools'] }),
            ...(fields['disabled_tools'] === undefined
                ? {}
                : { excludeTools: fields['disabled_tools'] }),
            timeout: {
                ...(startup === undefined ? {} : { startup, catalog: startup }),
                ...(execution === undefined ? {} : { execution }),
            },
        };
        return fields['url'] === undefined
            ? { ...settings, ...this.#stdio(fields) }
            : { ...settings, ...this.#http(fields) };
    }

    static #stdio(fields: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
        for (const key of [
            'bearer_token_env_var',
            'http_headers',
            'env_http_headers',
            'auth',
            'oauth',
            'scopes',
        ]) {
            if (fields[key] !== undefined)
                throw new Error('A Codex stdio server cannot configure HTTP credentials');
        }
        const names: readonly unknown[] =
            fields['env_vars'] === undefined ? [] : Boundary.array(fields['env_vars'], 128);
        const inheritEnvironment: readonly string[] = McpStdioEnvironment.read(
            names.map((item: unknown): unknown => {
                if (typeof item === 'string') return item;
                const entry: Readonly<Record<string, unknown>> = this.#record(item, 2);
                if (
                    Object.keys(entry).some(
                        (key: string): boolean => key !== 'name' && key !== 'source',
                    ) ||
                    (entry['source'] !== undefined && entry['source'] !== 'local')
                ) {
                    throw new Error(
                        'Codex env_vars must refer to the process environment on the paired computer',
                    );
                }
                return entry['name'];
            }),
        );
        return {
            command: fields['command'],
            ...(fields['args'] === undefined ? {} : { args: fields['args'] }),
            ...(fields['cwd'] === undefined ? {} : { cwd: fields['cwd'] }),
            ...(fields['env'] === undefined ? {} : { env: fields['env'] }),
            inheritEnvironment,
        };
    }

    static #http(fields: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
        for (const key of ['command', 'args', 'env', 'env_vars', 'cwd']) {
            if (fields[key] !== undefined)
                throw new Error('A Codex Streamable HTTP server cannot configure stdio');
        }
        const headers: Headers = new Headers();
        for (const [name, value] of Object.entries(
            this.#record(fields['http_headers'] ?? {}, 128),
        )) {
            headers.set(name, Boundary.data(value, 16384));
        }
        for (const [name, value] of Object.entries(
            this.#record(fields['env_http_headers'] ?? {}, 128),
        )) {
            headers.set(
                name,
                McpConfigHeaderEnvironment.reference(value, headers.get(name) ?? undefined),
            );
        }
        if (fields['bearer_token_env_var'] !== undefined) {
            headers.set(
                'authorization',
                'Bearer ' + McpConfigHeaderEnvironment.reference(fields['bearer_token_env_var']),
            );
        }
        const oauth: Readonly<Record<string, unknown>> = this.#record(fields['oauth'] ?? {}, 3);
        if (
            Object.keys(oauth).some(
                (key: string): boolean =>
                    !['client_id', 'callback_url', 'callback_port'].includes(key),
            )
        ) {
            throw new Error(
                'Configure Codex OAuth secrets or host-specific options on the paired computer',
            );
        }
        const oauthConfigured: boolean =
            fields['oauth'] !== undefined || fields['scopes'] !== undefined;
        return {
            url: fields['url'],
            transport: 'http',
            headers: Object.fromEntries(headers),
            ...(oauthConfigured
                ? {
                      oauth: {
                          ...(oauth['client_id'] === undefined
                              ? {}
                              : { clientId: oauth['client_id'] }),
                          ...(oauth['callback_url'] === undefined
                              ? {}
                              : { redirectUri: oauth['callback_url'] }),
                          ...(oauth['callback_port'] === undefined
                              ? {}
                              : { callbackPort: oauth['callback_port'] }),
                          ...(fields['scopes'] === undefined ? {} : { scopes: fields['scopes'] }),
                      },
                  }
                : {}),
        };
    }

    static #record(raw: unknown, limit: number): Readonly<Record<string, unknown>> {
        if (
            raw === null ||
            typeof raw !== 'object' ||
            Array.isArray(raw) ||
            Object.keys(raw).length > limit
        ) {
            throw new Error('Expected a Codex MCP table');
        }
        return Boundary.record(raw, Object.keys(raw));
    }

    static #milliseconds(raw: unknown): number | undefined {
        if (raw === undefined) return undefined;
        if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0 || raw > 3600) {
            throw new Error('Invalid Codex MCP timeout');
        }
        return Math.ceil(raw * 1000);
    }
}
