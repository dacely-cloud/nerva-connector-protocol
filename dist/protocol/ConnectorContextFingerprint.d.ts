import type { ConnectorHostInventoryView, ConnectorInventoryView, ConnectorPresence } from './ConnectorInventory.js';
import type { GpuInventoryState, GpuVendor, SystemPlatform } from '../system/SystemSpecification.js';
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
export declare class ConnectorContextFingerprint {
    #private;
    /** Inputs have already passed their inventory boundary; sorting prevents page or device enumeration churn. */
    static normalize<Integer extends bigint | string>(entries: readonly ConnectorInventoryView<Integer>[]): readonly ConnectorContextRecord[];
    /** Exact UTF-8 JSON is the sole version input; presentation escaping remains a separate deterministic step. */
    static payload<Integer extends bigint | string>(entries: readonly ConnectorInventoryView<Integer>[]): string;
    /** SHA-256 uses the shared web platform API in Node and browser consumers. */
    static version<Integer extends bigint | string>(entries: readonly ConnectorInventoryView<Integer>[]): Promise<string>;
}
