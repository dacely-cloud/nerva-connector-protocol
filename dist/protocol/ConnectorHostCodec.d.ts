import { ConnectorHostTool, type ConnectorHostProfile, type ConnectorHostRequest, type ConnectorHostSubmission, type ConnectorHostResponse, type ConnectorHostStatus, type ConnectorHostJobView, type ConnectorHostPublication, type ConnectorHostPermit, type ConnectorHostCompletion, type ConnectorHostAcknowledgment, type ConnectorHostAcknowledged, type ConnectorHostWork } from './ConnectorHost.js';
/** Exact current host contracts validate every external boundary without adopting remote authority. */
export declare class ConnectorHostCodec {
    #private;
    /** Explicit exact quantities are decimal strings in storage, hashing and transport. */
    static encode<T>(value: T): string;
    /** Consent may be disabled while its retained journal remains authoritative. */
    static profile(raw: unknown): ConnectorHostProfile;
    /** The tool name selects a declared operation but never supplies an executable policy grant. */
    static tool(raw: unknown): ConnectorHostTool;
    /** Preserve complete original arguments exactly; local tool validation independently checks their shape. */
    static request(raw: unknown): ConnectorHostRequest;
    /** Admission retains the exact observed sequence so a pruned request cannot be executed again. */
    static submission(raw: unknown): ConnectorHostSubmission;
    /** Missing or oversized outcomes never become successful empty results; only an unsuccessful one is explained. */
    static response(raw: unknown): ConnectorHostResponse;
    /**
     * One failure explanation: a single well-formed line without control or format characters.
     *
     * @throws {Error} When it is empty, longer than {@link ConnectorHostLimits.reasonLength} or not one plain line
     */
    static reason(raw: unknown): string;
    /**
     * One stable machine identifier of a native cause.
     *
     * @throws {Error} When it is not 1 to 64 letters, digits, `_`, `.` or `-` starting with a letter or digit
     */
    static detail(raw: unknown): string;
    /**
     * The exact transcript a response hash commits to.
     *
     * @remarks
     * The device signs a digest of this text and the backend recomputes it, so an explanation cannot be replaced at
     * the relay. A response without an explanation keeps the original three-member form, so results journaled by
     * older connectors keep their hashes.
     */
    static responseCommitment(value: ConnectorHostResponse): string;
    /** Online presence and explicit host consent are independent facts. */
    static status(raw: unknown): ConnectorHostStatus;
    /** Completed responses belong to the complete retained request. */
    static job(raw: unknown): ConnectorHostJobView;
    /** Device publication binds the entire current profile and original private journal. */
    static publication(raw: unknown): ConnectorHostPublication;
    /** A short-lived authority permit is useful only on its exact current device lease. */
    static permit(raw: unknown): ConnectorHostPermit;
    /** A completion binds both request and response commitments before their signatures are considered. */
    static completion(raw: unknown): ConnectorHostCompletion;
    /** Cloud acknowledgment is distinct from device compaction confirmation. */
    static acknowledgment(raw: unknown): ConnectorHostAcknowledgment;
    /** A device acknowledges only the exact result already committed on both sides. */
    static acknowledged(raw: unknown): ConnectorHostAcknowledged;
    /** Only one original can occupy this retained host lane. */
    static work(raw: unknown): ConnectorHostWork;
}
