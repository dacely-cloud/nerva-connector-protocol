// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import type { ConnectorHostErrorCode } from './ConnectorHost.js';

/** Existing host grants and scoped file roots are separate transfer authorities. */
export const ConnectorFileDownloadSourceKind = {
    Host: 'host',
    Root: 'root',
} as const;

/** The two supported source authorities, derived from the wire discriminants. */
export type ConnectorFileDownloadSourceKind =
    (typeof ConnectorFileDownloadSourceKind)[keyof typeof ConnectorFileDownloadSourceKind];

/** The path is native to the enrolled computer. The revision stays canonical decimal text. */
export interface ConnectorFileDownloadHost {
    readonly kind: typeof ConnectorFileDownloadSourceKind.Host;
    readonly path: string;
    readonly grantId: string;
    readonly grantRevision: string;
}

/** The path is relative to the permitted root. Authorization carries the complete canonical descriptor. */
export interface ConnectorFileDownloadRoot {
    readonly kind: typeof ConnectorFileDownloadSourceKind.Root;
    readonly path: string;
    readonly rootId: string;
    readonly policySha256: string;
    readonly authorization: string;
}

/** Only the selected authority and its corresponding path can be requested. */
export type ConnectorFileDownloadSource = ConnectorFileDownloadHost | ConnectorFileDownloadRoot;

/** Signed write intent. The exact byte count remains decimal text in jobs and permits. */
export interface ConnectorFileTransferWrite {
    /** Canonical nonnegative decimal byte count, including zero for an empty file. */
    readonly size: string;
    /** Lowercase SHA-256 of the complete staged contents. */
    readonly sha256: string;
    /**
     * Lowercase SHA-256 of the present contents this write replaces. Absent for a new file.
     *
     * @remarks
     * Only a host path accepts it, and only while the grant also allows renaming. The device
     * compares the named file before the first byte and its generation again before an atomic
     * rename, and keeps its permissions. Another program that writes between that last look and
     * the rename is replaced unseen.
     */
    readonly replaces?: string;
}

/** The connector path is the source on reads and the destination on writes. */
interface ConnectorFileTransferTarget {
    readonly environmentId: string;
    readonly bindingSha256: string;
    readonly source: ConnectorFileDownloadSource;
}

/** A read uses the original wire format and carries no mutation fields. */
export interface ConnectorFileDownloadRead extends ConnectorFileTransferTarget {
    readonly write?: never;
}

/** Write one regular file at the authorized connector path. It replaces a file only when it names its contents. */
export interface ConnectorFileUploadRequest extends ConnectorFileTransferTarget {
    readonly write: ConnectorFileTransferWrite;
}

/** Both directions use the same signed channel. Presence of the entire write intent selects upload. */
export type ConnectorFileDownloadRequest = ConnectorFileDownloadRead | ConnectorFileUploadRequest;

/**
 * First account message. A read uses a fresh random transfer ID. For a write the SDK uses
 * the SHA-256 of a fresh secret nonce so the original job also commits the release condition.
 */
export interface ConnectorFileDownloadStart {
    /** Canonical unpadded base64url, also the downloadId of the authorized preparation. */
    readonly transferId: string;
    readonly request: ConnectorFileDownloadRequest;
}

/** A permit names the successful file preparation, enrolled identity and current lease. */
export interface ConnectorFileDownloadPermitBody extends ConnectorFileDownloadStart {
    readonly authorityId: string;
    readonly accountSha256: string;
    readonly enrollmentId: string;
    readonly slot: number;
    readonly leaseId: string;
    readonly devicePublicKey: string;
    /** The exact successful job whose preparation the enrolled device consumes once. */
    readonly jobId: string;
    /** Authority issue time in Unix milliseconds. */
    readonly issuedAtMs: bigint;
    /** Exclusive expiry in Unix milliseconds. Further data requires a valid renewal. */
    readonly expiresAtMs: bigint;
}

/** A channel permit signed by the pinned account authority. */
export interface ConnectorFileDownloadPermit extends ConnectorFileDownloadPermitBody {
    readonly signature: string;
}

/** Text controls on a dedicated ordered socket. Each binary message is unmodified file data. */
export const ConnectorFileDownloadKind = {
    Permit: 'permit',
    Credit: 'credit',
    Commit: 'commit',
    Opened: 'opened',
    Receipt: 'receipt',
    Failed: 'failed',
} as const;

/** The discriminants of the text controls on a transfer socket. */
export type ConnectorFileDownloadKind =
    (typeof ConnectorFileDownloadKind)[keyof typeof ConnectorFileDownloadKind];

/** The same envelope installs and renews the permit. */
export interface ConnectorFileDownloadPermitFrame {
    readonly kind: typeof ConnectorFileDownloadKind.Permit;
    readonly permit: ConnectorFileDownloadPermit;
}

/** Absolute exclusive offset requested by the receiver. Credit cannot authorize an open. */
export interface ConnectorFileDownloadCredit {
    readonly kind: typeof ConnectorFileDownloadKind.Credit;
    readonly transferId: string;
    /** Bytes from the start of this file. Outstanding credit follows downstream demand. */
    readonly offset: bigint;
}

/**
 * One-use authorization to publish a completed write. The sender releases the nonce only
 * after the source, ownership and digest checks. Do not log or persist this frame.
 */
export interface ConnectorFileDownloadCommit {
    readonly kind: typeof ConnectorFileDownloadKind.Commit;
    readonly transferId: string;
    /** Canonical unpadded base64url of the 32 private bytes committed by the transfer ID. */
    readonly nonce: string;
}

/** Every device signature refers to the original lease, including after a permit renewal. */
export interface ConnectorFileDownloadIdentity {
    readonly transferId: string;
    readonly enrollmentId: string;
    readonly leaseId: string;
    /** SHA-256 of the complete validated request in canonical wire order. */
    readonly requestHash: string;
}

/** Exact source or expected destination size in bytes, before any binary messages. */
export interface ConnectorFileDownloadOpened extends ConnectorFileDownloadIdentity {
    readonly kind: typeof ConnectorFileDownloadKind.Opened;
    /** Exact bytes in the original descriptor, including zero for an empty file. */
    readonly size: bigint;
    readonly signature: string;
}

/** The device signs success after a stable read or a verified atomic create, never before publication. */
export interface ConnectorFileDownloadReceipt extends ConnectorFileDownloadIdentity {
    readonly kind: typeof ConnectorFileDownloadKind.Receipt;
    /** Exact bytes transferred, independently counted by both endpoints. */
    readonly size: bigint;
    /** Lowercase SHA-256 of file bytes only, in transmission order. */
    readonly sha256: string;
    readonly signature: string;
}

/** Public failure information is limited to a destination that is not in the expected state. */
export const ConnectorFileDownloadFailure = {
    /** A new file's name is taken. */
    Exists: 'exists',
    /** The file to replace is missing or holds other contents. */
    Changed: 'changed',
    /** The destination already holds exactly the approved size and contents. Nothing was written. */
    Present: 'present',
} as const;

/** The signed reason discriminants supported by this protocol. */
export type ConnectorFileDownloadFailure =
    (typeof ConnectorFileDownloadFailure)[keyof typeof ConnectorFileDownloadFailure];

/** Terminal refusal, including failure before an open. No host or path diagnostics cross the link. */
export interface ConnectorFileDownloadFailed extends ConnectorFileDownloadIdentity {
    readonly kind: typeof ConnectorFileDownloadKind.Failed;
    /**
     * A new file can report `exists`, a replacement `changed`, and either can report `present`. This transfer
     * published nothing. A sender that lost the receipt of an earlier transfer learns from `present` that it arrived.
     */
    readonly reason?: ConnectorFileDownloadFailure;
    readonly signature: string;
}

/** A device can refuse before opening or sign the result after one opening. */
export type ConnectorFileDownloadDeviceFrame =
    | ConnectorFileDownloadOpened
    | ConnectorFileDownloadReceipt
    | ConnectorFileDownloadFailed;

/** Only these text messages interleave with binary file bytes on the dedicated socket. */
export type ConnectorFileDownloadControl =
    | ConnectorFileDownloadPermitFrame
    | ConnectorFileDownloadCredit
    | ConnectorFileDownloadCommit
    | ConnectorFileDownloadDeviceFrame;

/** All routes are relative to an existing authenticated origin. Device uses the existing tunnel. */
export const ConnectorFileDownloadRoute = {
    Account: '/v1/environments/:id/connector-file-download',
    Device: '/v1/connector/tunnel',
    Relay: '/v1/connector/file-download/relay',
    Permit: '/v1/connector/device/file-download/permit',
} as const;

/** Relative route templates supplied by the protocol. */
export type ConnectorFileDownloadRoute =
    (typeof ConnectorFileDownloadRoute)[keyof typeof ConnectorFileDownloadRoute];

/** HTTP upgrades must negotiate the subprotocol for their exact hop. */
export const ConnectorFileDownloadProtocol = {
    Account: 'nerva-file-download-v1',
    Device: 'nerva-file-download-device-v1',
    Relay: 'nerva-file-download-relay-v1',
} as const;

/** WebSocket subprotocols selected by each authenticated hop. */
export type ConnectorFileDownloadProtocol =
    (typeof ConnectorFileDownloadProtocol)[keyof typeof ConnectorFileDownloadProtocol];

/** Only the preparation path accepts these arguments, outside ordinary host tool discovery. */
export interface ConnectorFileDownloadHostArguments {
    readonly path: string;
    /** The transfer ID commits the release nonce on writes. Only a signed permit can consume it. */
    readonly downloadId: string;
    /** Present only for the dedicated FileWrite preparation. */
    readonly write?: ConnectorFileTransferWrite;
}

/**
 * Many files prepared by one approved operation, all in one direction.
 *
 * @remarks
 * The device checks its local approval for every path and prepares the files that pass. Each
 * prepared file then needs its own signed permit and moves on its own transfer socket.
 */
export interface ConnectorFileDownloadHostBatch {
    readonly files: readonly ConnectorFileDownloadHostArguments[];
}

/** One file of a batch that the device did not prepare, and the reason. */
export interface ConnectorFileDownloadHostRefused {
    readonly downloadId: string;
    readonly errorCode: ConnectorHostErrorCode;
}

/** The answer for every file of a batch: prepared, or refused by itself. */
export interface ConnectorFileDownloadHostPrepared {
    readonly downloadIds: readonly string[];
    readonly refused: readonly ConnectorFileDownloadHostRefused[];
}

/** Keep each frame's own discriminant and fields while signing it. */
export type ConnectorFileDownloadUnsigned<Frame extends ConnectorFileDownloadDeviceFrame> =
    Frame extends ConnectorFileDownloadDeviceFrame ? Omit<Frame, 'signature'> : never;
