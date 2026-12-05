import {
    ApiPreAggregateStatsResults,
    CreateWarehouseCredentials,
    DateZoom,
    ItemsMap,
    NotImplementedError,
    ParameterDefinitions,
    ParametersValuesMap,
    PivotConfiguration,
    UserAccessControls,
    WarehouseClient,
    type Account,
    type CacheMetadata,
    type DashboardDAO,
    type DashboardFilters,
    type DashboardPreAggregateAudit,
    type Explore,
    type KnexPaginateArgs,
    type KnexPaginatedData,
    type MetricQuery,
    type QueryExecutionContext,
    type QueryResultProducer,
} from '@lightdash/common';
import { type S3ResultsFileStorageClient } from '../../clients/ResultsFileStorageClients/S3ResultsFileStorageClient';
import { type PinnedDateRangeSettings } from '../../utils/QueryBuilder/dateRangeSettings';
import {
    type PreAggregateExecutionEngine,
    type PreAggregationRoute,
} from './types';

export type PreAggregationRoutingDecision =
    | {
          target: 'warehouse';
          preAggregateMetadata?: CacheMetadata['preAggregate'];
      }
    | {
          target: 'pre_aggregate';
          preAggregateMetadata: CacheMetadata['preAggregate'];
          route: PreAggregationRoute;
      }
    | {
          target: 'materialization';
          preAggregateMetadata?: CacheMetadata['preAggregate'];
      };

// Stats context for a matched query whose pre-aggregate failed to serve
export type PreAggregateExecutionFallbackParams = {
    projectUuid: string;
    exploreName: string;
    chartUuid: string | null;
    dashboardUuid: string | null;
    queryContext: string;
};

export type PreAggregateStatsFilters = {
    exploreName?: string;
    queryType?: 'chart' | 'dashboard' | 'explorer';
};

export interface PreAggregateStrategy {
    getRoutingDecision(params: {
        organizationUuid: string;
        metricQuery: MetricQuery;
        explore: Explore;
        context: QueryExecutionContext;
    }): Promise<PreAggregationRoutingDecision>;

    resolveExecution(params: {
        projectUuid: string;
        queryUuid: string;
        warehouseQuery: string;
        preAggregationRoute: PreAggregationRoute;
        resolveArgs: ResolveExecutionArgs;
    }): Promise<PreAggregateExecutionResolution>;

    // The DuckDB client that reads the project's managed materializations
    createPreAggregateWarehouseClient(
        projectUuid: string,
    ): Promise<WarehouseClient>;

    recordStats(params: {
        projectUuid: string;
        exploreName: string;
        routingDecision: PreAggregationRoutingDecision;
        chartUuid: string | null;
        dashboardUuid: string | null;
        queryContext: string;
    }): void;

    // Called at execution time when a matched pre-aggregate failed to serve
    // and the query fell back to the source warehouse
    recordExecutionFallback(params: PreAggregateExecutionFallbackParams): void;

    cleanupStats(retentionDays: number): Promise<number>;

    getStats(
        projectUuid: string,
        days: number,
        paginateArgs?: KnexPaginateArgs,
        filters?: PreAggregateStatsFilters,
    ): Promise<KnexPaginatedData<ApiPreAggregateStatsResults>>;

    getResultsStorageClient(): S3ResultsFileStorageClient | undefined;

    auditDashboard(params: {
        account: Account;
        projectUuid: string;
        dashboard: DashboardDAO;
        runtimeFilters?: DashboardFilters;
    }): Promise<DashboardPreAggregateAudit>;
}

export type ResolveExecutionArgs = {
    executionExplore?: (name: string) => Promise<Explore>;
    metricQuery: MetricQuery;
    timezone: string;
    dateZoom: DateZoom | undefined;
    parameters: ParametersValuesMap | undefined;
    fieldsMap: ItemsMap;
    pivotConfiguration: PivotConfiguration | undefined;
    /**
     * The source query's pivot dimensions, so row_total() resolves the same
     * way on the pre-aggregate as on the warehouse when no pivotConfiguration
     * is sent (e.g. the unpivoted results-table query).
     */
    pivotDimensions?: string[];
    startOfWeek: CreateWarehouseCredentials['startOfWeek'];
    /** The source query's, so ranges resolve to the same period on the pre-aggregate */
    dateRangeSettings: PinnedDateRangeSettings;
    userAccessControls?: UserAccessControls;
    availableParameterDefinitions?: ParameterDefinitions;
    useTimezoneAwareDateTrunc?: boolean;
    resultProducer?: QueryResultProducer;
};

export type PreAggregateExecutionResolution =
    | { resolved: true; query: string; execution: PreAggregateExecutionEngine }
    | { resolved: false; reason: string; isFatal: boolean };

/* eslint-disable class-methods-use-this */
export class NoOpPreAggregateStrategy implements PreAggregateStrategy {
    async getRoutingDecision(): Promise<PreAggregationRoutingDecision> {
        return { target: 'warehouse' };
    }

    async resolveExecution(): Promise<PreAggregateExecutionResolution> {
        return { resolved: false, reason: 'not_available', isFatal: false };
    }

    async createPreAggregateWarehouseClient(): Promise<never> {
        throw new NotImplementedError(
            'Managed pre-aggregate execution is not available in this edition',
        );
    }

    recordStats(): void {
        // no-op
    }

    recordExecutionFallback(): void {
        // no-op
    }

    async cleanupStats(): Promise<number> {
        return 0;
    }

    async getStats(
        _projectUuid: string,
        _days: number,
        paginateArgs?: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<ApiPreAggregateStatsResults>> {
        return {
            data: { stats: [] },
            pagination: {
                page: paginateArgs?.page ?? 1,
                pageSize: paginateArgs?.pageSize ?? 0,
                totalResults: 0,
                totalPageCount: 0,
            },
        };
    }

    getResultsStorageClient(): undefined {
        return undefined;
    }

    async auditDashboard(): Promise<DashboardPreAggregateAudit> {
        throw new NotImplementedError(
            'Dashboard pre-aggregate audit is not available in this edition',
        );
    }
}
