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
import { validExplore } from '../../services/ProjectService/ProjectService.mock';
import {
    exploresToKeepForFailedJoins,
    failedSourcesOfSkippedJoins,
    keepExploresJoiningFailedSources,
    keptJoiningExploreWarning,
    planKeptJoiningExplores,
    writeKeptExploreWarnings,
} from './exploresJoiningFailedSources';

const keptAt = new Date('2026-12-04T10:00:00.000Z');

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

describe('fields on a kept explore', () => {
    const saved = explore('payments', [
        { table: 'payments_alias', sourceUuid: 'source-b-uuid' },
        { table: 'orders', sourceUuid: failedA.sourceUuid },
    ]);
    const compiled = explore(
        'payments',
        [{ table: 'payments_alias', sourceUuid: 'source-b-uuid' }],
        [skippedOrders],
    );
    const dimension = validExplore.tables.a.dimensions.dim1;
    const metric = validExplore.tables.a.metrics.met1;
    const planFor = (previous: Explore, next: Explore) =>
        planKeptJoiningExplores({
            staged: [next],
            saved: [previous],
            failedSources: [failedA],
            connections: { staged: new Map(), saved: new Map() },
            keptAt,
        }).keptExplores[0];

    test('updates existing own fields, drops removed fields and leaves the missing join intact', () => {
        const previous = {
            ...saved,
            tables: {
                payments: {
                    ...saved.tables.payments,
                    dimensions: { kept: dimension, removed: dimension },
                    metrics: { removed: metric },
                },
                payments_alias: {
                    ...saved.tables.payments_alias,
                    metrics: { kept: metric, removed: metric },
                },
                orders: {
                    ...saved.tables.orders,
                    dimensions: { joined: dimension },
                },
            },
        };
        const newDimension = { ...dimension, label: 'New label' };
        const newMetric = { ...metric, sql: '2', compiledSql: '2' };
        const next = {
            ...compiled,
            tables: {
                payments: {
                    ...compiled.tables.payments,
                    dimensions: { kept: newDimension, added: dimension },
                },
                payments_alias: {
                    ...compiled.tables.payments_alias,
                    metrics: { kept: newMetric, added: metric },
                },
            },
        };

        const result = planFor(previous, next);
        expect(result.tables.payments.dimensions).toEqual({
            kept: newDimension,
        });
        expect(result.tables.payments.metrics).toEqual({});
        expect(result.tables.payments_alias.metrics).toEqual({
            kept: newMetric,
        });
        expect(result.tables.orders).toEqual(previous.tables.orders);
        expect(result.joinedTables).toEqual(previous.joinedTables);
    });

    test('keeps the saved metric if it cannot compile without the missing join, and names it in the warning', () => {
        const joinedMetric = {
            ...metric,
            sql: '1',
            compiledSql: '1',
            tablesReferences: ['payments'],
        };
        const previous = {
            ...saved,
            tables: {
                ...saved.tables,
                payments: {
                    ...saved.tables.payments,
                    metrics: { total: joinedMetric },
                },
            },
        };
        const next = {
            ...compiled,
            tables: {
                ...compiled.tables,
                payments: {
                    ...compiled.tables.payments,
                    metrics: {
                        total: {
                            ...joinedMetric,
                            sql: '${order_amount}',
                            compiledSql: 'NULL',
                            tablesReferences: undefined,
                            compilationError: {
                                message:
                                    'Dimension "order_amount" needs missing table "orders".',
                            },
                        },
                    },
                },
            },
        };

        const result = planFor(previous, next);
        expect(result.tables.payments.metrics).toEqual({ total: joinedMetric });
        expect(result.warnings?.at(-1)?.message).toContain(
            'Field "payments.total" still uses its last saved definition',
        );
    });
});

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
        expect(keptJoiningExploreWarning(kept[0], keptAt.toISOString())).toBe(
            'Explore "payments" is kept from the last successful refresh before 2026-12-04 10:00 UTC. Join "orders" needs source "dbt_project", which failed in the last refresh.',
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
                connections: { staged: new Map(), saved: new Map() },
                keptAt: new Date('2026-12-04T10:00:00.000Z'),
            }),
        ).toEqual({
            kept: [
                {
                    name: 'payments',
                    joins: [{ joinName: 'orders', sourceName: 'dbt_project' }],
                    warning:
                        'Explore "payments" is kept from the last successful refresh before 2026-12-04 10:00 UTC. Join "orders" needs source "dbt_project", which failed in the last refresh.',
                },
            ],
            keptExplores: [expect.objectContaining({ name: 'payments' })],
            refusedExplores: [],
            carriedNames: ['payments', 'payments__daily'],
            stagedNames: ['payments', 'payments__daily'],
            warnings: [
                'Explore "payments" is kept from the last successful refresh before 2026-12-04 10:00 UTC. Join "orders" needs source "dbt_project", which failed in the last refresh.',
            ],
        });
    });
});

describe('a kept explore and its warehouse connection', () => {
    const planWithConnections = (stagedConnection: string | null) =>
        planKeptJoiningExplores({
            staged: [explore('payments', [], [skippedOrders])],
            saved: [
                explore('payments', [
                    { table: 'orders', sourceUuid: 'source-a-uuid' },
                ]),
            ],
            failedSources: [failedA],
            connections: {
                staged: new Map([['payments', stagedConnection]]),
                saved: new Map([['payments', 'connection-1-uuid']]),
            },
            keptAt: new Date('2026-12-04T10:00:00.000Z'),
        });

    test('keeps the saved explore when the new compile runs on the connection of the saved explore', () => {
        expect(
            planWithConnections('connection-1-uuid').kept.map(
                ({ name }) => name,
            ),
        ).toEqual(['payments']);
    });

    test.each(['connection-2-uuid', null])(
        'uses the new explore without the join when the new compile runs on another connection (%s)',
        (stagedConnection) => {
            const result = planWithConnections(stagedConnection);

            expect(result.kept).toEqual([]);
            expect(result.carriedNames).toEqual([]);
            expect(result.stagedNames).toEqual([]);
            expect(result.warnings).toEqual([
                'Explore "payments" is not kept from the last successful refresh because it now runs on another warehouse connection. It is saved without join "orders" until source "dbt_project" compiles again.',
            ]);
            expect(result.refusedExplores.map(({ name }) => name)).toEqual([
                'payments',
            ]);
        },
    );
});

describe('the warning on a kept explore', () => {
    const savedPayments = explore('payments', [
        { table: 'orders', sourceUuid: 'source-a-uuid' },
    ]);
    const keptWarning = (since: string) => ({
        type: InlineErrorType.MISSING_TABLE,
        message: `Explore "payments" is kept from the last successful refresh before ${since.slice(0, 16).replace('T', ' ')} UTC. Join "orders" needs source "dbt_project", which failed in the last refresh.`,
        keptFromRefresh: { since },
    });
    const planFor = (saved: Explore) =>
        planKeptJoiningExplores({
            staged: [explore('payments', [], [skippedOrders])],
            saved: [saved],
            failedSources: [failedA],
            connections: {
                staged: new Map([['payments', null]]),
                saved: new Map([['payments', null]]),
            },
            keptAt,
        });

    test('puts a warning with the time of the refresh on the kept explore', () => {
        expect(planFor(savedPayments).keptExplores).toEqual([
            {
                ...savedPayments,
                warnings: [keptWarning('2026-12-04T10:00:00.000Z')],
            },
        ]);
    });

    test('keeps the time of the first refresh that kept the explore and the other warnings', () => {
        const fieldWarning = {
            type: InlineErrorType.FIELD_ERROR,
            message: 'Dimension "payments.amount" failed to compile.',
        };

        expect(
            planFor({
                ...savedPayments,
                warnings: [
                    fieldWarning,
                    keptWarning('2026-11-20T08:30:00.000Z'),
                ],
            }).keptExplores,
        ).toEqual([
            {
                ...savedPayments,
                warnings: [
                    fieldWarning,
                    keptWarning('2026-11-20T08:30:00.000Z'),
                ],
            },
        ]);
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
                new Map(),
                keptAt,
            ),
        );

        expect(result).toEqual({
            kept: [],
            carriedNames: [],
            stagedNames: [],
            keptExplores: [],
            refusedExplores: [],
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
                new Map(),
                keptAt,
            ),
        );

        expect(result).toEqual({
            kept: [
                {
                    name: 'payments',
                    joins: [{ joinName: 'orders', sourceName: 'dbt_project' }],
                    warning:
                        'Explore "payments" is kept from the last successful refresh before 2026-12-04 10:00 UTC. Join "orders" needs source "dbt_project", which failed in the last refresh.',
                },
            ],
            carriedNames: ['payments'],
            stagedNames: ['payments'],
            keptExplores: [expect.objectContaining({ name: 'payments' })],
            refusedExplores: [],
            warnings: [
                'Explore "payments" is kept from the last successful refresh before 2026-12-04 10:00 UTC. Join "orders" needs source "dbt_project", which failed in the last refresh.',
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
                new Map(),
                keptAt,
            ),
        );

        expect(result).toEqual({
            kept: [],
            carriedNames: [],
            stagedNames: [],
            keptExplores: [],
            refusedExplores: [],
            warnings: [],
        });
        expect(tracker.history.delete).toEqual([]);
    });

    test('saves the new explore with the reason when it runs on another connection than the saved explore', async () => {
        tracker.on.select('cached_explore').response([
            {
                name: 'payments',
                explore: explore('payments', [
                    { table: 'orders', sourceUuid: 'source-a-uuid' },
                ]),
                warehouse_connection_uuid: 'connection-1-uuid',
            },
        ]);
        tracker.on.update('cached_explore_staging').response(1);

        const result = await database.transaction((trx) =>
            keepExploresJoiningFailedSources(
                trx,
                'project-uuid',
                'save-uuid',
                [explore('payments', [], [skippedOrders])],
                [failedA],
                new Map([['payments', 'connection-2-uuid']]),
                keptAt,
            ),
        );

        const reason =
            'Explore "payments" is not kept from the last successful refresh because it now runs on another warehouse connection. It is saved without join "orders" until source "dbt_project" compiles again.';
        expect(result.carriedNames).toEqual([]);
        expect(result.warnings).toEqual([reason]);
        expect(tracker.history.select[0].sql).toContain(
            'warehouse_connection_uuid',
        );
        expect(tracker.history.delete).toEqual([]);
        expect(tracker.history.update).toHaveLength(1);
        expect(
            JSON.parse(
                tracker.history.update[0].bindings.find(
                    (binding: unknown) =>
                        typeof binding === 'string' && binding.startsWith('{'),
                ),
            ).warnings,
        ).toContainEqual({
            type: InlineErrorType.MISSING_TABLE,
            message: reason,
        });
    });
});

describe('writeKeptExploreWarnings', () => {
    const database = knex({ client: MockClient, dialect: 'pg' });
    let tracker: Tracker;
    beforeAll(() => {
        tracker = getTracker();
    });
    afterEach(() => {
        tracker.reset();
    });

    test('writes the kept explore with its warning over the carried row', async () => {
        tracker.on.update('cached_explore_staging').response(1);
        const kept = {
            ...explore('payments', []),
            warnings: [
                {
                    type: InlineErrorType.MISSING_TABLE,
                    message: 'kept',
                    keptFromRefresh: { since: keptAt.toISOString() },
                },
            ],
        };

        await database.transaction((trx) =>
            writeKeptExploreWarnings(
                trx,
                'project-uuid',
                'save-uuid',
                [kept, { ...kept, name: 'orders' }],
                ['payments'],
            ),
        );

        expect(tracker.history.update).toHaveLength(1);
        expect(tracker.history.update[0].bindings).toEqual(
            expect.arrayContaining([
                JSON.stringify(kept),
                'save-uuid',
                'project-uuid',
                'payments',
            ]),
        );
    });
});
