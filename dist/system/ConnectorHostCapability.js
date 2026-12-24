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
    /**
     * `file_write` accepts mode `finish`, which completes, checks and publishes a staged file in one operation, and
     * `file_read` accepts `metadata`, which adds the file's own metadata to the answer.
     */
    FileFinish: 'file-finish',
};
/** Reads a connector's reported capability list. */
export class ConnectorHostCapabilities {
    /** Most entries one report may carry. */
    static limit = 32;
    /**
     * The known capabilities in a report, in report order.
     *
     * @remarks
     * Entries a newer connector reports and this reader does not know are dropped rather than refused, so a new
     * capability never makes an older reader reject the whole report.
     *
     * @throws {Error} When the report is not a bounded list of short lowercase names, or a name repeats
     */
    static read(raw) {
        const names = Boundary.array(raw, this.limit).map((entry) => {
            if (typeof entry !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/u.test(entry)) {
                throw new Error('Invalid connector host capability');
            }
            return entry;
        });
        if (new Set(names).size !== names.length) {
            throw new Error('Duplicate connector host capability');
        }
        const known = Object.values(ConnectorHostCapability);
        return Object.freeze(names.filter((name) => known.includes(name)));
    }
}
