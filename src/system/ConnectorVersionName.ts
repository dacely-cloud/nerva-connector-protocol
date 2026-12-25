// SPDX-FileCopyrightText: 2026 Dacely <business@dacely.com>
// SPDX-License-Identifier: LicenseRef-Proprietary

/**
 * The connector's own version, carried as one name in the inventory's capability list.
 *
 * @remarks
 * Information for diagnostics only: a connector reports it about itself, so nothing may be allowed, refused or offered
 * because of it. A name in the list keeps a new connector connected to a server that does not know it, which a new
 * field would not.
 */
export class ConnectorVersionName {
    static readonly #version: RegExp =
        /^(?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4})\.(?:0|[1-9][0-9]{0,4})$/u;
    static readonly #prefix: string = 'connector-';

    /**
     * The name for a version such as `0.1.55`.
     *
     * @throws {Error} When the version is not three numbers of at most five digits
     */
    public static of(version: string): string {
        if (!this.valid(version)) {
            throw new Error('Invalid connector version');
        }
        return this.#prefix + version.replaceAll('.', '-');
    }

    /** The version in a sent capability list, or `null` when it holds none or more than one. */
    public static read(names: readonly string[]): string | null {
        const versions: readonly string[] = names
            .filter((name: string): boolean => name.startsWith(this.#prefix))
            .map((name: string): string => name.slice(this.#prefix.length).replaceAll('-', '.'))
            .filter((version: string): boolean => this.valid(version));
        return versions.length === 1 ? (versions[0] ?? null) : null;
    }

    /** Whether a text is a version this name can carry; at most 17 characters. */
    public static valid(version: string): boolean {
        return this.#version.test(version);
    }
}
