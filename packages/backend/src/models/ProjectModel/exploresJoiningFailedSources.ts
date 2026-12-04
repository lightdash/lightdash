import {
    ExploreType,
    InlineErrorType,
    isExploreError,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { escapeRegExp } from 'es-toolkit';
import { type Knex } from 'knex';
import {
    CachedExploreStagingTableName,
    CachedExploreTableName,
} from '../../database/entities/projects';

export type FailedDbtSource = {
    sourceUuid: string;
    sourceName: string;
};

export type KeptJoiningExplore = {
    name: string;
    joins: { joinName: string; sourceName: string }[];
};

const SKIPPED_JOIN_REASON =
    /^Join "[^"]*" to table "[^"]*" was skipped because ([\s\S]*)$/;

const reasonNamesSource = (reason: string, sourceName: string): boolean =>
    new RegExp(`(^|[^\\w])${escapeRegExp(sourceName)}([^\\w]|$)`).test(reason);

export const failedSourcesOfSkippedJoins = (
    explore: Explore | ExploreError,
    failedSources: readonly FailedDbtSource[],
): FailedDbtSource[] => {
    if (isExploreError(explore) || failedSources.length === 0) return [];
    const reasons = (explore.warnings ?? []).flatMap((warning) => {
        if (warning.type !== InlineErrorType.MISSING_TABLE) return [];
        const match = SKIPPED_JOIN_REASON.exec(warning.message);
        return match ? [match[1]] : [];
    });
    return failedSources.filter((source) =>
        reasons.some((reason) => reasonNamesSource(reason, source.sourceName)),
    );
};

export const exploresToKeepForFailedJoins = ({
    compiled,
    saved,
    failedSources,
}: {
    compiled: readonly (Explore | ExploreError)[];
    saved: ReadonlyMap<string, Explore | ExploreError>;
    failedSources: readonly FailedDbtSource[];
}): KeptJoiningExplore[] =>
    compiled.flatMap((explore) => {
        if (isExploreError(explore)) return [];
        const skippedSources = failedSourcesOfSkippedJoins(
            explore,
            failedSources,
        );
        if (skippedSources.length === 0) return [];
        const previous = saved.get(explore.name);
        if (
            previous === undefined ||
            isExploreError(previous) ||
            previous.type === ExploreType.PRE_AGGREGATE
        )
            return [];
        const joins = previous.joinedTables.flatMap((join) => {
            const source = skippedSources.find(
                ({ sourceUuid }) =>
                    previous.tables[join.table]?.dbtSourceUuid === sourceUuid,
            );
            return source !== undefined && !(join.table in explore.tables)
                ? [{ joinName: join.table, sourceName: source.sourceName }]
                : [];
        });
        return joins.length > 0 ? [{ name: explore.name, joins }] : [];
    });

const preAggregateSourceName = (
    explore: Explore | ExploreError,
): string | undefined =>
    !isExploreError(explore) && explore.type === ExploreType.PRE_AGGREGATE
        ? explore.preAggregateSource?.sourceExploreName
        : undefined;

export const planKeptJoiningExplores = ({
    staged,
    saved,
    failedSources,
}: {
    staged: readonly (Explore | ExploreError)[];
    saved: readonly (Explore | ExploreError)[];
    failedSources: readonly FailedDbtSource[];
}): {
    kept: KeptJoiningExplore[];
    carriedNames: string[];
    stagedNames: string[];
} => {
    const kept = exploresToKeepForFailedJoins({
        compiled: staged,
        saved: new Map(saved.map((explore) => [explore.name, explore])),
        failedSources,
    });
    const keptNames = new Set(kept.map(({ name }) => name));
    const isKeptOrItsPreAggregate = (explore: Explore | ExploreError) => {
        const parentName = preAggregateSourceName(explore);
        return (
            keptNames.has(explore.name) ||
            (parentName !== undefined && keptNames.has(parentName))
        );
    };
    return {
        kept,
        carriedNames: saved
            .filter(isKeptOrItsPreAggregate)
            .map(({ name }) => name),
        stagedNames: staged
            .filter(isKeptOrItsPreAggregate)
            .map(({ name }) => name),
    };
};

export const keptJoiningExploreWarning = ({
    name,
    joins,
}: KeptJoiningExplore): string =>
    [
        `Explore "${name}" is kept from the last successful refresh.`,
        ...joins.map(
            ({ joinName, sourceName }) =>
                `Join "${joinName}" needs source "${sourceName}", which failed in this refresh.`,
        ),
    ].join(' ');

export const keepExploresJoiningFailedSources = async (
    trx: Knex.Transaction,
    projectUuid: string,
    saveUuid: string,
    staged: readonly (Explore | ExploreError)[],
    failedSources: readonly FailedDbtSource[],
): Promise<{
    carriedNames: string[];
    stagedNames: string[];
    warnings: string[];
}> => {
    const candidateNames = staged
        .filter(
            (explore) =>
                failedSourcesOfSkippedJoins(explore, failedSources).length > 0,
        )
        .map(({ name }) => name);
    if (candidateNames.length === 0)
        return { carriedNames: [], stagedNames: [], warnings: [] };
    const savedRows = await trx(CachedExploreTableName)
        .select<{ name: string; explore: Explore | ExploreError }[]>(
            'name',
            'explore',
        )
        .where('project_uuid', projectUuid)
        .where((query) => {
            void query
                .whereIn('name', candidateNames)
                .orWhereRaw(
                    "explore->'preAggregateSource'->>'sourceExploreName' = ANY(?)",
                    [candidateNames],
                );
        });
    const plan = planKeptJoiningExplores({
        staged,
        saved: savedRows.map(({ name, explore }) => ({ ...explore, name })),
        failedSources,
    });
    if (plan.stagedNames.length > 0)
        await trx(CachedExploreStagingTableName)
            .where({ save_uuid: saveUuid, project_uuid: projectUuid })
            .whereIn('name', plan.stagedNames)
            .delete();
    return {
        carriedNames: plan.carriedNames,
        stagedNames: plan.stagedNames,
        warnings: plan.kept.map(keptJoiningExploreWarning),
    };
};
