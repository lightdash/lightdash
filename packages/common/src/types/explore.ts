import { type ApiSourceExplore } from './apiSourceExplore';
import {
    type DbtModelJoinType,
    type FieldSetDefinition,
    type LineageGraph,
    type SupportedDbtAdapter,
} from './dbt';
import { type ExternalSourceRef } from './externalSources';
import {
    type CompiledDimension,
    type CompiledMetric,
    type Dimension,
    type Metric,
    type Source,
} from './field';
import { type LightdashProjectConfig } from './lightdashProjectConfig';
import { type ParametersValuesMap } from './parameters';
import { type PreAggregateDef } from './preAggregate';
import { type TableBase } from './table';
import { type TimeFrames } from './timeFrames';

export enum JoinRelationship {
    ONE_TO_MANY = 'one-to-many',
    MANY_TO_ONE = 'many-to-one',
    ONE_TO_ONE = 'one-to-one',
    MANY_TO_MANY = 'many-to-many',
}

export type ExploreJoin = {
    table: string; // Must match a tableName in containing Explore
    sqlOn: string; // Built sql
    type?: DbtModelJoinType; // Optional join type
    alias?: string; // Optional alias for the joined tableName
    label?: string; // Optional UI label override for the underlying table
    hidden?: boolean;
    fields?: string[]; // Optional list of fields to include from the joined table
    always?: boolean; // Optional flag to always join the table
    relationship?: JoinRelationship;
    description?: string; // Optional description override for the joined table
};

export type CompiledExploreJoin = Pick<
    ExploreJoin,
    'table' | 'sqlOn' | 'type' | 'hidden' | 'always' | 'relationship'
> & {
    compiledSqlOn: string; // SQL on clause with template variables resolved
    tablesReferences?: string[]; // Tables referenced in SQL. Optional, to keep it backwards compatible.
    parameterReferences?: string[];
};

export type CompiledTable = TableBase & {
    dimensions: Record<string, CompiledDimension>;
    metrics: Record<string, CompiledMetric>;
    lineageGraph: LineageGraph;
    source?: Source | undefined;
    uncompiledSqlWhere?: string;
    parameterReferences?: string[];
    parameters?: LightdashProjectConfig['parameters'];
    sets?: Record<string, FieldSetDefinition>;
};

export enum ExploreType {
    VIRTUAL = 'virtual',
    DEFAULT = 'default',
    PRE_AGGREGATE = 'pre_aggregate',
    EXTERNAL_SOURCE = 'external_source',
    API_SOURCE = 'api_source',
}

/**
 * Explores created and owned by users in the app rather than compiled from
 * dbt. They live only in the explore cache and must survive dbt recompiles.
 */
export const USER_MANAGED_EXPLORE_TYPES = [
    ExploreType.VIRTUAL,
    ExploreType.EXTERNAL_SOURCE,
    ExploreType.API_SOURCE,
] as const;

export const isUserManagedExplore = (explore: {
    type?: ExploreType;
}): boolean =>
    explore.type !== undefined &&
    (USER_MANAGED_EXPLORE_TYPES as readonly ExploreType[]).includes(
        explore.type,
    );

export enum InlineErrorType {
    // Fatal error types (ExploreError - explore is broken)
    METADATA_PARSE_ERROR = 'METADATA_PARSE_ERROR',
    EXPLORE_NAME_COLLISION = 'EXPLORE_NAME_COLLISION',
    NO_DIMENSIONS_FOUND = 'NO_DIMENSIONS_FOUND',
    // Warning types (Explore.warnings - explore still usable)
    SKIPPED_JOIN = 'SKIPPED_JOIN',
    MISSING_TABLE = 'MISSING_TABLE',
    FIELD_ERROR = 'FIELD_ERROR',
    SET_VALIDATION_ERROR = 'SET_VALIDATION_ERROR',
    SHOW_UNDERLYING_VALUES_ERROR = 'SHOW_UNDERLYING_VALUES_ERROR',
    INVALID_PARAMETER = 'INVALID_PARAMETER',
    DUPLICATE_FIELD_NAME = 'DUPLICATE_FIELD_NAME',
    MODEL_FILTER_ERROR = 'MODEL_FILTER_ERROR',
    WAREHOUSE_COLUMN_ERROR = 'WAREHOUSE_COLUMN_ERROR',
}

export type SkippedJoinSource = {
    sourceUuid: string;
    sourceName: string;
};

export type SkippedJoin = {
    alias: string;
    modelName: string;
    sources: SkippedJoinSource[];
};

export type KeptFromRefresh = {
    since: string;
};

export type InlineError = {
    type: InlineErrorType;
    message: string;
    skippedJoin?: SkippedJoin;
    keptFromRefresh?: KeptFromRefresh;
};

export type PreAggregateSource = {
    sourceExploreName: string;
    preAggregateName: string;
    // Present ⇒ external pre-aggregate: served from this table on the project warehouse
    externalTable?: string;
};

export type CustomMetaValue = string | number | boolean;

export type DbtExploreIdentity = {
    sourceUuid: string | null;
    sourceName: string | null;
    packageName: string;
    uniqueId: string;
    modelName: string;
    version?: string | number | null;
    latestVersion?: string | number | null;
};

export type Explore = {
    dbtModelIdentity?: DbtExploreIdentity;
    name: string; // Must be sql friendly (a-Z, 0-9, _)
    label: string; // Friendly name
    tags: string[];
    /** @deprecated Use `groups` instead */
    groupLabel?: string;
    /**
     * Nested groups for the sidebar (max 5 levels). Group keys resolve to
     * labels/descriptions via the project-level `table_groups` config
     * (fetched separately); missing keys fall back to using the key as
     * the label.
     */
    groups?: string[];
    combineJoinedFields?: boolean; // Display visible joined fields in shared sidebar sections.
    baseTable: string; // Must match a tableName in tables
    joinedTables: CompiledExploreJoin[]; // Must match a tableName in tables
    tables: { [tableName: string]: CompiledTable }; // All tables in this explore, potentially filtered by user attributes
    unfilteredTables?: { [tableName: string]: CompiledTable }; // All tables, without user attribute filters, for error handling
    targetDatabase: SupportedDbtAdapter; // Type of target database e.g. postgres/redshift/bigquery/snowflake/databricks
    warehouse?: string;
    databricksCompute?: string;
    ymlPath?: string;
    sqlPath?: string;
    type?: ExploreType;
    caseSensitive?: boolean; // When false, all string filters in this explore will be case insensitive. Default is true
    // Spotlight config for this explore
    spotlight?: {
        visibility: LightdashProjectConfig['spotlight']['default_visibility'];
        categories?: string[]; // yaml_reference
        owner?: string; // model owner email (inherited by metrics)
    };
    aiHint?: string | string[];
    customMeta?: Record<string, CustomMetaValue>;
    parameters?: LightdashProjectConfig['parameters'];
    /** Project `granularity_labels` overrides, keyed by TimeFrames. Consumed
     *  by the date zoom to relabel standard granularities. */
    granularityLabels?: Partial<Record<TimeFrames, string>>;
    savedParameterValues?: ParametersValuesMap; // Parameter values stored with virtual views
    preAggregates?: PreAggregateDef[];
    preAggregateSource?: PreAggregateSource;
    /** Present ⇒ generated from an external source table (CSV upload, Google Sheet). */
    externalSource?: ExternalSourceRef;
    /** Present ⇒ queried live through a live source's API. */
    apiSource?: ApiSourceExplore;
    /**
     * Non-fatal compilation or validation warnings (e.g. fields that failed to
     * compile, warehouse-rejected column references). The explore is still usable.
     */
    warnings?: InlineError[];
};

export type ExploreError = Partial<Explore> &
    Pick<Explore, 'name' | 'label' | 'groupLabel' | 'groups'> & {
        errors: InlineError[];
    };

/**
 * Check if an explore is an ExploreError (failed to compile completely).
 * ExploreError has 'errors' field, working Explore does not.
 */
export const isExploreError = (
    explore: Explore | ExploreError,
): explore is ExploreError => 'errors' in explore;

type ExploreSplitCandidateTable = Pick<CompiledTable, 'originalName'>;

type ValidExploreSplitCandidateSource = {
    name: string;
    baseTable: string;
    tables: Record<string, ExploreSplitCandidateTable>;
};

type FailedExploreSplitCandidateSource = {
    name: string;
    errors: unknown;
    baseTable?: string;
    tables?: Record<string, ExploreSplitCandidateTable>;
};

type ExploreSplitCandidateSource =
    | ValidExploreSplitCandidateSource
    | FailedExploreSplitCandidateSource;

export const getExploreSplitCandidates = (
    exploreName: string,
    explores: ExploreSplitCandidateSource[],
): string[] => {
    const candidates = explores.flatMap((explore) => {
        if ('errors' in explore) return [];
        const baseTable = explore.tables[explore.baseTable];
        // Package names can contain `__`, so match the qualified suffix rather
        // than treating the separator as something we can parse.
        return baseTable?.originalName === exploreName &&
            explore.name.endsWith(`__${exploreName}`)
            ? [explore.name]
            : [];
    });

    return [...new Set(candidates)].sort();
};

type SummaryExploreFields =
    | 'name'
    | 'label'
    | 'tags'
    | 'groupLabel'
    | 'groups'
    | 'type'
    | 'preAggregateSource'
    | 'externalSource'
    | 'aiHint'
    | 'customMeta'
    | 'warnings';
type SummaryExploreErrorFields =
    | 'name'
    | 'label'
    | 'tags'
    | 'groupLabel'
    | 'groups'
    | 'type'
    | 'aiHint'
    | 'customMeta'
    | 'errors';
type SummaryExtraFields = {
    description?: string;
    schemaName: string;
    databaseName: string;
    /** The base table's relation identifier, as the warehouse quotes it; absent when the base table is a query. */
    sqlTable?: string;
    /** Every tag on the base table's own fields; only on a list asked for with them. */
    baseTableFieldTags?: string[];
};

// Dotted names, each bare or quoted; a quoted name may hold spaces, a bare one holds no space or parenthesis
const RELATION_IDENTIFIER =
    /^(?:"[^"]*"|`[^`]*`|\[[^\]]*\]|[^\s().]+)(?:\.(?:"[^"]*"|`[^`]*`|\[[^\]]*\]|[^\s().]+))*$/;

/** A summary names the relation a model reads and never carries SQL: a base table that is a query has no identifier. */
export const relationIdentifierOf = (
    sqlTable: string | null | undefined,
): string | undefined =>
    sqlTable && RELATION_IDENTIFIER.test(sqlTable) ? sqlTable : undefined;

type SummaryBindingFields = {
    warehouseConnectionUuid: string | null;
    dbtSourceUuid?: string;
};

export type SummaryExplore =
    | (Pick<Explore, SummaryExploreFields> &
          SummaryExtraFields &
          SummaryBindingFields)
    | (Pick<ExploreError, SummaryExploreErrorFields> &
          Partial<SummaryExtraFields> &
          SummaryBindingFields);

/**
 * Check if a SummaryExplore is from an ExploreError (completely failed to compile).
 * ExploreError has 'errors' field with actual errors, working Explore may have 'warnings'.
 */
export const isSummaryExploreError = (
    summary: SummaryExplore,
): summary is Pick<ExploreError, SummaryExploreErrorFields> &
    Partial<SummaryExtraFields> &
    SummaryBindingFields =>
    'errors' in summary &&
    summary.errors !== null &&
    summary.errors !== undefined;

/** A compiled explore as the explore list carries it, read from no warehouse connection. */
export const toExploreSummary = (
    explore: Explore | ExploreError,
): SummaryExplore => {
    if (isExploreError(explore)) {
        return {
            name: explore.name,
            label: explore.label,
            tags: explore.tags,
            groupLabel: explore.groupLabel,
            groups: explore.groups,
            type: explore.type,
            aiHint: explore.aiHint,
            customMeta: explore.customMeta,
            errors: explore.errors,
            warehouseConnectionUuid: null,
        };
    }
    const baseTable = explore.tables[explore.baseTable];
    return {
        name: explore.name,
        label: explore.label,
        tags: explore.tags,
        groupLabel: explore.groupLabel,
        groups: explore.groups,
        type: explore.type,
        preAggregateSource: explore.preAggregateSource,
        externalSource: explore.externalSource,
        aiHint: explore.aiHint,
        customMeta: explore.customMeta,
        warnings: explore.warnings,
        description: baseTable.description,
        schemaName: baseTable.schema,
        databaseName: baseTable.database,
        sqlTable: relationIdentifierOf(baseTable.sqlTable),
        warehouseConnectionUuid: null,
    };
};

// Compiled from a dbt or Lightdash YAML deploy, not a virtual/uploaded/pre-aggregate explore
export const isSemanticLayerExplore = (summary: SummaryExplore): boolean =>
    !isSummaryExploreError(summary) &&
    (summary.type === undefined || summary.type === ExploreType.DEFAULT);

export const hasSemanticLayerExplore = (summaries: SummaryExplore[]): boolean =>
    summaries.some(isSemanticLayerExplore);

export type Table = TableBase & {
    dimensions: { [fieldName: string]: Dimension }; // Field names must be unique across dims and metrics
    metrics: { [fieldName: string]: Metric }; //
    lineageGraph: LineageGraph; // DAG structure representing the lineage of the table
    source?: Source;
    parameters?: LightdashProjectConfig['parameters'];
    sets?: Record<string, FieldSetDefinition>;
};

export enum CustomViewType {
    VIRTUAL = 'virtual',
    WRITE_BACK = 'write_back',
}
