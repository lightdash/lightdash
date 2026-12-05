import {
    type ApiSourceCapabilities,
    type ApiSourceExplore,
} from '../types/apiSourceExplore';
import {
    BinType,
    CustomDimensionType,
    DimensionType,
    FieldType,
    GroupValueMatchType,
    MetricType,
    type CustomBinDimension,
    type ItemsMap,
} from '../types/field';
import { FilterOperator, type FilterGroup } from '../types/filter';
import { type MetricQuery } from '../types/metricQuery';
import { ApiConnectorType } from '../types/querySources';
import { TimeFrames } from '../types/timeFrames';
import {
    getApiSourceCapabilities,
    getApiSourceFilterOperators,
    getApiSourceLocalBins,
    getApiSourceQueryIssues,
    isDateZoomRefusedOnExplore,
    mergeApiSourceDateRules,
    type ApiSourceQueryContext,
} from './apiSourceQuery';

const apiSource: ApiSourceExplore = {
    connectionUuid: 'connection-uuid',
    integration: ApiConnectorType.GA4,
    baseVersion: 1,
    filterGroups: { or: true, nested: true },
    maxDimensions: 2,
    maxMetrics: 2,
    dateRange: { fieldId: 'report_date', defaultDays: 28 },
    fields: {
        report_date: {
            apiName: 'date',
            filterOperators: [
                FilterOperator.IN_BETWEEN,
                FilterOperator.IN_THE_PAST,
            ],
        },
        report_channel: {
            apiName: 'sessionDefaultChannelGroup',
            filterOperators: [FilterOperator.EQUALS, FilterOperator.NOT_EQUALS],
        },
        report_item_name: {
            apiName: 'itemName',
            filterOperators: [FilterOperator.EQUALS],
        },
        report_sessions: {
            apiName: 'sessions',
            filterOperators: [FilterOperator.GREATER_THAN],
        },
        report_active_users: {
            apiName: 'activeUsers',
            filterOperators: [],
        },
    },
    incompatible: [
        {
            fields: ['report_item_name'],
            with: ['report_sessions'],
            reason: 'item-scoped dimensions only work with item-scoped metrics.',
        },
    ],
};

const query = (overrides: Partial<MetricQuery> = {}): MetricQuery => ({
    exploreName: 'report',
    dimensions: ['report_channel'],
    metrics: ['report_sessions'],
    filters: {},
    sorts: [],
    limit: 500,
    tableCalculations: [],
    ...overrides,
});

const rule = (
    fieldId: string,
    operator: FilterOperator,
    values: unknown[] = ['x'],
) => ({ id: `${fieldId}-${operator}`, target: { fieldId }, operator, values });

const messages = (metricQuery: MetricQuery) =>
    getApiSourceQueryIssues(apiSource, metricQuery).map(
        ({ message }) => message,
    );

describe('getApiSourceQueryIssues', () => {
    test('accepts a query the API can answer', () => {
        expect(
            messages(
                query({
                    filters: {
                        dimensions: {
                            id: 'dims',
                            and: [
                                rule(
                                    'report_date',
                                    FilterOperator.IN_THE_PAST,
                                    [28],
                                ),
                                rule('report_channel', FilterOperator.EQUALS),
                            ],
                        },
                        metrics: {
                            id: 'metrics',
                            and: [
                                rule(
                                    'report_sessions',
                                    FilterOperator.GREATER_THAN,
                                    [10],
                                ),
                            ],
                        },
                    },
                    sorts: [{ fieldId: 'report_sessions', descending: true }],
                }),
            ),
        ).toEqual([]);
    });

    test('refuses features that need SQL', () => {
        expect(
            messages(
                query({
                    tableCalculations: [
                        { name: 'double', displayName: 'Double', sql: '1' },
                    ],
                    additionalMetrics: [
                        {
                            name: 'custom',
                            table: 'report',
                            type: MetricType.SUM,
                            sql: '1',
                        },
                    ],
                }),
            ),
        ).toEqual([
            "Table calculations can't run on live sources yet. Remove them from the query.",
            "Custom metrics can't run on live sources yet. Remove them from the query.",
        ]);
    });

    test('refuses fields the semantic layer has no rule for', () => {
        expect(
            getApiSourceQueryIssues(
                apiSource,
                query({ dimensions: ['report_city'] }),
            ),
        ).toEqual([
            {
                code: 'live_source.refused.unknown_field',
                fieldId: 'report_city',
                message:
                    '"report_city" isn\'t available from this live source.',
            },
        ]);
    });

    test('refuses a field whose catalog column the live source dropped, naming it', () => {
        const dropped: ApiSourceExplore = {
            ...apiSource,
            fields: {
                ...apiSource.fields,
                report_channel: {
                    ...apiSource.fields.report_channel,
                    missingUpstream: 'channel',
                },
            },
        };
        expect(
            getApiSourceQueryIssues(
                dropped,
                query({ dimensions: ['report_channel'] }),
            ),
        ).toEqual([
            {
                code: 'live_source.refused.missing_upstream',
                fieldId: 'report_channel',
                message:
                    '"report_channel" reads column "channel", which Google Analytics no longer has.',
            },
        ]);
        expect(
            getApiSourceQueryIssues(
                apiSource,
                query({ dimensions: ['report_channel'] }),
            ),
        ).toEqual([]);
    });

    test('treats object prototype keys as unknown fields', () => {
        expect(messages(query({ dimensions: ['constructor'] }))).toEqual([
            '"constructor" isn\'t available from this live source.',
        ]);
    });

    test('names the operators a field supports when one is refused', () => {
        expect(
            messages(
                query({
                    filters: {
                        dimensions: {
                            id: 'dims',
                            and: [
                                rule('report_channel', FilterOperator.INCLUDE),
                            ],
                        },
                    },
                }),
            ),
        ).toEqual([
            '"report_channel" can\'t use "include" on Google Analytics. Use one of: "equals", "notEquals".',
        ]);
    });

    test('refuses filters on fields the API cannot filter', () => {
        expect(
            messages(
                query({
                    metrics: ['report_active_users'],
                    filters: {
                        metrics: {
                            id: 'metrics',
                            and: [
                                rule(
                                    'report_active_users',
                                    FilterOperator.GREATER_THAN,
                                    [5],
                                ),
                            ],
                        },
                    },
                }),
            ),
        ).toEqual([
            '"report_active_users" can\'t be filtered on Google Analytics.',
        ]);
    });

    test('ignores disabled filters', () => {
        expect(
            messages(
                query({
                    filters: {
                        dimensions: {
                            id: 'dims',
                            and: [
                                {
                                    ...rule(
                                        'report_channel',
                                        FilterOperator.INCLUDE,
                                    ),
                                    disabled: true,
                                },
                            ],
                        },
                    },
                }),
            ),
        ).toEqual([]);
    });

    describe('filter groups', () => {
        const orGroup: FilterGroup = {
            id: 'dims',
            or: [
                rule('report_channel', FilterOperator.EQUALS),
                {
                    id: 'nested',
                    and: [rule('report_channel', FilterOperator.NOT_EQUALS)],
                },
            ],
        };
        const andOnly: ApiSourceExplore = {
            ...apiSource,
            filterGroups: { or: false, nested: false },
        };

        test('accepts OR and nesting where the API supports them', () => {
            expect(
                messages(query({ filters: { dimensions: orGroup } })),
            ).toEqual([]);
        });

        test('refuses OR and nesting where the API is AND-only', () => {
            expect(
                getApiSourceQueryIssues(
                    andOnly,
                    query({ filters: { dimensions: orGroup } }),
                ).map(({ message }) => message),
            ).toEqual([
                'This live source only combines filters with AND. Replace the OR group with separate queries.',
                "This live source can't nest filter groups. Put every filter in one group.",
            ]);
        });

        test('treats a one-item OR group as AND', () => {
            expect(
                getApiSourceQueryIssues(
                    andOnly,
                    query({
                        filters: {
                            dimensions: {
                                id: 'dims',
                                or: [
                                    rule(
                                        'report_channel',
                                        FilterOperator.EQUALS,
                                    ),
                                ],
                            },
                        },
                    }),
                ),
            ).toEqual([]);
        });
    });

    test('refuses incompatible fields, including ones used only in filters', () => {
        expect(
            messages(
                query({
                    dimensions: [],
                    filters: {
                        dimensions: {
                            id: 'dims',
                            and: [
                                rule('report_item_name', FilterOperator.EQUALS),
                            ],
                        },
                    },
                }),
            ),
        ).toEqual([
            '"report_item_name" can\'t be combined with "report_sessions": item-scoped dimensions only work with item-scoped metrics.',
        ]);
    });

    test('lets a selected-only incompatibility filter on the field it refuses selecting', () => {
        const selectedOnly: ApiSourceExplore = {
            ...apiSource,
            incompatible: [
                {
                    fields: ['report_sessions'],
                    with: ['report_channel'],
                    reason: 'sessions are one total.',
                    selectedOnly: true,
                },
            ],
        };
        const filtered = query({
            dimensions: [],
            filters: {
                dimensions: {
                    id: 'dims',
                    and: [rule('report_channel', FilterOperator.EQUALS)],
                },
            },
        });
        expect(getApiSourceQueryIssues(selectedOnly, filtered)).toEqual([]);
        expect(
            getApiSourceQueryIssues(selectedOnly, query()).map(
                ({ message }) => message,
            ),
        ).toEqual([
            '"report_sessions" can\'t be combined with "report_channel": sessions are one total.',
        ]);
    });

    test('refuses more dimensions or metrics than one call allows', () => {
        expect(
            messages(
                query({
                    dimensions: [
                        'report_channel',
                        'report_date',
                        'report_item_name',
                    ],
                    metrics: ['report_active_users'],
                }),
            ),
        ).toEqual([
            'This live source allows at most 2 dimensions per query; this one has 3.',
        ]);
    });
});

describe('getApiSourceQueryIssues with declared capabilities', () => {
    const capabilities: ApiSourceCapabilities = {
        filters: {
            operators: {},
            multipleValues: false,
            or: true,
            nestedGroups: true,
        },
        metricFilters: false,
        dates: {
            rangeRequired: true,
            operators: [FilterOperator.IN_BETWEEN, FilterOperator.IN_THE_PAST],
            grains: [TimeFrames.WEEK],
            timezone: 'fixed',
        },
        pushdown: {
            tableCalculations: 'native',
            customDimensions: 'refused',
            customMetrics: 'native',
            pivots: 'native',
            periodOverPeriod: 'refused',
            dateZoom: 'native',
        },
        metrics: {},
    };
    const declared = { ...apiSource, capabilities };
    const declaredMessages = (
        metricQuery: MetricQuery,
        context?: ApiSourceQueryContext,
    ) =>
        getApiSourceQueryIssues(declared, metricQuery, context).map(
            ({ message }) => message,
        );

    test('runs native features and refuses the rest', () => {
        expect(
            declaredMessages(
                query({
                    tableCalculations: [
                        { name: 'double', displayName: 'Double', sql: '1' },
                    ],
                    additionalMetrics: [
                        {
                            name: 'custom',
                            table: 'report',
                            type: MetricType.SUM,
                            sql: '1',
                        },
                        {
                            name: 'sessions_previous',
                            table: 'report',
                            type: MetricType.SUM,
                            sql: '1',
                            generationType: 'periodOverPeriod',
                            baseMetricId: 'report_sessions',
                            timeDimensionId: 'report_date',
                            granularity: TimeFrames.WEEK,
                            periodOffset: 1,
                        },
                    ],
                }),
                { isPivoted: true },
            ),
        ).toEqual([
            "Period-over-period comparisons can't run on live sources yet. Remove them from the query.",
        ]);
    });

    test('accepts fields the query defines only where the source runs them', () => {
        const issues = getApiSourceQueryIssues(
            declared,
            query({
                dimensions: ['report_channel', 'custom_dimension'],
                metrics: ['report_sessions', 'report_custom'],
                sorts: [{ fieldId: 'double', descending: true }],
                tableCalculations: [
                    { name: 'double', displayName: 'Double', sql: '1' },
                ],
                additionalMetrics: [
                    {
                        name: 'custom',
                        table: 'report',
                        type: MetricType.SUM,
                        sql: '1',
                    },
                ],
                customDimensions: [
                    {
                        id: 'custom_dimension',
                        name: 'Custom',
                        table: 'report',
                        type: CustomDimensionType.SQL,
                        sql: '1',
                        dimensionType: DimensionType.STRING,
                    },
                ],
            }),
        );
        // Custom dimensions are refused here, so the field is unknown too
        expect(issues.map(({ code, fieldId }) => [code, fieldId])).toEqual([
            ['live_source.refused.custom_dimension', null],
            ['live_source.refused.unknown_field', 'custom_dimension'],
        ]);
    });

    describe('custom dimensions binned over the API rows', () => {
        const local = {
            ...apiSource,
            capabilities: {
                ...capabilities,
                pushdown: {
                    ...capabilities.pushdown,
                    customDimensions: 'local' as const,
                },
            },
        };
        const bin = (
            overrides: Partial<CustomBinDimension> = {},
        ): CustomBinDimension =>
            ({
                id: 'channel_group',
                name: 'Channel group',
                table: 'report',
                type: CustomDimensionType.BIN,
                dimensionId: 'report_channel',
                binType: BinType.CUSTOM_GROUP,
                customGroups: [
                    {
                        name: 'Paid',
                        values: [
                            {
                                matchType: GroupValueMatchType.STARTS_WITH,
                                value: 'Paid',
                            },
                        ],
                    },
                ],
                ...overrides,
            }) as CustomBinDimension;
        const issues = (metricQuery: MetricQuery) =>
            getApiSourceQueryIssues(local, metricQuery).map(
                ({ code, fieldId, message }) => [code, fieldId, message],
            );

        test('accepts a bin by width, ranges or groups, and sorts on it', () => {
            const metricQuery = query({
                dimensions: ['channel_group'],
                sorts: [{ fieldId: 'channel_group', descending: false }],
                customDimensions: [bin()],
            });
            expect(issues(metricQuery)).toEqual([]);
            expect(getApiSourceLocalBins(local, metricQuery)).toEqual([bin()]);
        });

        test('refuses custom SQL, bins by a number of buckets, bins of a field the API lacks and filters on a bin', () => {
            expect(
                issues(
                    query({
                        dimensions: ['sql_dimension', 'buckets', 'unknown_bin'],
                        filters: {
                            dimensions: {
                                id: 'root',
                                and: [
                                    rule('unknown_bin', FilterOperator.EQUALS, [
                                        'Paid',
                                    ]),
                                ],
                            },
                        },
                        customDimensions: [
                            {
                                id: 'sql_dimension',
                                name: 'Doubled',
                                table: 'report',
                                type: CustomDimensionType.SQL,
                                sql: '1',
                                dimensionType: DimensionType.NUMBER,
                            },
                            bin({
                                id: 'buckets',
                                name: 'Buckets',
                                binType: BinType.FIXED_NUMBER,
                                binNumber: 3,
                            } as Partial<CustomBinDimension>),
                            bin({
                                id: 'unknown_bin',
                                name: 'Unknown bin',
                                dimensionId: 'report_missing',
                            }),
                        ],
                    }),
                ),
            ).toEqual(
                expect.arrayContaining([
                    [
                        'live_source.refused.custom_dimension',
                        'sql_dimension',
                        "Custom SQL dimensions can't run on live sources yet. Remove Doubled from the query.",
                    ],
                    [
                        'live_source.refused.custom_dimension',
                        'buckets',
                        "Buckets bins by a number of buckets, which live sources can't run. Bin by width or custom ranges instead.",
                    ],
                    [
                        'live_source.refused.custom_dimension',
                        'unknown_bin',
                        `Unknown bin bins "report_missing", which this live source can't group by.`,
                    ],
                    [
                        'live_source.refused.custom_dimension',
                        'unknown_bin',
                        `Filters on custom dimensions can't run on live sources yet. Filter on "report_missing" instead.`,
                    ],
                ]),
            );
        });

        test('bins only the custom dimensions the query selects', () => {
            const metricQuery = query({ customDimensions: [bin()] });
            expect(issues(metricQuery)).toEqual([]);
            expect(getApiSourceLocalBins(local, metricQuery)).toEqual([]);
        });

        test('keeps refusing every custom dimension where the source refuses them', () => {
            expect(
                getApiSourceLocalBins(
                    declared,
                    query({ customDimensions: [bin()] }),
                ),
            ).toEqual([]);
        });
    });

    test('allows date zoom only where the source runs it', () => {
        expect(
            declaredMessages(query(), { dateZoomGranularity: 'Week' }),
        ).toEqual([]);
        expect(
            messages(query()).length +
                getApiSourceQueryIssues(apiSource, query(), {
                    dateZoomGranularity: 'Week',
                }).length,
        ).toBe(1);
    });

    test('refuses metric filters when the source has none', () => {
        expect(
            declaredMessages(
                query({
                    filters: {
                        metrics: {
                            id: 'metrics',
                            and: [
                                rule(
                                    'report_sessions',
                                    FilterOperator.GREATER_THAN,
                                    [10],
                                ),
                            ],
                        },
                    },
                }),
            ),
        ).toEqual([
            '"report_sessions" can\'t be filtered on Google Analytics.',
        ]);
    });

    test('refuses several values in one match, but not on the date range', () => {
        expect(
            declaredMessages(
                query({
                    filters: {
                        dimensions: {
                            id: 'dims',
                            and: [
                                rule('report_channel', FilterOperator.EQUALS, [
                                    'a',
                                    'b',
                                ]),
                                rule('report_date', FilterOperator.IN_BETWEEN, [
                                    '2026-01-01',
                                    '2026-01-31',
                                ]),
                            ],
                        },
                    },
                }),
            ),
        ).toEqual([
            'Google Analytics matches one value per filter; filter "report_channel" by one value at a time.',
        ]);
    });

    test.each(['project_timezone', 'user_timezone'])(
        'lets a saved chart keep its %s setting where the source reports in its own',
        (timezone) => {
            expect(
                getApiSourceQueryIssues(declared, query({ timezone })),
            ).toEqual([]);
        },
    );

    test('refuses a time zone override where the source reports in its own', () => {
        const issues = getApiSourceQueryIssues(
            declared,
            query({ timezone: 'America/New_York' }),
        );
        expect(issues.map(({ code }) => code)).toEqual([
            'live_source.refused.timezone',
        ]);
        expect(
            getApiSourceQueryIssues(
                {
                    ...declared,
                    capabilities: {
                        ...capabilities,
                        dates: {
                            ...capabilities.dates,
                            timezone: 'configurable',
                        },
                    },
                },
                query({ timezone: 'America/New_York' }),
            ),
        ).toEqual([]);
    });

    test('refuses sub-day units on every relative date operator', () => {
        const withDateRule = (operator: FilterOperator) =>
            query({
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            {
                                ...rule('report_date', operator, [1]),
                                settings: { unitOfTime: 'hours' },
                            },
                        ],
                    },
                },
            });
        const relaxed = {
            ...declared,
            fields: {
                ...declared.fields,
                report_date: {
                    apiName: 'date',
                    filterOperators: [
                        FilterOperator.IN_THE_PAST,
                        FilterOperator.NOT_IN_THE_PAST,
                        FilterOperator.IN_THE_CURRENT,
                    ],
                },
            },
        };
        [
            FilterOperator.IN_THE_PAST,
            FilterOperator.NOT_IN_THE_PAST,
            FilterOperator.IN_THE_CURRENT,
        ].forEach((operator) => {
            expect(
                getApiSourceQueryIssues(relaxed, withDateRule(operator)).map(
                    ({ code }) => code,
                ),
            ).toContain('live_source.refused.date_operator');
        });
    });

    test('reads explores cached before capabilities as refusing every feature', () => {
        expect(getApiSourceCapabilities(apiSource).pushdown).toEqual({
            tableCalculations: 'refused',
            customDimensions: 'refused',
            customMetrics: 'refused',
            pivots: 'refused',
            periodOverPeriod: 'refused',
            dateZoom: 'refused',
        });
        expect(getApiSourceCapabilities(declared)).toBe(capabilities);
    });
});

describe('isDateZoomRefusedOnExplore', () => {
    test('is false for a warehouse explore', () => {
        expect(isDateZoomRefusedOnExplore({})).toBe(false);
    });

    test('is true for a live source that refuses date zoom', () => {
        expect(isDateZoomRefusedOnExplore({ apiSource })).toBe(true);
    });

    test('is false for a live source that runs date zoom natively', () => {
        const capabilities = getApiSourceCapabilities(apiSource);
        expect(
            isDateZoomRefusedOnExplore({
                apiSource: {
                    ...apiSource,
                    capabilities: {
                        ...capabilities,
                        pushdown: {
                            ...capabilities.pushdown,
                            dateZoom: 'native',
                        },
                    },
                },
            }),
        ).toBe(false);
    });
});

describe("getApiSourceQueryIssues with the explore's fields", () => {
    const field = (
        name: string,
        label: string,
        fieldType: FieldType,
        type: DimensionType | MetricType,
    ) => ({
        name,
        label,
        fieldType,
        type,
        table: 'report',
        tableLabel: 'Report',
        sql: name,
        hidden: false,
    });
    const itemsMap = {
        report_date: field(
            'date',
            'Date',
            FieldType.DIMENSION,
            DimensionType.DATE,
        ),
        report_channel: field(
            'channel',
            'Channel',
            FieldType.DIMENSION,
            DimensionType.STRING,
        ),
        report_item_name: field(
            'item_name',
            'Item name',
            FieldType.DIMENSION,
            DimensionType.STRING,
        ),
        report_sessions: field(
            'sessions',
            'Sessions',
            FieldType.METRIC,
            MetricType.SUM,
        ),
    } as unknown as ItemsMap;
    const labelledMessages = (metricQuery: MetricQuery) =>
        getApiSourceQueryIssues(apiSource, metricQuery, { itemsMap }).map(
            ({ message }) => message,
        );

    test('names the field and operators as the UI does, with date wording for dates', () => {
        expect(
            labelledMessages(
                query({
                    filters: {
                        dimensions: {
                            id: 'root',
                            and: [
                                rule(
                                    'report_date',
                                    FilterOperator.GREATER_THAN,
                                    ['2026-01-01'],
                                ),
                            ],
                        },
                    },
                }),
            ),
        ).toEqual([
            'Date can\'t use "is after" on Google Analytics. Use one of: "is between", "in the last".',
        ]);
    });

    test("names both fields when they can't be combined", () => {
        expect(
            labelledMessages(query({ dimensions: ['report_item_name'] })),
        ).toEqual([
            "Item name can't be combined with Sessions: item-scoped dimensions only work with item-scoped metrics.",
        ]);
    });

    test('refuses a metric used as a dimension, naming it', () => {
        const issues = getApiSourceQueryIssues(
            apiSource,
            query({
                dimensions: ['report_sessions'],
                metrics: [],
                filters: {
                    dimensions: {
                        id: 'root',
                        and: [
                            rule('report_sessions', FilterOperator.EQUALS, [1]),
                        ],
                    },
                },
            }),
            { itemsMap },
        );
        expect(
            issues.filter(
                ({ code }) => code === 'live_source.refused.field_kind',
            ),
        ).toEqual([
            {
                code: 'live_source.refused.field_kind',
                fieldId: 'report_sessions',
                message:
                    'Sessions is a metric: select and filter it as a metric, not a dimension.',
            },
        ]);
    });

    test('refuses a dimension used as a metric', () => {
        expect(
            labelledMessages(
                query({ dimensions: [], metrics: ['report_channel'] }),
            ),
        ).toEqual([
            'Channel is a dimension: select and filter it as a dimension, not a metric.',
        ]);
    });

    test("refuses a sort on a field the query doesn't select", () => {
        expect(
            getApiSourceQueryIssues(
                apiSource,
                query({
                    sorts: [
                        { fieldId: 'report_active_users', descending: true },
                    ],
                }),
                { itemsMap },
            ),
        ).toEqual([
            {
                code: 'live_source.refused.sort',
                fieldId: 'report_active_users',
                message:
                    'The query sorts by "report_active_users" but doesn\'t select it. Select "report_active_users" or remove the sort.',
            },
        ]);
    });

    test('accepts sorts on selected fields and table calculations', () => {
        expect(
            labelledMessages(
                query({
                    sorts: [
                        { fieldId: 'report_sessions', descending: true },
                        { fieldId: 'report_channel', descending: false },
                    ],
                }),
            ),
        ).toEqual([]);
    });
});

describe('getApiSourceFilterOperators', () => {
    test('returns the operators the field declares', () => {
        expect(
            getApiSourceFilterOperators(apiSource, 'report_channel', false),
        ).toEqual([FilterOperator.EQUALS, FilterOperator.NOT_EQUALS]);
    });

    test('returns none for a field the source does not know', () => {
        expect(
            getApiSourceFilterOperators(apiSource, 'unknown', false),
        ).toEqual([]);
    });

    test('returns none for a metric where the source has no metric filters', () => {
        const declared: ApiSourceExplore = {
            ...apiSource,
            capabilities: {
                ...getApiSourceCapabilities(apiSource),
                metricFilters: false,
            },
        };
        expect(
            getApiSourceFilterOperators(declared, 'report_sessions', true),
        ).toEqual([]);
        expect(
            getApiSourceFilterOperators(apiSource, 'report_sessions', true),
        ).toEqual([FilterOperator.GREATER_THAN]);
    });
});

describe('mergeApiSourceDateRules', () => {
    const ranged: ApiSourceExplore = {
        ...apiSource,
        fields: {
            ...apiSource.fields,
            report_date: {
                apiName: 'date',
                filterOperators: [
                    FilterOperator.IN_BETWEEN,
                    FilterOperator.IN_THE_PAST,
                    FilterOperator.GREATER_THAN,
                    FilterOperator.GREATER_THAN_OR_EQUAL,
                    FilterOperator.LESS_THAN,
                    FilterOperator.LESS_THAN_OR_EQUAL,
                ],
            },
        },
    };
    const dateQuery = (...rules: ReturnType<typeof rule>[]) =>
        query({
            filters: {
                dimensions: {
                    id: 'root',
                    and: [
                        rule('report_channel', FilterOperator.EQUALS, ['a']),
                        ...rules,
                    ],
                },
            },
        });
    const mergedRules = (metricQuery: MetricQuery) =>
        (metricQuery.filters.dimensions as { and: unknown[] }).and;

    test('runs on or after plus on or before as one range', () => {
        const metricQuery = dateQuery(
            rule('report_date', FilterOperator.GREATER_THAN_OR_EQUAL, [
                '2026-11-01',
            ]),
            rule('report_date', FilterOperator.LESS_THAN_OR_EQUAL, [
                '2026-11-30',
            ]),
        );
        expect(
            mergedRules(mergeApiSourceDateRules(ranged, metricQuery)),
        ).toEqual([
            rule('report_channel', FilterOperator.EQUALS, ['a']),
            {
                id: 'report_date-greaterThanOrEqual',
                target: { fieldId: 'report_date' },
                operator: FilterOperator.IN_BETWEEN,
                values: ['2026-11-01', '2026-11-30'],
            },
        ]);
        expect(getApiSourceQueryIssues(ranged, metricQuery)).toEqual([]);
        // An explore whose date takes only "between" runs it too
        expect(getApiSourceQueryIssues(apiSource, metricQuery)).toEqual([]);
    });

    test('intersects exclusive bounds and ranges by day', () => {
        const metricQuery = dateQuery(
            rule('report_date', FilterOperator.GREATER_THAN, [
                new Date('2026-11-01T00:00:00Z'),
            ]),
            rule('report_date', FilterOperator.IN_BETWEEN, [
                '2026-10-15',
                '2026-11-20',
            ]),
            rule('report_date', FilterOperator.LESS_THAN, [
                '2026-11-15T00:00:00Z',
            ]),
        );
        expect(
            mergedRules(mergeApiSourceDateRules(ranged, metricQuery))[1],
        ).toEqual(
            expect.objectContaining({
                operator: FilterOperator.IN_BETWEEN,
                values: ['2026-11-02', '2026-11-14'],
            }),
        );
    });

    test('keeps one open end open', () => {
        const metricQuery = dateQuery(
            rule('report_date', FilterOperator.GREATER_THAN_OR_EQUAL, [
                '2026-11-01',
            ]),
            rule('report_date', FilterOperator.GREATER_THAN, ['2026-11-10']),
        );
        expect(
            mergedRules(mergeApiSourceDateRules(ranged, metricQuery))[1],
        ).toEqual(
            expect.objectContaining({
                operator: FilterOperator.GREATER_THAN_OR_EQUAL,
                values: ['2026-11-11'],
            }),
        );
    });

    test("refuses ranges that don't intersect", () => {
        const metricQuery = dateQuery(
            rule('report_date', FilterOperator.GREATER_THAN_OR_EQUAL, [
                '2026-11-30',
            ]),
            rule('report_date', FilterOperator.LESS_THAN_OR_EQUAL, [
                '2026-11-01',
            ]),
        );
        expect(mergeApiSourceDateRules(ranged, metricQuery)).toBe(metricQuery);
        expect(getApiSourceQueryIssues(ranged, metricQuery)).toEqual([
            {
                code: 'live_source.refused.date_range',
                fieldId: 'report_date',
                message:
                    "The date filters don't overlap: combine them into one range that does.",
            },
        ]);
    });

    test('leaves relative dates and a single rule as they are', () => {
        const relative = dateQuery(
            rule('report_date', FilterOperator.IN_THE_PAST, [7]),
            rule('report_date', FilterOperator.LESS_THAN_OR_EQUAL, [
                '2026-11-01',
            ]),
        );
        const single = dateQuery(
            rule('report_date', FilterOperator.LESS_THAN_OR_EQUAL, [
                '2026-11-01',
            ]),
        );
        expect(mergeApiSourceDateRules(ranged, relative)).toBe(relative);
        expect(mergeApiSourceDateRules(ranged, single)).toBe(single);
        expect(getApiSourceQueryIssues(ranged, relative)).toEqual([
            expect.objectContaining({
                code: 'live_source.refused.date_range',
                message:
                    'Filter the date once: combine the date filters into one range.',
            }),
        ]);
    });
});
