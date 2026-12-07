import {
    calculateCompilationReport,
    calculateExploreWarningReport,
    getDimensions,
    getExploreSourceUuid,
    getFields,
    getMetrics,
    InlineErrorType,
    isExploreError,
    limitCompilationList,
    type CompilationDeployReport,
    type CompilationHistoryReport,
    type CompilationStrategy,
    type CompiledSource,
    type CompileJobSkippedSource,
    type Explore,
    type ExploreError,
    type ExploreWarningSummary,
} from '@lightdash/common';
import Logger from '../logging/logger';
import { type SavedExplores } from '../models/ProjectModel/carriedExplores';

export type CompiledSourceSet = {
    strategy: CompilationStrategy;
    sources: CompiledSource[];
};

export type SavedExploreSet = Omit<SavedExplores, 'cachedExploreUuids'>;

export type CompilationHistoryContext = {
    connectionWarnings: string[];
    skippedSources: CompileJobSkippedSource[];
    compiledSources?: CompiledSourceSet;
    deploy?: CompilationDeployReport;
    failsRefresh?: boolean;
    cliVersion?: string | null;
};

export type ExploreCompilationAnalytics = {
    modelsCount: number;
    modelsWithErrorsCount: number;
    modelsWithGroupLabelCount: number;
    metricsCount: number;
    roundCount: number;
    urlsCount: number;
    formattedFieldsCount: number;
    modelsWithSqlFiltersCount: number;
    columnAccessFiltersCount: number;
    additionalDimensionsCount: number;
    nestedFieldsCount: number;
    semiAdditiveMetricsCount: number;
    levelOfDetailMetricsCount: number;
};

export class ExploreCompilationSummary {
    public readonly names: string[] = [];

    public readonly analytics: ExploreCompilationAnalytics = {
        modelsCount: 0,
        modelsWithErrorsCount: 0,
        modelsWithGroupLabelCount: 0,
        metricsCount: 0,
        roundCount: 0,
        urlsCount: 0,
        formattedFieldsCount: 0,
        modelsWithSqlFiltersCount: 0,
        columnAccessFiltersCount: 0,
        additionalDimensionsCount: 0,
        nestedFieldsCount: 0,
        semiAdditiveMetricsCount: 0,
        levelOfDetailMetricsCount: 0,
    };

    public readonly caseSensitiveExplores: { name: string; value: boolean }[] =
        [];

    public readonly caseSensitiveDimensions: {
        table: string;
        name: string;
        value: boolean;
    }[] = [];

    private totalExploresCount = 0;

    private successfulExploresCount = 0;

    private errorExploresCount = 0;

    private reportMetricsCount = 0;

    private dimensionsCount = 0;

    private readonly exploresWithErrors: ExploreError[] = [];

    private readonly baseTableNames: string[] = [];

    private readonly exploreSources = new Map<string, string | null>();

    private readonly exploresWithWarnings = new Map<
        string,
        ExploreWarningSummary
    >();

    private savedExplores: SavedExploreSet = {};

    constructor(private readonly skippedSourceCount = 0) {}

    public add(
        explore: Explore | ExploreError,
        collectAnalytics = false,
    ): void {
        this.names.push(explore.name);

        const report = calculateCompilationReport({ explores: [explore] });
        this.totalExploresCount += report.totalExploresCount;
        this.successfulExploresCount += report.successfulExploresCount;
        this.errorExploresCount += report.errorExploresCount;
        this.reportMetricsCount += report.metricsCount;
        this.dimensionsCount += report.dimensionsCount;
        this.exploresWithErrors.push(...report.exploresWithErrors);
        this.baseTableNames.push(...report.baseTableNames);
        this.exploreSources.set(explore.name, getExploreSourceUuid(explore));
        this.exploresWithWarnings.delete(explore.name);
        calculateExploreWarningReport({
            explores: [explore],
        }).exploresWithWarnings.forEach((summary) =>
            this.exploresWithWarnings.set(summary.name, summary),
        );

        if (explore.caseSensitive !== undefined) {
            this.caseSensitiveExplores.push({
                name: explore.name,
                value: explore.caseSensitive,
            });
        }

        Object.entries(explore.tables ?? {}).forEach(([table, value]) => {
            Object.values(value.dimensions ?? {}).forEach((dimension) => {
                if (dimension.caseSensitive !== undefined) {
                    this.caseSensitiveDimensions.push({
                        table,
                        name: dimension.name,
                        value: dimension.caseSensitive,
                    });
                }
            });
        });

        if (!collectAnalytics) return;

        this.analytics.modelsCount += 1;
        this.analytics.modelsWithErrorsCount += Number(isExploreError(explore));
        this.analytics.modelsWithGroupLabelCount += Number(
            Boolean(explore.groupLabel),
        );

        if (
            explore.baseTable &&
            explore.tables?.[explore.baseTable]?.sqlWhere !== undefined
        ) {
            this.analytics.modelsWithSqlFiltersCount += 1;
        }

        if (isExploreError(explore)) {
            return;
        }

        const metrics = getMetrics(explore);
        const dimensions = getDimensions(explore);
        const fields = getFields(explore);
        this.analytics.metricsCount += metrics.length;
        this.analytics.semiAdditiveMetricsCount += metrics.filter(
            ({ semiAdditive }) => semiAdditive !== undefined,
        ).length;
        this.analytics.levelOfDetailMetricsCount += metrics.filter(
            ({ levelOfDetail }) => levelOfDetail !== undefined,
        ).length;
        this.analytics.roundCount +=
            metrics.filter(({ round }) => round !== undefined).length +
            dimensions.filter(({ round }) => round !== undefined).length;
        this.analytics.urlsCount += fields.reduce(
            (count, field) => count + (field.urls || []).length,
            0,
        );
        try {
            this.analytics.formattedFieldsCount += getFields({
                ...explore,
                tables: {
                    [explore.baseTable]: explore.tables[explore.baseTable],
                },
            }).filter(({ format }) => format !== undefined).length;
        } catch (error) {
            Logger.error(`Unable to reduce formattedFieldsCount. ${error}`);
        }
        this.analytics.columnAccessFiltersCount += dimensions.filter(
            ({ requiredAttributes }) => requiredAttributes !== undefined,
        ).length;
        this.analytics.additionalDimensionsCount += Object.values(
            explore.tables[explore.baseTable]?.dimensions ?? {},
        ).filter(({ isAdditionalDimension }) => isAdditionalDimension).length;
        // Fields on tables unnested from a repeated column
        this.analytics.nestedFieldsCount += Object.values(explore.tables)
            .filter(({ nestedFrom }) => nestedFrom !== undefined)
            .reduce(
                (count, table) =>
                    count +
                    Object.keys(table.dimensions).length +
                    Object.keys(table.metrics).length,
                0,
            );
    }

    public recordSave(saved: SavedExploreSet): void {
        this.savedExplores = { ...this.savedExplores, ...saved };
    }

    public get keptExploreCount(): number {
        return this.savedExplores.carriedExplores?.length ?? 0;
    }

    public get sourceAnalytics(): {
        skippedSourceCount: number;
        keptExploresCount: number;
    } {
        return {
            skippedSourceCount: this.skippedSourceCount,
            keptExploresCount: this.keptExploreCount,
        };
    }

    public historyReport({
        connectionWarnings,
        skippedSources,
        compiledSources,
        deploy,
        failsRefresh,
        cliVersion,
    }: CompilationHistoryContext): CompilationHistoryReport {
        const {
            exploreNames,
            carriedExplores = [],
            keptJoiningExplores = [],
        } = this.savedExplores;
        const countBySource = (
            sources: Iterable<string | null>,
            sourceUuid: string,
        ) => [...sources].filter((owner) => owner === sourceUuid).length;
        const sourceUuidByExplore = new Map(
            carriedExplores.map(({ name, sourceUuid }) => [name, sourceUuid]),
        );
        const warnings = [...this.exploresWithWarnings.values()];
        return {
            ...this.report,
            ...(connectionWarnings.length > 0 ? { connectionWarnings } : {}),
            ...(skippedSources.length > 0 ? { skippedSources } : {}),
            ...(exploreNames !== undefined
                ? { savedExploresCount: new Set(exploreNames).size }
                : {}),
            ...(compiledSources
                ? {
                      strategy: compiledSources.strategy,
                      sources: compiledSources.sources.map((source) => ({
                          ...source,
                          exploreCount: countBySource(
                              this.exploreSources.values(),
                              source.sourceUuid,
                          ),
                          keptExploreCount: countBySource(
                              carriedExplores.map(
                                  (carried) => carried.sourceUuid,
                              ),
                              source.sourceUuid,
                          ),
                      })),
                  }
                : {}),
            ...(keptJoiningExplores.length > 0
                ? {
                      keptExplores: limitCompilationList(
                          keptJoiningExplores,
                      ).map(({ name, joins, warning }) => {
                          const sourceUuid = sourceUuidByExplore.get(name);
                          const owner = compiledSources?.sources.find(
                              (source) => source.sourceUuid === sourceUuid,
                          );
                          return {
                              name,
                              ...(owner
                                  ? { sourceName: owner.sourceName }
                                  : {}),
                              warning,
                              joins: joins.map(({ joinName, sourceName }) => ({
                                  alias: joinName,
                                  sourceName,
                              })),
                          };
                      }),
                      keptJoiningExploresCount: keptJoiningExplores.length,
                  }
                : {}),
            ...(warnings.length > 0
                ? {
                      warningCount: warnings.reduce(
                          (count, summary) => count + summary.warnings.length,
                          0,
                      ),
                      warningExploreCount: warnings.length,
                      exploresWithWarnings: limitCompilationList(warnings).map(
                          (summary) => ({
                              ...summary,
                              warnings: limitCompilationList(summary.warnings),
                          }),
                      ),
                  }
                : {}),
            ...(deploy ? { deploy } : {}),
            ...(failsRefresh !== undefined ? { failsRefresh } : {}),
            ...(cliVersion ? { cliVersion } : {}),
        };
    }

    public getSkippedJoinWarnings(): {
        exploreName: string;
        message: string;
    }[] {
        return [...this.exploresWithWarnings.values()].flatMap(
            ({ name, warnings }) =>
                warnings
                    .filter(
                        ({ type, message }) =>
                            type === InlineErrorType.SKIPPED_JOIN ||
                            (type === InlineErrorType.MISSING_TABLE &&
                                message.startsWith('Join "')),
                    )
                    .map(({ message }) => ({ exploreName: name, message })),
        );
    }

    public get report(): CompilationHistoryReport {
        return {
            totalExploresCount: this.totalExploresCount,
            successfulExploresCount: this.successfulExploresCount,
            errorExploresCount: this.errorExploresCount,
            metricsCount: this.reportMetricsCount,
            dimensionsCount: this.dimensionsCount,
            exploresWithErrors: this.exploresWithErrors,
            baseTableNames: this.baseTableNames,
        };
    }
}
