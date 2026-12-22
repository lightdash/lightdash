import type {
    Account,
    DateZoom,
    FeatureFlags,
    IntrinsicUserAttributes,
    ParametersValuesMap,
    PivotConfiguration,
    QueryExecutionContext,
    QueryNodeId,
    QuerySourceDefinition,
    QuerySourceSchema,
    QuerySurface,
    SourceQuery,
    UserAttributeValueMap,
} from '@lightdash/common';
import type {
    DuckdbQueryPlan,
    QueryRunAuthority,
} from '../AsyncQueryService/types';

export const getOwn = <Value>(
    record: Record<string, Value>,
    key: string,
): Value | undefined => (Object.hasOwn(record, key) ? record[key] : undefined);

export type ScanSchemaArgs = {
    account: Account;
    projectUuid: string;
};

/**
 * Execution context shared by every query of one submission.
 */
export type SourceQueryExecutionContext = {
    querySurface?: QuerySurface;
    /** Parameter values every node resolves its references against. */
    parameters: ParametersValuesMap;
    /**
     * Never optional: overrides come from the caller's runtime (embed, MCP,
     * AI agent) and a dropped override shows a user another tenant's rows.
     * Callers without overrides pass an empty map.
     */
    userAttributeOverrides: UserAttributeValueMap;
    /** Replaces the caller's intrinsic attributes (an embed viewer's email); null keeps them. */
    intrinsicUserAttributeOverrides: IntrinsicUserAttributes | null;
    invalidateCache: boolean;
};

/** The AI agent run a batch belongs to, for analytics. */
export type SourceQueryAiAttribution = {
    aiAgentUuid: string | null;
    threadUuid: string | null;
    promptUuid: string | null;
};

/** A submission's queries, each under its own or its generated node id. */
export type SubmittedSourceQueries = Array<
    SourceQuery & { nodeId: QueryNodeId }
>;

export type ValidateSourceQueryArgs = SourceQueryExecutionContext & {
    authority: QueryRunAuthority;
    account: Account;
    projectUuid: string;
    query: SourceQuery;
    submission: SubmittedSourceQueries;
};

export type SubmitSourceQueryArgs = SourceQueryExecutionContext & {
    authority: QueryRunAuthority;
    account: Account;
    /** Set only by trusted rerun callers when execution and access identities differ. */
    accessAccount?: Account;
    projectUuid: string;
    context: QueryExecutionContext;
    query: SourceQuery;
    /** Every query of the submission, so a node can read what it references. */
    submission: SubmittedSourceQueries;
    /**
     * Reference value -> queryUuid, for reference values that named upstream
     * DAG nodes. Reference values not in this map already are queryUuids of
     * existing results and pass through unchanged.
     */
    resolvedReferences: Record<string, string>;
    /** The node's own pivot, lifted off the query so every source reads one place. */
    pivotConfiguration: PivotConfiguration | null;
    /** The date zoom a bound composer run gives this node; null elsewhere. */
    dateZoom: DateZoom | null;
    /**
     * How a duckdb node executes. Null is the public plan: the gated compose
     * SQL path, columns discovered, shared results session. Only internal
     * submissions carry a plan; the public endpoint cannot express one.
     */
    plan: DuckdbQueryPlan | null;
};

/**
 * The contract every query source implements: describe itself, scan its
 * schema into the standard shape, declare which result references a query
 * consumes (the DAG edges), and submit a query returning a queryUuid whose
 * results flow through the standard async query pipeline.
 *
 * Each source owns its authorization: submitQuery and scanSchema must apply
 * the same access checks as the execution path they wrap. New sources —
 * HTTP APIs, Google Sheets, CSV uploads — implement this interface and
 * register with QuerySourceRegistry; how a source authenticates against its
 * backing system is an implementation detail behind this contract.
 */
export type SourceQuerySubmissionResult = {
    queryUuid: string;
    /** Whether the submission was served from an earlier result rather than run. */
    cacheHit: boolean;
};

export interface QuerySourceClient {
    definition: QuerySourceDefinition;
    /** Whether a query of this source may carry a pivotConfiguration. */
    supportsPivot: boolean;
    /** Flags that must all be on for the org to list, scan or submit this source. */
    requiredFeatureFlags: FeatureFlags[];
    /** What this deployment's config lacks to run this source; null when it can. */
    unavailableReason: string | null;
    scanSchema(args: ScanSchemaArgs): Promise<QuerySourceSchema>;
    getQueryReferences(query: SourceQuery): string[];
    /** Refuses a query before any node of its submission runs. */
    validateQuery?(args: ValidateSourceQueryArgs): Promise<void>;
    submitQuery(
        args: SubmitSourceQueryArgs,
    ): Promise<SourceQuerySubmissionResult>;
}
