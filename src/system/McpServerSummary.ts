// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { Boundary } from '../protocol/Boundary.js';
import type { McpConfigEntries, McpConfigServer } from '../protocol/McpConfigInput.js';
import { McpServerName } from '../protocol/McpServerName.js';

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
} as const;

/** Allowed values derive from the current runtime mapping. */
export type McpServerTransport = (typeof McpServerTransport)[keyof typeof McpServerTransport];

/**
 * One MCP server saved in a connector's `/mcp`.
 *
 * @remarks
 * Only the name the person chose, how it is reached and whether it is turned on. Commands, arguments, addresses,
 * headers, environment values and sign-in state never appear here.
 */
export interface McpServerSummary {
    readonly name: string;
    readonly transport: McpServerTransport;
    readonly enabled: boolean;
}

/** Derives and validates the account-visible summary of a saved MCP catalog. */
export class McpServerSummaries {
    /**
     * The summary of a validated catalog, ordered by name.
     *
     * @param entries - Servers read by `McpConfigInput.read`
     * @returns One summary per server
     */
    public static of(entries: McpConfigEntries): readonly McpServerSummary[] {
        return Object.freeze(
            Object.entries(entries)
                .map(([name, server]: readonly [string, McpConfigServer]): McpServerSummary =>
                    Object.freeze({
                        name,
                        transport: this.#transport(server),
                        enabled: server.enabled !== false && server.disabled !== true,
                    }),
                )
                .sort((left: McpServerSummary, right: McpServerSummary): number =>
                    left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
                ),
        );
    }

    /**
     * Validates a reported summary list.
     *
     * @throws {Error} When an entry is malformed, a name repeats or the list exceeds the catalog bound
     */
    public static read(raw: unknown): readonly McpServerSummary[] {
        const servers: readonly McpServerSummary[] = Object.freeze(
            Boundary.array(raw, McpServerName.catalogLimit).map(
                (entry: unknown): McpServerSummary => {
                    const value: Readonly<Record<string, unknown>> = Boundary.record(entry, [
                        'name',
                        'transport',
                        'enabled',
                    ]);
                    const transport: McpServerTransport | undefined = Object.values(
                        McpServerTransport,
                    ).find(
                        (candidate: McpServerTransport): boolean =>
                            candidate === value['transport'],
                    );
                    if (transport === undefined) {
                        throw new Error('Unsupported MCP server transport');
                    }
                    return Object.freeze({
                        name: McpServerName.read(value['name']),
                        transport,
                        enabled: Boundary.boolean(value['enabled']),
                    });
                },
            ),
        );
        if (
            new Set(servers.map((server: McpServerSummary): string => server.name)).size !==
            servers.length
        ) {
            throw new Error('Duplicate MCP server name');
        }
        return servers;
    }

    static #transport(server: McpConfigServer): McpServerTransport {
        if ('command' in server) {
            return McpServerTransport.Stdio;
        }
        if (server.transport === 'sse') {
            return McpServerTransport.Sse;
        }
        return server.transport === 'ws' || /^wss?:/iu.test(server.url)
            ? McpServerTransport.WebSocket
            : McpServerTransport.Http;
    }
}
