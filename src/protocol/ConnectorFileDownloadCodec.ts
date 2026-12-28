// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { ExecutionMachineBoundary as Data } from '../execution/ExecutionMachineBoundary.js';
import { IdentityLengths } from '../identity/IdentityFormat.js';
import { Boundary } from './Boundary.js';
import { ConnectorAuthorizationCodec as Authorization } from './ConnectorAuthorizationCodec.js';
import { ConnectorDeviceCodec as Device } from './ConnectorDeviceCodec.js';
import { ConnectorEnrollmentCodec as Identity } from './ConnectorEnrollmentCodec.js';
import {
    ConnectorFileDownloadFailure as Failure,
    ConnectorFileDownloadKind as Kind,
    ConnectorFileDownloadSourceKind as SourceKind,
    type ConnectorFileDownloadCommit as Commit,
    type ConnectorFileDownloadControl as Control,
    type ConnectorFileDownloadCredit as Credit,
    type ConnectorFileDownloadDeviceFrame as DeviceFrame,
    type ConnectorFileDownloadFailed as Failed,
    type ConnectorFileDownloadHostArguments as HostArguments,
    type ConnectorFileDownloadHostBatch as HostBatch,
    type ConnectorFileDownloadHostPrepared as HostPrepared,
    type ConnectorFileDownloadHostRefused as HostRefused,
    type ConnectorFileDownloadOpened as Opened,
    type ConnectorFileDownloadPermit as Permit,
    type ConnectorFileDownloadPermitBody as PermitBody,
    type ConnectorFileDownloadRead as Read,
    type ConnectorFileDownloadReceipt as Receipt,
    type ConnectorFileDownloadRequest as Request,
    type ConnectorFileDownloadSource as Source,
    type ConnectorFileDownloadStart as Start,
    type ConnectorFileDownloadUnsigned as Unsigned,
    type ConnectorFileTransferWrite as Write,
    type ConnectorFileUploadRequest as Upload,
} from './ConnectorFileDownload.js';
import { ConnectorFilesCodec } from './ConnectorFilesCodec.js';
import { ConnectorHostErrorCode, ConnectorHostTool } from './ConnectorHost.js';
import { ConnectorHostArgumentContracts } from './ConnectorHostArgumentContract.js';
import { ConnectorHostArgumentValidation } from './ConnectorHostArgumentValidation.js';
import { ConnectorHostStdioLimits as Channel } from './ConnectorHostStdio.js';

const permitFields: readonly string[] = [
    'authorityId', 'transferId', 'request', 'accountSha256', 'enrollmentId', 'slot',
    'leaseId', 'devicePublicKey', 'jobId', 'issuedAtMs', 'expiresAtMs',
];
const identityFields: readonly string[] = [
    'kind', 'transferId', 'enrollmentId', 'leaseId', 'requestHash',
];

/**
 * Strict JSON boundary for the two authenticated hops and their shared stream.
 * All decoded records are detached. Decimal text is the only wire form of exact quantities.
 * File bytes never pass through this codec.
 */
export class ConnectorFileDownloadCodec {
    /** Entries read before the byte limit of the arguments applies. */
    static readonly #batchFiles: number = 4096;

    /** A nonce may start with '-' or '_', which cannot begin a file request identifier. */
    public static requestId(transferId: string): string {
        return Boundary.id(`download:${Device.nonce(transferId)}`);
    }

    /** Canonical decimal bytes and SHA-256 of a host write, with the contents it replaces if any. */
    public static write(raw: unknown): Write {
        if (!this.#has(raw, 'replaces')) {
            return ConnectorFilesCodec.transferWrite(raw);
        }
        const { replaces, ...write }: Readonly<Record<string, unknown>> = Data.record(raw, [
            'size', 'sha256', 'replaces',
        ]);
        return Object.freeze({
            ...ConnectorFilesCodec.transferWrite(write),
            replaces: Identity.digest(replaces),
        });
    }

    /** The caller checks that the original grant names FileWrite exactly when write is present. */
    public static hostArguments(raw: unknown): HostArguments {
        const write: boolean = this.#has(raw, 'write');
        const value: Readonly<Record<string, unknown>> = Data.record(
            raw,
            write ? ['path', 'downloadId', 'write'] : ['path', 'downloadId'],
        );
        return Object.freeze({
            path: this.#hostPath(value['path']),
            downloadId: Device.nonce(value['downloadId']),
            ...(write ? { write: this.write(value['write']) } : {}),
        });
    }

    /** Distinct transfers in one direction. The argument byte limit of a host operation bounds the list. */
    public static hostBatch(raw: unknown): HostBatch {
        const files: readonly HostArguments[] = Boundary.array(
            Data.record(raw, ['files'])['files'],
            this.#batchFiles,
        ).map((entry: unknown): HostArguments => this.hostArguments(entry));
        const [first]: readonly (HostArguments | undefined)[] = files;
        if (
            first === undefined ||
            files.some(
                (file: HostArguments): boolean =>
                    (file.write === undefined) !== (first.write === undefined),
            )
        ) {
            throw new Error('Invalid file transfer batch');
        }
        this.#distinct(files.map((file: HostArguments): string => file.downloadId));
        return Object.freeze({ files: Object.freeze(files) });
    }

    /** Exactly one answer for each file of the batch. */
    public static hostPrepared(raw: unknown, batch: HostBatch): HostPrepared {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, ['downloadIds', 'refused']);
        const downloadIds: readonly string[] = Boundary.array(
            value['downloadIds'],
            batch.files.length,
        ).map((entry: unknown): string => Device.nonce(entry));
        const refused: readonly HostRefused[] = Boundary.array(
            value['refused'],
            batch.files.length,
        ).map((entry: unknown): HostRefused => this.#hostRefused(entry));
        const answered: readonly string[] = [
            ...downloadIds,
            ...refused.map((entry: HostRefused): string => entry.downloadId),
        ];
        this.#distinct(answered);
        const requested: ReadonlySet<string> = new Set(
            batch.files.map((file: HostArguments): string => file.downloadId),
        );
        if (
            answered.length !== requested.size ||
            !answered.every((id: string): boolean => requested.has(id))
        ) {
            throw new Error('The answer does not cover the requested file transfers');
        }
        return Object.freeze({
            downloadIds: Object.freeze(downloadIds),
            refused: Object.freeze(refused),
        });
    }

    static #hostRefused(raw: unknown): HostRefused {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, ['downloadId', 'errorCode']);
        const errorCode: ConnectorHostErrorCode | undefined = Object.values(
            ConnectorHostErrorCode,
        ).find((entry: ConnectorHostErrorCode): boolean => entry === value['errorCode']);
        if (errorCode === undefined) {
            throw new Error('Invalid file transfer refusal');
        }
        return Object.freeze({ downloadId: Device.nonce(value['downloadId']), errorCode });
    }

    static #distinct(ids: readonly string[]): void {
        if (new Set(ids).size !== ids.length) {
            throw new Error('Repeated file transfer');
        }
    }

    /** Capture either direction without interpreting absent or malformed write fields as a read. */
    public static request(raw: unknown): Request {
        return this.#has(raw, 'write') ? this.uploadRequest(raw) : this.readRequest(raw);
    }

    /** A download-only API accepts no publication fields. */
    public static readRequest(raw: unknown): Read {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, [
            'environmentId', 'bindingSha256', 'source',
        ]);
        return Object.freeze({
            environmentId: Boundary.id(value['environmentId']),
            bindingSha256: Identity.digest(value['bindingSha256']),
            source: this.#source(value['source']),
        });
    }

    /** An upload names one file, its exact size and source digest. A scoped root only creates new files. */
    public static uploadRequest(raw: unknown): Upload {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, [
            'environmentId', 'bindingSha256', 'source', 'write',
        ]);
        const { write, ...target }: Readonly<Record<string, unknown>> = value;
        const captured: Read = this.readRequest(target);
        if (captured.source.kind === SourceKind.Root && captured.source.path === '.') {
            throw new Error('Invalid scoped file destination');
        }
        return Object.freeze({
            ...captured,
            write:
                captured.source.kind === SourceKind.Root
                    ? ConnectorFilesCodec.transferWrite(write)
                    : this.write(write),
        });
    }

    /** Read one fresh account request. The authenticated caller supplies the account identity. */
    public static start(raw: unknown): Start {
        const value: Readonly<Record<string, unknown>> = Data.record(raw, ['transferId', 'request']);
        return Object.freeze({
            transferId: Device.nonce(value['transferId']),
            request: this.request(value['request']),
        });
    }

    /** Decode exact quantities and key encodings. Verify the signature before using the permit. */
    public static permit(raw: unknown): Permit {
        return this.#permit(raw, false);
    }

    /** Detach and validate signed typed records before checking their proofs. */
    public static permitValue(value: Permit): Permit {
        return this.#permit(value, true);
    }

    /** Revalidate a typed device frame and return a detached immutable copy for verification. */
    public static deviceValue(value: DeviceFrame): DeviceFrame {
        return this.#device(value, true);
    }

    /** Read the initial size announcement. Its source is trusted only after device verification. */
    public static opened(raw: unknown): Opened {
        const frame: DeviceFrame = this.#device(raw, false);
        if (frame.kind !== Kind.Opened) {
            throw new Error('Expected a file download opening');
        }
        return frame;
    }

    /** Read the terminal size and digest. The receiver independently checks its staged bytes. */
    public static receipt(raw: unknown): Receipt {
        const frame: DeviceFrame = this.#device(raw, false);
        if (frame.kind !== Kind.Receipt) {
            throw new Error('Expected a file download receipt');
        }
        return frame;
    }

    /** Read a refusal that discloses no path, credentials or operating system details. */
    public static failed(raw: unknown): Failed {
        const frame: DeviceFrame = this.#device(raw, false);
        if (frame.kind !== Kind.Failed) {
            throw new Error('Expected a file download refusal');
        }
        return frame;
    }

    /** Read an exclusive byte offset. The sender checks it against requested and consumed bytes. */
    public static credit(raw: unknown): Credit {
        const frame: Control = this.#control(raw, false);
        if (frame.kind !== Kind.Credit) {
            throw new Error('Expected a file download credit');
        }
        return frame;
    }

    /** Read a publication release without disclosing the secret in a diagnostic. */
    public static commit(raw: unknown): Commit {
        const row: Readonly<Record<string, unknown>> = Data.record(raw, [
            'kind', 'transferId', 'nonce',
        ]);
        if (row['kind'] !== Kind.Commit) {
            throw new Error('Expected a file transfer commit');
        }
        return Object.freeze({
            kind: Kind.Commit,
            transferId: Device.nonce(row['transferId']),
            nonce: Device.nonce(row['nonce']),
        });
    }

    /** The receiver still enforces direction, ordering, granted offsets and the live binding. */
    public static control(raw: unknown): Control {
        return this.#control(raw, false);
    }

    /** Check and detach the exact typed fields that will be signed. */
    public static capturePermit(body: PermitBody, signature: string): Permit {
        return this.#permit(body, true, signature);
    }

    /** Bind a detached, validated device body to its correctly encoded signature. */
    public static captureDevice(body: Unsigned<DeviceFrame>, signature: string): DeviceFrame {
        return this.#device(body, true, signature);
    }

    /** Recheck caller-owned typed values before serialization, without invoking getters or toJSON. */
    public static encode(value: Request | Start | Permit | Control): string {
        const checked: Request | Start | Permit | Control = Object.hasOwn(value, 'kind')
            ? this.#control(value, true)
            : Object.hasOwn(value, 'authorityId')
              ? this.#permit(value, true)
              : Object.hasOwn(value, 'transferId')
                ? this.start(value)
                : this.request(value);
        return JSON.stringify(checked, (_key: string, entry: unknown): unknown =>
            typeof entry === 'bigint' ? entry.toString() : entry,
        );
    }

    static #source(raw: unknown): Source {
        if (this.#kind(raw) === SourceKind.Host) {
            const host: Readonly<Record<string, unknown>> = Data.record(raw, [
                'kind', 'path', 'grantId', 'grantRevision',
            ]);
            const revision: bigint = Boundary.integer(host['grantRevision']);
            if (revision === 0n) {
                throw new Error('Positive host grant revision required');
            }
            return Object.freeze({
                kind: SourceKind.Host,
                path: this.#hostPath(host['path']),
                grantId: Identity.digest(host['grantId']),
                grantRevision: revision.toString(),
            });
        }
        const root: Readonly<Record<string, unknown>> = Data.record(raw, [
            'kind', 'path', 'rootId', 'policySha256', 'authorization',
        ]);
        const authorization: unknown = root['authorization'];
        if (
            root['kind'] !== SourceKind.Root ||
            typeof root['path'] !== 'string' ||
            !root['path'].isWellFormed() ||
            typeof authorization !== 'string' ||
            Authorization.encode(Authorization.decode(authorization)) !== authorization
        ) {
            throw new Error('Invalid scoped file download source');
        }
        return Object.freeze({
            kind: SourceKind.Root,
            path: ConnectorFilesCodec.path(root['path']),
            rootId: Boundary.id(root['rootId']),
            policySha256: Identity.digest(root['policySha256']),
            authorization,
        });
    }

    static #hostPath(path: unknown): string {
        if (
            typeof path !== 'string' ||
            !path.isWellFormed() ||
            !ConnectorHostArgumentValidation.check(
                ConnectorHostTool.FileRead,
                { path },
                ConnectorHostArgumentContracts.paired,
            ).valid
        ) {
            throw new Error('Invalid host file download path');
        }
        return path;
    }

    static #permit(raw: unknown, typed: boolean, signature?: string): Permit {
        const value: Readonly<Record<string, unknown>> = Data.record(
            raw,
            signature === undefined ? [...permitFields, 'signature'] : permitFields,
        );
        const issuedAtMs: bigint = this.#integer(value['issuedAtMs'], typed);
        const expiresAtMs: bigint = this.#integer(value['expiresAtMs'], typed);
        if (expiresAtMs <= issuedAtMs || expiresAtMs - issuedAtMs > Channel.permitMs) {
            throw new Error('Invalid file download permit lifetime');
        }
        return Object.freeze({
            authorityId: Boundary.id(value['authorityId']),
            transferId: Device.nonce(value['transferId']),
            request: this.request(value['request']),
            accountSha256: Identity.digest(value['accountSha256']),
            enrollmentId: Identity.id(value['enrollmentId']),
            slot: Device.slot(value['slot']),
            leaseId: Device.nonce(value['leaseId']),
            devicePublicKey: Identity.binary(value['devicePublicKey'], IdentityLengths.publicKey),
            jobId: Boundary.id(value['jobId']),
            issuedAtMs,
            expiresAtMs,
            signature: Identity.binary(signature ?? value['signature'], IdentityLengths.signature),
        });
    }

    static #control(raw: unknown, typed: boolean): Control {
        const kind: string = this.#kind(raw);
        if (kind === Kind.Permit) {
            const row: Readonly<Record<string, unknown>> = Data.record(raw, ['kind', 'permit']);
            return Object.freeze({ kind, permit: this.#permit(row['permit'], typed) });
        }
        if (kind === Kind.Commit) {
            return this.commit(raw);
        }
        if (kind === Kind.Credit) {
            const row: Readonly<Record<string, unknown>> = Data.record(raw, [
                'kind', 'transferId', 'offset',
            ]);
            return Object.freeze({
                kind,
                transferId: Device.nonce(row['transferId']),
                offset: this.#integer(row['offset'], typed),
            });
        }
        return this.#device(raw, typed);
    }

    static #device(raw: unknown, typed: boolean, signature?: string): DeviceFrame {
        const kind: string = this.#kind(raw);
        const fields: string[] = [...identityFields];
        if (kind === Kind.Receipt || kind === Kind.Opened) {
            fields.push('size');
            if (kind === Kind.Receipt) {
                fields.push('sha256');
            }
        } else if (kind !== Kind.Failed) {
            throw new Error('Unknown file download frame');
        }
        if (kind === Kind.Failed && this.#has(raw, 'reason')) {
            fields.push('reason');
        }
        if (signature === undefined) {
            fields.push('signature');
        }
        const value: Readonly<Record<string, unknown>> = Data.record(raw, fields);
        const identity: Omit<Failed, 'kind' | 'reason'> = {
            transferId: Device.nonce(value['transferId']),
            enrollmentId: Identity.id(value['enrollmentId']),
            leaseId: Device.nonce(value['leaseId']),
            requestHash: Identity.digest(value['requestHash']),
            signature: Identity.binary(signature ?? value['signature'], IdentityLengths.signature),
        };
        if (kind === Kind.Failed) {
            if (!Object.hasOwn(value, 'reason')) {
                return Object.freeze({ kind, ...identity });
            }
            const reason: Failure | undefined = Object.values(Failure).find(
                (known: Failure): boolean => known === value['reason'],
            );
            if (reason === undefined) {
                throw new Error('Unknown file transfer failure');
            }
            return Object.freeze({ kind, ...identity, reason });
        }
        const size: bigint = this.#integer(value['size'], typed);
        return kind === Kind.Opened
            ? Object.freeze({ kind, ...identity, size })
            : Object.freeze({ kind: Kind.Receipt, ...identity, size, sha256: Identity.digest(value['sha256']) });
    }

    static #has(raw: unknown, key: string): boolean {
        return typeof raw === 'object' && raw !== null && Object.hasOwn(raw, key);
    }

    static #kind(raw: unknown): string {
        const kind: unknown = typeof raw === 'object' && raw !== null
            ? Object.getOwnPropertyDescriptor(raw, 'kind')?.value
            : undefined;
        if (typeof kind !== 'string') {
            throw new Error('Missing file download message kind');
        }
        return kind;
    }

    static #integer(raw: unknown, typed: boolean): bigint {
        if (typed && typeof raw !== 'bigint') {
            throw new Error('Expected exact file download quantity');
        }
        return Boundary.integer(typeof raw === 'bigint' && typed ? raw.toString() : raw);
    }
}
