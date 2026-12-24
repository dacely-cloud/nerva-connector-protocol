/** Optional host-operation behaviour a connector supports beyond the base contract. */
export declare const ConnectorHostCapability: {
    /**
     * `process_read` accepts `waitMs`, and `process_write` accepts `awaitOutputMs` with output offsets and returns the
     * output its input produced, each waiting at most `ConnectorHostLimits.outputWaitMs`.
     */
    readonly ProcessOutputWait: 'process-output-wait';
    /**
     * `process_read` and a waited `process_write` accept `maximumBytes` up to `ConnectorHostLimits.outputBytes` per
     * stream; see `ConnectorHostArgumentContracts.pairedWide`.
     */
    readonly ProcessOutputWide: 'process-output-wide';
    /**
     * The connector serves streaming stdio channels for started processes; see `ConnectorHostStdioRoute` and
     * `ConnectorHostStdioLimits`.
     */
    readonly ProcessStdioChannel: 'process-stdio-channel';
    /**
     * `file_write` accepts mode `finish`, which completes, checks and publishes a staged file in one operation, and
     * `file_read` accepts `metadata`, which adds the file's own metadata to the answer.
     */
    readonly FileFinish: 'file-finish';
};
/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostCapability = (typeof ConnectorHostCapability)[keyof typeof ConnectorHostCapability];
/** Reads a connector's reported capability list. */
export declare class ConnectorHostCapabilities {
    /** Most entries one report may carry. */
    static readonly limit: number;
    /**
     * The known capabilities in a report, in report order.
     *
     * @remarks
     * Entries a newer connector reports and this reader does not know are dropped rather than refused, so a new
     * capability never makes an older reader reject the whole report.
     *
     * @throws {Error} When the report is not a bounded list of short lowercase names, or a name repeats
     */
    static read(raw: unknown): readonly ConnectorHostCapability[];
}
