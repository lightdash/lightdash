import {
    ExploreType,
    InlineErrorType,
    isExploreError,
    type CompiledDimension,
    type CompiledMetric,
    type CompiledTable,
    type Explore,
    type ExploreError,
    type SkippedJoin,
} from '@lightdash/common';
import { type Knex } from 'knex';
import {
    CachedExploreStagingTableName,
    CachedExploreTableName,
} from '../../database/entities/projects';
import { accessRuleChanges } from './keptExploreAccessRules';

export type FailedDbtSource = {
    sourceUuid: string;
    sourceName: string;
};

export type KeptJoiningExplore = {
    name: string;
    joins: { joinName: string; sourceName: string }[];
};

export type KeptJoiningExploreWithWarning = KeptJoiningExplore & {
    warning: string;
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

export type JoiningExploreConnections = {
    staged: ReadonlyMap<string, string | null>;
    saved: ReadonlyMap<string, string | null>;
};

type RefusedJoiningExplore = KeptJoiningExplore & { reasons: string[] };

const failedJoinsText = (joins: KeptJoiningExplore['joins']): string =>
    joins
        .map(
            ({ joinName, sourceName }) =>
                `join "${joinName}" until source "${sourceName}" compiles again`,
        )
        .join(', ');

export const refusedJoiningExploreWarning = ({
    name,
    joins,
    reasons,
}: RefusedJoiningExplore): string =>
    `Explore "${name}" is not kept from the last successful refresh because ${reasons.join(
        ' and ',
    )}. It is saved without ${failedJoinsText(joins)}.`;

const refusalReasons = (
    saved: Explore,
    compiled: Explore,
    connections: JoiningExploreConnections,
): string[] => {
    const ruleChanges = accessRuleChanges(saved, compiled);
    return [
        ...(ruleChanges.length > 0
            ? [`its access rules changed: ${ruleChanges.join(', ')}`]
            : []),
        ...((connections.staged.get(compiled.name) ?? null) !==
        (connections.saved.get(saved.name) ?? null)
            ? ['it now runs on another warehouse connection']
            : []),
    ];
};

const keptSinceText = (since: string): string =>
    `${since.slice(0, 16).replace('T', ' ')} UTC`;

const updateKeptFields = (saved: Explore, compiled: Explore) => {
    const keptFields = new Set<string>();
    const isSameTable = (before: CompiledTable, after: CompiledTable) =>
        before.dbtSourceUuid === after.dbtSourceUuid &&
        (before.originalName ?? before.name) ===
            (after.originalName ?? after.name);
    const updateFields = <Field extends CompiledDimension | CompiledMetric>(
        tableName: string,
        previous: Record<string, Field>,
        next: Record<string, Field>,
    ): Record<string, Field> =>
        Object.fromEntries(
            Object.entries(previous).flatMap(([name, field]) => {
                const updated = next[name];
                if (!updated) return [];
                const needsNewTable = updated.tablesReferences?.some(
                    (table) => {
                        const newTable = compiled.tables[table];
                        const savedTable = saved.tables[table];
                        return (
                            newTable &&
                            (!savedTable || !isSameTable(savedTable, newTable))
                        );
                    },
                );
                if (!updated.compilationError && !needsNewTable)
                    return [[name, updated]];
                keptFields.add(`${tableName}.${name}`);
                return [[name, field]];
            }),
        );
    const updateTables = (
        previous: Explore['tables'],
        next: Explore['tables'],
    ) =>
        Object.fromEntries(
            Object.entries(previous).map(([name, table]) => {
                const updated = next[name];
                return [
                    name,
                    updated && isSameTable(table, updated)
                        ? {
                              ...table,
                              dimensions: updateFields(
                                  name,
                                  table.dimensions,
                                  updated.dimensions,
                              ),
                              metrics: updateFields(
                                  name,
                                  table.metrics,
                                  updated.metrics,
                              ),
                          }
                        : table,
                ];
            }),
        );
    const explore = {
        ...saved,
        tables: updateTables(saved.tables, compiled.tables),
        ...(saved.unfilteredTables && {
            unfilteredTables: updateTables(
                saved.unfilteredTables,
                compiled.unfilteredTables ?? compiled.tables,
            ),
        }),
    };
    return { explore, keptFields };
};

export const keptJoiningExploreWarning = (
    { name, joins }: KeptJoiningExplore,
    since: string,
    keptFields: Iterable<string> = [],
): string =>
    [
        `Explore "${name}" is kept from the last successful refresh before ${keptSinceText(since)}.`,
        ...joins.map(
            ({ joinName, sourceName }) =>
                `Join "${joinName}" needs source "${sourceName}", which failed in the last refresh.`,
        ),
        ...Array.from(
            keptFields,
            (field) =>
                `Field "${field}" still uses its last saved definition because this refresh could not update it with the saved joins.`,
        ),
    ].join(' ');

const withKeptExploreWarning = (
    plan: KeptJoiningExplore,
    saved: Explore,
    compiled: Explore,
    keptAt: Date,
): { explore: Explore; plan: KeptJoiningExploreWithWarning } => {
    const since =
        saved.warnings?.find(({ keptFromRefresh }) => keptFromRefresh)
            ?.keptFromRefresh?.since ?? keptAt.toISOString();
    const { explore, keptFields } = updateKeptFields(saved, compiled);
    const warning = keptJoiningExploreWarning(plan, since, keptFields);
    return {
        plan: { ...plan, warning },
        explore: {
            ...explore,
            warnings: [
                ...(saved.warnings ?? []).filter(
                    ({ keptFromRefresh }) => keptFromRefresh === undefined,
                ),
                {
                    type: InlineErrorType.MISSING_TABLE,
                    message: warning,
                    keptFromRefresh: { since },
                },
            ],
        },
    };
};

export const planKeptJoiningExplores = ({
    staged,
    saved,
    failedSources,
    connections,
    keptAt,
}: {
    staged: readonly (Explore | ExploreError)[];
    saved: readonly (Explore | ExploreError)[];
    failedSources: readonly FailedDbtSource[];
    connections: JoiningExploreConnections;
    keptAt: Date;
}): {
    kept: KeptJoiningExploreWithWarning[];
    keptExplores: Explore[];
    refusedExplores: Explore[];
    carriedNames: string[];
    stagedNames: string[];
    warnings: string[];
} => {
    const savedByName = new Map(
        saved.map((explore) => [explore.name, explore]),
    );
    const stagedByName = new Map(
        staged.map((explore) => [explore.name, explore]),
    );
    const candidates = exploresToKeepForFailedJoins({
        compiled: staged,
        saved: savedByName,
        failedSources,
    });
    const kept: { plan: KeptJoiningExploreWithWarning; explore: Explore }[] =
        [];
    const refused: { plan: RefusedJoiningExplore; compiled: Explore }[] = [];
    candidates.forEach((candidate) => {
        const savedExplore = savedByName.get(candidate.name);
        const compiledExplore = stagedByName.get(candidate.name);
        if (
            savedExplore === undefined ||
            isExploreError(savedExplore) ||
            compiledExplore === undefined ||
            isExploreError(compiledExplore)
        )
            return;
        const reasons = refusalReasons(
            savedExplore,
            compiledExplore,
            connections,
        );
        if (reasons.length > 0)
            refused.push({
                plan: { ...candidate, reasons },
                compiled: compiledExplore,
            });
        else
            kept.push(
                withKeptExploreWarning(
                    candidate,
                    savedExplore,
                    compiledExplore,
                    keptAt,
                ),
            );
    });
    const keptNames = new Set(kept.map(({ plan }) => plan.name));
    const isKeptOrItsPreAggregate = (explore: Explore | ExploreError) => {
        const parentName = preAggregateSourceName(explore);
        return (
            keptNames.has(explore.name) ||
            (parentName !== undefined && keptNames.has(parentName))
        );
    };
    const refusedWarnings = refused.map(({ plan }) =>
        refusedJoiningExploreWarning(plan),
    );
    return {
        kept: kept.map(({ plan }) => plan),
        keptExplores: kept.map(({ explore }) => explore),
        refusedExplores: refused.map(({ compiled }, index) => ({
            ...compiled,
            warnings: [
                ...(compiled.warnings ?? []),
                {
                    type: InlineErrorType.MISSING_TABLE,
                    message: refusedWarnings[index],
                },
            ],
        })),
        carriedNames: saved
            .filter(isKeptOrItsPreAggregate)
            .map(({ name }) => name),
        stagedNames: staged
            .filter(isKeptOrItsPreAggregate)
            .map(({ name }) => name),
        warnings: [...kept.map(({ plan }) => plan.warning), ...refusedWarnings],
    };
};

const updateStagedExplores = async (
    trx: Knex.Transaction,
    projectUuid: string,
    saveUuid: string,
    explores: readonly Explore[],
): Promise<void> => {
    await explores.reduce(async (previous, explore) => {
        await previous;
        await trx(CachedExploreStagingTableName)
            .where({
                save_uuid: saveUuid,
                project_uuid: projectUuid,
                name: explore.name,
            })
            .update({ explore: JSON.stringify(explore) });
    }, Promise.resolve());
};

export const writeKeptExploreWarnings = (
    trx: Knex.Transaction,
    projectUuid: string,
    saveUuid: string,
    keptExplores: readonly Explore[],
    carriedNames: readonly string[],
): Promise<void> =>
    updateStagedExplores(
        trx,
        projectUuid,
        saveUuid,
        keptExplores.filter(({ name }) => carriedNames.includes(name)),
    );

export const keepExploresJoiningFailedSources = async (
    trx: Knex.Transaction,
    projectUuid: string,
    saveUuid: string,
    staged: readonly (Explore | ExploreError)[],
    failedSources: readonly FailedDbtSource[],
    stagedConnections: ReadonlyMap<string, string | null>,
    keptAt: Date,
): Promise<{
    kept: KeptJoiningExploreWithWarning[];
    carriedNames: string[];
    stagedNames: string[];
    keptExplores: Explore[];
    refusedExplores: Explore[];
    warnings: string[];
}> => {
    const candidateNames = staged
        .filter(
            (explore) =>
                failedSourcesOfSkippedJoins(explore, failedSources).length > 0,
        )
        .map(({ name }) => name);
    if (candidateNames.length === 0)
        return {
            kept: [],
            carriedNames: [],
            stagedNames: [],
            keptExplores: [],
            refusedExplores: [],
            warnings: [],
        };
    const savedRows = await trx(CachedExploreTableName)
        .select<
            {
                name: string;
                explore: Explore | ExploreError;
                warehouse_connection_uuid: string | null;
            }[]
        >('name', 'explore', 'warehouse_connection_uuid')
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
        connections: {
            staged: stagedConnections,
            saved: new Map(
                savedRows.map((row) => [
                    row.name,
                    row.warehouse_connection_uuid,
                ]),
            ),
        },
        keptAt,
    });
    if (plan.stagedNames.length > 0)
        await trx(CachedExploreStagingTableName)
            .where({ save_uuid: saveUuid, project_uuid: projectUuid })
            .whereIn('name', plan.stagedNames)
            .delete();
    await updateStagedExplores(
        trx,
        projectUuid,
        saveUuid,
        plan.refusedExplores,
    );
    return {
        kept: plan.kept,
        carriedNames: plan.carriedNames,
        stagedNames: plan.stagedNames,
        keptExplores: plan.keptExplores,
        refusedExplores: plan.refusedExplores,
        warnings: plan.warnings,
    };
};
