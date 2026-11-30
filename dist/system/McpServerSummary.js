// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { Boundary } from '../protocol/Boundary.js';
import { McpConfigInput, McpConfigLimits, McpConfigTransport, } from '../protocol/McpConfigInput.js';
/** How a saved MCP server is reached. */
export const McpServerTransport = {
    /** A program the connector starts, speaking MCP over its standard input and output. */
    Stdio: 'stdio',
    /** Streamable HTTP, including an address whose transport is negotiated. */
    Http: 'http',
    /** Legacy server-sent events. */
    Sse: 'sse',
    /** WebSocket. */
    WebSocket: 'ws',
};
/** Derives and validates the account-visible summary of a saved MCP catalog. */
export class McpServerSummaries {
    /**
     * The summary of a validated catalog, ordered by name.
     *
     * @param entries - Servers read by {@link McpConfigInput.read}
     * @returns One summary per server
     */
    static of(entries) {
        return Object.freeze(Object.entries(entries)
            .map(([name, server]) => Object.freeze({
            name,
            transport: this.#transport(server),
            enabled: server.enabled !== false && server.disabled !== true,
        }))
            .sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
    }
    /**
     * Validates a reported summary list.
     *
     * @throws {Error} When an entry is malformed, a name repeats or the list exceeds the catalog bound
     */
    static read(raw) {
        const servers = Object.freeze(Boundary.array(raw, McpConfigLimits.Servers).map((entry) => {
            const value = Boundary.record(entry, [
                'name',
                'transport',
                'enabled',
            ]);
            const transport = Object.values(McpServerTransport).find((candidate) => candidate === value['transport']);
            if (transport === undefined) {
                throw new Error('Unsupported MCP server transport');
            }
            return Object.freeze({
                name: McpConfigInput.serverId(value['name']),
                transport,
                enabled: Boundary.boolean(value['enabled']),
            });
        }));
        if (new Set(servers.map((server) => server.name)).size !==
            servers.length) {
            throw new Error('Duplicate MCP server name');
        }
        return servers;
    }
    static #transport(server) {
        if ('command' in server) {
            return McpServerTransport.Stdio;
        }
        if (server.transport === McpConfigTransport.Sse) {
            return McpServerTransport.Sse;
        }
        return server.transport === McpConfigTransport.Socket || /^wss?:/iu.test(server.url)
            ? McpServerTransport.WebSocket
            : McpServerTransport.Http;
    }
}
