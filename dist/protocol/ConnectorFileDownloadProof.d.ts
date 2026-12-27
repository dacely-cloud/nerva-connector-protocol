import type { PurposeSigner, PurposeVerifier } from '../identity/PurposeSignature.js';
import { type ConnectorFileDownloadFailed as Failed, type ConnectorFileDownloadOpened as Opened, type ConnectorFileDownloadPermit as Permit, type ConnectorFileDownloadPermitBody as PermitBody, type ConnectorFileDownloadReceipt as Receipt, type ConnectorFileDownloadRequest as Request, type ConnectorFileDownloadUnsigned as Unsigned } from './ConnectorFileDownload.js';
/**
 * Purpose-bound authority permits and device proofs for one ordered read.
 * Only the original and terminal controls need signatures. The receiver hashes all binary
 * messages in order and compares both the size and the digest before publishing anything.
 */
export declare class ConnectorFileDownloadProof {
    #private;
    /** Commit the complete validated request, including the original authorization and exact path. */
    static requestHash(request: Request): string;
    /** Sign one authorized preparation or renewal. The caller retains ownership of the authority key. */
    static signPermit(key: PurposeSigner, body: PermitBody): Permit;
    /** Verify with the configured authority. The caller still checks its own live session and grant. */
    static verifyPermit(verifier: PurposeVerifier, authorityPublicKey: string, value: Permit, nowMs: bigint): void;
    /** Compare two verified permits. A renewal may move to a newer lease of the same device. */
    static verifyRenewal(current: Permit, next: Permit): void;
    /** Bind the verified source descriptor size in bytes to this device and original lease. */
    static signOpened(key: PurposeSigner, body: Unsigned<Opened>): Opened;
    /** Sign the exact byte count and digest after the source has passed its final freshness check. */
    static signReceipt(key: PurposeSigner, body: Unsigned<Receipt>): Receipt;
    /** Sign a terminal refusal under a separate purpose, also when no descriptor could be opened. */
    static signFailed(key: PurposeSigner, body: Unsigned<Failed>): Failed;
    /** The original verified permit is the source of the device key, request and lease. */
    static verifyOpened(verifier: PurposeVerifier, original: Permit, frame: Opened): void;
    /** Success also requires the consumer's own matching size and SHA-256 and an active current permit. */
    static verifyReceipt(verifier: PurposeVerifier, original: Permit, frame: Receipt): void;
    /** Reject a failure from another device, original lease or request. */
    static verifyFailed(verifier: PurposeVerifier, original: Permit, frame: Failed): void;
}
