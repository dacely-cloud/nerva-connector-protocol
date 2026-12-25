/**
 * The connector's own version, carried as one name in the inventory's capability list.
 *
 * @remarks
 * Information for diagnostics only: a connector reports it about itself, so nothing may be allowed, refused or offered
 * because of it. A name in the list keeps a new connector connected to a server that does not know it, which a new
 * field would not.
 */
export declare class ConnectorVersionName {
    #private;
    /**
     * The name for a version such as `0.1.55`.
     *
     * @throws {Error} When the version is not three numbers of at most five digits
     */
    static of(version: string): string;
    /** The version in a sent capability list, or `null` when it holds none or more than one. */
    static read(names: readonly string[]): string | null;
    /** Whether a text is a version this name can carry; at most 17 characters. */
    static valid(version: string): boolean;
}
