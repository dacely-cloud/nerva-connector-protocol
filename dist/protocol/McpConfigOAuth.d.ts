export declare const McpOAuthClientAuth: {
    readonly Secret: 'client_secret';
    readonly Basic: 'client_secret_basic';
    readonly Post: 'client_secret_post';
};
export type McpOAuthClientAuth = (typeof McpOAuthClientAuth)[keyof typeof McpOAuthClientAuth];
export declare const McpOAuthGrant: {
    readonly Code: 'authorization_code';
    readonly Client: 'client_credentials';
};
export type McpOAuthGrant = (typeof McpOAuthGrant)[keyof typeof McpOAuthGrant];
/** Sign-in settings. Tokens and client secret values stay on the device. */
export interface McpConfigOAuthOptions {
    readonly scope?: string;
    readonly clientId?: string;
    readonly clientMetadataUrl?: string;
    readonly callbackPort?: number;
    readonly redirectUri?: string;
    readonly clientAuth?: McpOAuthClientAuth;
    readonly grantType?: typeof McpOAuthGrant.Client;
}
/** Validate client settings consistently in imported catalogs and sign-in commands. */
export declare class McpConfigOAuth {
    #private;
    static read(raw: unknown): McpConfigOAuthOptions;
    /** Convert the documented Copilot CLI scope array to the OAuth scope string. */
    static scopes(raw: unknown): string;
}
