// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

import { ExecutionMachineBoundary as Boundary } from '../execution/ExecutionMachineBoundary.js';

export const McpOAuthClientAuth = {
    Secret: 'client_secret',
    Basic: 'client_secret_basic',
    Post: 'client_secret_post',
} as const;
export type McpOAuthClientAuth = (typeof McpOAuthClientAuth)[keyof typeof McpOAuthClientAuth];

export const McpOAuthGrant = { Code: 'authorization_code', Client: 'client_credentials' } as const;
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
export class McpConfigOAuth {
    public static read(raw: unknown): McpConfigOAuthOptions {
        if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
            throw new Error('OAuth options must be a JSON object');
        }
        const keys: readonly string[] = Object.keys(raw);
        const allowed: readonly string[] = [
            'scope',
            'clientId',
            'clientMetadataUrl',
            'callbackPort',
            'redirectUri',
            'clientAuth',
            'grantType',
        ];
        if (keys.some((key: string): boolean => !allowed.includes(key))) {
            throw new Error('Unsupported OAuth option');
        }
        const options: Readonly<Record<string, unknown>> = Boundary.record(raw, keys);
        const scope: string | undefined = this.#text(options['scope']);
        const clientId: string | undefined = this.#text(options['clientId']);
        const metadata: string | undefined = this.#text(options['clientMetadataUrl']);
        const port: number | undefined =
            options['callbackPort'] === undefined
                ? undefined
                : Boundary.count(options['callbackPort'], 1, 65535);
        let clientMetadataUrl: string | undefined;
        if (metadata !== undefined) {
            const url: URL | null = URL.parse(metadata);
            if (
                clientId !== undefined ||
                url?.protocol !== 'https:' ||
                url.pathname === '/' ||
                url.username ||
                url.password ||
                url.hash
            ) {
                throw new Error(
                    'Use one public OAuth client ID or an HTTPS client metadata document',
                );
            }
            clientMetadataUrl = url.href;
        }
        const redirectUri: string | undefined = this.#text(options['redirectUri']);
        if (redirectUri !== undefined) {
            const url: URL | null = URL.parse(redirectUri);
            if (
                port !== undefined ||
                url?.protocol !== 'http:' ||
                url.hostname !== '127.0.0.1' ||
                url.port === '' ||
                (url.href !== redirectUri && url.origin !== redirectUri) ||
                url.username ||
                url.password ||
                url.search ||
                url.hash
            ) {
                throw new Error(
                    'Use one OAuth callback port or an exact HTTP IPv4 loopback redirect URI',
                );
            }
        }
        const clientAuth: McpOAuthClientAuth | undefined = Object.values(McpOAuthClientAuth).find(
            (method: McpOAuthClientAuth): boolean => method === options['clientAuth'],
        );
        const grantType: unknown = options['grantType'];
        if (
            (options['clientAuth'] !== undefined && clientAuth === undefined) ||
            (grantType !== undefined &&
                grantType !== McpOAuthGrant.Code &&
                grantType !== McpOAuthGrant.Client) ||
            (clientAuth !== undefined && clientId === undefined) ||
            (grantType === McpOAuthGrant.Client &&
                (clientAuth === undefined || port !== undefined || redirectUri !== undefined))
        ) {
            throw new Error('Invalid pre-registered OAuth client authentication or grant');
        }
        return {
            ...(scope === undefined ? {} : { scope }),
            ...(clientId === undefined ? {} : { clientId }),
            ...(clientMetadataUrl === undefined ? {} : { clientMetadataUrl }),
            ...(port === undefined ? {} : { callbackPort: port }),
            ...(redirectUri === undefined ? {} : { redirectUri }),
            ...(clientAuth === undefined ? {} : { clientAuth }),
            ...(grantType === McpOAuthGrant.Client ? { grantType } : {}),
        };
    }

    /** Convert the documented Copilot CLI scope array to the OAuth scope string. */
    public static scopes(raw: unknown): string {
        const entries: readonly unknown[] = Boundary.array(raw, 64);
        const scopes: readonly string[] = Array.from(entries, (entry: unknown): string => {
            const scope: string = Boundary.text(entry, 4096);
            for (const character of scope) {
                const code: number = character.charCodeAt(0);
                if (code < 33 || code > 126 || code === 34 || code === 92) {
                    throw new Error('Invalid OAuth scope token');
                }
            }
            return scope;
        });
        if (scopes.length === 0) {
            throw new Error('OAuth scopes must contain at least one token');
        }
        return Boundary.text(scopes.join(' '), 4096);
    }

    static #text(raw: unknown): string | undefined {
        if (raw === undefined) {
            return undefined;
        }
        const value: string = Boundary.text(raw, 4096);
        if (value === '' || value.includes('\r') || value.includes('\n')) {
            throw new Error('OAuth text options must fit on one line');
        }
        return value;
    }
}
