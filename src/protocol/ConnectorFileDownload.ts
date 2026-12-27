// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

/** Existing host grants and scoped file roots are separate sources of read authority. */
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

/** One file under the exact account binding the caller observed. No endpoint or executable is supplied. */
export interface ConnectorFileDownloadRequest {
    readonly environmentId: string;
    readonly bindingSha256: string;
    readonly source: ConnectorFileDownloadSource;
}

/** First account message. The caller chooses a fresh 32-byte nonce for each original. */
export interface ConnectorFileDownloadStart {
    /** Canonical unpadded base64url, also the downloadId of the read preparation. */
    readonly transferId: string;
    readonly request: ConnectorFileDownloadRequest;
}

/** A permit names the successful read preparation, enrolled identity and current lease. */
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
    Opened: 'opened',
    Receipt: 'receipt',
    Failed: 'failed',
} as const;

/** The discriminants of the text controls on a download socket. */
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

/** Every device signature refers to the original lease, including after a permit renewal. */
export interface ConnectorFileDownloadIdentity {
    readonly transferId: string;
    readonly enrollmentId: string;
    readonly leaseId: string;
    /** SHA-256 of the complete validated request in canonical wire order. */
    readonly requestHash: string;
}

/** Descriptor size in bytes, before any binary messages. */
export interface ConnectorFileDownloadOpened extends ConnectorFileDownloadIdentity {
    readonly kind: typeof ConnectorFileDownloadKind.Opened;
    /** Exact bytes in the original descriptor, including zero for an empty file. */
    readonly size: bigint;
    readonly signature: string;
}

/** The device signs success only after reading the unchanged source and checking its final size. */
export interface ConnectorFileDownloadReceipt extends ConnectorFileDownloadIdentity {
    readonly kind: typeof ConnectorFileDownloadKind.Receipt;
    /** Exact bytes read, which the receiving sink must independently count. */
    readonly size: bigint;
    /** Lowercase SHA-256 of file bytes only, in transmission order. */
    readonly sha256: string;
    readonly signature: string;
}

/** Terminal refusal, including failure before an open. No host or path diagnostics cross the link. */
export interface ConnectorFileDownloadFailed extends ConnectorFileDownloadIdentity {
    readonly kind: typeof ConnectorFileDownloadKind.Failed;
    readonly signature: string;
}

/** A device opens once, then reports either a verified read or a terminal failure. */
export type ConnectorFileDownloadDeviceFrame =
    | ConnectorFileDownloadOpened
    | ConnectorFileDownloadReceipt
    | ConnectorFileDownloadFailed;

/** Only these text messages interleave with binary file bytes on the dedicated socket. */
export type ConnectorFileDownloadControl =
    | ConnectorFileDownloadPermitFrame
    | ConnectorFileDownloadCredit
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
    /** Nonce of this preparation. Only a matching signed permit can consume it. */
    readonly downloadId: string;
}

/** Keep each frame's own discriminant and fields while signing it. */
export type ConnectorFileDownloadUnsigned<Frame extends ConnectorFileDownloadDeviceFrame> =
    Frame extends ConnectorFileDownloadDeviceFrame ? Omit<Frame, 'signature'> : never;
