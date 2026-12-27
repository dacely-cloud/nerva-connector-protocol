// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

/** Named file operations require explicit local grants and do not imply shell execution or forwarding. */
export enum ConnectorFileAction {
    Describe = 'describe',
    Read = 'read',
    Stat = 'stat',
    List = 'list',
    Write = 'write',
    /** Prepare a separately authorized create-only stream under a write grant. */
    Receive = 'receive',
    Remove = 'remove',
    Mkdir = 'mkdir',
    Chmod = 'chmod',
    Rename = 'rename',
    UploadBegin = 'upload-begin',
    UploadChunk = 'upload-chunk',
    UploadStatus = 'upload-status',
    UploadCommit = 'upload-commit',
    UploadAbort = 'upload-abort',
}

/** Atomic create never replaces an existing entry; replace deliberately publishes over an existing regular file. */
export enum ConnectorWriteMode {
    Create = 'create',
    Replace = 'replace',
}

/** Metadata preserves exact size and modification time without host inode/owner identifiers. */
export interface ConnectorFileMetadata<Integer extends bigint | string = bigint> {
    readonly kind: ConnectorFileKind.File | ConnectorFileKind.Directory;
    readonly sizeBytes: Integer;
    readonly modifiedAtNs: Integer;
    readonly mode: number;
}

/** Every access binds the exact current local policy and a configured opaque root identifier. */
export interface ConnectorFileTarget {
    readonly requestId: string;
    readonly policySha256: string;
    readonly rootId: string;
    readonly path: string;
}

/** Entry types are metadata, never executable authority. */
export enum ConnectorFileKind {
    File = 'file',
    Directory = 'directory',
    SymbolicLink = 'symbolic-link',
    Other = 'other',
}
