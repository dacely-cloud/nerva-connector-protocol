// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
/**
 * The prompt-fact transcript the account service and every prompt renderer hash identically.
 *
 * @remarks
 * The service answers a conditional context check by comparing this version with the one a renderer holds, so both
 * sides must normalize the same facts byte for byte. Browser-compatible APIs keep it usable in every consumer.
 */
export class ConnectorContextFingerprint {
    /** Inputs have already passed their inventory boundary; sorting prevents page or device enumeration churn. */
    static normalize(entries) {
        if (entries.length > 128 ||
            new Set(entries.map((entry) => entry.enrollment.id)).size !== entries.length) {
            throw new Error('Invalid connector context inventory bound');
        }
        return [...entries]
            .sort((left, right) => this.#compare(left.enrollment.id, right.enrollment.id))
            .map((entry) => {
            const mcpServers = entry.specification?.mcpServers;
            return {
                metadata: {
                    enrollmentId: entry.enrollment.id,
                    environmentId: entry.enrollment.environmentId,
                    name: entry.enrollment.name,
                    presence: entry.presence,
                    specification: this.#specification(entry.specification),
                    host: entry.host === null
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
                instructionsRevision: entry.instructions.length === 0 ? null : entry.instructionsRevision,
                ...(mcpServers === undefined
                    ? {}
                    : {
                        mcpServers: mcpServers
                            .map((server) => ({
                            name: server.name,
                            transport: server.transport,
                            enabled: server.enabled,
                        }))
                            .sort((left, right) => this.#compare(left.name, right.name)),
                    }),
            };
        });
    }
    /** Exact UTF-8 JSON is the sole version input; presentation escaping remains a separate deterministic step. */
    static payload(entries) {
        return JSON.stringify(this.normalize(entries));
    }
    /** SHA-256 uses the shared web platform API in Node and browser consumers. */
    static async version(entries) {
        const bytes = new TextEncoder().encode(this.payload(entries));
        const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), (value) => value.toString(16).padStart(2, '0')).join('');
    }
    static #specification(specification) {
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
                    .map((gpu) => ({
                    id: gpu.id.toLowerCase(),
                    vendor: gpu.vendor,
                    model: gpu.model,
                    totalVramBytes: gpu.totalVramBytes,
                }))
                    .sort((left, right) => this.#compare(left.id, right.id)),
            };
    }
    static #compare(left, right) {
        return left < right ? -1 : left > right ? 1 : 0;
    }
}
