interface McpConfigEnvironmentVariable {
    readonly name: string;
    readonly fallback?: string;
}
export type McpConfigHeaderPart = string | McpConfigEnvironmentVariable;
export type McpConfigHeaderTemplates = Readonly<Record<string, readonly McpConfigHeaderPart[]>>;
/** Parse the environment references accepted by the source client without reading controller variables. */
export declare class McpConfigHeaderEnvironment {
    #private;
    /** Construct a device-local reference from a source format's bare variable name. */
    static reference(raw: unknown, fallback?: string): string;
    /** Environment values can authenticate an MCP request but cannot change its transport framing. */
    static controlled(name: string): boolean;
    /** Literal headers keep their original representation for old and new connectors. */
    static parts(value: string): readonly McpConfigHeaderPart[] | null;
    /** Revalidates persisted normalized references without interpreting stored literal header values. */
    static stored(raw: unknown): readonly McpConfigHeaderPart[];
}
export {};
