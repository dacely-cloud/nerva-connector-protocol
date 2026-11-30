/**
 * The name a person gives an MCP server in a saved catalog.
 *
 * @remarks
 * Kept apart from the configuration parser so that metadata which only names saved servers, such as a connector's
 * system specification, validates names without loading the parser.
 */
export declare class McpServerName {
    /** Most servers one saved catalog may define. */
    static readonly catalogLimit: 64;
    /**
     * Validates one server name.
     *
     * @throws {Error} When it is not 1 to 64 letters, digits, `_` or `-` starting with a letter or digit
     */
    static read(raw: unknown): string;
}
