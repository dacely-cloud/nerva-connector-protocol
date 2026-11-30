// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

/**
 * The name a person gives an MCP server in a saved catalog.
 *
 * @remarks
 * Kept apart from the configuration parser so that metadata which only names saved servers, such as a connector's
 * system specification, validates names without loading the parser.
 */
export class McpServerName {
    /** Most servers one saved catalog may define. */
    public static readonly catalogLimit: 64 = 64;

    /**
     * Validates one server name.
     *
     * @throws {Error} When it is not 1 to 64 letters, digits, `_` or `-` starting with a letter or digit
     */
    public static read(raw: unknown): string {
        if (typeof raw !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/u.test(raw)) {
            throw new Error(
                'MCP server names must use up to 64 letters, numbers, hyphens or underscores',
            );
        }
        return raw;
    }
}
