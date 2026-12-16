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
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostStdioControllerKind =
    (typeof ConnectorHostStdioControllerKind)[keyof typeof ConnectorHostStdioControllerKind];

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
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostStdioDeviceKind =
    (typeof ConnectorHostStdioDeviceKind)[keyof typeof ConnectorHostStdioDeviceKind];

/** The two output streams of a host process; each has its own absolute byte offsets. */
export const ConnectorHostStdioStream = {
    Stdout: 'stdout',
    Stderr: 'stderr',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostStdioStream =
    (typeof ConnectorHostStdioStream)[keyof typeof ConnectorHostStdioStream];

/** Why a controller ends its channel; neither reason stops the process, which stays a durable host operation. */
export const ConnectorHostStdioCloseReason = {
    /** The controller lets go and the process keeps running, so a later holder may open a new channel to it. */
    Detach: 'detach',
    /** The controller has finished with the process and is about to stop or release it durably. */
    Done: 'done',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostStdioCloseReason =
    (typeof ConnectorHostStdioCloseReason)[keyof typeof ConnectorHostStdioCloseReason];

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
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostStdioClosedReason =
    (typeof ConnectorHostStdioClosedReason)[keyof typeof ConnectorHostStdioClosedReason];

/** How a host process ended abnormally, as the device observed it; never proof that it had no effects. */
export const ConnectorHostProcessFailure = {
    Launch: 'launch',
    Timeout: 'timeout',
    Cancelled: 'cancelled',
    Signal: 'signal',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostProcessFailure =
    (typeof ConnectorHostProcessFailure)[keyof typeof ConnectorHostProcessFailure];

/**
 * The private authority's grant of one stdio channel to one started host process.
 *
 * @remarks
 * The authority issues it only to the account that owns the environment, while the device lease is current and its
 * profile grants `process_read` and `process_write` at `grantRevision`, and only for a successfully completed
 * `process_start` original whose result named `processId`. It binds the controller's channel key, so the account
 * API, relays and edge only carry frames they can neither forge nor alter. It lasts at most
 * {@link ConnectorHostStdioLimits.permitMs} and is replaced by `renew`.
 */
export interface ConnectorHostStdioPermitBody {
    readonly authorityId: string;
    /** 32 random bytes, canonical base64url, naming this channel on every frame. */
    readonly channelId: string;
    /**
     * Positive counter of opens for this start, increased by the authority at each open and kept by renewals.
     *
     * @remarks
     * The device accepts an open only when its generation exceeds every generation it has seen for the process, and
     * closes the older channel as superseded.
     */
    readonly generation: bigint;
    readonly environmentId: string;
    readonly enrollmentId: string;
    readonly slot: number;
    /** The device lease the permit was issued on; a renewal may name the lease that replaced it. */
    readonly leaseId: string;
    /** The enrolled composite identity that signs every device frame. */
    readonly devicePublicKey: string;
    readonly accountSha256: string;
    readonly grantId: string;
    readonly grantRevision: bigint;
    readonly startJobId: string;
    readonly startSequence: bigint;
    readonly startRequestHash: string;
    readonly startResponseHash: string;
    readonly processId: string;
    /** The controller's composite channel key that signs every controller frame; never the device key. */
    readonly controllerPublicKey: string;
    /** Most stdin bytes the controller may send beyond the device's acknowledged stdin offset. */
    readonly stdinWindowBytes: bigint;
    /** Most output bytes, summed over both streams, the device may send beyond the credited offsets. */
    readonly outputWindowBytes: bigint;
    readonly issuedAtMs: bigint;
    /** At most {@link ConnectorHostStdioLimits.permitMs} after issue and never after the device lease expires. */
    readonly expiresAtMs: bigint;
}

/** A channel permit with the authority's composite signature under `authority:host:stdio:permit`. */
export interface ConnectorHostStdioPermit extends ConnectorHostStdioPermitBody {
    readonly signature: string;
}

/**
 * Fields every stdio frame carries before its kind-specific body.
 *
 * @remarks
 * `seq` counts the frames one side sent on this channel generation: the first frame is 1 and each next frame is
 * exactly one more, so a receiver closes the channel on a gap, a repeat or a reordering. `issuedAtMs` is the
 * sender's clock; a receiver refuses a frame older than {@link ConnectorHostStdioLimits.frameAgeMs} or issued more
 * than {@link ConnectorHostStdioLimits.clockLeadMs} ahead of its own clock.
 */
export interface ConnectorHostStdioFrameHeader {
    readonly channelId: string;
    readonly generation: bigint;
    readonly seq: bigint;
    readonly issuedAtMs: bigint;
    readonly signature: string;
}

/** Output offsets on both streams. */
export interface ConnectorHostStdioOffsets {
    readonly stdout: bigint;
    readonly stderr: bigint;
}

/**
 * Attaches the controller to the permit's process; always the first controller frame, with `seq` 1.
 *
 * @remarks
 * The device verifies the permit, authorizes `process_read` and `process_write` against its grant, checks that the
 * process exists, and answers with `opened` or `closed`. Output delivery starts at `resume`, or at each stream's
 * current end when `resume` is null. A resume offset older than the stream's retained offset is answered with
 * `lost`; one beyond the stream's end offset is invalid. The output credit starts at the delivery start offsets.
 */
export interface ConnectorHostStdioOpen extends ConnectorHostStdioFrameHeader {
    readonly kind: typeof ConnectorHostStdioControllerKind.Open;
    readonly permit: ConnectorHostStdioPermit;
    /** The highest stdin offset the controller has seen acknowledged; the device refuses one it never accepted. */
    readonly stdinOffset: bigint;
    readonly resume: ConnectorHostStdioOffsets | null;
}

/**
 * Stdin bytes at an absolute offset, delivered exactly once.
 *
 * @remarks
 * Bytes before the device's accepted stdin offset are duplicates and are only acknowledged, an overlap writes just
 * its new suffix, and an offset after the accepted offset is a gap that closes the channel as invalid. The controller
 * keeps `offset` plus the byte count within `stdinWindowBytes` of the latest acknowledged stdin offset. `end` closes
 * stdin after these bytes; empty bytes are allowed only with `end`.
 */
export interface ConnectorHostStdioInput extends ConnectorHostStdioFrameHeader {
    readonly kind: typeof ConnectorHostStdioControllerKind.Input;
    readonly offset: bigint;
    /** Canonical padded base64 of at most {@link ConnectorHostStdioLimits.payloadBytes} raw bytes. */
    readonly bytesBase64: string;
    readonly end: boolean;
}

/**
 * Every output byte before these offsets has been delivered, so the device may send up to `outputWindowBytes` beyond
 * them, summed over both streams.
 *
 * @remarks
 * Credited offsets never decrease and never pass the offsets the device has sent. The controller sends a credit once
 * at least half of the window has been consumed.
 */
export interface ConnectorHostStdioCredit extends ConnectorHostStdioFrameHeader {
    readonly kind: typeof ConnectorHostStdioControllerKind.Credit;
    readonly stdoutOffset: bigint;
    readonly stderrOffset: bigint;
}

/**
 * Replaces the channel's permit before it expires.
 *
 * @remarks
 * The new permit keeps every binding of the current one except its lease, issue time and expiry (see
 * `ConnectorHostStdioCodec.renewal`). The controller sends it every {@link ConnectorHostStdioLimits.renewAfterMs},
 * each time after its own authority check passed.
 */
export interface ConnectorHostStdioRenew extends ConnectorHostStdioFrameHeader {
    readonly kind: typeof ConnectorHostStdioControllerKind.Renew;
    readonly permit: ConnectorHostStdioPermit;
}

/** Ends the channel; the device answers `closed` with reason `requested` and the process keeps its state. */
export interface ConnectorHostStdioClose extends ConnectorHostStdioFrameHeader {
    readonly kind: typeof ConnectorHostStdioControllerKind.Close;
    readonly reason: ConnectorHostStdioCloseReason;
}

/** Every frame a controller sends to the device on a stdio channel. */
export type ConnectorHostStdioControllerFrame =
    | ConnectorHostStdioOpen
    | ConnectorHostStdioInput
    | ConnectorHostStdioCredit
    | ConnectorHostStdioRenew
    | ConnectorHostStdioClose;

/** Fields every device frame carries; `stdinOffset` acknowledges every stdin byte before it as written. */
export interface ConnectorHostStdioDeviceHeader extends ConnectorHostStdioFrameHeader {
    readonly stdinOffset: bigint;
}

/** One stream's retained ring: bytes from `retainedOffset` up to `endOffset` can still be sent. */
export interface ConnectorHostStdioRetention {
    readonly retainedOffset: bigint;
    readonly endOffset: bigint;
}

/** The device accepted the open; always the first device frame, with `seq` 1. */
export interface ConnectorHostStdioOpened extends ConnectorHostStdioDeviceHeader {
    readonly kind: typeof ConnectorHostStdioDeviceKind.Opened;
    readonly stdout: ConnectorHostStdioRetention;
    readonly stderr: ConnectorHostStdioRetention;
    readonly running: boolean;
}

/** Non-empty output bytes of one stream at an absolute offset, exactly following the bytes sent before them. */
export interface ConnectorHostStdioOutput extends ConnectorHostStdioDeviceHeader {
    readonly kind: typeof ConnectorHostStdioDeviceKind.Output;
    readonly stream: ConnectorHostStdioStream;
    readonly offset: bigint;
    /** Canonical padded base64 of 1 to {@link ConnectorHostStdioLimits.payloadBytes} raw bytes. */
    readonly bytesBase64: string;
}

/** Acknowledges stdin when no output frame is due to carry the acknowledgment. */
export interface ConnectorHostStdioAccepted extends ConnectorHostStdioDeviceHeader {
    readonly kind: typeof ConnectorHostStdioDeviceKind.Accepted;
}

/**
 * Output at `requestedOffset` is no longer retained; the oldest byte the ring still holds is at `retainedOffset`.
 *
 * @remarks
 * Terminal. The controller reports a delivery it cannot confirm and never skips the gap.
 */
export interface ConnectorHostStdioLost extends ConnectorHostStdioDeviceHeader {
    readonly kind: typeof ConnectorHostStdioDeviceKind.Lost;
    readonly stream: ConnectorHostStdioStream;
    readonly requestedOffset: bigint;
    readonly retainedOffset: bigint;
}

/**
 * The process has ended and its complete output has been sent.
 *
 * @remarks
 * Sent once, only after the process stopped running, both streams reached end of file with totals matching every
 * byte received, and the output frames reached `stdoutFinalBytes` and `stderrFinalBytes`.
 */
export interface ConnectorHostStdioExit extends ConnectorHostStdioDeviceHeader {
    readonly kind: typeof ConnectorHostStdioDeviceKind.Exit;
    readonly exitCode: number | null;
    readonly signal: string | null;
    readonly failure: ConnectorHostProcessFailure | null;
    readonly stdoutFinalBytes: bigint;
    readonly stderrFinalBytes: bigint;
    /** Whether the owned process tree still runs; null when the platform gives no evidence either way. */
    readonly treeRunning: boolean | null;
}

/** The device ended the channel; terminal. */
export interface ConnectorHostStdioClosed extends ConnectorHostStdioDeviceHeader {
    readonly kind: typeof ConnectorHostStdioDeviceKind.Closed;
    readonly reason: ConnectorHostStdioClosedReason;
}

/** Every frame the device sends to the controller on a stdio channel. */
export type ConnectorHostStdioDeviceFrame =
    | ConnectorHostStdioOpened
    | ConnectorHostStdioOutput
    | ConnectorHostStdioAccepted
    | ConnectorHostStdioLost
    | ConnectorHostStdioExit
    | ConnectorHostStdioClosed;

/** A frame before it is signed: every field except the signature, kept per frame kind. */
export type ConnectorHostStdioUnsigned<Frame extends ConnectorHostStdioFrameHeader> =
    Frame extends ConnectorHostStdioFrameHeader ? Omit<Frame, 'signature'> : never;

/** Routes of the stdio channel; `Account` takes the environment id at `:id`. */
export const ConnectorHostStdioRoute = {
    /** Private backend route an account worker calls to obtain or renew a channel permit. */
    Permit: '/v1/connector/device/host/stdio/permit',
    /** The account API WebSocket a controller opens its channels on. */
    Account: '/v1/environments/:id/connector-host-stdio',
    /** The private hop between an account worker and the edge holding the device socket, directly or through a hub. */
    Relay: '/v1/connector/host/stdio/relay',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostStdioRoute =
    (typeof ConnectorHostStdioRoute)[keyof typeof ConnectorHostStdioRoute];

/** The exact WebSocket subprotocol each stdio socket negotiates. */
export const ConnectorHostStdioProtocol = {
    Account: 'nerva-host-stdio-v1',
    Relay: 'nerva-host-stdio-relay-v1',
} as const;

/** Allowed values derive from the current runtime mapping. */
export type ConnectorHostStdioProtocol =
    (typeof ConnectorHostStdioProtocol)[keyof typeof ConnectorHostStdioProtocol];

/**
 * Bounds of the stdio channel, separate from durable host operation limits.
 *
 * @remarks
 * A process has at most one live channel, since an open with a higher generation supersedes the older one, so the
 * channels on a device are bounded by its processes and no channel count is imposed.
 */
export class ConnectorHostStdioLimits {
    /** Most raw bytes one `input` or `output` frame carries. */
    public static readonly payloadBytes: number = 65536;
    /** Most UTF-8 bytes of one encoded frame; a full payload, its base64 and the composite signature fit it. */
    public static readonly frameBytes: number = 131072;
    /** Largest stdin window a permit may grant; at least {@link ConnectorHostStdioLimits.payloadBytes}. */
    public static readonly stdinWindowBytes: bigint = 262144n;
    /** Largest output window a permit may grant, well inside the device's four MiB ring per stream. */
    public static readonly outputWindowBytes: bigint = 1048576n;
    /** Longest permit lifetime; the device stops accepting input when it passes without a renewal. */
    public static readonly permitMs: bigint = 10000n;
    /** How long after a permit was issued the controller renews it. */
    public static readonly renewAfterMs: number = 5000;
    /** Oldest frame a receiver accepts, by the sender's `issuedAtMs`. */
    public static readonly frameAgeMs: bigint = 30000n;
    /** How far ahead of the receiver's clock a frame or permit may be issued. */
    public static readonly clockLeadMs: bigint = 5000n;
    /** Most stdio frames a device accepts per second, separate from its general inbound frame budget. */
    public static readonly framesPerSecond: number = 256;
}
