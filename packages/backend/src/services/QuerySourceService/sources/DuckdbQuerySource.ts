import {
    ParameterError,
    QuerySourceType,
    type DuckdbSourceQuery,
    type FeatureFlags,
    type QuerySourceDefinition,
    type QuerySourceSchema,
    type SourceQuery,
} from '@lightdash/common';
import type { AsyncQueryService } from '../../AsyncQueryService/AsyncQueryService';
import type { DuckdbQueryPlan } from '../../AsyncQueryService/types';
import {
    getOwn,
    type QuerySourceClient,
    type ScanSchemaArgs,
    type SourceQuerySubmissionResult,
    type SubmitSourceQueryArgs,
} from '../types';
import { withoutDocumentAuthority } from './withoutDocumentAuthority';

type DuckdbQuerySourceArguments = {
    asyncQueryService: AsyncQueryService;
};

/**
 * The DuckDB compose engine as a query source. It has no schema of its own:
 * its tables are the references handed to each query, which makes it the
 * merge/transform step of a multi-source pipeline — other queries' results
 * become named tables the SQL joins and reshapes.
 */
export class DuckdbQuerySource implements QuerySourceClient {
    readonly definition: QuerySourceDefinition = {
        sourceType: QuerySourceType.DUCKDB,
        label: 'Fusion query engine',
        description:
            'DuckDB SQL over other query results. References expose results as named tables: an array of node ids (each a table named by its node id) or a {tableName: nodeIdOrQueryUuid} map. A referenced result keeps the column names of the query that produced it — field ids for semanticLayer queries, SELECT output names for sql queries. References to still-running queries are waited on. At least one reference is required: the query runs on a session that can reach only the results it references.',
    };

    readonly supportsPivot = true;

    readonly requiredFeatureFlags: FeatureFlags[] = [];

    readonly unavailableReason: string | null = null;

    private readonly asyncQueryService: AsyncQueryService;

    constructor(args: DuckdbQuerySourceArguments) {
        this.asyncQueryService = args.asyncQueryService;
    }

    private static assertSourceQuery(query: SourceQuery): DuckdbSourceQuery {
        if (query.sourceType !== QuerySourceType.DUCKDB) {
            throw new ParameterError(
                `Expected a ${QuerySourceType.DUCKDB} query, got "${query.sourceType}"`,
            );
        }
        return query;
    }

    /** The array shorthand exposes each referenced node as a table of the same name. */
    private static normalizeReferences(
        references: DuckdbSourceQuery['references'],
    ): Record<string, string> | undefined {
        if (references === undefined) return undefined;
        if (Array.isArray(references)) {
            return Object.fromEntries(
                references.map((nodeId) => [nodeId, nodeId]),
            );
        }
        return references;
    }

    /** A supplied column's provenance may name a node; it resolves like a table reference. */
    private static resolvePlanReferences(
        plan: DuckdbQueryPlan,
        resolvedReferences: Record<string, string>,
    ): DuckdbQueryPlan {
        if (plan.columns.mode !== 'supplied') return plan;
        const originalColumns = Object.fromEntries(
            Object.entries(plan.columns.originalColumns).map(
                ([reference, column]) => {
                    const sourceQueryUuid = column.provenance?.sourceQueryUuid;
                    if (sourceQueryUuid === undefined) {
                        return [reference, column];
                    }
                    return [
                        reference,
                        {
                            ...column,
                            provenance: {
                                ...column.provenance,
                                sourceQueryUuid:
                                    getOwn(
                                        resolvedReferences,
                                        sourceQueryUuid,
                                    ) ?? sourceQueryUuid,
                            },
                        },
                    ];
                },
            ),
        );
        return { ...plan, columns: { ...plan.columns, originalColumns } };
    }

    // eslint-disable-next-line class-methods-use-this
    async scanSchema(_args: ScanSchemaArgs): Promise<QuerySourceSchema> {
        return {
            sourceType: QuerySourceType.DUCKDB,
            tables: [],
        };
    }

    getQueryReferences(query: SourceQuery): string[] {
        const sourceQuery = DuckdbQuerySource.assertSourceQuery(query);
        return Object.values(
            DuckdbQuerySource.normalizeReferences(sourceQuery.references) ?? {},
        );
    }

    /**
     * User attribute overrides have nothing to apply to here: referenced
     * results were produced under them and compose SQL carries no attribute
     * references.
     *
     * Without a plan the query takes the public compose SQL path, which
     * carries its own flag and ability gates and pivots over the columns it
     * discovers. With a plan it goes straight to the execution tail, where
     * the plan's composer owns the pivot stage; the caller that built the
     * plan owns authorization.
     */
    async submitQuery({
        account,
        projectUuid,
        context,
        querySurface,
        query,
        resolvedReferences,
        parameters,
        invalidateCache,
        pivotConfiguration,
        plan,
        authority,
        userAttributeOverrides,
        intrinsicUserAttributeOverrides,
    }: SubmitSourceQueryArgs): Promise<SourceQuerySubmissionResult> {
        const sourceQuery = DuckdbQuerySource.assertSourceQuery(query);

        const normalized = DuckdbQuerySource.normalizeReferences(
            sourceQuery.references,
        );
        const references = normalized
            ? Object.fromEntries(
                  Object.entries(normalized).map(([tableName, reference]) => [
                      tableName,
                      getOwn(resolvedReferences, reference) ?? reference,
                  ]),
              )
            : undefined;

        const args = {
            authority: withoutDocumentAuthority(authority),
            account,
            projectUuid,
            sql: sourceQuery.sql,
            limit: sourceQuery.limit,
            references,
            context,
            querySurface,
            parameters,
            invalidateCache,
            pivotConfiguration: pivotConfiguration ?? undefined,
            userAttributeOverrides,
            intrinsicUserAttributeOverrides,
        };
        const { queryUuid } =
            plan === null
                ? await this.asyncQueryService.executeAsyncComposeSqlQuery(args)
                : await this.asyncQueryService.executeAsyncDuckdbSourceQuery({
                      ...args,
                      plan: DuckdbQuerySource.resolvePlanReferences(
                          plan,
                          resolvedReferences,
                      ),
                  });

        // Whether the run is served from an earlier one over the same result
        // files is known only once its references are bound, so submit
        // cannot report it; the row and the merge event carry it
        return { queryUuid, cacheHit: false };
    }
}
