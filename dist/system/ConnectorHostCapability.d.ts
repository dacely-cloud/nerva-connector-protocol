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
    /** A prepared, authorized host or rooted read or create can use the file transfer channel. */
    readonly FileDownload: 'file-download';
    /** A host create on the file transfer channel can name the contents of a file it replaces. */
    readonly FileReplace: 'file-replace';
    /** One host operation can prepare many files for the transfer channel, each checked by itself. */
    readonly FileBatch: 'file-batch';
    /**
     * A prepared file waits for its offer for as long as the connection lives, and every offer read before its expiry
     * is answered: with the opening, or with a signed refusal if this connector holds no preparation for it. Without
     * this entry a preparation ends after `ConnectorHostStdioLimits.permitMs`, and a later offer stays unanswered.
     */
    readonly FileOfferAnswer: 'file-offer-answer';
    /**
     * The connector's installed updater can be asked over the device connection to look for a release now. The request
     * names no version and no address; the updater looks only where it always does and accepts only what it always does.
     */
    readonly UpdateCheck: 'update-check';
    /**
     * A verified update is ready on the computer and installs when the work running there is done. This entry comes and
     * goes with the update; a connector without it lacks nothing.
     */
    readonly UpdateWaiting: 'update-waiting';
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
