// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import type {
    ConnectorHostInventoryView,
    ConnectorInventoryView,
    ConnectorPresence,
} from './ConnectorInventory.js';
import type {
    GpuInventoryState,
    GpuSpecification,
    GpuVendor,
    SystemPlatform,
    SystemSpecification,
} from '../system/SystemSpecification.js';
import type { McpServerSummary } from '../system/McpServerSummary.js';

/** Only facts rendered in the standing connector prompt participate in its portable fingerprint. */
export interface ConnectorContextRecord {
    readonly metadata: ConnectorContextMetadata;
    readonly instructions: string;
    readonly instructionsRevision: string | null;
    /**
     * Servers saved in the connector's `/mcp`, ordered by name.
     *
     * @remarks
     * Present only when the connector reports them, so a record from an older connector keeps its earlier transcript.
     */
    readonly mcpServers?: readonly McpServerSummary[];
}

/** Public connector facts exclude private paths, credentials and mutable sampling clocks. */
export interface ConnectorContextMetadata {
    readonly enrollmentId: string;
    readonly environmentId: string;
    readonly name: string;
    readonly presence: ConnectorPresence;
    readonly specification: ConnectorContextSpecification | null;
    readonly host: ConnectorHostInventoryView | null;
}

/** Stable capacity and hardware identity change the prompt; current free capacity does not. */
export interface ConnectorContextSpecification {
    readonly platform: SystemPlatform;
    readonly architecture: string;
    readonly osRelease: string;
    readonly cpuModel: string;
    readonly logicalCpuCount: number;
    readonly totalMemoryBytes: string;
    readonly gpuState: GpuInventoryState;
    readonly gpus: readonly ConnectorContextGpu[];
}

/** GPU case and enumeration order are normalized identically by the service and prompt renderer. */
export interface ConnectorContextGpu {
    readonly id: string;
    readonly vendor: GpuVendor;
    readonly model: string;
    readonly totalVramBytes: string | null;
}

/**
 * The prompt-fact transcript the account service and every prompt renderer hash identically.
 *
 * @remarks
 * The service answers a conditional context check by comparing this version with the one a renderer holds, so both
 * sides must normalize the same facts byte for byte. Browser-compatible APIs keep it usable in every consumer.
 */
export class ConnectorContextFingerprint {
    /** Inputs have already passed their inventory boundary; sorting prevents page or device enumeration churn. */
    public static normalize<Integer extends bigint | string>(
        entries: readonly ConnectorInventoryView<Integer>[],
    ): readonly ConnectorContextRecord[] {
        if (
            entries.length > 128 ||
            new Set(
                entries.map(
                    (entry: ConnectorInventoryView<Integer>): string => entry.enrollment.id,
                ),
            ).size !== entries.length
        ) {
            throw new Error('Invalid connector context inventory bound');
        }
        return [...entries]
            .sort(
                (
                    left: ConnectorInventoryView<Integer>,
                    right: ConnectorInventoryView<Integer>,
                ): number => this.#compare(left.enrollment.id, right.enrollment.id),
            )
            .map((entry: ConnectorInventoryView<Integer>): ConnectorContextRecord => {
                const mcpServers: readonly McpServerSummary[] | undefined =
                    entry.specification?.mcpServers;
                return {
                    metadata: {
                        enrollmentId: entry.enrollment.id,
                        environmentId: entry.enrollment.environmentId,
                        name: entry.enrollment.name,
                        presence: entry.presence,
                        specification: this.#specification(entry.specification),
                        host:
                            entry.host === null
                                ? null
                                : {
                                      grantId: entry.host.grantId,
                                      grantRevision: entry.host.grantRevision,
                                      enabled: entry.host.enabled,
                                      platform: entry.host.platform,
                                      tools: [...entry.host.tools].sort(),
                                  },
                    },
                    instructions: entry.instructions,
                    instructionsRevision:
                        entry.instructions.length === 0 ? null : entry.instructionsRevision,
                    ...(mcpServers === undefined
                        ? {}
                        : {
                              mcpServers: mcpServers
                                  .map((server: McpServerSummary): McpServerSummary => ({
                                      name: server.name,
                                      transport: server.transport,
                                      enabled: server.enabled,
                                  }))
                                  .sort((left: McpServerSummary, right: McpServerSummary): number =>
                                      this.#compare(left.name, right.name),
                                  ),
                          }),
                };
            });
    }

    /** Exact UTF-8 JSON is the sole version input; presentation escaping remains a separate deterministic step. */
    public static payload<Integer extends bigint | string>(
        entries: readonly ConnectorInventoryView<Integer>[],
    ): string {
        return JSON.stringify(this.normalize(entries));
    }

    /** SHA-256 uses the shared web platform API in Node and browser consumers. */
    public static async version<Integer extends bigint | string>(
        entries: readonly ConnectorInventoryView<Integer>[],
    ): Promise<string> {
        const bytes: Uint8Array<ArrayBuffer> = new TextEncoder().encode(this.payload(entries));
        const digest: ArrayBuffer = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), (value: number): string =>
            value.toString(16).padStart(2, '0'),
        ).join('');
    }

    static #specification(
        specification: SystemSpecification | null,
    ): ConnectorContextSpecification | null {
        return specification === null
            ? null
            : {
                  platform: specification.platform,
                  architecture: specification.architecture,
                  osRelease: specification.osRelease,
                  cpuModel: specification.cpuModel,
                  logicalCpuCount: specification.logicalCpuCount,
                  totalMemoryBytes: specification.totalMemoryBytes,
                  gpuState: specification.gpuState,
                  gpus: specification.gpus
                      .map((gpu: GpuSpecification): ConnectorContextGpu => ({
                          id: gpu.id.toLowerCase(),
                          vendor: gpu.vendor,
                          model: gpu.model,
                          totalVramBytes: gpu.totalVramBytes,
                      }))
                      .sort((left: ConnectorContextGpu, right: ConnectorContextGpu): number =>
                          this.#compare(left.id, right.id),
                      ),
              };
    }

    static #compare(left: string, right: string): number {
        return left < right ? -1 : left > right ? 1 : 0;
    }
}
