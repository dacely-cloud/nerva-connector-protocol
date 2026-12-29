// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
/** Existing host grants and scoped file roots are separate transfer authorities. */
export const ConnectorFileDownloadSourceKind = {
    Host: 'host',
    Root: 'root',
};
/** Text controls on a dedicated ordered socket. Each binary message is unmodified file data. */
export const ConnectorFileDownloadKind = {
    Permit: 'permit',
    Credit: 'credit',
    Commit: 'commit',
    Opened: 'opened',
    Receipt: 'receipt',
    Failed: 'failed',
};
/** Public failure information is limited to a destination that is not in the expected state. */
export const ConnectorFileDownloadFailure = {
    /** A new file's name is taken. */
    Exists: 'exists',
    /** The file to replace is missing or holds other contents. */
    Changed: 'changed',
    /** The destination already holds exactly the approved size and contents. Nothing was written. */
    Present: 'present',
};
/** All routes are relative to an existing authenticated origin. Device uses the existing tunnel. */
export const ConnectorFileDownloadRoute = {
    Account: '/v1/environments/:id/connector-file-download',
    Device: '/v1/connector/tunnel',
    Relay: '/v1/connector/file-download/relay',
    Permit: '/v1/connector/device/file-download/permit',
};
/** HTTP upgrades must negotiate the subprotocol for their exact hop. */
export const ConnectorFileDownloadProtocol = {
    Account: 'nerva-file-download-v1',
    Device: 'nerva-file-download-device-v1',
    Relay: 'nerva-file-download-relay-v1',
};
