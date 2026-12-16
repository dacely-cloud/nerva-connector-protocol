// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
/**
 * Frames a controller signs with the channel key its permit binds.
 *
 * @remarks
 * `open` attaches one started process, `input` writes stdin at an absolute offset, `credit` returns output window,
 * `renew` replaces the permit before it expires and `close` ends the channel without stopping the process.
 */
export const ConnectorHostStdioControllerKind = {
    Open: 'open',
    Input: 'input',
    Credit: 'credit',
    Renew: 'renew',
    Close: 'close',
};
/**
 * Frames the device signs with its enrolled key.
 *
 * @remarks
 * `opened` answers an accepted open, `output` carries process bytes at an absolute offset, `accepted` acknowledges
 * stdin when no output is due, `lost` reports output the ring no longer holds, `exit` reports the ended process after
 * its complete output, and `closed` ends the channel. `lost` and `closed` are terminal: no frame follows them.
 */
export const ConnectorHostStdioDeviceKind = {
    Opened: 'opened',
    Output: 'output',
    Accepted: 'accepted',
    Lost: 'lost',
    Exit: 'exit',
    Closed: 'closed',
};
/** The two output streams of a host process; each has its own absolute byte offsets. */
export const ConnectorHostStdioStream = {
    Stdout: 'stdout',
    Stderr: 'stderr',
};
/** Why a controller ends its channel; neither reason stops the process, which stays a durable host operation. */
export const ConnectorHostStdioCloseReason = {
    /** The controller lets go and the process keeps running, so a later holder may open a new channel to it. */
    Detach: 'detach',
    /** The controller has finished with the process and is about to stop or release it durably. */
    Done: 'done',
};
/** Why the device ended a channel. */
export const ConnectorHostStdioClosedReason = {
    /** An open with a higher generation for the same process replaced this channel. */
    Superseded: 'superseded',
    /** The permit expired without a valid renewal. */
    Expired: 'expired',
    /** Local consent, the grant or the device lease no longer allows the channel. */
    Revoked: 'revoked',
    /** The process was released after its exit had been sent. */
    Released: 'released',
    /** The process was stopped. */
    Stopped: 'stopped',
    /** A window, frame rate or frame size bound was exceeded. */
    Limit: 'limit',
    /** A frame broke the protocol: a bad signature, sequence, offset, permit or channel binding. */
    Invalid: 'invalid',
    /** The device answers a controller `close`. */
    Requested: 'requested',
};
/** How a host process ended abnormally, as the device observed it; never proof that it had no effects. */
export const ConnectorHostProcessFailure = {
    Launch: 'launch',
    Timeout: 'timeout',
    Cancelled: 'cancelled',
    Signal: 'signal',
};
/** Routes of the stdio channel; `Account` takes the environment id at `:id`. */
export const ConnectorHostStdioRoute = {
    /** Private backend route an account worker calls to obtain or renew a channel permit. */
    Permit: '/v1/connector/device/host/stdio/permit',
    /** The account API WebSocket a controller opens its channels on. */
    Account: '/v1/environments/:id/connector-host-stdio',
    /** The private hop between an account worker and the edge holding the device socket, directly or through a hub. */
    Relay: '/v1/connector/host/stdio/relay',
};
/** The exact WebSocket subprotocol each stdio socket negotiates. */
export const ConnectorHostStdioProtocol = {
    Account: 'nerva-host-stdio-v1',
    Relay: 'nerva-host-stdio-relay-v1',
};
/**
 * Bounds of the stdio channel, separate from durable host operation limits.
 *
 * @remarks
 * A process has at most one live channel, since an open with a higher generation supersedes the older one, so the
 * channels on a device are bounded by its processes and no channel count is imposed.
 */
export class ConnectorHostStdioLimits {
    /** Most raw bytes one `input` or `output` frame carries. */
    static payloadBytes = 65536;
    /** Most UTF-8 bytes of one encoded frame; a full payload, its base64 and the composite signature fit it. */
    static frameBytes = 131072;
    /** Largest stdin window a permit may grant; at least {@link ConnectorHostStdioLimits.payloadBytes}. */
    static stdinWindowBytes = 262144n;
    /** Largest output window a permit may grant, well inside the device's four MiB ring per stream. */
    static outputWindowBytes = 1048576n;
    /** Longest permit lifetime; the device stops accepting input when it passes without a renewal. */
    static permitMs = 10000n;
    /** How long after a permit was issued the controller renews it. */
    static renewAfterMs = 5000;
    /** Oldest frame a receiver accepts, by the sender's `issuedAtMs`. */
    static frameAgeMs = 30000n;
    /** How far ahead of the receiver's clock a frame or permit may be issued. */
    static clockLeadMs = 5000n;
    /** Most stdio frames a device accepts per second, separate from its general inbound frame budget. */
    static framesPerSecond = 256;
}
