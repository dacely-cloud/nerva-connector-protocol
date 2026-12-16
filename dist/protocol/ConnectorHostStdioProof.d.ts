import type { PurposeSigner, PurposeVerifier } from '../identity/PurposeSignature.js';
import { type ConnectorHostStdioPermit as Permit, type ConnectorHostStdioPermitBody as PermitBody, type ConnectorHostStdioControllerFrame as ControllerFrame, type ConnectorHostStdioDeviceFrame as DeviceFrame, type ConnectorHostStdioUnsigned as Unsigned } from './ConnectorHostStdio.js';
/**
 * Canonical transcripts, signing and verification of stdio channel permits and frames; Node-only.
 *
 * @remarks
 * The authority signs permits under `authority:host:stdio:permit`, the controller signs its frames with the channel
 * key under `controller:host:stdio:frame`, and the device signs its frames with its enrolled key under
 * `device:host:stdio:frame`. Each verifier selects the purpose and the key from the authorized permit, never from
 * the frame. A frame transcript commits its payload by SHA-256 rather than carrying the bytes, which keeps the signed
 * message small: on a full 64 KiB payload the pure-JavaScript ML-DSA used by the connector measured 4.2 ms to sign and
 * 2.5 ms to verify over the bytes, against 2.4 ms and 0.6 ms over a digest.
 */
export declare class ConnectorHostStdioProof {
    #private;
    /** The exact bytes the authority signs for a permit. */
    static permitTranscript(value: PermitBody): Buffer;
    /** Commitment to one exact signed permit, which `open` and `renew` frames sign in its place. */
    static permitSha256(value: Permit): string;
    /** The exact bytes the controller signs for a frame; an `input` payload enters by its SHA-256. */
    static controllerTranscript(value: Unsigned<ControllerFrame>): Buffer;
    /** The exact bytes the device signs for a frame; an `output` payload enters by its SHA-256. */
    static deviceTranscript(value: Unsigned<DeviceFrame>): Buffer;
    /** Checks a permit body and signs it with the authority key. */
    static signPermit(key: PurposeSigner, value: PermitBody): Permit;
    /**
     * The permit, when the pinned authority signed it and it is current.
     *
     * @remarks
     * The receiver still checks the bindings it knows: the device its lease, enrollment and process, the controller
     * the environment, process and channel key it asked for.
     *
     * @param value - A permit decoded by `ConnectorHostStdioCodec`
     * @throws {Error} When it was issued too far ahead of `nowMs`, has expired, or its signature does not verify
     */
    static verifyPermit(verifier: PurposeVerifier, authorityPublicKey: string, value: Permit, nowMs: bigint): Permit;
    /**
     * Checks a controller frame and signs it with the channel key.
     *
     * @throws {Error} When the frame is invalid, or an `open` or `renew` permit binds another controller key
     */
    static signController(key: PurposeSigner, value: Unsigned<ControllerFrame>): ControllerFrame;
    /**
     * The payload of a controller frame the channel key signed under a current permit; empty for frames without one.
     *
     * @remarks
     * For `open`, pass the frame's own permit after {@link ConnectorHostStdioProof.verifyPermit}. For `renew`, pass
     * the current permit: the frame must keep its binding, and the caller then verifies the new permit. Input stops
     * when the permit expires, so every controller frame needs an unexpired permit. Sequence order is the caller's.
     *
     * @param frame - A frame decoded by `ConnectorHostStdioCodec`
     * @throws {Error} When the frame names another channel, is stale, the permit expired, or the signature fails
     */
    static verifyController(verifier: PurposeVerifier, permit: Permit, frame: ControllerFrame, nowMs: bigint): Buffer;
    /** Checks a device frame and signs it with the enrolled device key. */
    static signDevice(key: PurposeSigner, value: Unsigned<DeviceFrame>): DeviceFrame;
    /**
     * The payload of a device frame the permit's device key signed; empty for frames without one.
     *
     * @remarks
     * Any permit of the channel serves, since renewals keep the device key. Output the device sent before the permit
     * expired may arrive after it, so expiry is not checked here. Sequence and offset order are the caller's.
     *
     * @param frame - A frame decoded by `ConnectorHostStdioCodec`
     * @throws {Error} When the frame names another channel, is stale, or the signature fails
     */
    static verifyDevice(verifier: PurposeVerifier, permit: Permit, frame: DeviceFrame, nowMs: bigint): Buffer;
}
