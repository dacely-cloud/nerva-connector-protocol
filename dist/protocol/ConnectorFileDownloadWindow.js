// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { ConnectorHostStdioLimits } from './ConnectorHostStdio.js';
/**
 * Grant only on reader demand. Start with the transport's ordinary output window and return
 * credit as its first half drains. When the reader drains that half faster than a round trip,
 * include those consumed bytes in the next window to keep the link busy during replenishment.
 */
export class ConnectorFileDownloadWindow {
    #window = ConnectorHostStdioLimits.outputWindowBytes;
    #credited = 0n;
    #drained = 0n;
    #received = 0n;
    #issued = 0n;
    #roundTrip;
    #waitingSince;
    #probes = [];
    #nowNs;
    /** Use a caller-owned monotonic clock in nanoseconds for the lifetime of this transfer. */
    constructor(nowNs) {
        this.#nowNs = nowNs;
    }
    /** Exclusive byte offset up to which the sender may proceed without further sink demand. */
    get credited() {
        return this.#credited;
    }
    /**
     * Record the exclusive byte offset at the end of the latest frame.
     *
     * @remarks
     * The first byte enabled by a grant gives a round-trip measurement in nanoseconds.
     * Time spent waiting for that byte is excluded from the consumer's drain time.
     *
     * @throws If the end offset repeats, regresses or exceeds the granted credit.
     */
    received(end) {
        if (end <= this.#received || end > this.#credited) {
            throw new Error('Connector file data exceeded its credit or repeated an offset');
        }
        this.#received = end;
        const probe = this.#probes[0];
        if (probe === undefined || end <= probe.previous) {
            return;
        }
        const now = this.#nowNs();
        const elapsed = now - probe.sent;
        if (this.#roundTrip === undefined) {
            this.#issued = now;
            this.#roundTrip = elapsed;
        }
        else if (elapsed > 0n && elapsed < this.#roundTrip) {
            this.#roundTrip = elapsed;
        }
        if (this.#waitingSince !== undefined) {
            const idle = now - this.#waitingSince;
            this.#issued += idle;
            if (idle > this.#roundTrip) {
                this.#roundTrip = idle;
            }
            this.#waitingSince = undefined;
        }
        this.#probes.shift();
    }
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
    demand(consumed, size) {
        if (consumed < this.#drained || consumed > this.#received || size < this.#credited) {
            throw new Error('Invalid connector file consumption offset');
        }
        if (this.#roundTrip !== undefined && consumed === this.#probes[0]?.previous) {
            this.#waitingSince ??= this.#nowNs();
        }
        const drained = consumed - this.#drained;
        if (this.#credited === size || (this.#credited !== 0n && drained * 2n < this.#window)) {
            return undefined;
        }
        const now = this.#nowNs();
        if (this.#roundTrip !== undefined) {
            const elapsed = now - this.#issued;
            if (elapsed < this.#roundTrip) {
                this.#window += drained;
            }
            else if (this.#roundTrip > 0n) {
                const overlap = (drained * this.#roundTrip + elapsed - 1n) / elapsed;
                const next = drained + overlap;
                this.#window =
                    next < ConnectorHostStdioLimits.outputWindowBytes
                        ? ConnectorHostStdioLimits.outputWindowBytes
                        : next;
            }
        }
        this.#probes.push({ previous: this.#credited, sent: now });
        this.#issued = now;
        if (this.#waitingSince !== undefined) {
            this.#waitingSince = now;
        }
        this.#drained = consumed;
        const end = consumed + this.#window;
        this.#credited = end < size ? end : size;
        return this.#credited;
    }
}
