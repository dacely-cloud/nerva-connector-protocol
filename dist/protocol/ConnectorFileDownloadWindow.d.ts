/**
 * Grant only on reader demand. Start with the transport's ordinary output window and return
 * credit as its first half drains. When the reader drains that half faster than a round trip,
 * include those consumed bytes in the next window to keep the link busy during replenishment.
 */
export declare class ConnectorFileDownloadWindow {
    #private;
    /** Use a caller-owned monotonic clock in nanoseconds for the lifetime of this transfer. */
    constructor(nowNs: () => bigint);
    /** Exclusive byte offset up to which the sender may proceed without further sink demand. */
    get credited(): bigint;
    /**
     * Record the exclusive byte offset at the end of the latest frame.
     *
     * @remarks
     * The first byte enabled by a grant gives a round-trip measurement in nanoseconds.
     * Time spent waiting for that byte is excluded from the consumer's drain time.
     *
     * @throws If the end offset repeats, regresses or exceeds the granted credit.
     */
    received(end: bigint): void;
    /**
     * Return the next exclusive byte offset when the reader needs more data.
     *
     * @remarks
     * A burst can grow the window only by the bytes actually consumed. For a slower reader
     * the window accounts for the last drain and the estimated demand during replenishment.
     *
     * @param consumed - Cumulative bytes accepted by the destination.
     * @param size - Exact source length in bytes from the signed opening.
     * @returns The new offset or undefined when the existing grant is sufficient.
     */
    demand(consumed: bigint, size: bigint): bigint | undefined;
}
