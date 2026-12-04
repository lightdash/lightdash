import {
    ExploreType,
    isExploreError,
    type Explore,
    type ExploreError,
    type SkippedJoin,
} from '@lightdash/common';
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

const skippedJoinsIntoFailedSources = (
    explore: Explore | ExploreError,
    failedSources: readonly FailedDbtSource[],
): { skippedJoin: SkippedJoin; failedSources: FailedDbtSource[] }[] => {
    if (isExploreError(explore) || failedSources.length === 0) return [];
    return (explore.warnings ?? []).flatMap(({ skippedJoin }) => {
        if (skippedJoin === undefined) return [];
        const failedJoinSources = failedSources.filter((failed) =>
            skippedJoin.sources.some(
                ({ sourceUuid }) => sourceUuid === failed.sourceUuid,
            ),
        );
        return failedJoinSources.length > 0
            ? [{ skippedJoin, failedSources: failedJoinSources }]
            : [];
    });
};

export const failedSourcesOfSkippedJoins = (
    explore: Explore | ExploreError,
    failedSources: readonly FailedDbtSource[],
): FailedDbtSource[] => {
    const skipped = skippedJoinsIntoFailedSources(explore, failedSources);
    return failedSources.filter((source) =>
        skipped.some(({ failedSources: joinSources }) =>
            joinSources.includes(source),
        ),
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
        const skipped = skippedJoinsIntoFailedSources(explore, failedSources);
        if (skipped.length === 0) return [];
        const previous = saved.get(explore.name);
        if (
            previous === undefined ||
            isExploreError(previous) ||
            previous.type === ExploreType.PRE_AGGREGATE
        )
            return [];
        const joins = previous.joinedTables.flatMap((join) => {
            const savedTable = previous.tables[join.table];
            if (savedTable === undefined) return [];
            const source = skipped
                .filter(
                    ({ skippedJoin }) =>
                        skippedJoin.alias === join.table &&
                        skippedJoin.modelName ===
                            (savedTable.originalName ?? savedTable.name),
                )
                .flatMap(({ failedSources: joinSources }) => joinSources)
                .find(
                    ({ sourceUuid }) => savedTable.dbtSourceUuid === sourceUuid,
                );
            return source !== undefined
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
