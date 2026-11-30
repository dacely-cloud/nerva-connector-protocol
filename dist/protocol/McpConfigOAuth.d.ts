/** Public sign-in settings. Tokens and client secrets are device-local credentials. */
export interface McpConfigOAuthOptions {
    readonly scope?: string;
    readonly clientId?: string;
    readonly clientMetadataUrl?: string;
    readonly callbackPort?: number;
    readonly redirectUri?: string;
}
/** Validate public client settings consistently in imported catalogs and sign-in commands. */
export declare class McpConfigOAuth {
    #private;
    static read(raw: unknown): McpConfigOAuthOptions;
    /** Convert the documented Copilot CLI scope array to the OAuth scope string. */
    static scopes(raw: unknown): string;
}
