// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import type { ConnectorFileTransferWrite } from './ConnectorFileDownload.js';
import type { ConnectorFileKind } from './ConnectorFileTypes.js';

import type {
    ConnectorFileAction,
    ConnectorFileTarget,
    ConnectorFileMetadata,
    ConnectorWriteMode,
} from './ConnectorFileTypes.js';

import type { ConnectorUploadRequest, ConnectorUploadOutput } from './ConnectorUpload.js';

/** Explicit local permission profiles have no implied broader mode or default. */
export enum ConnectorFileMode {
    ReadOnly = 'read-only',
    ReadWrite = 'read-write',
}
/**
 * Stable safe failures omit host paths, native errors and file content.
 *
 * @remarks
 * `NotFound` is reported only when a name looked up beneath the selected root does not exist.
 * `Denied` keeps every other refusal: a permission failure, a symbolic link, a special or
 * multiply-linked file, a mount crossing or a policy rule. Only `NotFound` is evidence that a path
 * is absent; `Denied` never is.
 */
export enum ConnectorFileFailure {
    Invalid = 'invalid',
    Denied = 'denied',
    NotFound = 'not-found',
    Unavailable = 'unavailable',
    Changed = 'changed',
    Indeterminate = 'indeterminate',
}

/** Permission changes can only select private regular-file access; no group/world or special bits are granted. */
export enum ConnectorFilePermissionMode {
    Private = 0o600,
    Executable = 0o700,
}

/** Limits bound native input, allocations, result pages and owned child processes. */
export class ConnectorFileLimits {
    /** File reads are bounded before allocating the data buffer. */
    public static readonly readBytes: number = 32768;
    /** Inline publications fit one message; larger files use staged uploads. */
    public static readonly writeBytes: number = 16384;
    /** Directory enumeration has a finite page and scan budget. */
    public static readonly entries: number = 128;
    /** No filesystem request can accumulate an unbounded queue of native children. */
    public static readonly children: number = 4;
    /** Recursive removal cannot consume unbounded traversal work or directory descriptors. */
    public static readonly removalEntries: number = 4096;
    /** Depth includes the selected target; deeper trees fail without traversing further. */
    public static readonly removalDepth: number = 32;
}
/** Public profile contains aliases and commitments; local absolute paths remain private. */
export interface ConnectorFileProfile<Integer extends bigint | string = bigint> {
    readonly mode: ConnectorFileMode;
    readonly revision: Integer;
    readonly policySha256: string;
    readonly roots: readonly string[];
    readonly maximumReadBytes: number;
    readonly maximumWriteBytes: number;
}

/** Directory names are untrusted display/path components and are never followed during listing. */
export interface ConnectorFileEntry {
    readonly name: string;
    readonly kind: ConnectorFileKind;
}
/** Local profile inspection does not grant access to a path. */
export interface ConnectorFileDescribe {
    readonly action: ConnectorFileAction.Describe;
    readonly requestId: string;
}

/** Offset remains exact until the native boundary. */
export interface ConnectorFileRead<
    Integer extends bigint | string = bigint,
> extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Read;
    readonly offset: Integer;
    readonly limit: number;
    /** A fresh nonce prepares an authorized download instead of returning an inline chunk. */
    readonly downloadId?: string;
}
/** Metadata never follows symlinks or opens devices. */
export interface ConnectorFileStat extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Stat;
}
/** Directory cookies are opaque exact filesystem offsets, not stable snapshot promises. */
export interface ConnectorFileList<
    Integer extends bigint | string = bigint,
> extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.List;
    readonly cursor: Integer;
}
/** Writes publish a complete bounded private regular file; no append, shell or mode escalation is implied. */
export interface ConnectorFileWrite extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Write;
    readonly mode: ConnectorWriteMode;
    readonly dataBase64: string;
}
/** Authorized preparation for a single create-only stream. No inline bytes or replacement mode. */
export interface ConnectorFileReceive extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Receive;
    /** The SDK's commitment to a transfer-specific publication nonce. */
    readonly downloadId: string;
    readonly write: ConnectorFileTransferWrite;
}
/** Removal never follows links, crosses mounts or removes the granted root itself. */
export interface ConnectorFileRemove extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Remove;
    readonly recursive: boolean;
}
/** Create exactly one private directory; existing entries and missing parents are refused. */
export interface ConnectorFileMkdir extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Mkdir;
}
/** Change only the captured regular file's permissions under an explicit read-write root grant. */
export interface ConnectorFileChmod extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Chmod;
    readonly mode: ConnectorFilePermissionMode;
}
/** Move a regular file within one captured root; destination authority cannot select another root. */
export interface ConnectorFileRename extends ConnectorFileTarget {
    readonly action: ConnectorFileAction.Rename;
    readonly destination: string;
    readonly mode: ConnectorWriteMode;
}
/** Only named locally granted filesystem operations are supported. */
export type ConnectorFileRequest<Integer extends bigint | string = bigint> =
    | ConnectorFileDescribe
    | ConnectorFileRead<Integer>
    | ConnectorFileStat
    | ConnectorFileList<Integer>
    | ConnectorFileWrite
    | ConnectorFileReceive
    | ConnectorFileRemove
    | ConnectorFileMkdir
    | ConnectorFileChmod
    | ConnectorFileRename
    | ConnectorUploadRequest<Integer>;
/** Profile replies expose no local paths or secrets. */
export interface ConnectorFileDescription<
    Integer extends bigint | string = bigint,
> extends ConnectorFileDescribe {
    readonly profile: ConnectorFileProfile<Integer>;
}
/** A chunk is correlated to the original offset and bounded request. */
export interface ConnectorFileReadResult<Integer extends bigint | string = bigint> {
    readonly action: ConnectorFileAction.Read;
    readonly requestId: string;
    readonly offset: Integer;
    readonly dataBase64: string;
    readonly metadata: ConnectorFileMetadata<Integer>;
}
/** A prepared download carries no file bytes or preliminary metadata on the job channel. */
export interface ConnectorFileDownloadResult {
    readonly action: ConnectorFileAction.Read;
    readonly requestId: string;
    readonly downloadId: string;
}
/** A completed preparation acknowledges the original intent. Publication needs a signed receipt. */
export interface ConnectorFileReceiveResult {
    readonly action: ConnectorFileAction.Receive;
    readonly requestId: string;
    readonly downloadId: string;
}
/** Metadata has one current strict contract. */
export interface ConnectorFileStatResult<Integer extends bigint | string = bigint> {
    readonly action: ConnectorFileAction.Stat;
    readonly requestId: string;
    readonly metadata: ConnectorFileMetadata<Integer>;
}
/** A page's cursor can be reused only as an explicit new request. */
export interface ConnectorFileListResult<Integer extends bigint | string = bigint> {
    readonly action: ConnectorFileAction.List;
    readonly requestId: string;
    readonly entries: readonly ConnectorFileEntry[];
    readonly nextCursor: Integer | null;
    readonly metadata: ConnectorFileMetadata<Integer>;
}
/** A successful publication reports the exact request's byte count and the published file's metadata. */
export interface ConnectorFileWriteResult<Integer extends bigint | string = bigint> {
    readonly action: ConnectorFileAction.Write;
    readonly requestId: string;
    readonly bytesWritten: Integer;
    readonly metadata: ConnectorFileMetadata<Integer>;
}
/** Success confirms complete removal within the finite entry budget, including the selected target. */
export interface ConnectorFileRemoveResult<Integer extends bigint | string = bigint> {
    readonly action: ConnectorFileAction.Remove;
    readonly requestId: string;
    readonly entriesRemoved: Integer;
}
/** Success confirms directory creation and parent synchronization; later path mutations remain possible. */
export interface ConnectorFileMkdirResult {
    readonly action: ConnectorFileAction.Mkdir;
    readonly requestId: string;
}
/** The regular-file metadata must confirm the exact requested private permission mode. */
export interface ConnectorFileChmodResult<Integer extends bigint | string = bigint> {
    readonly action: ConnectorFileAction.Chmod;
    readonly requestId: string;
    readonly metadata: ConnectorFileMetadata<Integer>;
}
/** Destination metadata belongs to the moved regular file; identity races remain indeterminate rather than replayable. */
export interface ConnectorFileRenameResult<Integer extends bigint | string = bigint> {
    readonly action: ConnectorFileAction.Rename;
    readonly requestId: string;
    readonly metadata: ConnectorFileMetadata<Integer>;
}
/** Successful results share the original request identity. */
export type ConnectorFileOutput<Integer extends bigint | string = bigint> =
    | ConnectorFileDescription<Integer>
    | ConnectorFileReadResult<Integer>
    | ConnectorFileDownloadResult
    | ConnectorFileStatResult<Integer>
    | ConnectorFileListResult<Integer>
    | ConnectorFileWriteResult<Integer>
    | ConnectorFileReceiveResult
    | ConnectorFileRemoveResult<Integer>
    | ConnectorFileMkdirResult
    | ConnectorFileChmodResult<Integer>
    | ConnectorFileRenameResult<Integer>
    | ConnectorUploadOutput<Integer>;
/** Result envelopes do not serialize raw native errors. */
export interface ConnectorFileSuccess<Integer extends bigint | string = bigint> {
    readonly ok: true;
    readonly result: ConnectorFileOutput<Integer>;
}
/** A denied request cannot include an accidental content payload. */
export interface ConnectorFileError {
    readonly ok: false;
    readonly error: ConnectorFileFailure;
}
/** Public safe local response contract. */
export type ConnectorFileResponse<Integer extends bigint | string = bigint> =
    ConnectorFileSuccess<Integer> | ConnectorFileError;
