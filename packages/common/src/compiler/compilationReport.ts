import type { Explore, ExploreError } from '../types/explore';
import { isExploreError } from '../types/explore';
import type { CompileJobSkippedSource } from '../types/job';
import { getDimensions, getMetrics } from '../utils/fields';

export const COMPILATION_REPORT_LIST_LIMIT = 50;

export type CompiledSourceStatus = 'compiled' | 'skipped' | 'not_read';

export type CompiledSource = {
    sourceUuid: string;
    sourceName: string;
    status: CompiledSourceStatus;
};

export type CompiledSourceReport = CompiledSource & {
    exploreCount: number;
    keptExploreCount: number;
};

export type CompilationStrategy = 'individual_sources' | 'merged_manifest';

export type CompilationKeptExplore = {
    name: string;
    warning?: string;
    sourceName?: string;
    joins: { alias: string; sourceName: string }[];
};

export type CompilationDeployReport = {
    sourceUuid?: string;
    sourceName?: string;
    selection?: 'named' | 'inferred';
    complete: boolean;
};

export type ExploreWarningSummary = Pick<Explore, 'name'> & {
    warnings: NonNullable<Explore['warnings']>;
};

export type CompilationHistoryReport = {
    totalExploresCount: number;
    successfulExploresCount: number;
    errorExploresCount: number;
    metricsCount: number;
    dimensionsCount: number;
    exploresWithErrors: ExploreError[];
    baseTableNames: string[];
    connectionWarnings?: string[];
    skippedSources?: CompileJobSkippedSource[];
    savedExploresCount?: number;
    sources?: CompiledSourceReport[];
    strategy?: CompilationStrategy;
    keptExplores?: CompilationKeptExplore[];
    keptJoiningExploresCount?: number;
    warningCount?: number;
    warningExploreCount?: number;
    exploresWithWarnings?: ExploreWarningSummary[];
    deploy?: CompilationDeployReport;
    failsRefresh?: boolean;
    cliVersion?: string;
};

export const limitCompilationList = <T>(items: readonly T[]): T[] =>
    items.slice(0, COMPILATION_REPORT_LIST_LIMIT);

export const getExploreSourceUuid = (
    explore: Explore | ExploreError,
): string | null =>
    explore.tables?.[explore.baseTable ?? explore.name]?.dbtSourceUuid ??
    (explore as { dbtSourceUuid?: string }).dbtSourceUuid ??
    null;

export const compilationSourceStatuses = ({
    sources,
    compiledSourceUuids,
    skippedSourceUuids,
}: {
    sources: readonly Pick<CompiledSource, 'sourceUuid' | 'sourceName'>[];
    compiledSourceUuids: readonly string[];
    skippedSourceUuids: readonly string[];
}): CompiledSource[] => {
    const seen = new Set<string>();
    return sources.flatMap(({ sourceUuid, sourceName }) => {
        if (seen.has(sourceUuid)) return [];
        seen.add(sourceUuid);
        let status: CompiledSourceStatus = 'not_read';
        if (skippedSourceUuids.includes(sourceUuid)) status = 'skipped';
        else if (compiledSourceUuids.includes(sourceUuid)) status = 'compiled';
        return [{ sourceUuid, sourceName, status }];
    });
};

export type ExploreWarningReport = {
    warningCount: number;
    warningExploreCount: number;
    exploresWithWarnings: ExploreWarningSummary[];
};

export const calculateCompilationReport = (args: {
    explores: (Explore | ExploreError)[];
}): CompilationHistoryReport => {
    const exploresWithErrors: ExploreError[] = [];
    const baseTableNames: string[] = [];
    let successfulExploresCount = 0;
    let metricsCount = 0;
    let dimensionsCount = 0;

    args.explores.forEach((explore) => {
        if (isExploreError(explore)) {
            exploresWithErrors.push(explore);
        } else {
            successfulExploresCount += 1;
            baseTableNames.push(explore.baseTable);

            const metrics = getMetrics(explore);
            const dimensions = getDimensions(explore);

            metricsCount += metrics.length;
            dimensionsCount += dimensions.length;
        }
    });

    return {
        totalExploresCount: args.explores.length,
        successfulExploresCount,
        errorExploresCount: exploresWithErrors.length,
        metricsCount,
        dimensionsCount,
        exploresWithErrors,
        baseTableNames,
    };
};

export const calculateExploreWarningReport = (args: {
    explores: (Explore | ExploreError)[];
}): ExploreWarningReport => {
    const exploresWithWarnings = args.explores.flatMap<ExploreWarningSummary>(
        (explore) => {
            if (isExploreError(explore) || !explore.warnings?.length) {
                return [];
            }

            return [
                {
                    name: explore.name,
                    warnings: explore.warnings,
                },
            ];
        },
    );

    return {
        warningCount: exploresWithWarnings.reduce(
            (count, explore) => count + explore.warnings.length,
            0,
        ),
        warningExploreCount: exploresWithWarnings.length,
        exploresWithWarnings,
    };
};
