import {
    DashboardControlRefKind,
    getTileParameterInputs,
    type DashboardParameterControl,
    type DashboardParameters,
    type ParameterValue,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { dashboardEditActions } from './dashboardEditReducer';
import {
    dashboardParametersActions as actions,
    dashboardParametersReducer as reducer,
    initialDashboardParametersState,
    type DashboardParametersState,
} from './dashboardParametersReducer';
import {
    getParameterControlInputs,
    getShownParameterControls,
    getTileDashboardParameterInputs,
} from './parameterControls';

const savedParameters: DashboardParameters = {
    status: { parameterName: 'status', value: 'Shipped' },
};

const stateWith = (
    overrides: Partial<DashboardParametersState> = {},
): DashboardParametersState => ({
    ...initialDashboardParametersState,
    ...overrides,
});

describe('dashboardParametersReducer', () => {
    it('returns the initial state and ignores unknown actions', () => {
        const state = reducer(undefined, { type: '@@init' });
        expect(state).toBe(initialDashboardParametersState);
        expect(reducer(state, { type: 'unknown' })).toBe(state);
    });

    it('setParameterDataDefaults changes nothing that is saved or marks a change', () => {
        const state = stateWith({ savedParameters });
        const dataDefaults = {
            as_of: { status: 'ready' as const, value: '2026-03-04' },
        };
        const next = reducer(
            state,
            actions.setParameterDataDefaults(dataDefaults),
        );
        expect(next).toEqual({ ...state, parameterDataDefaults: dataDefaults });
        expect(
            reducer(
                next,
                actions.setParameterDataDefaults({ ...dataDefaults }),
            ),
        ).toBe(next);
    });

    describe('setSavedParameters', () => {
        it('merges saved values under the current ones in view mode', () => {
            const state = stateWith({
                parameters: {
                    region: { parameterName: 'region', value: 'EU' },
                },
            });
            const next = reducer(
                state,
                actions.setSavedParameters(savedParameters),
            );
            expect(next.savedParameters).toBe(savedParameters);
            expect(next.parameters).toEqual({
                ...savedParameters,
                region: { parameterName: 'region', value: 'EU' },
            });
        });

        it('follows a saved change for values the viewer did not set', () => {
            const state = stateWith({
                savedParameters: {
                    status: { parameterName: 'status', value: 'Shipped' },
                    region: { parameterName: 'region', value: 'EU' },
                    removed: { parameterName: 'removed', value: 'x' },
                },
                parameters: {
                    status: { parameterName: 'status', value: 'Shipped' },
                    region: { parameterName: 'region', value: 'US' },
                    removed: { parameterName: 'removed', value: 'x' },
                },
                parameterPicks: { region: 'US' },
            });
            const next = reducer(
                state,
                actions.setSavedParameters({
                    status: { parameterName: 'status', value: 'Returned' },
                    region: { parameterName: 'region', value: 'APAC' },
                }),
            );
            expect(next.parameters).toEqual({
                status: { parameterName: 'status', value: 'Returned' },
                region: { parameterName: 'region', value: 'US' },
            });
        });

        it('replaces staged values with the saved object in edit mode', () => {
            const state = stateWith({
                isEditMode: true,
                parameters: {
                    status: { parameterName: 'status', value: 'Cancelled' },
                },
            });
            const next = reducer(
                state,
                actions.setSavedParameters(savedParameters),
            );
            expect(next.parameters).toBe(savedParameters);
        });

        it('returns the same state for the identical object', () => {
            const state = stateWith({ savedParameters });
            expect(
                reducer(state, actions.setSavedParameters(savedParameters)),
            ).toBe(state);
        });

        it('latches the changed flag on load even though values end up equal', () => {
            // quirk: the pre-reconcile comparison of {} vs saved latches the flag
            const next = reducer(
                stateWith(),
                actions.setSavedParameters(savedParameters),
            );
            expect(next.parameters).toEqual(savedParameters);
            expect(next.parametersHaveChanged).toBe(true);
        });

        it('does not latch when nothing differs', () => {
            const next = reducer(stateWith(), actions.setSavedParameters({}));
            expect(next.parametersHaveChanged).toBe(false);
        });

        it('never un-latches the flag', () => {
            const state = stateWith({ parametersHaveChanged: true });
            const next = reducer(state, actions.setSavedParameters({}));
            expect(next.parametersHaveChanged).toBe(true);
        });
    });

    describe('setIsEditMode', () => {
        it('returns the same state when unchanged', () => {
            const state = stateWith();
            expect(reducer(state, actions.setIsEditMode(false))).toBe(state);
        });

        it('reconciles to the saved parameters when entering edit mode', () => {
            const state = stateWith({
                savedParameters,
                parameters: {
                    ...savedParameters,
                    region: { parameterName: 'region', value: 'EU' },
                },
                parametersHaveChanged: false,
            });
            const next = reducer(state, actions.setIsEditMode(true));
            expect(next.isEditMode).toBe(true);
            expect(next.parameters).toBe(savedParameters);
            expect(next.parametersHaveChanged).toBe(false);
        });

        it('merges saved values under the current ones when leaving edit mode', () => {
            const state = stateWith({
                isEditMode: true,
                savedParameters,
                parameters: {
                    region: { parameterName: 'region', value: 'EU' },
                },
            });
            const next = reducer(state, actions.setIsEditMode(false));
            expect(next.parameters).toEqual({
                ...savedParameters,
                region: { parameterName: 'region', value: 'EU' },
            });
            expect(next.parametersHaveChanged).toBe(true);
        });

        it('drops the picks from the URL once controls seed in edit mode', () => {
            const fromUrl = stateWith({
                parameterControlPicks: { a: 'US' },
                parameterTilePicks: { t1: { region: 'US' } },
            });
            const editing = reducer(fromUrl, actions.setIsEditMode(true));
            // Without controls (flag off) the picks stay unused
            expect(editing.parameterControlPicks).toBe(
                fromUrl.parameterControlPicks,
            );
            const seeded = reducer(
                editing,
                actions.syncParameterControls({
                    controls: [
                        {
                            id: 'a',
                            label: 'A',
                            value: 'EU',
                            valueType: { type: 'string', multiple: false },
                            parameters: { region: 'all' },
                        },
                    ],
                    isSaved: true,
                }),
            );
            expect(seeded.parameterControlPicks).toEqual({});
            expect(seeded.parameterTilePicks).toEqual({});
        });
    });

    describe('setParameter', () => {
        it('sets a value and latches the changed flag', () => {
            const next = reducer(
                stateWith({ savedParameters, parameters: savedParameters }),
                actions.setParameter({ key: 'status', value: 'Cancelled' }),
            );
            expect(next.parameters.status).toEqual({
                parameterName: 'status',
                value: 'Cancelled',
            });
            expect(next.parametersHaveChanged).toBe(true);
        });

        it.each([
            ['null', null],
            ['empty string', ''],
            ['empty array', []],
        ])('falls back to the saved value for %s in view mode', (_, value) => {
            const state = stateWith({
                savedParameters,
                parameters: {
                    status: { parameterName: 'status', value: 'Cancelled' },
                },
            });
            const next = reducer(
                state,
                actions.setParameter({ key: 'status', value }),
            );
            expect(next.parameters.status).toBe(savedParameters.status);
        });

        it.each([
            ['null', null],
            ['empty string', ''],
            ['empty array', []],
        ])('deletes the value for %s in edit mode', (_, value) => {
            const state = stateWith({
                isEditMode: true,
                savedParameters,
                parameters: {
                    status: { parameterName: 'status', value: 'Cancelled' },
                },
            });
            const next = reducer(
                state,
                actions.setParameter({ key: 'status', value }),
            );
            expect(next.parameters).toEqual({});
        });

        it('deletes an empty value without a saved fallback in view mode', () => {
            const next = reducer(
                stateWith({
                    parameters: {
                        region: { parameterName: 'region', value: 'EU' },
                    },
                }),
                actions.setParameter({ key: 'region', value: null }),
            );
            expect(next.parameters).toEqual({});
        });
    });

    describe('clearAllParameters', () => {
        it('returns to the saved object in view mode', () => {
            const next = reducer(
                stateWith({
                    savedParameters,
                    parameters: {
                        status: { parameterName: 'status', value: 'Cancelled' },
                    },
                }),
                actions.clearAllParameters(),
            );
            expect(next.parameters).toBe(savedParameters);
        });

        it('clears everything in edit mode', () => {
            const next = reducer(
                stateWith({
                    isEditMode: true,
                    savedParameters,
                    parameters: savedParameters,
                }),
                actions.clearAllParameters(),
            );
            expect(next.parameters).toEqual({});
        });

        it('returns the same state when already on the saved object', () => {
            const state = stateWith({
                savedParameters,
                parameters: savedParameters,
            });
            expect(reducer(state, actions.clearAllParameters())).toBe(state);
        });
    });

    describe('pins and order', () => {
        it('setPinnedParameters sets pins and the changed flag', () => {
            const next = reducer(
                stateWith(),
                actions.setPinnedParameters(['status']),
            );
            expect(next.pinnedParameters).toEqual(['status']);
            expect(next.havePinnedParametersChanged).toBe(true);
        });

        it('toggleParameterPin pins and unpins', () => {
            const pinned = reducer(
                stateWith({ pinnedParameters: ['region'] }),
                actions.toggleParameterPin('status'),
            );
            expect(pinned.pinnedParameters).toEqual(['region', 'status']);
            expect(pinned.havePinnedParametersChanged).toBe(true);
            const unpinned = reducer(
                pinned,
                actions.toggleParameterPin('region'),
            );
            expect(unpinned.pinnedParameters).toEqual(['status']);
        });

        it('setParameterOrder sets order and the changed flag', () => {
            const next = reducer(
                stateWith(),
                actions.setParameterOrder(['b', 'a']),
            );
            expect(next.parameterOrder).toEqual(['b', 'a']);
            expect(next.hasParameterOrderChanged).toBe(true);
        });

        it.each([
            ['setHavePinnedParametersChanged', 'havePinnedParametersChanged'],
            ['setHasParameterOrderChanged', 'hasParameterOrderChanged'],
        ] as const)('%s sets and no-ops on the same value', (action, key) => {
            const next = reducer(stateWith(), actions[action](true));
            expect(next[key]).toBe(true);
            expect(reducer(next, actions[action](true))).toBe(next);
        });

        it.each([
            [
                'syncPinnedParameters',
                'pinnedParameters',
                'havePinnedParametersChanged',
            ],
            [
                'syncParameterOrder',
                'parameterOrder',
                'hasParameterOrderChanged',
            ],
        ] as const)(
            '%s seeds without marking a change',
            (action, key, flag) => {
                const values = ['status'];
                const next = reducer(stateWith(), actions[action](values));
                expect(next[key]).toBe(values);
                expect(next[flag]).toBe(false);
                expect(reducer(next, actions[action](values))).toBe(next);
            },
        );
    });

    describe('definitions and labels', () => {
        it('merges definitions into a new object', () => {
            const state = stateWith({
                parameterDefinitions: { a: { label: 'A' } },
            });
            const next = reducer(
                state,
                actions.addParameterDefinitions({ b: { label: 'B' } }),
            );
            expect(Object.keys(next.parameterDefinitions)).toEqual(['a', 'b']);
        });

        it('setParameterLabelOverrides no-ops on the same reference', () => {
            const overrides = { status: { label: 'Estado' } };
            const next = reducer(
                stateWith(),
                actions.setParameterLabelOverrides(overrides),
            );
            expect(next.parameterLabelOverrides).toBe(overrides);
            expect(
                reducer(next, actions.setParameterLabelOverrides(overrides)),
            ).toBe(next);
        });
    });

    describe('per-tile state', () => {
        it('addParameterReferences stores references per tile', () => {
            const next = reducer(
                stateWith(),
                actions.addParameterReferences({
                    tileUuid: 'tile-1',
                    references: ['status'],
                }),
            );
            expect(next.tileParameterReferences).toEqual({
                'tile-1': ['status'],
            });
        });

        it('setTileVirtualViewSavedParameters stores values and no-ops on deep-equal ones', () => {
            const next = reducer(
                stateWith(),
                actions.setTileVirtualViewSavedParameters({
                    tileUuid: 'tile-1',
                    values: { status: 'Shipped' },
                    isPartial: false,
                }),
            );
            expect(next.tileVirtualViewSavedParameters).toEqual({
                'tile-1': { status: 'Shipped' },
            });
            expect(
                reducer(
                    next,
                    actions.setTileVirtualViewSavedParameters({
                        tileUuid: 'tile-1',
                        values: { status: 'Shipped' },
                        isPartial: false,
                    }),
                ),
            ).toBe(next);
        });

        it.each([
            ['listed first', ['listed', 'query']],
            ['query first', ['query', 'listed']],
        ] as const)(
            "uses the tile's query references over the listed ones (%s)",
            (_name, order) => {
                const byOrigin = {
                    listed: actions.addListedParameterReferences({
                        tileUuid: 'tile-1',
                        references: ['status', 'region'],
                    }),
                    query: actions.addParameterReferences({
                        tileUuid: 'tile-1',
                        references: ['status', 'week_start'],
                    }),
                };
                const next = order.reduce(
                    (state, origin) => reducer(state, byOrigin[origin]),
                    stateWith(),
                );
                expect(next.tileParameterReferences['tile-1']).toEqual([
                    'status',
                    'week_start',
                ]);
            },
        );

        it('lists many tiles in one action, keeping query references that already arrived', () => {
            const next = [
                actions.addParameterReferences({
                    tileUuid: 'tile-1',
                    references: ['status'],
                }),
                actions.addListedParameterReferencesByTile({
                    'tile-1': ['region'],
                    'tile-2': ['week_start'],
                }),
            ].reduce(reducer, stateWith());
            expect(next.tileListedParameterReferences).toEqual({
                'tile-1': ['region'],
                'tile-2': ['week_start'],
            });
            expect(next.tileParameterReferences).toEqual({
                'tile-1': ['status'],
                'tile-2': ['week_start'],
            });
        });

        it('drops a listed reference the current query no longer uses', () => {
            const next = [
                actions.addListedParameterReferences({
                    tileUuid: 'tile-1',
                    references: ['region'],
                }),
                actions.addParameterReferences({
                    tileUuid: 'tile-1',
                    references: [],
                }),
            ].reduce(reducer, stateWith());
            expect(next.tileParameterReferences).toEqual({ 'tile-1': [] });
        });

        it('keeps the listed references while the query has none to report', () => {
            const next = [
                actions.addListedParameterReferences({
                    tileUuid: 'tile-1',
                    references: ['region'],
                }),
                actions.addParameterReferences({
                    tileUuid: 'tile-1',
                    references: null,
                }),
            ].reduce(reducer, stateWith());
            expect(next.tileParameterReferences).toEqual({
                'tile-1': ['region'],
            });
            expect(next.tileQueryParameterReferences).toEqual({
                'tile-1': null,
            });
        });

        it('setTileChartSavedParameters stores values and no-ops on deep-equal ones', () => {
            const next = reducer(
                stateWith(),
                actions.setTileChartSavedParameters({
                    tileUuid: 'tile-1',
                    values: { status: 'Shipped' },
                }),
            );
            expect(next.tileChartSavedParameters).toEqual({
                'tile-1': { status: 'Shipped' },
            });
            expect(
                reducer(
                    next,
                    actions.setTileChartSavedParameters({
                        tileUuid: 'tile-1',
                        values: { status: 'Shipped' },
                    }),
                ),
            ).toBe(next);
        });

        it('keepTileParameterState drops removed tiles', () => {
            const state = stateWith({
                tileParameterReferences: {
                    'tile-1': ['status'],
                    'tile-2': ['region'],
                },
                tileChartSavedParameters: { 'tile-2': { region: 'EU' } },
                tileVirtualViewSavedParameters: { 'tile-2': { region: 'EU' } },
            });
            const next = reducer(
                state,
                actions.keepTileParameterState(['tile-1']),
            );
            expect(next.tileVirtualViewSavedParameters).toEqual({});
            expect(next.tileParameterReferences).toEqual({
                'tile-1': ['status'],
            });
            expect(next.tileChartSavedParameters).toEqual({});
        });

        it('keepTileParameterState drops removed tiles failed listings', () => {
            const next = reducer(
                stateWith({
                    tileFailedParameterSources: {
                        'tile-1': 'chart-1',
                        'tile-2': 'chart-2',
                    },
                }),
                actions.keepTileParameterState(['tile-1']),
            );
            expect(next.tileFailedParameterSources).toEqual({
                'tile-1': 'chart-1',
            });
        });

        it("drops a tile's parameter state when its source changes, and only then", () => {
            const reported = [
                actions.addParameterReferences({
                    tileUuid: 'tile-1',
                    references: ['region'],
                }),
                actions.setTileChartSavedParameters({
                    tileUuid: 'tile-1',
                    values: { region: 'EU' },
                }),
                actions.markParameterReferencesFailed({ 'tile-1': 'chart-1' }),
            ].reduce(reducer, stateWith());
            const recorded = reducer(
                reported,
                actions.resetChangedTileParameterSources({
                    'tile-1': 'chart-1',
                }),
            );
            expect(recorded.tileParameterReferences).toEqual({
                'tile-1': ['region'],
            });
            expect(
                reducer(
                    recorded,
                    actions.resetChangedTileParameterSources({
                        'tile-1': 'chart-1',
                    }),
                ),
            ).toBe(recorded);
            const swapped = reducer(
                recorded,
                actions.resetChangedTileParameterSources({
                    'tile-1': 'chart-2',
                }),
            );
            expect(swapped.tileParameterReferences).toEqual({});
            expect(swapped.tileQueryParameterReferences).toEqual({});
            expect(swapped.tileChartSavedParameters).toEqual({});
            expect(swapped.tileFailedParameterSources).toEqual({});
            expect(swapped.tileParameterStateSources).toEqual({
                'tile-1': 'chart-2',
            });
        });

        it("keeps a tile's own report when a late listing fails", () => {
            const next = [
                actions.addParameterReferences({
                    tileUuid: 'tile-1',
                    references: ['status'],
                }),
                actions.markParameterReferencesFailed({ 'tile-1': 'chart-2' }),
            ].reduce(
                reducer,
                stateWith({
                    tileListedParameterSources: { 'tile-1': 'chart-1' },
                }),
            );
            expect(next.tileParameterReferences).toEqual({
                'tile-1': ['status'],
            });
        });

        it('clears a failed listing once the tile is listed', () => {
            const failed = reducer(
                stateWith(),
                actions.markParameterReferencesFailed({
                    'tile-1': 'chart-1',
                    'tile-2': 'chart-2',
                }),
            );
            const next = reducer(
                failed,
                actions.addDiscoveredParameterReferences({
                    references: { 'tile-1': ['region'] },
                    definitions: {},
                    sources: { 'tile-1': 'chart-1' },
                    chartSavedValues: { 'tile-1': {} },
                    virtualViewSavedValues: { 'tile-1': {} },
                }),
            );
            expect(next.tileFailedParameterSources).toEqual({
                'tile-2': 'chart-2',
            });
        });

        it('keepTileParameterState returns the same state when nothing is dropped', () => {
            const state = stateWith({
                tileParameterReferences: { 'tile-1': ['status'] },
                tileChartSavedParameters: { 'tile-1': { status: 'Shipped' } },
            });
            expect(
                reducer(
                    state,
                    actions.keepTileParameterState(['tile-1', 'tile-2']),
                ),
            ).toBe(state);
        });
    });

    describe('listed saved values', () => {
        const listing = (
            chartSavedValues: Record<string, Record<string, string>>,
            source = 'chart-1',
        ) =>
            actions.addDiscoveredParameterReferences({
                references: { 'tile-1': ['region'] },
                definitions: {},
                sources: { 'tile-1': source },
                chartSavedValues,
                virtualViewSavedValues: { 'tile-1': { week: 'listed' } },
            });
        const tileReport = [
            actions.setTileChartSavedParameters({
                tileUuid: 'tile-1',
                values: { region: 'own' },
            }),
            actions.setTileVirtualViewSavedParameters({
                tileUuid: 'tile-1',
                values: { week: 'own' },
                isPartial: false,
            }),
        ];

        it('seeds the saved values of tiles that have not reported', () => {
            const next = reducer(
                stateWith(),
                listing({ 'tile-1': { region: 'listed' } }),
            );
            expect(next.tileChartSavedParameters).toEqual({
                'tile-1': { region: 'listed' },
            });
            expect(next.tileVirtualViewSavedParameters).toEqual({
                'tile-1': { week: 'listed' },
            });
        });

        it.each([
            ['the listing first', true],
            ['the tile first', false],
        ])("keeps the tile's own values with %s", (_order, listingFirst) => {
            const listed = listing({ 'tile-1': { region: 'listed' } });
            const next = (
                listingFirst ? [listed, ...tileReport] : [...tileReport, listed]
            ).reduce(reducer, stateWith());
            expect(next.tileChartSavedParameters['tile-1']).toEqual({
                region: 'own',
            });
            expect(next.tileVirtualViewSavedParameters['tile-1']).toEqual({
                week: 'own',
            });
        });

        it('replaces the values when the tile points at another chart', () => {
            const next = [
                actions.resetChangedTileParameterSources({
                    'tile-1': 'chart-1',
                }),
                listing({ 'tile-1': { region: 'listed' } }),
                ...tileReport,
                actions.resetChangedTileParameterSources({
                    'tile-1': 'chart-2',
                }),
                listing({ 'tile-1': { region: 'other' } }, 'chart-2'),
            ].reduce(reducer, stateWith());
            expect(next.tileChartSavedParameters['tile-1']).toEqual({
                region: 'other',
            });
        });

        it('seeds nothing for a tile left out of the listing', () => {
            const next = reducer(
                stateWith(),
                actions.addDiscoveredParameterReferences({
                    references: {},
                    definitions: {},
                    sources: {},
                    chartSavedValues: {},
                    virtualViewSavedValues: {},
                }),
            );
            expect(next.tileChartSavedParameters).toEqual({});
            expect(next.tileVirtualViewSavedParameters).toEqual({});
        });
    });

    describe('merged chart tiles', () => {
        // A merged tile reports its primary explore's values only: a partial answer
        const report = (values: Record<string, string>, isPartial: boolean) =>
            actions.setTileVirtualViewSavedParameters({
                tileUuid: 'tile-1',
                values,
                isPartial,
            });
        const listing = (
            virtualViewSavedValues: Record<string, Record<string, string>>,
            source = 'chart-1',
        ) =>
            actions.addDiscoveredParameterReferences({
                references: {},
                definitions: {},
                sources: Object.fromEntries(
                    Object.keys(virtualViewSavedValues).map((tileUuid) => [
                        tileUuid,
                        source,
                    ]),
                ),
                chartSavedValues: {},
                virtualViewSavedValues,
            });
        const valuesAfter = (
            steps: ReturnType<
                | typeof report
                | typeof listing
                | typeof actions.resetChangedTileParameterSources
                | typeof actions.keepTileParameterState
            >[],
        ) =>
            steps.reduce(reducer, stateWith()).tileVirtualViewSavedParameters[
                'tile-1'
            ];

        it.each([
            ['the listing first', true],
            ['the tile first', false],
        ])("ends with the listing's values with %s", (_order, listingFirst) => {
            const listed = listing({ 'tile-1': { week: 'listed' } });
            const own = report({ week: 'primary' }, true);
            expect(
                valuesAfter(listingFirst ? [listed, own] : [own, listed]),
            ).toEqual({ week: 'listed' });
        });

        it.each([
            ['no listing arrived', []],
            ['the listing left the tile out', [listing({ 'tile-2': {} })]],
        ])(
            "ends with the primary explore's values when %s",
            (_case, listings) => {
                expect(
                    valuesAfter([
                        ...listings,
                        report({ week: 'primary' }, true),
                    ]),
                ).toEqual({ week: 'primary' });
            },
        );

        it.each([
            ['the tile reports first', true],
            ['the listing refetch lands first', false],
        ])(
            'takes the refetched listing once a chart that ran alone becomes merged, when %s',
            (_order, tileFirst) => {
                const becameMerged = report({}, true);
                const refetch = listing({ 'tile-1': { week: 'saved' } });
                expect(
                    valuesAfter([
                        listing({ 'tile-1': {} }),
                        report({}, false),
                        ...(tileFirst
                            ? [becameMerged, refetch]
                            : [refetch, becameMerged]),
                    ]),
                ).toEqual({ week: 'saved' });
            },
        );

        it('follows a later listing refetch', () => {
            expect(
                valuesAfter([
                    listing({ 'tile-1': { week: 'first' } }),
                    report({}, true),
                    listing({ 'tile-1': { week: 'second' } }),
                ]),
            ).toEqual({ week: 'second' });
        });

        it("applies the tile's own report again once the chart is no longer merged", () => {
            expect(
                valuesAfter([
                    listing({ 'tile-1': { week: 'listed' } }),
                    report({ week: 'primary' }, true),
                    report({ week: 'own' }, false),
                    listing({ 'tile-1': { week: 'relisted' } }),
                ]),
            ).toEqual({ week: 'own' });
        });

        it('drops the listed values when the tile points at another chart', () => {
            expect(
                valuesAfter([
                    actions.resetChangedTileParameterSources({
                        'tile-1': 'chart-1',
                    }),
                    listing({ 'tile-1': { week: 'listed' } }),
                    report({ week: 'primary' }, true),
                    actions.resetChangedTileParameterSources({
                        'tile-1': 'chart-2',
                    }),
                    report({ week: 'other primary' }, true),
                ]),
            ).toEqual({ week: 'other primary' });
        });

        it.each([
            ['the listing first', true],
            ['the tile first', false],
        ])(
            "lays the listing over the primary explore's values with %s",
            (_order, listingFirst) => {
                const listed = listing({ 'tile-1': { week: 'listed' } });
                const own = report({ week: 'primary', day: 'primary' }, true);
                // A shared key takes the listing's value; a key only the primary has stays
                expect(
                    valuesAfter(listingFirst ? [listed, own] : [own, listed]),
                ).toEqual({ week: 'listed', day: 'primary' });
            },
        );

        it('drops a key the refetched listing no longer has', () => {
            expect(
                valuesAfter([
                    report({ day: 'primary' }, true),
                    listing({ 'tile-1': { week: 'listed' } }),
                    listing({ 'tile-1': {} }),
                ]),
            ).toEqual({ day: 'primary' });
        });

        it("keeps the new primary explore's values when the listing refetch failed", () => {
            expect(
                valuesAfter([
                    listing({ 'tile-1': {} }),
                    report({}, false),
                    // The chart became merged on a virtual view; no new listing arrived
                    report({ week: 'new' }, true),
                ]),
            ).toEqual({ week: 'new' });
        });

        it("forgets a removed tile, so a restored one does not take another chart's listing", () => {
            const steps = [
                actions.resetChangedTileParameterSources({
                    'tile-1': 'chart-a',
                }),
                // Chart A's listing failed
                report({ week: 'A' }, true),
                actions.resetChangedTileParameterSources({
                    'tile-1': 'chart-b',
                }),
                listing({ 'tile-1': { week: 'B' } }, 'chart-b'),
                report({}, true),
                // The tile is deleted, then Cancel restores it on chart A
                actions.keepTileParameterState([]),
            ];
            const removed = steps.reduce(reducer, stateWith());
            expect(removed.tileListedVirtualViewSavedParameters).toEqual({});
            expect(removed.tilePartialVirtualViewReports).toEqual({});
            expect(
                valuesAfter([
                    ...steps,
                    actions.resetChangedTileParameterSources({
                        'tile-1': 'chart-a',
                    }),
                    report({ week: 'A' }, true),
                ]),
            ).toEqual({ week: 'A' });
        });

        it('no-ops on a repeated partial report', () => {
            const state = [
                listing({ 'tile-1': { week: 'listed' } }),
                report({ week: 'primary' }, true),
            ].reduce(reducer, stateWith());
            expect(reducer(state, report({ week: 'primary' }, true))).toBe(
                state,
            );
        });
    });

    describe('parameter controls', () => {
        const control = (key: string, id: string) => ({
            id,
            label: 'Label',
            value: null,
            valueType: { type: 'string', multiple: false } as const,
            parameters: { [key]: 'all' as const },
        });
        // One control per key, applying to every tile using it
        const filledList = (ids: Record<string, string>) =>
            Object.entries(ids).map(([key, id]) => control(key, id));

        it('seeds a saved list without marking it as changed', () => {
            const list = filledList({ region: 'a' });
            const next = reducer(
                stateWith(),
                actions.syncParameterControls({
                    controls: list,
                    isSaved: true,
                }),
            );
            expect(next.parameterControls).toEqual(list);
            expect(next.areParameterControlsSaved).toBe(true);
            expect(next.haveParameterControlsChanged).toBe(false);
        });

        it('records the synced ids as saved, and keeps them through an edit', () => {
            const synced = reducer(
                stateWith(),
                actions.syncParameterControls({
                    controls: filledList({ region: 'a' }),
                    isSaved: false,
                }),
            );
            expect(synced.savedParameterControlIds).toEqual(['a']);
            const edited = reducer(
                synced,
                actions.setParameterControls(
                    filledList({ region: 'a', currency: 'b' }),
                ),
            );
            expect(edited.savedParameterControlIds).toEqual(['a']);
            // Saved and synced again with the same list: the new id counts as saved
            const resynced = reducer(
                reducer(edited, actions.setHaveParameterControlsChanged(false)),
                actions.syncParameterControls({
                    controls: filledList({ region: 'a', currency: 'b' }),
                    isSaved: true,
                }),
            );
            expect(resynced.savedParameterControlIds).toEqual(['a', 'b']);
        });

        it('keeps the ids of filled controls when the list is refilled', () => {
            const filled = reducer(
                stateWith(),
                actions.syncParameterControls({
                    controls: filledList({ region: 'a' }),
                    isSaved: false,
                }),
            );
            const refilled = reducer(
                filled,
                actions.syncParameterControls({
                    controls: filledList({ region: 'b', status: 'c' }),
                    isSaved: false,
                }),
            );
            expect(refilled.parameterControls).toEqual(
                filledList({ region: 'a', status: 'c' }),
            );
            expect(
                reducer(
                    refilled,
                    actions.syncParameterControls({
                        controls: filledList({ region: 'd', status: 'e' }),
                        isSaved: false,
                    }),
                ),
            ).toBe(refilled);
        });

        it('keeps never saved controls once the bar is reordered, until the save', () => {
            const filled = reducer(
                stateWith(),
                actions.syncParameterControls({
                    controls: filledList({ region: 'a' }),
                    isSaved: false,
                }),
            );
            const arranged = reducer(
                filled,
                dashboardEditActions.arrangeControls([
                    { kind: DashboardControlRefKind.PARAMETER, id: 'a' },
                ]),
            );
            expect(arranged.haveParameterControlsChanged).toBe(true);
            // A new section stores the bar's order too
            expect(
                reducer(
                    filled,
                    dashboardEditActions.addControlSection({
                        section: { id: 's', name: 'New' },
                        barOrder: [
                            {
                                kind: DashboardControlRefKind.PARAMETER,
                                id: 'a',
                            },
                        ],
                    }),
                ).haveParameterControlsChanged,
            ).toBe(true);
            // A refill from the tiles no longer replaces the listed ids
            expect(
                reducer(
                    arranged,
                    actions.syncParameterControls({
                        controls: [control('region', 'z')],
                        isSaved: false,
                    }),
                ),
            ).toBe(arranged);
            // Saved ones already keep their ids: nothing to mark
            const saved = reducer(
                stateWith(),
                actions.syncParameterControls({
                    controls: filledList({ region: 'a' }),
                    isSaved: true,
                }),
            );
            expect(
                reducer(saved, dashboardEditActions.arrangeControls([])),
            ).toBe(saved);
            // No controls: nothing to keep, so tiles still fill the list
            const empty = reducer(
                stateWith(),
                actions.syncParameterControls({ controls: [], isSaved: false }),
            );
            expect(
                reducer(
                    empty,
                    dashboardEditActions.addControlSection({
                        section: { id: 's', name: 'New' },
                        barOrder: [],
                    }),
                ),
            ).toBe(empty);
            expect(
                reducer(empty, dashboardEditActions.arrangeControls([])),
            ).toBe(empty);
        });

        it('marks updates and removals as changed, and stops seeding until reset', () => {
            const seeded = stateWith({
                parameterControls: filledList({ region: 'a', status: 'b' }),
            });
            const updated = reducer(
                seeded,
                actions.updateParameterControl({
                    id: 'a',
                    changes: { label: 'Region' },
                }),
            );
            expect(updated.parameterControls?.[0].label).toBe('Region');
            expect(updated.haveParameterControlsChanged).toBe(true);

            const removed = reducer(
                updated,
                actions.removeParameterControl('b'),
            );
            expect(removed.parameterControls).toEqual([
                { ...control('region', 'a'), label: 'Region' },
            ]);
            const empty = { controls: [], isSaved: true };
            expect(reducer(removed, actions.syncParameterControls(empty))).toBe(
                removed,
            );

            const reset = reducer(
                removed,
                actions.setHaveParameterControlsChanged(false),
            );
            expect(
                reducer(reset, actions.syncParameterControls(empty))
                    .parameterControls,
            ).toEqual([]);
        });

        it('does not edit controls before discovery is complete', () => {
            const state = stateWith();
            expect(
                reducer(
                    state,
                    actions.setParameterControls(filledList({ region: 'a' })),
                ),
            ).toBe(state);
        });

        it('replaces the whole list with setParameterControls', () => {
            const list = filledList({ region: 'a' });
            const next = reducer(
                stateWith({ parameterControls: [] }),
                actions.setParameterControls(list),
            );
            expect(next.parameterControls).toBe(list);
            expect(next.haveParameterControlsChanged).toBe(true);
        });
    });

    describe('parameter picks', () => {
        it('records a picked value by key, even when it equals the saved one', () => {
            const next = reducer(
                stateWith({ savedParameters }),
                actions.setParameter({ key: 'status', value: 'Shipped' }),
            );
            expect(next.parameterPicks).toEqual({ status: 'Shipped' });
        });

        it('drops a pick reverted in view mode and records a clear in edit mode', () => {
            const picked = stateWith({
                savedParameters,
                parameterPicks: { status: 'Pending' },
            });
            expect(
                reducer(
                    picked,
                    actions.setParameter({ key: 'status', value: null }),
                ).parameterPicks,
            ).toEqual({});
            expect(
                reducer(
                    { ...picked, isEditMode: true },
                    actions.setParameter({ key: 'status', value: null }),
                ).parameterPicks,
            ).toEqual({ status: null });
        });

        describe('a control pick beats a value set by key', () => {
            const control = (
                id: string,
                parameters: DashboardParameterControl['parameters'],
                value: DashboardParameterControl['value'] = 'EU',
            ): DashboardParameterControl => ({
                id,
                label: id,
                value,
                valueType: { type: 'string', multiple: false },
                parameters,
            });
            const fromLink = (
                controls: DashboardParameterControl[],
                picks: Record<string, string>,
            ) =>
                reducer(
                    reducer(
                        stateWith(),
                        actions.syncParameterControls({
                            controls,
                            isSaved: true,
                        }),
                    ),
                    actions.setParameterPicks(picks),
                );
            // What the pills show and what each tile queries
            const seen = (
                state: DashboardParametersState,
                tileParameterReferences: Record<string, string[]>,
            ): Record<string, unknown> => {
                const inputs = getParameterControlInputs(
                    state.parameterControls ?? [],
                    state.parameterPicks,
                    [],
                    state.parameterControlPicks,
                );
                return {
                    shown: getShownParameterControls(
                        state.parameterControls ?? [],
                        state.parameterPicks,
                        state.parameterControlPicks,
                    ).map(({ id, value }) => [id, value]),
                    ...Object.fromEntries(
                        Object.keys(tileParameterReferences).map((tileUuid) => [
                            tileUuid,
                            getTileDashboardParameterInputs({
                                controlInputs: inputs,
                                tileUuid,
                                tileParameterReferences,
                                dashboardValues: {},
                            }).dashboardValues,
                        ]),
                    ),
                };
            };

            it('keeps the value set by key and changes only the picked control', () => {
                const references = { t1: ['region'], t2: ['region'] };
                const linked = fromLink(
                    [
                        control('a', { region: { only: ['t1'] } }),
                        control('b', { region: { only: ['t2'] } }),
                    ],
                    { region: 'US' },
                );
                expect(seen(linked, references)).toEqual({
                    shown: [
                        ['a', 'US'],
                        ['b', 'US'],
                    ],
                    t1: { region: 'US' },
                    t2: { region: 'US' },
                });
                const next = reducer(
                    linked,
                    actions.setParameterControlPick({ id: 'a', value: 'CA' }),
                );
                expect(next.parameterPicks).toEqual({ region: 'US' });
                expect(next.parameterControlPicks).toEqual({ a: 'CA' });
                expect(seen(next, references)).toEqual({
                    shown: [
                        ['a', 'CA'],
                        ['b', 'US'],
                    ],
                    t1: { region: 'CA' },
                    t2: { region: 'US' },
                });
            });

            it('leaves a control with several parameters as the link set it', () => {
                const references = {
                    t1: ['region'],
                    t2: ['region', 'comparison'],
                };
                const linked = fromLink(
                    [
                        control('a', { region: { only: ['t1'] } }),
                        control(
                            'b',
                            {
                                region: { only: ['t2'] },
                                comparison: { only: ['t2'] },
                            },
                            '2025',
                        ),
                    ],
                    { region: '2026' },
                );
                const linkedB = {
                    b: '2026',
                    t2: { region: '2026', comparison: '2025' },
                };
                expect(seen(linked, references)).toEqual({
                    shown: [
                        ['a', '2026'],
                        ['b', linkedB.b],
                    ],
                    t1: { region: '2026' },
                    t2: linkedB.t2,
                });
                const next = reducer(
                    linked,
                    actions.setParameterControlPick({ id: 'a', value: 'JP' }),
                );
                expect(seen(next, references)).toEqual({
                    shown: [
                        ['a', 'JP'],
                        ['b', linkedB.b],
                    ],
                    t1: { region: 'JP' },
                    t2: linkedB.t2,
                });
            });

            it('lets a cleared pick clear what the value set by key gave', () => {
                const references = { t1: ['region'] };
                const next = reducer(
                    fromLink([control('a', { region: 'all' })], {
                        region: 'US',
                    }),
                    actions.setParameterControlPick({ id: 'a', value: null }),
                );
                expect(seen(next, references)).toEqual({
                    shown: [['a', null]],
                    t1: {},
                });
            });

            it('runs a delivery, with values by key and no picks, as the server does', () => {
                const controls = [
                    control('a', { region: { only: ['t1'] } }),
                    control('b', { region: { only: ['t2'] }, status: 'all' }),
                ];
                const tileParameterReferences = {
                    t1: ['region', 'status'],
                    t2: ['region', 'status'],
                };
                const overrides = { region: 'US', status: 'Pending' };
                const inputs = getParameterControlInputs(
                    controls,
                    overrides,
                    [],
                );
                ['t1', 't2'].forEach((tileUuid) =>
                    expect(
                        getTileDashboardParameterInputs({
                            controlInputs: inputs,
                            tileUuid,
                            tileParameterReferences,
                            dashboardValues: {},
                        }),
                    ).toEqual(
                        getTileParameterInputs({
                            controls,
                            tileUuid,
                            tileParameterReferences,
                            overrides,
                        }),
                    ),
                );
            });
        });

        it('starts edit mode with no picks and takes a delivery values as picks', () => {
            const picked = stateWith({ parameterPicks: { status: 'Pending' } });
            expect(
                reducer(picked, actions.setIsEditMode(true)).parameterPicks,
            ).toEqual({});
            expect(
                reducer(
                    stateWith(),
                    actions.setParameterPicks({ status: 'Returned' }),
                ).parameterPicks,
            ).toEqual({ status: 'Returned' });
        });

        it('clears every pick in view mode and nulls every key in edit mode', () => {
            const picked = stateWith({
                savedParameters,
                parameterPicks: { region: 'EU' },
            });
            expect(
                reducer(picked, actions.clearAllParameters()).parameterPicks,
            ).toEqual({});
            expect(
                reducer(
                    { ...picked, isEditMode: true },
                    actions.clearAllParameters(),
                ).parameterPicks,
            ).toEqual({ status: null, region: null });
        });
    });
});

describe('setParameterControlPick', () => {
    it('keeps an emptied multi-select or text input as a clear', () => {
        const emptied = (value: ParameterValue) =>
            reducer(
                initialDashboardParametersState,
                actions.setParameterControlPick({
                    id: 'a',
                    value,
                }),
            ).parameterControlPicks;
        expect(emptied([])).toEqual({ a: null });
        expect(emptied('')).toEqual({ a: null });
        expect(emptied(['EU'])).toEqual({ a: ['EU'] });
    });
});
