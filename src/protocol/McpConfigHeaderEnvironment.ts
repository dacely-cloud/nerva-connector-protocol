// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { ExecutionMachineBoundary as Boundary } from '../execution/ExecutionMachineBoundary.js';

interface McpConfigEnvironmentVariable {
    readonly name: string;
    readonly fallback?: string;
}

export type McpConfigHeaderPart = string | McpConfigEnvironmentVariable;
export type McpConfigHeaderTemplates = Readonly<Record<string, readonly McpConfigHeaderPart[]>>;

/** Parse the environment references accepted by the source client without reading controller variables. */
export class McpConfigHeaderEnvironment {
    /** Construct a device-local reference from a source format's bare variable name. */
    public static reference(raw: unknown, fallback?: string): string {
        const name: string = Boundary.text(raw, 256);
        if (!this.#validName(name) || fallback?.includes('}') === true) {
            throw new Error('Invalid connector MCP header environment reference');
        }
        return '{env:' + name + (fallback === undefined ? '' : ':-' + fallback) + '}';
    }

    /** Environment values can authenticate an MCP request but cannot change its transport framing. */
    public static controlled(name: string): boolean {
        return (
            name.startsWith('mcp-') ||
            [
                'host',
                'last-event-id',
                'accept',
                'content-type',
                'content-length',
                'origin',
            ].includes(name)
        );
    }

    /** Literal headers keep their original representation for old and new connectors. */
    public static parts(value: string): readonly McpConfigHeaderPart[] | null {
        const parts: McpConfigHeaderPart[] = [];
        let cursor: number = 0;
        for (;;) {
            const dollar: number = value.indexOf('${', cursor);
            const openCode: number = value.indexOf('{env:', cursor);
            const start: number =
                dollar === -1 ? openCode : openCode === -1 ? dollar : Math.min(dollar, openCode);
            if (start < 0) {
                break;
            }
            const end: number = value.indexOf('}', start);
            if (end < 0) {
                throw new Error('Unclosed connector MCP header environment reference');
            }
            const open: number = start === dollar ? start + 2 : start + 5;
            const expression: string = value.slice(open, end);
            const variable: string = expression.startsWith('env:')
                ? expression.slice(4)
                : expression;
            const fallback: number = variable.indexOf(':-');
            const name: string = fallback === -1 ? variable : variable.slice(0, fallback);
            if (!this.#validName(name)) {
                throw new Error(
                    'Connector MCP HTTP headers support environment variable references',
                );
            }
            if (start > cursor) {
                parts.push(value.slice(cursor, start));
            }
            parts.push(
                fallback === -1 ? { name } : { name, fallback: variable.slice(fallback + 2) },
            );
            cursor = end + 1;
        }
        if (parts.length === 0) {
            return null;
        }
        if (cursor < value.length) {
            parts.push(value.slice(cursor));
        }
        return this.#bounded(parts);
    }

    /** Revalidates persisted normalized references without interpreting stored literal header values. */
    public static stored(raw: unknown): readonly McpConfigHeaderPart[] {
        return this.#bounded(
            Boundary.array(raw, 128).map((part: unknown): McpConfigHeaderPart => {
                if (typeof part === 'string') {
                    return Boundary.text(part, 16384);
                }
                const shape: readonly string[] =
                    part !== null && typeof part === 'object' && Object.hasOwn(part, 'fallback')
                        ? ['name', 'fallback']
                        : ['name'];
                const entry: Readonly<Record<string, unknown>> = Boundary.record(part, shape);
                const name: string = Boundary.text(entry['name'], 256);
                if (!this.#validName(name)) {
                    throw new Error('Invalid connector MCP header environment variable');
                }
                return entry['fallback'] === undefined
                    ? { name }
                    : { name, fallback: Boundary.text(entry['fallback'], 16384) };
            }),
        );
    }

    static #bounded(parts: readonly McpConfigHeaderPart[]): readonly McpConfigHeaderPart[] {
        if (
            parts.length > 128 ||
            !parts.some((part: McpConfigHeaderPart): boolean => typeof part !== 'string')
        ) {
            throw new Error('Invalid connector MCP header environment segments');
        }
        return parts;
    }

    static #validName(name: string): boolean {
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
}
