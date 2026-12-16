import { type ConnectorHostStdioPermit as Permit, type ConnectorHostStdioPermitBody as PermitBody, type ConnectorHostStdioControllerFrame as ControllerFrame, type ConnectorHostStdioDeviceFrame as DeviceFrame, type ConnectorHostStdioInput as Input, type ConnectorHostStdioOutput as Output, type ConnectorHostStdioUnsigned as Unsigned } from './ConnectorHostStdio.js';
/**
 * Strict decoding of stdio channel permits and frames; Node-only.
 *
 * @remarks
 * Every record must hold exactly its declared own data fields, so a missing, extra, inherited or accessor field is
 * refused. Exact quantities are canonical decimal strings on the wire and `bigint` once decoded. Decoding checks
 * shape and self-consistency only; signatures, freshness and channel state belong to `ConnectorHostStdioProof` and
 * the receiver.
 */
export declare class ConnectorHostStdioCodec {
    #private;
    /** A signed channel permit whose lifetime and windows are inside their bounds. */
    static permit(raw: unknown): Permit;
    /** A typed permit body together with `signature`, checked by the same rules as a decoded permit. */
    static capturePermit(value: PermitBody, signature: string): Permit;
    /**
     * One controller frame.
     *
     * @remarks
     * `open` must have `seq` 1 and every other kind at least 2. An embedded permit must name the frame's own channel
     * and generation.
     */
    static controller(raw: unknown): ControllerFrame;
    /**
     * One device frame.
     *
     * @remarks
     * `opened` must have `seq` 1, `closed` at least 1 (it may refuse an open) and every other kind at least 2.
     */
    static device(raw: unknown): DeviceFrame;
    /** A typed controller frame together with `signature`, checked by the same rules as a decoded one. */
    static captureController(value: Unsigned<ControllerFrame>, signature: string): ControllerFrame;
    /** A typed device frame together with `signature`, checked by the same rules as a decoded one. */
    static captureDevice(value: Unsigned<DeviceFrame>, signature: string): DeviceFrame;
    /** Bounds the text to {@link ConnectorHostStdioLimits.frameBytes} before parsing one controller frame. */
    static decodeController(json: string): ControllerFrame;
    /** Bounds the text to {@link ConnectorHostStdioLimits.frameBytes} before parsing one device frame. */
    static decodeDevice(json: string): DeviceFrame;
    /**
     * The wire text of a decoded frame or permit, with exact quantities as decimal strings.
     *
     * @throws {Error} When the text exceeds {@link ConnectorHostStdioLimits.frameBytes}
     */
    static encode(value: ControllerFrame | DeviceFrame | Permit): string;
    /** The raw bytes of a checked `input` or `output` frame, signed or not; its base64 is already canonical and bounded. */
    static payload(frame: Unsigned<Input> | Unsigned<Output>): Buffer;
    /**
     * The renewal permit when it keeps the current permit's channel binding.
     *
     * @remarks
     * Only the lease, issue time and expiry may change, and neither time may move backwards.
     *
     * @throws {Error} When any other binding differs or a time moves backwards
     */
    static renewal(current: Permit, next: Permit): Permit;
}
