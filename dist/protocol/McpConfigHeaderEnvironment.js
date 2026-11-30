// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { ExecutionMachineBoundary as Boundary } from '../execution/ExecutionMachineBoundary.js';
/** Parse the environment references accepted by the source client without reading controller variables. */
export class McpConfigHeaderEnvironment {
    /** Construct a device-local reference from a source format's bare variable name. */
    static reference(raw, fallback) {
        const name = Boundary.text(raw, 256);
        if (!this.#validName(name) || fallback?.includes('}') === true) {
            throw new Error('Invalid connector MCP header environment reference');
        }
        return '{env:' + name + (fallback === undefined ? '' : ':-' + fallback) + '}';
    }
    /** Environment values can authenticate an MCP request but cannot change its transport framing. */
    static controlled(name) {
        return (name.startsWith('mcp-') ||
            [
                'host',
                'last-event-id',
                'accept',
                'content-type',
                'content-length',
                'origin',
            ].includes(name));
    }
    /** Literal headers keep their original representation for old and new connectors. */
    static parts(value) {
        const parts = [];
        let cursor = 0;
        for (;;) {
            const dollar = value.indexOf('${', cursor);
            const openCode = value.indexOf('{env:', cursor);
            const start = dollar === -1 ? openCode : openCode === -1 ? dollar : Math.min(dollar, openCode);
            if (start < 0) {
                break;
            }
            const end = value.indexOf('}', start);
            if (end < 0) {
                throw new Error('Unclosed connector MCP header environment reference');
            }
            const open = start === dollar ? start + 2 : start + 5;
            const expression = value.slice(open, end);
            const variable = expression.startsWith('env:')
                ? expression.slice(4)
                : expression;
            const fallback = variable.indexOf(':-');
            const name = fallback === -1 ? variable : variable.slice(0, fallback);
            if (!this.#validName(name)) {
                throw new Error('Connector MCP HTTP headers support environment variable references');
            }
            if (start > cursor) {
                parts.push(value.slice(cursor, start));
            }
            parts.push(fallback === -1 ? { name } : { name, fallback: variable.slice(fallback + 2) });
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
    static stored(raw) {
        return this.#bounded(Boundary.array(raw, 128).map((part) => {
            if (typeof part === 'string') {
                return Boundary.text(part, 16384);
            }
            const shape = part !== null && typeof part === 'object' && Object.hasOwn(part, 'fallback')
                ? ['name', 'fallback']
                : ['name'];
            const entry = Boundary.record(part, shape);
            const name = Boundary.text(entry['name'], 256);
            if (!this.#validName(name)) {
                throw new Error('Invalid connector MCP header environment variable');
            }
            return entry['fallback'] === undefined
                ? { name }
                : { name, fallback: Boundary.text(entry['fallback'], 16384) };
        }));
    }
    static #bounded(parts) {
        if (parts.length > 128 ||
            !parts.some((part) => typeof part !== 'string')) {
            throw new Error('Invalid connector MCP header environment segments');
        }
        return parts;
    }
    static #validName(name) {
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
}
