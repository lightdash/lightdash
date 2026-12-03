import {
    CustomDimensionType,
    DimensionType,
    FieldType,
    FilterOperator,
    QueryHistoryStatus,
    type AndFilterGroup,
    type FilterableItem,
    WarehouseQueryError,
} from '@lightdash/common';
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedLightdashApi } from '../api';
import useEmbed from '../ee/providers/Embed/useEmbed';
import { mockedLightdashApi } from '../testing/mockedLightdashApi';
import { renderHookWithProviders } from '../testing/testUtils';
import {
    getFieldValuesAsync,
    MAX_POLL_ATTEMPTS,
    pollForFieldValueResults,
    useFieldValues,
} from './useFieldValues';

vi.mock('../api');

vi.mock('../ee/providers/Embed/useEmbed', () => ({
    default: vi.fn(() => ({ embedToken: undefined })),
}));

vi.mock('./useSessionTimezone', () => ({
    useSessionTimezone: vi.fn(() => null),
}));

describe('pollForFieldValueResults', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('returns results immediately when status is READY', async () => {
        const readyResult = {
            status: QueryHistoryStatus.READY,
            queryUuid: 'test-uuid',
            rows: [],
            columns: {},
            metadata: { performance: {} },
            pivotDetails: null,
        };

        mockedLightdashApi.mockResolvedValueOnce(readyResult as never);

        const result = await pollForFieldValueResults(
            sharedLightdashApi,
            'project-uuid',
            'query-uuid',
        );

        expect(result).toEqual(readyResult);
        expect(sharedLightdashApi).toHaveBeenCalledTimes(1);
    });

    it('returns error results without retrying', async () => {
        const errorResult = {
            status: QueryHistoryStatus.ERROR,
            queryUuid: 'test-uuid',
            error: 'Something went wrong',
        };

        mockedLightdashApi.mockResolvedValueOnce(errorResult as never);

        const result = await pollForFieldValueResults(
            sharedLightdashApi,
            'project-uuid',
            'query-uuid',
        );

        expect(result).toEqual(errorResult);
        expect(sharedLightdashApi).toHaveBeenCalledTimes(1);
    });

    it('polls until READY with backoff', async () => {
        const pendingResult = {
            status: QueryHistoryStatus.PENDING,
            queryUuid: 'test-uuid',
        };
        const readyResult = {
            status: QueryHistoryStatus.READY,
            queryUuid: 'test-uuid',
            rows: [
                {
                    orders_status: {
                        value: { raw: 'completed', formatted: 'completed' },
                    },
                },
            ],
            columns: {},
            metadata: { performance: {} },
            pivotDetails: null,
        };

        mockedLightdashApi
            .mockResolvedValueOnce(pendingResult as never)
            .mockResolvedValueOnce(pendingResult as never)
            .mockResolvedValueOnce(readyResult as never);

        const pollPromise = pollForFieldValueResults(
            sharedLightdashApi,
            'project-uuid',
            'query-uuid',
        );

        // Advance through the two backoff delays (250ms, 500ms)
        await vi.advanceTimersByTimeAsync(250);
        await vi.advanceTimersByTimeAsync(500);

        const result = await pollPromise;

        expect(result).toEqual(readyResult);
        expect(sharedLightdashApi).toHaveBeenCalledTimes(3);
    });

    it('throws after MAX_POLL_ATTEMPTS', async () => {
        const pendingResult = {
            status: QueryHistoryStatus.PENDING,
            queryUuid: 'test-uuid',
        };

        mockedLightdashApi.mockResolvedValue(pendingResult as never);

        // Catch the rejection early to prevent unhandled rejection noise
        const pollPromise = pollForFieldValueResults(
            sharedLightdashApi,
            'project-uuid',
            'query-uuid',
        ).catch((e) => e);

        // Advance timers enough for all attempts (backoff caps at 2s)
        for (let i = 0; i < MAX_POLL_ATTEMPTS + 5; i++) {
            await vi.advanceTimersByTimeAsync(2000);
        }

        const error = await pollPromise;
        expect(error).toBeInstanceOf(WarehouseQueryError);
        expect((error as Error).message).toBe('Field value search timed out.');

        expect(sharedLightdashApi).toHaveBeenCalledTimes(MAX_POLL_ATTEMPTS);
    });
});

describe('getFieldValuesAsync', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const executeResult = {
        queryUuid: 'query-uuid',
        cacheMetadata: { cacheHit: false },
    };

    it('maps rows using the results column key when the backend rewrites the fieldId', async () => {
        // Aliased joins resolve to the original explore's field, so rows come
        // back keyed by the rewritten id (e.g. generated_b_region instead of
        // the requested join_1_region)
        const readyResult = {
            status: QueryHistoryStatus.READY,
            queryUuid: 'query-uuid',
            rows: [
                {
                    generated_b_region: {
                        value: { raw: 'Agder', formatted: 'Agder' },
                    },
                },
                {
                    generated_b_region: {
                        value: { raw: 'Alsace', formatted: 'Alsace' },
                    },
                },
            ],
            columns: {
                generated_b_region: {
                    type: 'string',
                    reference: 'generated_b_region',
                },
            },
            metadata: { performance: {} },
            pivotDetails: null,
        };

        mockedLightdashApi
            .mockResolvedValueOnce(executeResult as never)
            .mockResolvedValueOnce(readyResult as never);

        const result = await getFieldValuesAsync(
            sharedLightdashApi,
            'project-uuid',
            'join_1',
            'join_1_region',
            '',
            false,
            undefined,
        );

        expect(result.results).toEqual(['Agder', 'Alsace']);
    });

    it('falls back to the requested fieldId when columns are missing', async () => {
        const readyResult = {
            status: QueryHistoryStatus.READY,
            queryUuid: 'query-uuid',
            rows: [
                {
                    orders_status: {
                        value: { raw: 'completed', formatted: 'completed' },
                    },
                },
            ],
            columns: {},
            metadata: { performance: {} },
            pivotDetails: null,
        };

        mockedLightdashApi
            .mockResolvedValueOnce(executeResult as never)
            .mockResolvedValueOnce(readyResult as never);

        const result = await getFieldValuesAsync(
            sharedLightdashApi,
            'project-uuid',
            'orders',
            'orders_status',
            '',
            false,
            undefined,
        );

        expect(result.results).toEqual(['completed']);
    });

    it('builds resultsWithLabels from the value and label columns and dedups by value', async () => {
        const executeResultWithLabel = {
            queryUuid: 'query-uuid',
            cacheMetadata: { cacheHit: false },
            valueFieldId: 'users_user_id',
            labelFieldId: 'users_user_name',
        };
        const readyResult = {
            status: QueryHistoryStatus.READY,
            queryUuid: 'query-uuid',
            rows: [
                {
                    users_user_id: { value: { raw: 'u1', formatted: 'u1' } },
                    users_user_name: {
                        value: { raw: 'Alice', formatted: 'Alice' },
                    },
                },
                {
                    users_user_id: { value: { raw: 'u1', formatted: 'u1' } },
                    users_user_name: {
                        value: { raw: 'Alice dup', formatted: 'Alice dup' },
                    },
                },
                {
                    users_user_id: { value: { raw: 'u2', formatted: 'u2' } },
                    users_user_name: { value: { raw: null, formatted: '' } },
                },
            ],
            columns: {},
            metadata: { performance: {} },
            pivotDetails: null,
        };

        mockedLightdashApi
            .mockResolvedValueOnce(executeResultWithLabel as never)
            .mockResolvedValueOnce(readyResult as never);

        const result = await getFieldValuesAsync(
            sharedLightdashApi,
            'project-uuid',
            'users',
            'users_user_id',
            '',
            false,
            undefined,
        );

        expect(result.results).toEqual(['u1', 'u2']);
        expect(result.resultsWithLabels).toEqual([
            { value: 'u1', label: 'Alice' },
            { value: 'u2', label: 'u2' },
        ]);
    });
});

const mockFieldValueSearch = (values: string[], cacheHit: boolean = false) => {
    mockedLightdashApi
        .mockResolvedValueOnce({
            queryUuid: 'query-uuid',
            cacheMetadata: { cacheHit },
            valueFieldId: 'orders_status',
            labelFieldId: null,
        } as never)
        .mockResolvedValueOnce({
            status: QueryHistoryStatus.READY,
            rows: values.map((value) => ({
                orders_status: { value: { raw: value, formatted: value } },
            })),
            columns: {
                orders_status: {
                    reference: 'orders_status',
                    type: DimensionType.STRING,
                },
            },
        } as never);
};

describe('useFieldValues', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockedLightdashApi.mockReset();
    });

    const fieldWithStaticAutocomplete: FilterableItem = {
        name: 'status',
        type: DimensionType.STRING,
        table: 'orders',
        tableLabel: 'Orders',
        label: 'Status',
        fieldType: FieldType.DIMENSION,
        sql: '${TABLE}.status',
        hidden: false,
        filterAutocomplete: {
            values: [
                { value: 'active', label: 'Active customer' },
                { value: 'trial', label: 'Trial account' },
            ],
            fetchFromWarehouse: false,
        },
    };

    const fieldWithWarehouseAutocomplete: FilterableItem = {
        ...fieldWithStaticAutocomplete,
        filterAutocomplete: {
            values: [
                { value: 'active', label: 'Active customer' },
                { value: 'trial', label: 'Trial account' },
            ],
            fetchFromWarehouse: true,
        },
    };

    const warehouseField: FilterableItem = {
        ...fieldWithStaticAutocomplete,
        filterAutocomplete: { fetchFromWarehouse: true },
    };

    const filtersForCountry = (country: string): AndFilterGroup => ({
        id: 'active-filters',
        and: [
            {
                id: 'country-filter',
                target: { fieldId: 'orders_country' },
                operator: FilterOperator.EQUALS,
                values: [country],
            },
        ],
    });

    it.each([filtersForCountry('France'), undefined])(
        'clears retained suggestions immediately when active filters change to %j',
        async (nextFilters) => {
            mockFieldValueSearch(['London']);
            mockedLightdashApi.mockRejectedValueOnce(
                new Error('Search failed'),
            );

            const { result, rerender } = renderHookWithProviders(
                (filters: AndFilterGroup | undefined) =>
                    useFieldValues(
                        '',
                        [],
                        'project-uuid',
                        warehouseField,
                        undefined,
                        filters,
                        false,
                        false,
                        { retry: false },
                    ),
                undefined,
                { initialProps: filtersForCountry('UK') },
            );

            await waitFor(() => {
                expect(result.current.results).toEqual([{ value: 'London' }]);
            });

            rerender(nextFilters);

            expect(result.current.results).toEqual([]);
            await waitFor(() => {
                expect(result.current.isError).toBe(true);
            });
            expect(result.current.results).toEqual([]);
        },
    );

    it.each([true, false])(
        'reports cached results when the search was a cache hit: %s',
        async (cacheHit) => {
            mockFieldValueSearch(['London'], cacheHit);

            const { result } = renderHookWithProviders(() =>
                useFieldValues(
                    '',
                    [],
                    'project-uuid',
                    warehouseField,
                    undefined,
                    undefined,
                    false,
                ),
            );

            await waitFor(() => {
                expect(result.current.results).toEqual([{ value: 'London' }]);
            });
            expect(result.current.hasCachedResults).toBe(cacheHit);
        },
    );

    it('preserves suggestions when only the filter group wrapper changes', async () => {
        mockFieldValueSearch(['London']);
        const { result, rerender } = renderHookWithProviders(
            (filters: AndFilterGroup) =>
                useFieldValues(
                    '',
                    [],
                    'project-uuid',
                    warehouseField,
                    undefined,
                    filters,
                    false,
                ),
            undefined,
            { initialProps: filtersForCountry('UK') },
        );
        await waitFor(() => {
            expect(result.current.results).toEqual([{ value: 'London' }]);
        });

        rerender({ ...filtersForCountry('UK'), id: 'new-wrapper-id' });

        expect(result.current.results).toEqual([{ value: 'London' }]);
        // One execute and one poll
        expect(sharedLightdashApi).toHaveBeenCalledTimes(2);
    });

    it('keeps autocomplete results independent for distinct active filters', async () => {
        mockedLightdashApi.mockImplementation((async ({
            url,
            body,
        }: {
            url: string;
            body?: string;
        }) => {
            if (url.endsWith('/query/field-values')) {
                const country = body?.includes('France') ? 'France' : 'UK';
                return {
                    queryUuid: country,
                    cacheMetadata: { cacheHit: false },
                    valueFieldId: 'orders_status',
                    labelFieldId: null,
                };
            }
            const value = url.endsWith('/France') ? 'Paris' : 'London';
            return {
                status: QueryHistoryStatus.READY,
                rows: [
                    {
                        orders_status: {
                            value: { raw: value, formatted: value },
                        },
                    },
                ],
                columns: {
                    orders_status: {
                        reference: 'orders_status',
                        type: DimensionType.STRING,
                    },
                },
            };
        }) as never);

        const { result } = renderHookWithProviders(() => ({
            uk: useFieldValues(
                '',
                [],
                'project-uuid',
                warehouseField,
                undefined,
                filtersForCountry('UK'),
                false,
            ),
            france: useFieldValues(
                '',
                [],
                'project-uuid',
                warehouseField,
                undefined,
                filtersForCountry('France'),
                false,
            ),
        }));

        await waitFor(() => {
            expect(result.current.uk.results).toEqual([{ value: 'London' }]);
            expect(result.current.france.results).toEqual([{ value: 'Paris' }]);
        });
    });

    it('avoids requesting field values when there is nothing to autocomplete', () => {
        const fieldWithoutAutocompleteSource: FilterableItem = {
            ...fieldWithStaticAutocomplete,
            filterAutocomplete: {
                fetchFromWarehouse: false,
            },
        };

        const { result } = renderHookWithProviders(() =>
            useFieldValues(
                'act',
                [],
                'project-uuid',
                fieldWithoutAutocompleteSource,
                undefined,
                undefined,
            ),
        );

        expect(sharedLightdashApi).not.toHaveBeenCalled();
        expect(result.current.results).toEqual([]);
    });

    it('uses local filter autocomplete values and avoids requesting field values', () => {
        const { result } = renderHookWithProviders(() =>
            useFieldValues(
                'customer',
                [],
                'project-uuid',
                fieldWithStaticAutocomplete,
                undefined,
                undefined,
            ),
        );

        expect(sharedLightdashApi).not.toHaveBeenCalled();
        expect(result.current.results).toEqual([
            { value: 'active', label: 'Active customer' },
        ]);
    });

    it('keeps YAML labels when suggestions or fetched results include the same raw value', async () => {
        const staticResult = renderHookWithProviders(() =>
            useFieldValues(
                '',
                ['active', 'prospect'],
                'project-uuid',
                fieldWithStaticAutocomplete,
                undefined,
                undefined,
            ),
        ).result;

        expect(sharedLightdashApi).not.toHaveBeenCalled();
        expect(staticResult.current.results).toEqual([
            { value: 'active', label: 'Active customer' },
            { value: 'prospect' },
            { value: 'trial', label: 'Trial account' },
        ]);

        mockFieldValueSearch(['active', 'prospect']);

        const fetchedResult = renderHookWithProviders(() =>
            useFieldValues(
                'act',
                [],
                'project-uuid',
                fieldWithWarehouseAutocomplete,
                undefined,
                undefined,
            ),
        ).result;

        await waitFor(() => {
            expect(fetchedResult.current.results).toEqual([
                { value: 'active', label: 'Active customer' },
                { value: 'prospect' },
                { value: 'trial', label: 'Trial account' },
            ]);
        });
    });

    it('forwards parameter values to embedded filter autocomplete', async () => {
        vi.mocked(useEmbed).mockReturnValue({
            embedToken: 'embed-token',
        } as ReturnType<typeof useEmbed>);
        mockedLightdashApi.mockResolvedValueOnce({
            search: '',
            results: [],
            cached: false,
            refreshedAt: new Date('2026-08-13T09:00:00.000Z'),
        } as never);

        renderHookWithProviders(() =>
            useFieldValues(
                '',
                [],
                'project-uuid',
                {
                    ...fieldWithWarehouseAutocomplete,
                    filterAutocomplete: {
                        values: [],
                        fetchFromWarehouse: true,
                    },
                },
                'filter-uuid',
                undefined,
                false,
                false,
                undefined,
                { date_granularity: 'Month' },
            ),
        );

        await waitFor(() => {
            expect(sharedLightdashApi).toHaveBeenCalledWith(
                expect.objectContaining({
                    body: expect.stringContaining(
                        '"parameters":{"date_granularity":"Month"}',
                    ),
                }),
            );
        });
    });

    it('uses the async field-values search for embedded dashboards', async () => {
        vi.mocked(useEmbed).mockReturnValue({
            embedToken: 'embed-token',
            content: { type: 'dashboard', dashboardUuid: 'dashboard-uuid' },
        } as unknown as ReturnType<typeof useEmbed>);
        mockedLightdashApi
            .mockResolvedValueOnce({
                queryUuid: 'query-uuid',
                cacheMetadata: { cacheHit: false },
                valueFieldId: 'orders_status',
                labelFieldId: null,
            } as never)
            .mockResolvedValueOnce({
                status: QueryHistoryStatus.READY,
                rows: [
                    {
                        orders_status: {
                            value: { raw: 'active', formatted: 'active' },
                        },
                    },
                ],
                columns: {
                    orders_status: {
                        reference: 'orders_status',
                        type: DimensionType.STRING,
                    },
                },
            } as never);

        const { result } = renderHookWithProviders(() =>
            useFieldValues(
                '',
                [],
                'project-uuid',
                warehouseField,
                'filter-uuid',
                undefined,
                false,
            ),
        );

        await waitFor(() => {
            expect(sharedLightdashApi).toHaveBeenCalledWith(
                expect.objectContaining({
                    url: '/projects/project-uuid/query/field-values',
                    version: 'v2',
                }),
            );
        });
        await waitFor(() => {
            expect(result.current.results).toEqual([{ value: 'active' }]);
        });
    });

    describe('a chart custom SQL dimension', () => {
        const tier: FilterableItem = {
            id: 'orders_tier',
            name: 'tier',
            table: 'orders',
            type: CustomDimensionType.SQL,
            sql: '${orders.amount}',
            dimensionType: DimensionType.STRING,
        };

        it('searches its values on the saved chart', async () => {
            mockFieldValueSearch(['high']);
            renderHookWithProviders(() =>
                useFieldValues(
                    '',
                    [],
                    'project-uuid',
                    tier,
                    undefined,
                    undefined,
                    false,
                    false,
                    undefined,
                    undefined,
                    'chart-uuid',
                ),
            );
            await waitFor(() => {
                expect(mockedLightdashApi).toHaveBeenCalled();
            });
            expect(
                JSON.parse(mockedLightdashApi.mock.calls[0][0].body as string),
            ).toMatchObject({
                table: 'orders',
                fieldId: 'orders_tier',
                savedChartUuid: 'chart-uuid',
            });
        });

        it('does not search without a saved chart', () => {
            renderHookWithProviders(() =>
                useFieldValues(
                    '',
                    [],
                    'project-uuid',
                    tier,
                    undefined,
                    undefined,
                    false,
                ),
            );
            expect(mockedLightdashApi).not.toHaveBeenCalled();
        });
    });
});
