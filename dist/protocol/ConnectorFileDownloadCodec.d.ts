import { type ConnectorFileDownloadCommit as Commit, type ConnectorFileDownloadControl as Control, type ConnectorFileDownloadCredit as Credit, type ConnectorFileDownloadDeviceFrame as DeviceFrame, type ConnectorFileDownloadFailed as Failed, type ConnectorFileDownloadHostArguments as HostArguments, type ConnectorFileDownloadHostBatch as HostBatch, type ConnectorFileDownloadHostPrepared as HostPrepared, type ConnectorFileDownloadOpened as Opened, type ConnectorFileDownloadPermit as Permit, type ConnectorFileDownloadPermitBody as PermitBody, type ConnectorFileDownloadRead as Read, type ConnectorFileDownloadReceipt as Receipt, type ConnectorFileDownloadRequest as Request, type ConnectorFileDownloadStart as Start, type ConnectorFileDownloadUnsigned as Unsigned, type ConnectorFileTransferWrite as Write, type ConnectorFileUploadRequest as Upload } from './ConnectorFileDownload.js';
/**
 * Strict JSON boundary for the two authenticated hops and their shared stream.
 * All decoded records are detached. Decimal text is the only wire form of exact quantities.
 * File bytes never pass through this codec.
 */
export declare class ConnectorFileDownloadCodec {
    #private;
    /** A nonce may start with '-' or '_', which cannot begin a file request identifier. */
    static requestId(transferId: string): string;
    /** Canonical decimal bytes and SHA-256 of a host write, with the contents it replaces if any. */
    static write(raw: unknown): Write;
    /** The caller checks that the original grant names FileWrite exactly when write is present. */
    static hostArguments(raw: unknown): HostArguments;
    /** Distinct transfers in one direction. The argument byte limit of a host operation bounds the list. */
    static hostBatch(raw: unknown): HostBatch;
    /** Exactly one answer for each file of the batch. */
    static hostPrepared(raw: unknown, batch: HostBatch): HostPrepared;
    /** Capture either direction without interpreting absent or malformed write fields as a read. */
    static request(raw: unknown): Request;
    /** A download-only API accepts no publication fields. */
    static readRequest(raw: unknown): Read;
    /** An upload names one file, its exact size and source digest. A scoped root only creates new files. */
    static uploadRequest(raw: unknown): Upload;
    /** Read one fresh account request. The authenticated caller supplies the account identity. */
    static start(raw: unknown): Start;
    /** Decode exact quantities and key encodings. Verify the signature before using the permit. */
    static permit(raw: unknown): Permit;
    /** Detach and validate signed typed records before checking their proofs. */
    static permitValue(value: Permit): Permit;
    /** Revalidate a typed device frame and return a detached immutable copy for verification. */
    static deviceValue(value: DeviceFrame): DeviceFrame;
    /** Read the initial size announcement. Its source is trusted only after device verification. */
    static opened(raw: unknown): Opened;
    /** Read the terminal size and digest. The receiver independently checks its staged bytes. */
    static receipt(raw: unknown): Receipt;
    /** Read a refusal that discloses no path, credentials or operating system details. */
    static failed(raw: unknown): Failed;
    /** Read an exclusive byte offset. The sender checks it against requested and consumed bytes. */
    static credit(raw: unknown): Credit;
    /** Read a publication release without disclosing the secret in a diagnostic. */
    static commit(raw: unknown): Commit;
    /** The receiver still enforces direction, ordering, granted offsets and the live binding. */
    static control(raw: unknown): Control;
    /** Check and detach the exact typed fields that will be signed. */
    static capturePermit(body: PermitBody, signature: string): Permit;
    /** Bind a detached, validated device body to its correctly encoded signature. */
    static captureDevice(body: Unsigned<DeviceFrame>, signature: string): DeviceFrame;
    /** Recheck caller-owned typed values before serialization, without invoking getters or toJSON. */
    static encode(value: Request | Start | Permit | Control): string;
}
