// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { Boundary } from '../protocol/Boundary.js';

/** Optional host-operation behaviour a connector supports beyond the base contract. */
export const ConnectorHostCapability = {
    /**
     * `process_read` accepts `waitMs`, and `process_write` accepts `awaitOutputMs` with output offsets and returns the
     * output its input produced, each waiting at most `ConnectorHostLimits.outputWaitMs`.
     */
    ProcessOutputWait: 'process-output-wait',
    /**
     * `process_read` and a waited `process_write` accept `maximumBytes` up to `ConnectorHostLimits.outputBytes` per
     * stream; see `ConnectorHostArgumentContracts.pairedWide`.
     */
    ProcessOutputWide: 'process-output-wide',
    /**
     * The connector serves streaming stdio channels for started processes; see `ConnectorHostStdioRoute` and
     * `ConnectorHostStdioLimits`.
     */
    ProcessStdioChannel: 'process-stdio-channel',
    /** A prepared, authorized host or rooted read or create can use the file transfer channel. */
    FileDownload: 'file-download',
    /** A host create on the file transfer channel can name the contents of a file it replaces. */
    FileReplace: 'file-replace',
    /** One host operation can prepare many files for the transfer channel, each checked by itself. */
    FileBatch: 'file-batch',
    /**
     * A prepared file waits for its offer for as long as the connection lives, and every offer read before its expiry
     * is answered: with the opening, or with a signed refusal if this connector holds no preparation for it. Without
     * this entry a preparation ends after `ConnectorHostStdioLimits.permitMs`, and a later offer stays unanswered.
     */
    FileOfferAnswer: 'file-offer-answer',
    /**
     * The connector's installed updater can be asked over the device connection to look for a release now. The request
     * names no version and no address; the updater looks only where it always does and accepts only what it always does.
     */
    UpdateCheck: 'update-check',
    /**
     * A verified update is ready on the computer and installs when the work running there is done. This entry comes and
     * goes with the update; a connector without it lacks nothing.
     */
    UpdateWaiting: 'update-waiting',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostCapability =
    (typeof ConnectorHostCapability)[keyof typeof ConnectorHostCapability];

/** Reads a connector's reported capability list. */
export class ConnectorHostCapabilities {
    /** Most entries one report may carry. */
    public static readonly limit: number = 32;

    /**
     * The known capabilities in a report, in report order.
     *
     * @remarks
     * Entries a newer connector reports and this reader does not know are dropped rather than refused, so a new
     * capability never makes an older reader reject the whole report.
     *
     * @throws {Error} When the report is not a bounded list of short lowercase names, or a name repeats
     */
    public static read(raw: unknown): readonly ConnectorHostCapability[] {
        const names: readonly string[] = Boundary.array(raw, this.limit).map(
            (entry: unknown): string => {
                if (typeof entry !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/u.test(entry)) {
                    throw new Error('Invalid connector host capability');
                }
                return entry;
            },
        );
        if (new Set(names).size !== names.length) {
            throw new Error('Duplicate connector host capability');
        }
        const known: readonly string[] = Object.values(ConnectorHostCapability);
        return Object.freeze(
            names.filter((name: string): name is ConnectorHostCapability => known.includes(name)),
        );
    }
}
