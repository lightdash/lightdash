import {
    DashboardControlRefKind,
    DashboardTileTypes,
    FilterOperator,
    type DashboardFilterRule,
    type DashboardTile,
    type DashboardFilters,
    type DashboardParameterControl,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { selectParameterControlInputs, type DashboardStoreState } from '.';
import {
    isDataDefaultUnavailable,
    withExecutedDataDefaults,
} from '../../parameters/utils/executedDataDefaults';
import { buildInitialDashboardState } from './buildInitialState';
import { initialDashboardChartSortState } from './dashboardChartSortReducer';
import { initialDashboardDateZoomState } from './dashboardDateZoomReducer';
import { initialDashboardEditState } from './dashboardEditReducer';
import { initialDashboardFiltersState } from './dashboardFiltersReducer';
import {
    initialDashboardParametersState,
    type DashboardParametersState,
} from './dashboardParametersReducer';
import { initialDashboardSourceState } from './dashboardSourceReducer';
import { initialDashboardTileStatusState } from './dashboardTileStatusReducer';
import { getTileDashboardParameterInputs } from './parameterControls';
import {
    combineDashboardFilters,
    getSafeTemporaryFilters,
    selectAppliedParameterValues,
    selectDashboardParameterDefinitions,
    selectDashboardParameterReferences,
    selectDashboardWideParameterValues,
    selectIsDateZoomRefusedOnAllChartTiles,
    selectMissingParametersByTile,
    selectOrderedControls,
    selectParameterControlPicks,
    selectParameterValues,
    getTileParameterRuns,
} from './selectors';

const valueType = { type: 'string', multiple: false } as const;

const stateWith = (
    parameters: Partial<DashboardParametersState>,
): DashboardStoreState => ({
    source: initialDashboardSourceState,
    filters: initialDashboardFiltersState,
    parameters: { ...initialDashboardParametersState, ...parameters },
    dateZoom: initialDashboardDateZoomState,
    tileStatus: initialDashboardTileStatusState,
    edit: initialDashboardEditState,
    chartSort: initialDashboardChartSortState,
});

const rule = (
    id: string,
    fieldId: string,
    extra: Partial<DashboardFilterRule> = {},
): DashboardFilterRule => ({
    id,
    label: undefined,
    target: { fieldId, tableName: 'orders' },
    operator: FilterOperator.EQUALS,
    values: ['x'],
    ...extra,
});

describe('parameter selectors', () => {
    it('selectParameterValues drops null, undefined and empty strings but keeps empty arrays', () => {
        const state = stateWith({
            parameters: {
                a: { parameterName: 'a', value: 'A' },
                b: { parameterName: 'b', value: '' },
                c: { parameterName: 'c', value: [] },
                d: { parameterName: 'd', value: 1 },
            },
        });
        expect(selectParameterValues(state)).toEqual({ a: 'A', c: [], d: 1 });
        expect(selectParameterValues(state)).toBe(selectParameterValues(state));
    });

    it('selectAppliedParameterValues layers current values over saved ones', () => {
        const state = stateWith({
            savedParameters: {
                a: { parameterName: 'a', value: 'saved-a' },
                b: { parameterName: 'b', value: 'saved-b' },
            },
            parameters: {
                a: { parameterName: 'a', value: 'current-a' },
                b: { parameterName: 'b', value: '' },
            },
        });
        expect(selectAppliedParameterValues(state)).toEqual({
            a: 'current-a',
            b: 'saved-b',
        });
        expect(selectAppliedParameterValues(state)).toBe(
            selectAppliedParameterValues(state),
        );
    });

    it('selectDashboardParameterDefinitions applies label overrides', () => {
        const parameterDefinitions = { status: { label: 'Status' } };
        expect(
            selectDashboardParameterDefinitions(
                stateWith({
                    parameterDefinitions,
                    parameterLabelOverrides: { status: { label: 'Estado' } },
                }),
            ),
        ).toEqual({ status: { label: 'Estado' } });
    });

    it('selectDashboardParameterDefinitions keeps identity without overrides', () => {
        const parameterDefinitions = { status: { label: 'Status' } };
        expect(
            selectDashboardParameterDefinitions(
                stateWith({ parameterDefinitions }),
            ),
        ).toBe(parameterDefinitions);
    });

    it('selectDashboardParameterReferences collects references from all tiles', () => {
        const state = stateWith({
            tileParameterReferences: {
                'tile-1': ['status', 'region'],
                'tile-2': ['status'],
            },
        });
        expect(selectDashboardParameterReferences(state)).toEqual(
            new Set(['status', 'region']),
        );
        expect(selectDashboardParameterReferences(state)).toBe(
            selectDashboardParameterReferences(state),
        );
    });

    describe('selectMissingParametersByTile', () => {
        const base = {
            parameterDefinitions: { status: { label: 'Status' } },
            tileParameterReferences: { 'tile-1': ['status'] },
            tileQueryParameterReferences: { 'tile-1': ['status'] },
        };

        it('reports a referenced parameter without any value', () => {
            const state = stateWith(base);
            expect(selectMissingParametersByTile(state)).toEqual({
                'tile-1': ['status'],
            });
            expect(selectMissingParametersByTile(state)).toBe(
                selectMissingParametersByTile(state),
            );
        });

        it("is satisfied by the tile's virtual-view saved value", () => {
            expect(
                selectMissingParametersByTile(
                    stateWith({
                        ...base,
                        tileVirtualViewSavedParameters: {
                            'tile-1': { status: 'Shipped' },
                        },
                    }),
                ),
            ).toEqual({ 'tile-1': [] });
        });

        it('skips a tile whose saved values are not known until it runs', () => {
            expect(
                selectMissingParametersByTile(
                    stateWith({
                        ...base,
                        tileQueryParameterReferences: {},
                        tileListedParameterReferences: {
                            'tile-1': ['status'],
                        },
                    }),
                ),
            ).toEqual({});
        });

        describe('a tile listed but not run', () => {
            const listed = {
                ...base,
                tileQueryParameterReferences: {},
                tileListedParameterReferences: { 'tile-1': ['status'] },
                tileVirtualViewSavedParameters: { 'tile-1': {} },
            };

            it('counts as missing without a value', () => {
                const state = stateWith({
                    ...listed,
                    tileChartSavedParameters: { 'tile-1': {} },
                });
                expect(selectMissingParametersByTile(state)).toEqual({
                    'tile-1': ['status'],
                });
            });

            it('is not known while its latest listing failed, until it runs', () => {
                const failed = stateWith({
                    ...listed,
                    tileChartSavedParameters: { 'tile-1': {} },
                    tileFailedParameterSources: { 'tile-1': 'chart-2' },
                });
                expect(selectMissingParametersByTile(failed)).toEqual({});
                const ran = stateWith({
                    ...failed.parameters,
                    tileQueryParameterReferences: { 'tile-1': ['status'] },
                });
                expect(selectMissingParametersByTile(ran)).toEqual({
                    'tile-1': ['status'],
                });
            });

            it('is satisfied by its listed chart value', () => {
                const state = stateWith({
                    ...listed,
                    tileChartSavedParameters: {
                        'tile-1': { status: 'Shipped' },
                    },
                });
                expect(selectMissingParametersByTile(state)).toEqual({
                    'tile-1': [],
                });
            });
        });

        it('is satisfied by a chart-saved value', () => {
            expect(
                selectMissingParametersByTile(
                    stateWith({
                        ...base,
                        tileChartSavedParameters: {
                            'tile-1': { status: 'Shipped' },
                        },
                    }),
                ),
            ).toEqual({ 'tile-1': [] });
        });

        it('is satisfied by a dashboard value', () => {
            expect(
                selectMissingParametersByTile(
                    stateWith({
                        ...base,
                        parameters: {
                            status: { parameterName: 'status', value: 'x' },
                        },
                    }),
                ),
            ).toEqual({ 'tile-1': [] });
        });

        it('checks each tile against the control that sets it', () => {
            const state = stateWith({
                ...base,
                tileParameterReferences: {
                    'tile-1': ['status'],
                    'tile-2': ['status'],
                },
                tileQueryParameterReferences: {
                    'tile-1': ['status'],
                    'tile-2': ['status'],
                },
                tileChartSavedParameters: { 'tile-2': { status: 'Shipped' } },
                parameters: {
                    status: { parameterName: 'status', value: 'x' },
                },
                // The dashboard value applies only to tile-1; tile-2 keeps its chart value
                areParameterControlsSaved: true,
                parameterControls: [
                    {
                        id: 'a',
                        label: 'A',
                        value: 'x',
                        valueType,
                        parameters: { status: { only: ['tile-1'] } },
                    },
                    {
                        id: 'b',
                        label: 'B',
                        value: null,
                        valueType,
                        parameters: { status: { only: [] } },
                    },
                ],
            });
            expect(selectMissingParametersByTile(state)).toEqual({
                'tile-1': [],
                'tile-2': [],
            });
            expect(
                selectMissingParametersByTile(
                    stateWith({
                        ...state.parameters,
                        tileChartSavedParameters: {},
                    }),
                ),
            ).toEqual({ 'tile-1': [], 'tile-2': ['status'] });
        });
    });

    describe('selectParameterControlInputs', () => {
        it('is null before the controls are seeded', () => {
            expect(selectParameterControlInputs(stateWith({}))).toBeNull();
        });

        it('is null while the list is only filled from the tiles', () => {
            const filled = stateWith({
                parameterControls: [
                    {
                        id: 'a',
                        label: 'A',
                        value: 'x',
                        valueType,
                        parameters: { status: 'all' },
                    },
                ],
            });
            expect(selectParameterControlInputs(filled)).toBeNull();
            expect(
                selectParameterControlInputs(
                    stateWith({
                        ...filled.parameters,
                        haveParameterControlsChanged: true,
                    }),
                ),
            ).not.toBeNull();
        });

        it('passes the picks as overrides, leaving the controls as saved', () => {
            const savedList: DashboardParameterControl[] = [
                {
                    id: 'a',
                    label: 'A',
                    value: 'Saved',
                    valueType,
                    parameters: { status: 'all' },
                },
            ];
            const state = stateWith({
                parameters: {
                    status: { parameterName: 'status', value: 'Picked' },
                },
                parameterPicks: { status: 'Picked', region: null },
                areParameterControlsSaved: true,
                parameterControls: savedList,
            });
            expect(selectParameterControlInputs(state)).toEqual({
                controls: savedList,
                overrides: { status: 'Picked' },
                pickedControlIds: [],
                tilePicks: {},
                userParameterNames: [],
            });
            expect(selectParameterControlInputs(state)).toBe(
                selectParameterControlInputs(state),
            );
        });
    });

    describe("an embed's control picks", () => {
        const regionControl: DashboardParameterControl = {
            id: 'a',
            label: 'A',
            value: 'EU',
            valueType,
            parameters: { region: 'all' },
        };
        const statusControl: DashboardParameterControl = {
            ...regionControl,
            id: 'b',
            parameters: { status: 'all' },
        };
        const inEmbed = (
            parameterInteractivity: Record<string, unknown> | undefined,
            parameterControlPicks: Record<string, string | null>,
        ): DashboardStoreState => ({
            ...stateWith({
                parameterControls: [regionControl, statusControl],
                areParameterControlsSaved: true,
                parameterControlPicks,
            }),
            source: {
                ...initialDashboardSourceState,
                embedDashboard: {
                    parameterInteractivity,
                } as unknown as DashboardStoreState['source']['embedDashboard'],
            },
        });

        it.each([
            ['no parameter interactivity', undefined],
            ['parameter interactivity off', { enabled: false }],
        ])('ignores every pick with %s', (_, interactivity) => {
            expect(
                selectParameterControlPicks(
                    inEmbed(interactivity, { a: 'US', b: 'shipped' }),
                ),
            ).toEqual({});
        });

        it('keeps the picks outside an embed', () => {
            const picks = { a: 'US', b: null };
            expect(
                selectParameterControlPicks(
                    stateWith({
                        parameterControls: [regionControl, statusControl],
                        parameterControlPicks: picks,
                    }),
                ),
            ).toBe(picks);
        });

        const tileValues = (state: DashboardStoreState, references: string[]) =>
            getTileDashboardParameterInputs({
                controlInputs: selectParameterControlInputs(state),
                tileUuid: 'tile-1',
                tileParameterReferences: { 'tile-1': references },
                dashboardValues: {},
            }).dashboardValues;

        it("falls back to the token's value when the viewer clears its control", () => {
            const state = inEmbed(
                { enabled: true, values: { region: 'US' } },
                { a: null, b: null },
            );
            state.parameters.parameterPicks = { region: 'US' };
            expect(selectParameterControlPicks(state)).toEqual({ b: null });
            expect(tileValues(state, ['region'])).toEqual({ region: 'US' });
        });

        it("falls back to each parameter's token value when the viewer clears a control of several", () => {
            const state = inEmbed(
                { enabled: true, values: { billing: 'US', shipping: 'CA' } },
                { c: null },
            );
            state.parameters.parameterControls = [
                {
                    ...regionControl,
                    id: 'c',
                    parameters: { billing: 'all', shipping: 'all' },
                },
            ];
            state.parameters.parameterPicks = { billing: 'US', shipping: 'CA' };
            expect(selectParameterControlPicks(state)).toEqual({});
            expect(tileValues(state, ['billing', 'shipping'])).toEqual({
                billing: 'US',
                shipping: 'CA',
            });
        });

        it('ignores a pick on a control that is not on the dashboard', () => {
            const state = stateWith({
                parameterControls: [regionControl],
                parameterControlPicks: { retired: 'old' },
                parameterPicks: { region: 'US' },
            });
            expect(selectParameterControlPicks(state)).toEqual({});
            expect(selectParameterControlInputs(state)).toBeNull();
        });
    });

    describe('selectDashboardWideParameterValues', () => {
        const list: DashboardParameterControl[] = [
            {
                id: 'a',
                label: 'A',
                value: 'Saved',
                valueType,
                parameters: { status: 'all' },
            },
        ];
        const parameters = {
            status: { parameterName: 'status', value: 'Saved' },
            region: { parameterName: 'region', value: 'US' },
        };

        it('sends the full map without controls', () => {
            expect(
                selectDashboardWideParameterValues(stateWith({ parameters })),
            ).toEqual({ status: 'Saved', region: 'US' });
        });

        it('sends the full map when the controls are not saved', () => {
            expect(
                selectDashboardWideParameterValues(
                    stateWith({
                        parameters,
                        parameterControls: list,
                        areParameterControlsSaved: false,
                    }),
                ),
            ).toEqual({ status: 'Saved', region: 'US' });
        });

        it('sends only the picks when the controls are saved', () => {
            expect(
                selectDashboardWideParameterValues(
                    stateWith({
                        parameters,
                        parameterControls: list,
                        areParameterControlsSaved: true,
                        parameterPicks: { region: 'EU', status: null },
                    }),
                ),
            ).toEqual({ region: 'EU' });
        });
    });
});

describe('data defaults shown from tile runs', () => {
    const asOf = {
        label: 'As of',
        default_from_dimension: {
            model: 'orders',
            dimension: 'order_date',
            aggregate: 'max' as const,
        },
    };
    const executed = (parameters: Partial<DashboardParametersState>) => {
        const state = stateWith({
            parameterDefinitions: { as_of: asOf },
            tileParameterReferences: {
                'tile-1': ['as_of'],
                'tile-2': ['as_of'],
            },
            ...parameters,
        });
        return withExecutedDataDefaults(
            state.parameters.parameterDefinitions,
            getTileParameterRuns(
                ['tile-1', 'tile-2'],
                state.parameters.tileParameterReferences,
                state.parameters.tileUsedParameterValues,
            ),
        ).as_of;
    };

    it('shows the value the first tile, in dashboard order, ran with', () => {
        expect(
            executed({
                tileUsedParameterValues: {
                    'tile-2': {
                        usedValues: { as_of: '2026-08-01' },
                        ignoredKeys: [],
                        failedDataDefaults: [],
                    },
                    'tile-1': {
                        usedValues: { as_of: '2026-09-01' },
                        ignoredKeys: [],
                        failedDataDefaults: [],
                    },
                },
            }).default,
        ).toBe('2026-09-01');
    });

    it('shows the error once a referencing tile finished without the value', () => {
        expect(
            isDataDefaultUnavailable(
                executed({
                    tileUsedParameterValues: {
                        'tile-1': {
                            usedValues: {},
                            ignoredKeys: [],
                            failedDataDefaults: [],
                        },
                    },
                }),
            ),
        ).toBe(true);
    });

    it("shows the error for a tile's failed lookup, until another tile ran it", () => {
        const failed = {
            usedValues: {},
            ignoredKeys: [],
            failedDataDefaults: ['as_of'],
        };
        expect(
            isDataDefaultUnavailable(
                executed({ tileUsedParameterValues: { 'tile-1': failed } }),
            ),
        ).toBe(true);
        const definition = executed({
            tileUsedParameterValues: {
                'tile-1': failed,
                'tile-2': {
                    usedValues: { as_of: '2026-09-01' },
                    ignoredKeys: [],
                    failedDataDefaults: [],
                },
            },
        });
        expect(definition.default).toBe('2026-09-01');
        expect(isDataDefaultUnavailable(definition)).toBe(false);
    });

    it("never shows a pick as the default: a tile that ran with it, on any tab, isn't evidence", () => {
        const definition = executed({
            tileUsedParameterValues: {
                'tile-1': {
                    usedValues: { as_of: '2020-01-01' },
                    ignoredKeys: ['as_of'],
                    failedDataDefaults: [],
                },
            },
        });
        expect(definition.default).toBeUndefined();
        expect(isDataDefaultUnavailable(definition)).toBe(false);
    });
});

describe('filter helpers', () => {
    const lockedStatus = rule('saved-status', 'orders_status', {
        lockedTabUuids: ['tab-a'],
    });
    const savedFilters: DashboardFilters = {
        dimensions: [lockedStatus],
        metrics: [],
        tableCalculations: [],
    };
    const temporaryFilters: DashboardFilters = {
        dimensions: [
            rule('temp-status', 'orders_status'),
            rule('temp-region', 'orders_region'),
        ],
        metrics: [],
        tableCalculations: [],
    };

    it('getSafeTemporaryFilters passes filters through without locks', () => {
        expect(
            getSafeTemporaryFilters(temporaryFilters, undefined, 'tab-a'),
        ).toEqual({ filters: temporaryFilters, droppedCount: 0 });
    });

    it('getSafeTemporaryFilters drops temporary filters locked on the active tab', () => {
        const result = getSafeTemporaryFilters(
            temporaryFilters,
            { savedFilters, hasTabs: true },
            'tab-a',
        );
        expect(result.droppedCount).toBe(1);
        expect(result.filters.dimensions.map(({ id }) => id)).toEqual([
            'temp-region',
        ]);
    });

    it('getSafeTemporaryFilters keeps them on a tab where nothing is locked', () => {
        const result = getSafeTemporaryFilters(
            temporaryFilters,
            { savedFilters, hasTabs: true },
            'tab-b',
        );
        expect(result.droppedCount).toBe(0);
        expect(result.filters.dimensions).toHaveLength(2);
    });

    it('combineDashboardFilters concatenates every category', () => {
        const a = rule('a', 'f');
        const b = rule('b', 'f');
        expect(
            combineDashboardFilters(
                { dimensions: [a], metrics: [a], tableCalculations: [a] },
                { dimensions: [b], metrics: [b], tableCalculations: [b] },
            ),
        ).toEqual({
            dimensions: [a, b],
            metrics: [a, b],
            tableCalculations: [a, b],
        });
    });
});

describe('parameter picks reaching shared-key controls', () => {
    const sharedKeyControls: DashboardParameterControl[] = [
        {
            id: 'sales',
            label: 'Sales',
            value: 'monday',
            valueType,
            parameters: { week_start: { except: ['ops'] } },
        },
        {
            id: 'ops',
            label: 'Ops',
            value: 'sunday',
            valueType,
            parameters: { week_start: { only: ['ops'] } },
        },
    ];
    const tileValues = (state: DashboardStoreState) =>
        ['sales', 'ops'].map(
            (tileUuid) =>
                getTileDashboardParameterInputs({
                    controlInputs: selectParameterControlInputs(state),
                    tileUuid,
                    tileParameterReferences: {
                        sales: ['week_start'],
                        ops: ['week_start'],
                    },
                    dashboardValues: {},
                }).dashboardValues,
        );

    it('a URL value equal to the first control value still sets the second', () => {
        const { state } = buildInitialDashboardState({
            search: `?parameters=${encodeURIComponent(
                JSON.stringify({ week_start: 'monday' }),
            )}`,
            isEditMode: false,
            parameterLabelOverrides: undefined,
            dateZoom: undefined,
            invalidateCache: false,
        });
        expect(
            tileValues({
                ...state,
                parameters: {
                    ...state.parameters,
                    parameterControls: sharedKeyControls,
                    areParameterControlsSaved: true,
                },
            }),
        ).toEqual([{ week_start: 'monday' }, { week_start: 'monday' }]);
    });

    it('without a pick each control keeps its own value', () => {
        expect(
            tileValues(
                stateWith({
                    parameters: {
                        week_start: {
                            parameterName: 'week_start',
                            value: 'monday',
                        },
                    },
                    parameterControls: sharedKeyControls,
                    areParameterControlsSaved: true,
                }),
            ),
        ).toEqual([{ week_start: 'monday' }, { week_start: 'sunday' }]);
    });
});

describe('selectIsDateZoomRefusedOnAllChartTiles', () => {
    const tile = (uuid: string, type: DashboardTileTypes) =>
        ({ uuid, type, properties: {} }) as DashboardTile;
    const stateWithTiles = (
        tiles: DashboardTile[],
        dateZoomRefusedByTileUuid: Record<string, boolean>,
    ): DashboardStoreState => {
        const state = stateWith({});
        return {
            ...state,
            edit: { ...state.edit, tiles },
            dateZoom: { ...state.dateZoom, dateZoomRefusedByTileUuid },
        };
    };

    it('is true when every chart tile keeps its saved grain', () => {
        expect(
            selectIsDateZoomRefusedOnAllChartTiles(
                stateWithTiles(
                    [
                        tile('live', DashboardTileTypes.SAVED_CHART),
                        tile('note', DashboardTileTypes.MARKDOWN),
                    ],
                    { live: true },
                ),
            ),
        ).toBe(true);
    });

    it('is false while a chart tile zooms or has not reported', () => {
        const tiles = [
            tile('live', DashboardTileTypes.SAVED_CHART),
            tile('warehouse', DashboardTileTypes.SAVED_CHART),
        ];
        expect(
            selectIsDateZoomRefusedOnAllChartTiles(
                stateWithTiles(tiles, { live: true, warehouse: false }),
            ),
        ).toBe(false);
        expect(
            selectIsDateZoomRefusedOnAllChartTiles(
                stateWithTiles(tiles, { live: true }),
            ),
        ).toBe(false);
    });

    it('is false with a SQL chart tile or no chart tiles', () => {
        expect(
            selectIsDateZoomRefusedOnAllChartTiles(
                stateWithTiles(
                    [
                        tile('live', DashboardTileTypes.SAVED_CHART),
                        tile('sql', DashboardTileTypes.SQL_CHART),
                    ],
                    { live: true },
                ),
            ),
        ).toBe(false);
        expect(
            selectIsDateZoomRefusedOnAllChartTiles(stateWithTiles([], {})),
        ).toBe(false);
    });
});

describe('selectOrderedControls', () => {
    const zoom = { uuid: 'z1', name: 'Revenue zoom', granularity: 'Week' };
    const withDashboardZoom = (sectionId?: string): DashboardStoreState => {
        const state = stateWith({});
        return {
            ...state,
            source: {
                ...state.source,
                embedDashboard: {
                    config: {
                        isDateZoomDisabled: false,
                        dateZoomConfig: {
                            controls: [{ ...zoom, sectionId }],
                            tileTargets: {},
                        },
                    },
                } as unknown as DashboardStoreState['source']['embedDashboard'],
            },
        };
    };

    it("places the loaded dashboard's date zooms on the bar", () => {
        expect(
            selectOrderedControls(withDashboardZoom()).map(
                ({ kind, id }) => `${kind}:${id}`,
            ),
        ).toEqual([`${DashboardControlRefKind.DATE_ZOOM}:z1`]);
    });

    it("follows the editor's draft of the date zoom config", () => {
        const loaded = withDashboardZoom();
        const saved = loaded.source.embedDashboard!.config!.dateZoomConfig!;
        const state: DashboardStoreState = {
            ...loaded,
            edit: {
                ...loaded.edit,
                dateZoomConfig: {
                    value: { controls: [], tileTargets: {} },
                    changed: true,
                    basedOn: saved,
                },
            },
        };
        expect(selectOrderedControls(state)).toEqual([]);
    });
});
