import {
    ExploreType,
    InlineErrorType,
    type CompiledTable,
    type Explore,
    type ExploreError,
    type InlineError,
} from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, type Tracker } from 'knex-mock-client';
import {
    exploresToKeepForFailedJoins,
    failedSourcesOfSkippedJoins,
    keepExploresJoiningFailedSources,
    keptJoiningExploreWarning,
    planKeptJoiningExplores,
} from './exploresJoiningFailedSources';

const table = (
    name: string,
    dbtSourceUuid?: string,
    originalName?: string,
): CompiledTable =>
    ({
        name,
        ...(originalName !== undefined ? { originalName } : {}),
        dbtSourceUuid,
        dimensions: {},
        metrics: {},
    }) as unknown as CompiledTable;

const explore = (
    name: string,
    joins: { table: string; sourceUuid: string; modelName?: string }[],
    warnings: (string | InlineError)[] = [],
): Explore =>
    ({
        name,
        label: name,
        tags: [],
        baseTable: name,
        joinedTables: joins.map((join) => ({
            table: join.table,
            sqlOn: '',
            compiledSqlOn: '',
        })),
        tables: Object.fromEntries([
            [name, table(name, 'source-b-uuid')],
            ...joins.map((join) => [
                join.table,
                table(join.table, join.sourceUuid, join.modelName),
            ]),
        ]),
        targetDatabase: 'postgres',
        ...(warnings.length > 0
            ? {
                  warnings: warnings.map((warning) =>
                      typeof warning === 'string'
                          ? {
                                type: InlineErrorType.MISSING_TABLE,
                                message: warning,
                            }
                          : warning,
                  ),
              }
            : {}),
    }) as Explore;

const failedA = { sourceUuid: 'source-a-uuid', sourceName: 'dbt_project' };
const skippedJoin = (
    alias: string,
    modelName: string,
    sources: { sourceUuid: string; sourceName: string }[],
    tableName = modelName,
): InlineError => ({
    type: InlineErrorType.MISSING_TABLE,
    message: `Join "${alias}" to table "${tableName}" was skipped because source "${sources[0].sourceName}" inventory is unavailable.`,
    skippedJoin: { alias, modelName, sources },
});
const skippedOrders = skippedJoin('orders', 'orders', [failedA]);

describe('exploresJoiningFailedSources', () => {
    test('keeps the saved explore when its join into a failed source is skipped', () => {
        const kept = exploresToKeepForFailedJoins({
            compiled: [explore('payments', [], [skippedOrders])],
            saved: new Map([
                [
                    'payments',
                    explore('payments', [
                        { table: 'orders', sourceUuid: 'source-a-uuid' },
                    ]),
                ],
            ]),
            failedSources: [failedA],
        });

        expect(kept).toEqual([
            {
                name: 'payments',
                joins: [{ joinName: 'orders', sourceName: 'dbt_project' }],
            },
        ]);
        expect(keptJoiningExploreWarning(kept[0])).toBe(
            'Explore "payments" is kept from the last successful refresh. Join "orders" needs source "dbt_project", which failed in this refresh.',
        );
    });

    test('keeps the whole explore when only one of several joins goes into a failed source', () => {
        const kept = exploresToKeepForFailedJoins({
            compiled: [
                explore(
                    'payments',
                    [{ table: 'customers', sourceUuid: 'source-c-uuid' }],
                    [skippedOrders],
                ),
            ],
            saved: new Map([
                [
                    'payments',
                    explore('payments', [
                        { table: 'customers', sourceUuid: 'source-c-uuid' },
                        { table: 'orders', sourceUuid: 'source-a-uuid' },
                    ]),
                ],
            ]),
            failedSources: [failedA],
        });

        expect(kept).toEqual([
            {
                name: 'payments',
                joins: [{ joinName: 'orders', sourceName: 'dbt_project' }],
            },
        ]);
    });

    test('uses the new explore when the saved explore joins another model of the failed source', () => {
        const failedB = { sourceUuid: 'source-b2-uuid', sourceName: 'billing' };
        expect(
            exploresToKeepForFailedJoins({
                compiled: [
                    explore(
                        'payments',
                        [],
                        [
                            skippedJoin(
                                'new_accounts',
                                'new_accounts',
                                [failedB],
                                'billing__new_accounts',
                            ),
                        ],
                    ),
                ],
                saved: new Map([
                    [
                        'payments',
                        explore('payments', [
                            {
                                table: 'old_accounts',
                                sourceUuid: 'source-b2-uuid',
                            },
                        ]),
                    ],
                ]),
                failedSources: [failedB],
            }),
        ).toEqual([]);
    });

    test('uses the new explore when the skipped join keeps the alias of the saved join but joins another model', () => {
        expect(
            exploresToKeepForFailedJoins({
                compiled: [
                    explore(
                        'payments',
                        [],
                        [skippedJoin('accounts', 'new_accounts', [failedA])],
                    ),
                ],
                saved: new Map([
                    [
                        'payments',
                        explore('payments', [
                            {
                                table: 'accounts',
                                sourceUuid: 'source-a-uuid',
                                modelName: 'old_accounts',
                            },
                        ]),
                    ],
                ]),
                failedSources: [failedA],
            }),
        ).toEqual([]);
    });

    test('keeps the saved explore when the skipped join has the alias, model and source of the saved join', () => {
        expect(
            exploresToKeepForFailedJoins({
                compiled: [
                    explore(
                        'payments',
                        [],
                        [skippedJoin('accounts', 'old_accounts', [failedA])],
                    ),
                ],
                saved: new Map([
                    [
                        'payments',
                        explore('payments', [
                            {
                                table: 'accounts',
                                sourceUuid: 'source-a-uuid',
                                modelName: 'old_accounts',
                            },
                        ]),
                    ],
                ]),
                failedSources: [failedA],
            }),
        ).toEqual([
            {
                name: 'payments',
                joins: [{ joinName: 'accounts', sourceName: 'dbt_project' }],
            },
        ]);
    });

    test('reads the skipped join from the compiler record, not from the warning text', () => {
        expect(
            exploresToKeepForFailedJoins({
                compiled: [
                    explore(
                        'payments',
                        [],
                        [
                            'Join "orders" to table "orders" was skipped because source "dbt_project" inventory is unavailable.',
                        ],
                    ),
                ],
                saved: new Map([
                    [
                        'payments',
                        explore('payments', [
                            { table: 'orders', sourceUuid: 'source-a-uuid' },
                        ]),
                    ],
                ]),
                failedSources: [failedA],
            }),
        ).toEqual([]);
    });

    test('uses the new explore when no explore of that name is saved', () => {
        expect(
            exploresToKeepForFailedJoins({
                compiled: [explore('payments', [], [skippedOrders])],
                saved: new Map(),
                failedSources: [failedA],
            }),
        ).toEqual([]);
    });

    test('uses the new explore when the saved explore does not have that join', () => {
        expect(
            exploresToKeepForFailedJoins({
                compiled: [explore('payments', [], [skippedOrders])],
                saved: new Map([['payments', explore('payments', [])]]),
                failedSources: [failedA],
            }),
        ).toEqual([]);
    });

    test('uses the new explore when the saved join is to a source that did not fail', () => {
        expect(
            exploresToKeepForFailedJoins({
                compiled: [explore('payments', [], [skippedOrders])],
                saved: new Map([
                    [
                        'payments',
                        explore('payments', [
                            { table: 'orders', sourceUuid: 'source-c-uuid' },
                        ]),
                    ],
                ]),
                failedSources: [failedA],
            }),
        ).toEqual([]);
    });

    test('does not keep an explore for a source that is never read, such as a CLI source', () => {
        const cliSkip = skippedJoin(
            'campaigns',
            'campaigns',
            [{ sourceUuid: 'marketing_cli-uuid', sourceName: 'marketing_cli' }],
            'marketing_cli__campaigns',
        );
        expect(
            exploresToKeepForFailedJoins({
                compiled: [explore('payments', [], [cliSkip])],
                saved: new Map([
                    [
                        'payments',
                        explore('payments', [
                            {
                                table: 'campaigns',
                                sourceUuid: 'marketing_cli-uuid',
                            },
                        ]),
                    ],
                ]),
                failedSources: [failedA],
            }),
        ).toEqual([]);
    });

    test('compiles the explore as usual when no source failed', () => {
        expect(
            exploresToKeepForFailedJoins({
                compiled: [explore('payments', [], [skippedOrders])],
                saved: new Map([
                    [
                        'payments',
                        explore('payments', [
                            { table: 'orders', sourceUuid: 'source-a-uuid' },
                        ]),
                    ],
                ]),
                failedSources: [],
            }),
        ).toEqual([]);
    });

    test('ignores a skipped join into another source', () => {
        expect(
            failedSourcesOfSkippedJoins(
                explore(
                    'payments',
                    [],
                    [
                        skippedJoin('orders', 'orders', [
                            {
                                sourceUuid: 'source-a2-uuid',
                                sourceName: 'dbt_project_2',
                            },
                        ]),
                    ],
                ),
                [failedA],
            ),
        ).toEqual([]);
    });

    test('reads a failed source from the sources that Lightdash cannot read for a skipped join', () => {
        expect(
            failedSourcesOfSkippedJoins(
                explore(
                    'payments',
                    [],
                    [
                        skippedJoin('orders', 'orders', [
                            failedA,
                            {
                                sourceUuid: 'marketing_cli-uuid',
                                sourceName: 'marketing_cli',
                            },
                        ]),
                    ],
                ),
                [failedA],
            ),
        ).toEqual([failedA]);
    });

    test('never keeps an error explore or a saved pre-aggregate explore', () => {
        const error: ExploreError = {
            name: 'payments',
            label: 'payments',
            errors: [],
        };
        const savedPreAggregate = {
            ...explore('payments', [
                { table: 'orders', sourceUuid: 'source-a-uuid' },
            ]),
            type: ExploreType.PRE_AGGREGATE,
        };
        expect(
            exploresToKeepForFailedJoins({
                compiled: [error],
                saved: new Map([['payments', savedPreAggregate]]),
                failedSources: [failedA],
            }),
        ).toEqual([]);
        expect(
            exploresToKeepForFailedJoins({
                compiled: [explore('payments', [], [skippedOrders])],
                saved: new Map([['payments', savedPreAggregate]]),
                failedSources: [failedA],
            }),
        ).toEqual([]);
    });

    test('carries the saved pre-aggregate explores of a kept explore and drops the new ones', () => {
        const preAggregateOf = (parent: Explore): Explore => ({
            ...explore(`${parent.name}__daily`, []),
            type: ExploreType.PRE_AGGREGATE,
            preAggregateSource: {
                sourceExploreName: parent.name,
                preAggregateName: 'daily',
            },
        });
        const newPayments = explore('payments', [], [skippedOrders]);
        const savedPayments = explore('payments', [
            { table: 'orders', sourceUuid: 'source-a-uuid' },
        ]);
        const customers = explore('customers', []);

        expect(
            planKeptJoiningExplores({
                staged: [newPayments, preAggregateOf(newPayments), customers],
                saved: [savedPayments, preAggregateOf(savedPayments)],
                failedSources: [failedA],
            }),
        ).toEqual({
            kept: [
                {
                    name: 'payments',
                    joins: [{ joinName: 'orders', sourceName: 'dbt_project' }],
                },
            ],
            carriedNames: ['payments', 'payments__daily'],
            stagedNames: ['payments', 'payments__daily'],
        });
    });
});

describe('keepExploresJoiningFailedSources', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    afterEach(() => {
        tracker.reset();
    });

    test('reads nothing when no explore skips a join into a failed source', async () => {
        const result = await database.transaction((trx) =>
            keepExploresJoiningFailedSources(
                trx,
                'project-uuid',
                'save-uuid',
                [explore('payments', [], [])],
                [failedA],
            ),
        );

        expect(result).toEqual({
            carriedNames: [],
            stagedNames: [],
            warnings: [],
        });
        expect(tracker.history.all).toEqual([]);
    });

    test('reads the saved explores of the candidates and removes the new kept explore from the save', async () => {
        tracker.on.select('cached_explore').response([
            {
                name: 'payments',
                explore: explore('payments', [
                    { table: 'orders', sourceUuid: 'source-a-uuid' },
                ]),
            },
        ]);
        tracker.on.delete('cached_explore_staging').response(1);

        const result = await database.transaction((trx) =>
            keepExploresJoiningFailedSources(
                trx,
                'project-uuid',
                'save-uuid',
                [
                    explore('payments', [], [skippedOrders]),
                    explore('customers', []),
                ],
                [failedA],
            ),
        );

        expect(result).toEqual({
            carriedNames: ['payments'],
            stagedNames: ['payments'],
            warnings: [
                'Explore "payments" is kept from the last successful refresh. Join "orders" needs source "dbt_project", which failed in this refresh.',
            ],
        });
        expect(tracker.history.select).toHaveLength(1);
        expect(tracker.history.select[0].bindings).toEqual(
            expect.arrayContaining(['project-uuid', 'payments']),
        );
        expect(tracker.history.select[0].bindings).not.toContain('customers');
        expect(tracker.history.delete).toHaveLength(1);
        expect(tracker.history.delete[0].bindings).toEqual(
            expect.arrayContaining(['save-uuid', 'project-uuid', 'payments']),
        );
    });

    test('changes nothing in the save when the saved explore does not have the join', async () => {
        tracker.on
            .select('cached_explore')
            .response([{ name: 'payments', explore: explore('payments', []) }]);

        const result = await database.transaction((trx) =>
            keepExploresJoiningFailedSources(
                trx,
                'project-uuid',
                'save-uuid',
                [explore('payments', [], [skippedOrders])],
                [failedA],
            ),
        );

        expect(result).toEqual({
            carriedNames: [],
            stagedNames: [],
            warnings: [],
        });
        expect(tracker.history.delete).toEqual([]);
    });
});
