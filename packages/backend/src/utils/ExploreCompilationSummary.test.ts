import {
    calculateCompilationReport,
    COMPILATION_REPORT_LIST_LIMIT,
    InlineErrorType,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import * as compilationReport from '@lightdash/common';
import { ExploreCompilationSummary } from './ExploreCompilationSummary';

const table = (
    name: string,
    dimensions: Record<string, object>,
    metrics: Record<string, object>,
    sqlWhere?: string,
) =>
    ({
        name,
        dimensions,
        metrics,
        sqlWhere,
    }) as Explore['tables'][string];

const explore = (
    name: string,
    baseTable: string,
    tables: Explore['tables'],
    overrides: Partial<Explore> = {},
) =>
    ({
        name,
        label: name,
        tags: [],
        baseTable,
        joinedTables: [],
        tables,
        targetDatabase: 'postgres',
        ...overrides,
    }) as Explore;

describe('ExploreCompilationSummary', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('accumulates reports, analytics, and case-sensitive values in input order', () => {
        const orders = explore(
            'orders',
            'orders',
            {
                orders: table(
                    'orders',
                    {
                        order_id: {
                            name: 'order_id',
                            round: 2,
                            urls: [{ url: 'https://example.com/one' }],
                            format: '0,0',
                            requiredAttributes: ['region'],
                            caseSensitive: false,
                        },
                        order_override: {
                            name: 'order_override',
                            isAdditionalDimension: true,
                            format: '0.0',
                            caseSensitive: true,
                        },
                    },
                    {
                        order_count: {
                            name: 'order_count',
                            round: 0,
                            urls: [
                                { url: 'https://example.com/two' },
                                { url: 'https://example.com/three' },
                            ],
                            format: '0',
                        },
                    },
                    'status = 1',
                ),
                customers: table(
                    'customers',
                    {
                        customer_id: {
                            name: 'customer_id',
                            round: 1,
                            urls: [{ url: 'https://example.com/four' }],
                            format: '0,0',
                            caseSensitive: true,
                        },
                    },
                    {
                        customer_count: { name: 'customer_count' },
                    },
                ),
            },
            { groupLabel: 'Sales', caseSensitive: true },
        );
        const error = {
            name: 'broken',
            label: 'broken',
            groupLabel: 'Errors',
            baseTable: 'broken',
            caseSensitive: false,
            tables: {
                broken: table(
                    'broken',
                    {
                        broken_id: {
                            name: 'broken_id',
                            caseSensitive: false,
                        },
                    },
                    {},
                    'invalid = true',
                ),
            },
            errors: [{ type: 'METADATA_PARSE_ERROR', message: 'broken' }],
        } as ExploreError;
        const duplicateOrders = explore(
            'orders',
            'orders_override',
            {
                orders_override: table(
                    'orders_override',
                    {
                        order_id: {
                            name: 'order_id',
                            round: 3,
                            urls: [{ url: 'https://example.com/five' }],
                            format: '0.00',
                            requiredAttributes: [],
                            isAdditionalDimension: true,
                            caseSensitive: true,
                        },
                    },
                    {
                        order_total: {
                            name: 'order_total',
                            urls: [{ url: 'https://example.com/six' }],
                            format: '0.00',
                        },
                    },
                ),
            },
            { caseSensitive: false },
        );
        const explores = [orders, error, duplicateOrders];
        const expectedReport = calculateCompilationReport({ explores });
        const calculateReport = vi.mocked(
            vi.spyOn(compilationReport, 'calculateCompilationReport'),
        );
        const summary = new ExploreCompilationSummary();

        explores.forEach((item) => summary.add(item, true));

        expect(calculateReport).toHaveBeenCalledTimes(explores.length);
        expect(summary.report).toEqual(expectedReport);
        expect(summary.names).toEqual(['orders', 'broken', 'orders']);
        expect(summary.analytics).toEqual({
            modelsCount: 3,
            modelsWithErrorsCount: 1,
            modelsWithGroupLabelCount: 2,
            metricsCount: 3,
            roundCount: 4,
            urlsCount: 6,
            formattedFieldsCount: 5,
            modelsWithSqlFiltersCount: 2,
            columnAccessFiltersCount: 2,
            additionalDimensionsCount: 2,
            nestedFieldsCount: 0,
            semiAdditiveMetricsCount: 0,
            levelOfDetailMetricsCount: 0,
        });
        expect(summary.caseSensitiveExplores).toEqual([
            { name: 'orders', value: true },
            { name: 'broken', value: false },
            { name: 'orders', value: false },
        ]);
        expect(summary.caseSensitiveDimensions).toEqual([
            { table: 'orders', name: 'order_id', value: false },
            { table: 'orders', name: 'order_override', value: true },
            { table: 'customers', name: 'customer_id', value: true },
            { table: 'broken', name: 'broken_id', value: false },
            { table: 'orders_override', name: 'order_id', value: true },
        ]);
    });

    it('counts fields on tables unnested from repeated columns', () => {
        const summary = new ExploreCompilationSummary();
        const orders = explore('orders', 'orders', {
            orders: table(
                'orders',
                { order_id: { name: 'order_id' } },
                { order_count: { name: 'order_count' } },
            ),
            orders__items: {
                ...table(
                    'orders__items',
                    { sku: { name: 'sku' }, offset: { name: 'offset' } },
                    { item_count: { name: 'item_count' } },
                ),
                nestedFrom: {
                    parentTable: 'orders',
                    columnPath: 'items',
                    elementSql: '"orders__items"',
                    offsetSql: '"orders__items_offset"',
                    joinCondition: null,
                },
            },
        });

        summary.add(orders, true);

        expect(summary.analytics).toMatchObject({ nestedFieldsCount: 3 });
    });

    it('counts semi-additive and level of detail metrics', () => {
        const summary = new ExploreCompilationSummary();
        const accounts = explore('accounts', 'accounts', {
            accounts: table(
                'accounts',
                { account_id: { name: 'account_id' } },
                {
                    balance: {
                        name: 'balance',
                        semiAdditive: {
                            timeDimension: 'snapshot_date',
                            position: 'last',
                        },
                    },
                    revenue_per_customer: {
                        name: 'revenue_per_customer',
                        levelOfDetail: {
                            type: 'fixed',
                            dimensions: ['customer_id'],
                        },
                    },
                    total: { name: 'total' },
                },
            ),
        });

        summary.add(accounts, true);

        expect(summary.analytics).toMatchObject({
            semiAdditiveMetricsCount: 1,
            levelOfDetailMetricsCount: 1,
        });
    });

    it('accepts an error explore whose base table is absent', () => {
        const summary = new ExploreCompilationSummary();
        const error = {
            name: 'broken',
            label: 'broken',
            baseTable: 'missing',
            tables: {
                present: table('present', {}, {}),
            },
            errors: [{ type: 'METADATA_PARSE_ERROR', message: 'broken' }],
        } as ExploreError;

        expect(() => summary.add(error, true)).not.toThrow();
        expect(summary.analytics.modelsWithSqlFiltersCount).toBe(0);
        expect(summary.analytics.modelsWithErrorsCount).toBe(1);
    });
    describe('historyReport', () => {
        const sourced = (
            name: string,
            dbtSourceUuid: string | undefined,
            overrides: Partial<Explore> = {},
        ) =>
            explore(
                name,
                name,
                {
                    [name]: {
                        ...table(name, {}, {}),
                        ...(dbtSourceUuid ? { dbtSourceUuid } : {}),
                    },
                },
                overrides,
            );
        const skippedJoinWarning = (alias: string) => ({
            type: InlineErrorType.SKIPPED_JOIN,
            message: `Join "${alias}" is skipped.`,
            skippedJoin: {
                alias,
                modelName: alias,
                sources: [{ sourceUuid: 'finance', sourceName: 'Finance' }],
            },
        });

        it('keeps the old report shape when the compile gives nothing else', () => {
            const summary = new ExploreCompilationSummary();
            summary.add(sourced('orders', undefined));

            expect(
                summary.historyReport({
                    connectionWarnings: [],
                    skippedSources: [],
                }),
            ).toEqual(summary.report);
        });

        it('counts the explores of each source and the explores kept for it', () => {
            const summary = new ExploreCompilationSummary();
            summary.add(sourced('orders', 'core'));
            summary.add(sourced('customers', 'core'));
            summary.add(sourced('orders', 'core'));
            summary.add(sourced('events', 'marketing'));
            summary.add(sourced('virtual_view', undefined));
            summary.recordSave({
                exploreNames: [
                    'orders',
                    'customers',
                    'events',
                    'virtual_view',
                    'invoices',
                    'payments',
                    'revenue',
                ],
                carriedExplores: [
                    { name: 'invoices', sourceUuid: 'finance' },
                    { name: 'payments', sourceUuid: 'finance' },
                    { name: 'revenue', sourceUuid: 'core' },
                ],
                keptJoiningExplores: [
                    {
                        name: 'revenue',
                        warning: 'Revenue was kept from an earlier refresh.',
                        joins: [
                            { joinName: 'invoices', sourceName: 'Finance' },
                        ],
                    },
                ],
            });

            expect(
                summary.historyReport({
                    connectionWarnings: [],
                    skippedSources: [],
                    compiledSources: {
                        strategy: 'individual_sources',
                        sources: [
                            {
                                sourceUuid: 'core',
                                sourceName: 'Core',
                                status: 'compiled',
                            },
                            {
                                sourceUuid: 'finance',
                                sourceName: 'Finance',
                                status: 'skipped',
                            },
                            {
                                sourceUuid: 'marketing',
                                sourceName: 'Marketing',
                                status: 'compiled',
                            },
                        ],
                    },
                }),
            ).toEqual({
                ...summary.report,
                savedExploresCount: 7,
                strategy: 'individual_sources',
                sources: [
                    {
                        sourceUuid: 'core',
                        sourceName: 'Core',
                        status: 'compiled',
                        exploreCount: 2,
                        keptExploreCount: 1,
                    },
                    {
                        sourceUuid: 'finance',
                        sourceName: 'Finance',
                        status: 'skipped',
                        exploreCount: 0,
                        keptExploreCount: 2,
                    },
                    {
                        sourceUuid: 'marketing',
                        sourceName: 'Marketing',
                        status: 'compiled',
                        exploreCount: 1,
                        keptExploreCount: 0,
                    },
                ],
                keptExplores: [
                    {
                        name: 'revenue',
                        sourceName: 'Core',
                        warning: 'Revenue was kept from an earlier refresh.',
                        joins: [{ alias: 'invoices', sourceName: 'Finance' }],
                    },
                ],
                keptJoiningExploresCount: 1,
            });
            expect(summary.keptExploreCount).toBe(3);
        });

        it('gives the number of skipped sources and of kept explores for analytics', () => {
            const summary = new ExploreCompilationSummary(2);
            summary.recordSave({ exploreNames: ['orders'] });
            summary.recordSave({
                carriedExplores: [{ name: 'invoices', sourceUuid: 'finance' }],
            });

            expect(summary.sourceAnalytics).toEqual({
                skippedSourceCount: 2,
                keptExploresCount: 1,
            });
            expect(
                summary.historyReport({
                    connectionWarnings: [],
                    skippedSources: [],
                }).savedExploresCount,
            ).toBe(1);
        });

        it('caps the kept explores and the explores with warnings and keeps the full counts', () => {
            const summary = new ExploreCompilationSummary();
            const total = COMPILATION_REPORT_LIST_LIMIT + 3;
            Array.from(
                { length: total },
                (_, index) => `model_${index}`,
            ).forEach((name) =>
                summary.add(
                    sourced(name, 'core', {
                        warnings: [
                            skippedJoinWarning('payments'),
                            skippedJoinWarning('refunds'),
                        ],
                    }),
                ),
            );
            summary.recordSave({
                keptJoiningExplores: Array.from(
                    { length: total },
                    (_, index) => ({
                        name: `kept_${index}`,
                        warning: `Kept explore ${index}`,
                        joins: [
                            { joinName: 'payments', sourceName: 'Finance' },
                        ],
                    }),
                ),
            });

            const report = summary.historyReport({
                connectionWarnings: [],
                skippedSources: [],
            });

            expect(report.keptExplores).toHaveLength(
                COMPILATION_REPORT_LIST_LIMIT,
            );
            expect(report.keptJoiningExploresCount).toBe(total);
            expect(report.exploresWithWarnings).toHaveLength(
                COMPILATION_REPORT_LIST_LIMIT,
            );
            expect(report.exploresWithWarnings?.[0]).toEqual({
                name: 'model_0',
                warnings: [
                    skippedJoinWarning('payments'),
                    skippedJoinWarning('refunds'),
                ],
            });
            expect(report.warningExploreCount).toBe(total);
            expect(report.warningCount).toBe(total * 2);
        });

        it('records the deploy, the CLI version, the strategy and whether skipped sources fail the refresh', () => {
            const summary = new ExploreCompilationSummary();
            summary.add(sourced('orders', 'core'));
            const skippedSources = [
                {
                    kind: 'source' as const,
                    name: 'Finance',
                    message: 'Source "Finance" failed.',
                },
            ];

            expect(
                summary.historyReport({
                    connectionWarnings: ['Source "Finance" failed.'],
                    skippedSources,
                    failsRefresh: true,
                    cliVersion: '0.2100.0',
                    deploy: {
                        sourceUuid: 'core',
                        sourceName: 'Core',
                        selection: 'named',
                        complete: true,
                    },
                }),
            ).toEqual({
                ...summary.report,
                connectionWarnings: ['Source "Finance" failed.'],
                skippedSources,
                failsRefresh: true,
                cliVersion: '0.2100.0',
                deploy: {
                    sourceUuid: 'core',
                    sourceName: 'Core',
                    selection: 'named',
                    complete: true,
                },
            });
        });

        it('stores no source counts for a source list it was not given', () => {
            const summary = new ExploreCompilationSummary();
            summary.add(sourced('orders', 'core'));
            summary.recordSave({ exploreNames: ['orders'] });

            const report = summary.historyReport({
                connectionWarnings: [],
                skippedSources: [],
                cliVersion: null,
            });

            expect(report).toEqual({
                ...summary.report,
                savedExploresCount: 1,
            });
        });
    });
});
