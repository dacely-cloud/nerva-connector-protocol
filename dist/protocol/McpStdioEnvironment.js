// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary
import { ExecutionMachineBoundary as Boundary } from '../execution/ExecutionMachineBoundary.js';
import { ConnectorHostPlatform } from './ConnectorHost.js';
/** Device-local environment inheritance for a stdio configuration imported from Codex. */
export class McpStdioEnvironment {
    static #posix = [
        'HOME',
        'LOGNAME',
        'PATH',
        'SHELL',
        'USER',
        '__CF_USER_TEXT_ENCODING',
        'LANG',
        'LC_ALL',
        'TERM',
        'TMPDIR',
        'TZ',
    ];
    static #windows = [
        'PATH',
        'PATHEXT',
        'SHELL',
        'COMSPEC',
        'SYSTEMROOT',
        'WINDIR',
        'SYSTEMDRIVE',
        'USERNAME',
        'USERDOMAIN',
        'USERPROFILE',
        'HOMEDRIVE',
        'HOMEPATH',
        'PROGRAMFILES',
        'PROGRAMFILES(X86)',
        'PROGRAMW6432',
        'PROGRAMDATA',
        'LOCALAPPDATA',
        'APPDATA',
        'TEMP',
        'TMP',
        'TMPDIR',
        'POWERSHELL',
        'PWSH',
    ];
    static #certificates = [
        'CODEX_CA_CERTIFICATE',
        'SSL_CERT_FILE',
        'REQUESTS_CA_BUNDLE',
        'CURL_CA_BUNDLE',
        'NODE_EXTRA_CA_CERTS',
        'GIT_SSL_CAINFO',
        'CARGO_HTTP_CAINFO',
        'PIP_CERT',
        'BUNDLE_SSL_CA_CERT',
        'npm_config_cafile',
        'NPM_CONFIG_CAFILE',
    ];
    static #privateNames = new Set([
        'CODEX_EXEC_SERVER_NOISE_AUTH_TOKEN',
        'NODE_REPL_AUTH_TOKEN',
        'CODEX_GUARDIAN_DECISIONS_API_KEY',
        'OPENAI_FEDERATION_RULE_ID',
        'OPENAI_IDENTITY_TOKEN_FILE',
        'OPENAI_WORKLOAD_IDENTITY_CONTEXT',
    ]);
    static read(raw) {
        const names = new Set();
        for (const item of Boundary.array(raw, 128)) {
            const name = Boundary.text(item, 256);
            if (name === '' || name.includes('=') || name.includes('\0')) {
                throw new Error('Invalid inherited MCP environment name');
            }
            if (!this.excluded(name)) {
                names.add(name);
            }
        }
        return Array.from(names).sort();
    }
    static excluded(name) {
        return this.#privateNames.has(name.toUpperCase());
    }
    static names(platform, additional) {
        return [
            ...(platform === ConnectorHostPlatform.Windows ? this.#windows : this.#posix),
            ...this.#certificates,
            ...additional,
        ];
    }
}
