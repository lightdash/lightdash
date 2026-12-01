import {
    DimensionType,
    FieldType,
    FilterOperator,
    FilterType,
    MetricType,
    type DashboardAvailableFilters,
    type DashboardFilterableField,
    type DashboardFilterRule,
    type DashboardFilters,
    type DashboardTile,
    type FilterableDimension,
    type ResultColumn,
} from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { act, fireEvent, render, renderHook } from '@testing-library/react';
import {
    useState,
    type FC,
    type PropsWithChildren,
    type SetStateAction,
} from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    createDashboardTestStore,
    type DashboardEditTestValues,
    seedDashboardEditState,
} from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { EventName } from '../../types/Events';
import {
    dashboardEditActions,
    dashboardFiltersActions,
    selectControlOrder,
    selectDashboardFilters,
    selectOrderedControls,
    selectHaveFiltersChanged,
    selectRawTemporaryFilters,
    useDashboardSelector,
    type DashboardStore,
} from '../dashboard/store';
import { getFilterLockToggle } from '../dashboardFilters/ActiveFilters/filterLock';
import {
    getFilterRuleWithDisabledState,
    getFilterRuleWithRequired,
} from '../dashboardFilters/FilterConfiguration/utils';
import { ControlsEditorProvider } from './ControlsEditorProvider';
import { isNewFilterIn } from './editorState';
import { getFieldCount, setTileField, type FieldsByTile } from './peers';
import {
    useControlsEditor,
    useControlsEditorSelector,
    type ControlsEditorContextValue,
} from './useControlsEditor';

const mockDashboardContext = vi.hoisted(() => ({
    current: {} as Record<string, unknown>,
}));
const mockParams = vi.hoisted(() => ({ current: { mode: 'edit' } }));
// The provider's own mode input, as an embed sets it; undefined: the route's
const providerMode = vi.hoisted(() => ({
    isEditMode: undefined as boolean | undefined,
}));
const mockTiles = vi.hoisted(() => ({
    saved: [{ uuid: 't1' }],
    current: [{ uuid: 't1' }],
}));
const mockFieldsByTile = vi.hoisted(() => ({
    current: {} as Record<string, unknown[]>,
}));
const mockAvailableFilters = vi.hoisted(() => ({
    current: undefined as DashboardAvailableFilters | undefined,
}));

vi.mock('../../providers/Dashboard/useDashboardContext', () => ({
    default: vi.fn((selector) => selector(mockDashboardContext.current)),
}));
vi.mock('react-router', () => ({
    useParams: () => mockParams.current,
}));
vi.mock('../parameters/hooks/useProjectQueryTimezone', () => ({
    useProjectQueryTimezone: () => undefined,
}));
const mockTrack = vi.hoisted(() => vi.fn());
vi.mock('../../providers/Tracking/useTracking', () => ({
    default: () => ({ track: mockTrack }),
}));
// The shipped event: the controls' own events are asserted on their own
const addFilterTracks = () =>
    mockTrack.mock.calls
        .map(([event]) => event)
        .filter(({ name }) => name === EventName.ADD_FILTER_CLICKED);
const CONTROLS_EVENTS: string[] = [
    EventName.DASHBOARD_FILTERS_MOVED,
    EventName.DASHBOARD_FILTER_EDITOR_OPENED,
    EventName.DASHBOARD_FILTER_EDITOR_CLOSED,
    EventName.DASHBOARD_FILTER_EDITOR_SWITCH_ANSWERED,
];
const controlsTracks = () =>
    mockTrack.mock.calls
        .map(([event]) => event)
        .filter(({ name }) => CONTROLS_EVENTS.includes(name));
const tracksOf = (name: EventName) =>
    mockTrack.mock.calls
        .map(([event]) => event)
        .filter((event) => event.name === name);
// Fixed values only: no filter name, label, value, field id or section name
const ALLOWED_STRINGS = new Set([
    'dash-1',
    'pill',
    'add_filter',
    'section_add',
    'apply',
    'cancel',
    'switch',
    'remove',
    'mode_change',
    'discard',
    'withdrawn',
    'drag',
    'editor_section_select',
]);
const expectNoNames = () =>
    controlsTracks().forEach(({ properties }) =>
        Object.values(properties).forEach((value) => {
            if (typeof value === 'string')
                expect(ALLOWED_STRINGS.has(value)).toBe(true);
            else expect(['number', 'boolean']).toContain(typeof value);
        }),
    );

const rule = (id: string, values: string[]): DashboardFilterRule => ({
    id,
    label: undefined,
    operator: FilterOperator.EQUALS,
    target: { fieldId: `orders_${id}`, tableName: 'orders' },
    values,
});

const initialFilters: DashboardFilters = {
    dimensions: [rule('a', ['1']), rule('b', ['2'])],
    metrics: [],
    tableCalculations: [],
};

const statusField: DashboardFilterableField = {
    fieldType: FieldType.DIMENSION,
    type: DimensionType.STRING,
    name: 'status',
    label: 'Status',
    table: 'orders',
    tableLabel: 'Orders',
    sql: '${TABLE}.status',
    hidden: false,
};

// What shipped code holds beside the saved filters: a viewer's own filters
const NO_TEMPORARY_FILTERS: DashboardFilters = {
    dimensions: [],
    metrics: [],
    tableCalculations: [],
};
// The store behind the mounted wrapper, for writes shipped code makes
let currentStore: DashboardStore = createDashboardTestStore();

const revenueField: DashboardFilterableField = {
    fieldType: FieldType.METRIC,
    type: MetricType.SUM,
    name: 'revenue',
    label: 'Revenue',
    table: 'orders',
    tableLabel: 'Orders',
    sql: 'x',
    hidden: false,
};

const latest: {
    filters: DashboardFilters;
    temporaryFilters: DashboardFilters;
    changed: boolean;
} = {
    filters: initialFilters,
    temporaryFilters: NO_TEMPORARY_FILTERS,
    changed: false,
};

// What the dashboard holds when the test starts
const saved = { filters: initialFilters };

// The provider's setters, backed by the store
const storeSetters = (store: DashboardStore) => ({
    setDashboardFilters: (value: SetStateAction<DashboardFilters>) =>
        store.dispatch(
            dashboardFiltersActions.setDashboardFilters(
                typeof value === 'function'
                    ? value(selectDashboardFilters(store.getState()))
                    : value,
            ),
        ),
    setHaveFiltersChanged: (value: SetStateAction<boolean>) =>
        store.dispatch(
            dashboardFiltersActions.setHaveFiltersChanged(
                typeof value === 'function'
                    ? value(selectHaveFiltersChanged(store.getState()))
                    : value,
            ),
        ),
    setDashboardTemporaryFilters: (value: SetStateAction<DashboardFilters>) =>
        store.dispatch(
            dashboardFiltersActions.setTemporaryFilters(
                typeof value === 'function'
                    ? value(selectRawTemporaryFilters(store.getState()))
                    : value,
            ),
        ),
    // As the dashboard provider writes a saved rule, from the saved dashboard
    updateDimensionDashboardFilter: (
        filter: DashboardFilterRule,
        index: number,
        isTemporary: boolean,
        isInEditMode: boolean,
    ) =>
        store.dispatch(
            dashboardFiltersActions.updateFilter({
                filter,
                index,
                isTemporary,
                isInEditMode,
                isFilterSaved: saved.filters.dimensions.some(
                    ({ id }) => id === filter.id,
                ),
                originalFilter: saved.filters.dimensions[index],
                category: 'dimensions',
            }),
        ),
});

const DashboardState: FC<
    PropsWithChildren<{ setters: ReturnType<typeof storeSetters> }>
> = ({ setters, children }) => {
    const dashboardFilters = useDashboardSelector(selectDashboardFilters);
    const haveFiltersChanged = useDashboardSelector(selectHaveFiltersChanged);
    const temporaryFilters = useDashboardSelector(selectRawTemporaryFilters);
    mockDashboardContext.current = {
        setDateZoomGranularity: vi.fn(),
        ...setters,
        filterableFieldsByTileUuid: mockFieldsByTile.current,
        dashboard: { uuid: 'dash-1', tiles: mockTiles.saved },
    };
    latest.filters = dashboardFilters;
    latest.temporaryFilters = temporaryFilters;
    latest.changed = haveFiltersChanged;
    return (
        <MantineProvider>
            <ControlsEditorProvider isEditMode={providerMode.isEditMode}>
                {children}
            </ControlsEditorProvider>
        </MantineProvider>
    );
};

// Real dashboard store behind the mocked dashboard context so edits re-render
const Wrapper: FC<PropsWithChildren> = ({ children }) => {
    const [store] = useState(() =>
        seedDashboardEditState(
            createDashboardTestStore({
                dashboardFilters: saved.filters,
                source: { availableFilters: mockAvailableFilters.current },
            }),
            { dashboardTiles: mockTiles.current } as DashboardEditTestValues,
        ),
    );
    const [setters] = useState(() => storeSetters(store));
    currentStore = store;
    return (
        <DashboardStoreTestProvider store={store}>
            <DashboardState setters={setters}>{children}</DashboardState>
        </DashboardStoreTestProvider>
    );
};

const setup = () => renderHook(() => useControlsEditor(), { wrapper: Wrapper });

// The rule the editor holds, which only Apply puts on the dashboard
const editedRule = (context: ControlsEditorContextValue) => {
    if (context.editingRule === null) throw new Error('expected an edit');
    return context.editingRule;
};

// A write the editor did not make: another tile, tab or pill action
const writeOutsideTheEditor = (
    update: (filters: DashboardFilters) => DashboardFilters,
) =>
    act(() => {
        const context = mockDashboardContext.current as {
            setDashboardFilters: (
                next: (filters: DashboardFilters) => DashboardFilters,
            ) => void;
            setHaveFiltersChanged: (changed: boolean) => void;
        };
        context.setDashboardFilters(update);
        context.setHaveFiltersChanged(true);
    });
const excludeTileFromB = (filters: DashboardFilters): DashboardFilters => ({
    ...filters,
    dimensions: filters.dimensions.map((r) =>
        r.id === 'b' ? { ...r, tileTargets: { t2: false } } : r,
    ),
});

describe('ControlsEditorProvider', () => {
    beforeEach(() => {
        saved.filters = initialFilters;
        latest.filters = initialFilters;
        latest.temporaryFilters = NO_TEMPORARY_FILTERS;
        latest.changed = false;
        mockParams.current = { mode: 'edit' };
        providerMode.isEditMode = undefined;
        mockTiles.current = [{ uuid: 't1' }];
        mockFieldsByTile.current = {};
        mockAvailableFilters.current = undefined;
        mockTrack.mockClear();
    });

    it('holds edits in a draft, which Cancel drops', () => {
        const { result } = setup();
        expect(result.current.editing).toBeNull();

        act(() => result.current.open('a'));
        expect(result.current.editing).toEqual({ filterId: 'a' });
        expect(result.current.isDirty).toBe(false);

        act(() => result.current.updateFilter(rule('a', ['9'])));
        expect(result.current.editingRule?.values).toEqual(['9']);
        // Tiles keep their results until Apply
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
        expect(result.current.isDirty).toBe(true);

        act(() => result.current.discard());
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
        expect(result.current.isEditorOpen).toBe(false);
    });

    it('writes the draft once on Apply and closes', () => {
        const { result } = setup();
        const writes: unknown[] = [];
        const unsubscribe = currentStore.subscribe(() =>
            writes.push(selectDashboardFilters(currentStore.getState())),
        );
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.updateFilter(rule('a', ['8'])));
        expect(writes).toEqual([]);
        act(() => result.current.close());
        unsubscribe();
        // One new set of filters, however many dispatches carried it
        expect(
            new Set(writes.filter((filters) => filters !== initialFilters))
                .size,
        ).toBe(1);
        expect(latest.filters.dimensions[0].values).toEqual(['8']);
        expect(latest.changed).toBe(true);
        expect(result.current.editing).toBeNull();
    });

    it("applies an editor's required filter left with no value as off, for viewers to set", () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        // As the popover writes it: required, its value emptied
        act(() =>
            result.current.updateFilter({ ...rule('a', []), required: true }),
        );
        act(() => result.current.close());
        expect(latest.filters.dimensions[0]).toEqual(
            expect.objectContaining({
                required: true,
                values: [],
                disabled: true,
            }),
        );
        expect(result.current.editing).toBeNull();
    });

    it('writes nothing on Apply of a clean edit', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.close());
        expect(latest.filters).toBe(initialFilters);
        expect(latest.changed).toBe(false);
    });

    describe('mapping', () => {
        const REGION = { fieldId: 'orders_region', tableName: 'orders' };
        const withTargets = (
            values: string[],
            tileTargets: DashboardFilterRule['tileTargets'],
        ): DashboardFilterRule => ({ ...rule('a', values), tileTargets });

        it('is entered from an open filter and keeps its draft', () => {
            const { result } = setup();
            expect(result.current.canChooseTiles).toBe(false);
            act(() => result.current.open('a'));
            expect(result.current.canChooseTiles).toBe(true);
            act(() => result.current.updateFilter(rule('a', ['9'])));
            expect(result.current.isMapping).toBe(false);

            act(() => result.current.startMapping());
            expect(result.current.isMapping).toBe(true);
            expect(result.current.isEditorOpen).toBe(true);
            expect(editedRule(result.current).values).toEqual(['9']);
            expect(latest.filters).toEqual(initialFilters);
        });

        it('is never entered on a new filter with no field', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            act(() => result.current.startMapping());
            expect(result.current.isMapping).toBe(false);
        });

        it('writes tiles to the draft only, and its Apply writes value and tiles once', () => {
            const { result } = setup();
            const writes: unknown[] = [];
            const unsubscribe = currentStore.subscribe(() =>
                writes.push(selectDashboardFilters(currentStore.getState())),
            );
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.startMapping());
            act(() =>
                result.current.updateFilter(withTargets(['9'], { t1: false })),
            );
            expect(writes).toEqual([]);
            expect(latest.filters).toEqual(initialFilters);

            act(() => result.current.close());
            unsubscribe();
            expect(
                new Set(writes.filter((filters) => filters !== initialFilters))
                    .size,
            ).toBe(1);
            expect(latest.filters.dimensions[0]).toEqual(
                withTargets(['9'], { t1: false }),
            );
            expect(result.current.isMapping).toBe(false);
            expect(result.current.editing).toBeNull();
        });

        it('its Cancel puts the tiles back, keeps the value draft and returns to the popover', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.startMapping());
            act(() =>
                result.current.updateFilter(withTargets(['9'], { t1: false })),
            );

            act(() => result.current.cancelMapping());
            expect(result.current.isMapping).toBe(false);
            expect(result.current.isEditorOpen).toBe(true);
            expect(editedRule(result.current)).toEqual(rule('a', ['9']));
            expect(latest.filters).toEqual(initialFilters);
        });

        it('its back arrow keeps the tiles in the draft and returns to the popover', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.startMapping());
            act(() =>
                result.current.updateFilter(withTargets(['9'], { t1: false })),
            );

            act(() => result.current.endMapping());
            expect(result.current.isMapping).toBe(false);
            expect(result.current.isEditorOpen).toBe(true);
            expect(editedRule(result.current)).toEqual(
                withTargets(['9'], { t1: false }),
            );
            expect(latest.filters).toEqual(initialFilters);

            // The popover's Apply then writes them
            act(() => result.current.close());
            expect(latest.filters.dimensions[0]).toEqual(
                withTargets(['9'], { t1: false }),
            );
        });

        const pressEscapeInRow = () => {
            const row = document.createElement('div');
            row.setAttribute('data-controls-editor', '');
            document.body.appendChild(row);
            fireEvent.keyDown(row, { key: 'Escape' });
            row.remove();
        };

        it('ignores a press outside, and Escape never drops its tile changes', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.startMapping());
            act(() =>
                result.current.updateFilter(withTargets(['1'], { t1: false })),
            );

            fireEvent.pointerDown(document.body);
            expect(result.current.isMapping).toBe(true);

            pressEscapeInRow();
            expect(result.current.isMapping).toBe(true);
            expect(editedRule(result.current)).toEqual(
                withTargets(['1'], { t1: false }),
            );
        });

        it('Escape goes back to the popover while nothing changed', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.startMapping());

            pressEscapeInRow();
            expect(result.current.isMapping).toBe(false);
            expect(result.current.isEditorOpen).toBe(true);
            expect(editedRule(result.current)).toEqual(rule('a', ['1']));
        });

        it('Escape first deselects a chip, then cancels', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.startMapping());
            act(() => result.current.setHighlightedFieldId('orders_a'));
            expect(result.current.highlightedFieldId).toBe('orders_a');

            fireEvent.keyDown(document.body, { key: 'Escape' });
            expect(result.current.highlightedFieldId).toBeNull();
            expect(result.current.isMapping).toBe(true);
        });

        it('an added field leaves an Undo of its own that takes it back', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.startMapping());
            act(() => {
                result.current.setHighlightedFieldId('orders_region');
                result.current.applyWithUndo(
                    withTargets(['1'], { t1: REGION }),
                    {
                        kind: 'add',
                        fieldId: 'orders_region',
                        tileCount: 1,
                        replaced: 0,
                        acrossTabs: true,
                    },
                );
            });
            expect(result.current.highlightedFieldId).toBe('orders_region');
            expect(result.current.fieldUndo?.kind).toBe('add');

            act(() => result.current.undoApply());
            expect(editedRule(result.current)).toEqual(rule('a', ['1']));
            expect(result.current.fieldUndo).toBeNull();
        });
    });

    describe('one filter at a time', () => {
        it('a click on the edited pill closes a clean edit and keeps a dirty one', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.open('a'));
            expect(result.current.isEditorOpen).toBe(false);

            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.open('a'));
            expect(result.current.editing).toEqual({ filterId: 'a' });
            expect(result.current.isAsking).toBe(false);
        });

        it('another pill switches a clean edit at once', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.open('b'));
            expect(result.current.editing).toEqual({ filterId: 'b' });
            expect(result.current.isAsking).toBe(false);
        });

        it('another pill asks first while the edit has changes, and keeps the edit', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.open('b'));
            expect(result.current.editing).toEqual({ filterId: 'a' });
            expect(result.current.isAsking).toBe(true);
        });

        it('Apply on the question keeps the edit and opens the pill clicked', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.open('b'));
            act(() => result.current.resolvePending(true));
            expect(latest.filters.dimensions[0].values).toEqual(['9']);
            expect(result.current.editing).toEqual({ filterId: 'b' });
            expect(result.current.isAsking).toBe(false);
            expect(result.current.isDirty).toBe(false);
        });

        it('Discard on the question puts the edit back and opens the pill clicked', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.open('b'));
            act(() => result.current.resolvePending(false));
            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
            expect(result.current.editing).toEqual({ filterId: 'b' });
        });

        it("a parameter control's pill switches a clean edit and asks over a dirty one", () => {
            const { result } = setup();
            const proceed = vi.fn();
            act(() => result.current.open('a'));
            act(() => result.current.requestSwitch(proceed));
            expect(result.current.isEditorOpen).toBe(false);
            expect(proceed).toHaveBeenCalledTimes(1);

            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.requestSwitch(proceed));
            expect(result.current.isAsking).toBe(true);
            expect(proceed).toHaveBeenCalledTimes(1);
            act(() => result.current.resolvePending(true));
            expect(latest.filters.dimensions[0].values).toEqual(['9']);
            expect(result.current.isEditorOpen).toBe(false);
            expect(proceed).toHaveBeenCalledTimes(2);
        });

        it('a new filter with no field has nothing to lose: another pill drops it and opens', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            expect(result.current.isDirty).toBe(false);
            act(() => result.current.open('b'));
            expect(result.current.editing).toEqual({ filterId: 'b' });
            expect(latest.filters).toEqual(initialFilters);
            expect(addFilterTracks()).toHaveLength(0);
        });

        it('a new filter with a field asks first, as Create', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            act(() => result.current.addFirstField(statusField));
            expect(result.current.isDirty).toBe(true);
            act(() => result.current.open('b'));
            expect(result.current.isAsking).toBe(true);
            act(() => result.current.resolvePending(true));
            expect(latest.filters.dimensions).toHaveLength(3);
            expect(addFilterTracks()).toHaveLength(1);
            expect(result.current.editing).toEqual({ filterId: 'b' });
        });

        it("the edited pill's X removes it and ends the edit, undoing its other writes", () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateOtherFilters([rule('b', ['x'])]));
            act(() => result.current.removeFilterById('a'));
            expect(latest.filters.dimensions).toEqual([rule('b', ['2'])]);
            expect(result.current.isEditorOpen).toBe(false);
            expect(result.current.editing).toBeNull();
        });

        it("another pill's X leaves the edit open", () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.removeFilterById('b'));
            expect(latest.filters.dimensions.map((r) => r.id)).toEqual(['a']);
            expect(result.current.editing).toEqual({ filterId: 'a' });
        });

        it('a rule removed from outside closes the editor, and the next pill starts over', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            writeOutsideTheEditor((filters) => ({
                ...filters,
                dimensions: filters.dimensions.filter((r) => r.id !== 'a'),
            }));
            expect(result.current.isEditorOpen).toBe(false);
            act(() => result.current.open('b'));
            expect(result.current.editing).toEqual({ filterId: 'b' });
            expect(result.current.isAsking).toBe(false);
        });

        it('leaving edit mode closes the edit and its question', () => {
            const { result, rerender } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.open('b'));
            mockParams.current = { mode: 'view' };
            rerender();
            expect(result.current.isEditorOpen).toBe(false);
            expect(result.current.isAsking).toBe(false);
            expect(latest.filters.dimensions[0].values).toEqual(['9']);
        });
    });

    it('moves to another filter keeping the edits made so far', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.open('b'));
        act(() => result.current.resolvePending(true));
        expect(result.current.editing).toEqual({ filterId: 'b' });

        act(() => result.current.discard());
        expect(latest.filters.dimensions[0].values).toEqual(['9']);
    });

    it('Add opens a placeholder that stays out of the dashboard filters', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        expect(result.current.isNew).toBe(true);
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.editingRule?.target.fieldId).toBe('');
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('Add from a section opens the placeholder in it, kept once a field is picked', () => {
        const { result } = setup();
        act(() => {
            currentStore.dispatch(
                dashboardEditActions.syncControlSections([
                    { id: 's', name: 'Dates' },
                ]),
            );
        });
        act(() => result.current.openNew('s'));
        expect(result.current.editingRule?.sectionId).toBe('s');
        // Asked for again from another section, the untouched one moves
        act(() => result.current.openNew('t'));
        expect(result.current.editingRule?.sectionId).toBe('t');
        act(() => result.current.openNew('s'));

        act(() => result.current.addFirstField(statusField));
        expect(latest.filters).toEqual(initialFilters);
        act(() => result.current.close());
        expect(latest.filters.dimensions[2].sectionId).toBe('s');
    });

    it("asks first over a dirty edit, then opens the editor on the section's +", () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.openNew('s'));
        expect(result.current.isAsking).toBe(true);
        expect(isNewFilterIn(result.current, ['s'])).toBe(false);

        act(() => result.current.resolvePending(false));
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.editingRule?.sectionId).toBe('s');
        expect(isNewFilterIn(result.current, ['s'])).toBe(true);
        expect(isNewFilterIn(result.current, ['t'])).toBe(false);
    });

    it('drops a section that is gone by the time the first field is picked', () => {
        const { result } = setup();
        act(() => result.current.openNew('gone'));
        act(() => result.current.addFirstField(statusField));
        act(() => result.current.close());
        expect('sectionId' in latest.filters.dimensions[2]).toBe(false);
    });

    it('writes the order with a Section setting change, never with another edit', () => {
        const { result } = setup();
        act(() => {
            currentStore.dispatch(
                dashboardEditActions.syncControlSections([
                    { id: 's', name: 'Dates' },
                ]),
            );
        });
        const orderIds = () =>
            selectControlOrder(currentStore.getState())?.map(({ id }) => id);
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.close());
        expect(orderIds()).toBeUndefined();

        // The section change reaches the dashboard at once, and its order with it
        act(() => result.current.open('a'));
        act(() =>
            result.current.updateFilter({
                ...editedRule(result.current),
                sectionId: 's',
            }),
        );
        expect(orderIds()).toEqual(['b', 's', 'a']);
        expect(latest.filters.dimensions[0].sectionId).toBe('s');
        // Leaving it: right after that section
        act(() => {
            const { sectionId: _left, ...left } = editedRule(result.current);
            result.current.updateFilter(left);
        });
        expect(
            selectOrderedControls(currentStore.getState()).map(
                ({ id, sectionId }) => `${sectionId ?? ''}${id}`,
            ),
        ).toEqual(['b', 's', 'a']);
    });

    describe('section membership is no edit', () => {
        const ids = () =>
            latest.filters.dimensions.map((r) => [r.id, r.sectionId ?? null]);
        // The bar moves a pill, the edited one included, as it always does
        const dragIntoSection = (filterId: string, sectionId: string) =>
            writeOutsideTheEditor((filters) => {
                const moved = filters.dimensions.find((r) => r.id === filterId);
                if (!moved) throw new Error('expected a rule');
                return {
                    ...filters,
                    dimensions: [
                        ...filters.dimensions.filter((r) => r.id !== filterId),
                        { ...moved, sectionId },
                    ],
                };
            });

        it("the Section select's move leaves the edit clean: another pill opens at once", () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    sectionId: 's',
                }),
            );
            // Not pending: on the dashboard while the editor is still open
            expect(latest.filters.dimensions[0].sectionId).toBe('s');
            expect(result.current.isDirty).toBe(false);
            act(() => result.current.open('b'));
            expect(result.current.editing).toEqual({ filterId: 'b' });
            expect(result.current.isAsking).toBe(false);
            expect(latest.filters.dimensions[0].sectionId).toBe('s');
        });

        it("Cancel keeps the Section select's move and undoes the rest", () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['9']),
                    sectionId: 's',
                }),
            );
            expect(result.current.isDirty).toBe(true);
            // A real edit still asks before another pill opens
            act(() => result.current.open('b'));
            expect(result.current.editing).toEqual({ filterId: 'a' });
            expect(result.current.isAsking).toBe(true);
            act(() => result.current.discard());
            expect(latest.filters.dimensions[0]).toEqual({
                ...rule('a', ['1']),
                sectionId: 's',
            });
        });

        it('Cancel on an emptied filter keeps the section it was moved to, in its place', () => {
            saved.filters = {
                ...initialFilters,
                dimensions: [
                    { ...rule('a', ['1']), sectionId: 's1' },
                    rule('b', ['2']),
                ],
            };
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    sectionId: 's2',
                }),
            );
            act(() => result.current.removeLastField('A'));
            act(() => result.current.discard());
            expect(ids()).toEqual([
                ['a', 's2'],
                ['b', null],
            ]);
            expect(latest.filters.dimensions[0].values).toEqual(['1']);
        });

        it("the bar's drag of the edited pill leaves the edit clean, and Cancel keeps it", () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            dragIntoSection('a', 's');
            expect(result.current.isDirty).toBe(false);
            act(() => result.current.open('a'));
            expect(result.current.isEditorOpen).toBe(false);

            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['9']),
                    sectionId: 's',
                }),
            );
            act(() => result.current.discard());
            expect(ids()).toEqual([
                ['b', null],
                ['a', 's'],
            ]);
            expect(latest.filters.dimensions[1].values).toEqual(['1']);
            expect(latest.changed).toBe(true);
        });

        it('Cancel keeps the section of another filter the editor wrote', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateOtherFilters([rule('b', ['x'])]));
            dragIntoSection('b', 's');
            expect(result.current.isDirty).toBe(true);
            act(() => result.current.discard());
            expect(ids()).toEqual([
                ['a', null],
                ['b', 's'],
            ]);
            expect(latest.filters.dimensions[1].values).toEqual(['2']);
        });
    });

    it('closing a placeholder discards it', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.close());
        expect(result.current.isEditorOpen).toBe(false);
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('the first field turns the placeholder into a filter, keeping id and label', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        const placeholder = result.current.editingRule;
        if (!placeholder) throw new Error('expected a placeholder');
        act(() => result.current.updateFilter({ ...placeholder, label: 'S' }));
        expect(latest.filters).toEqual(initialFilters);

        act(() => result.current.addFirstField(statusField));
        expect(result.current.isPlaceholder).toBe(false);
        expect(result.current.isNew).toBe(true);
        const added = result.current.editingRule;
        expect(added?.id).toBe(placeholder.id);
        expect(added?.label).toBe('S');
        expect(added?.target.fieldId).toBe('orders_status');
        expect(latest.filters).toEqual(initialFilters);

        act(() => result.current.discard());
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('a first dimension on a merged-chart tile filters every source through its join key', () => {
        const paymentsStatus = {
            ...statusField,
            name: 'payment_status',
            table: 'payments',
            tableLabel: 'Payments',
        };
        mockFieldsByTile.current = { t1: [statusField, paymentsStatus] };
        mockAvailableFilters.current = {
            savedQueryFilters: { t1: [0, 1] },
            allFilterableFields: [
                statusField,
                paymentsStatus,
            ] as FilterableDimension[],
            allFilterableMetrics: [],
            savedQueryMetricFilters: {},
            hiddenFilterableFieldIds: [],
            sourcesByTile: {
                t1: [
                    {
                        sourceId: 'orders',
                        label: 'Orders',
                        fieldIndexes: [0],
                        hiddenKeyFields: [],
                        joinKeyTargetByFieldId: {},
                        isAvailable: true,
                        hiddenExecutableFieldIds: [],
                    },
                    {
                        sourceId: 'payments',
                        label: 'Payments',
                        fieldIndexes: [1],
                        hiddenKeyFields: [],
                        joinKeyTargetByFieldId: {
                            orders_status: 'payments_payment_status',
                        },
                        isAvailable: true,
                        hiddenExecutableFieldIds: [],
                    },
                ],
            },
        };
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() => result.current.close());

        expect(latest.filters.dimensions[2].tileTargets).toEqual({
            t1: {
                fieldId: 'orders_status',
                tableName: 'orders',
                sources: {
                    orders: { fieldId: 'orders_status', tableName: 'orders' },
                    payments: {
                        fieldId: 'payments_payment_status',
                        tableName: 'payments',
                    },
                },
            },
        });
    });

    it('moving a merged-chart tile to another field leaves no source on the old one', () => {
        const field = (table: string, name: string) => ({
            ...statusField,
            name,
            table,
            tableLabel: table,
        });
        const ordersMonth = field('orders', 'month');
        const ordersCountry = field('orders', 'country');
        const paymentsMonth = field('payments', 'month');
        const paymentsCountry = field('payments', 'country');
        const all = [
            ordersMonth,
            ordersCountry,
            paymentsMonth,
            paymentsCountry,
        ];
        mockFieldsByTile.current = { t1: all };
        mockAvailableFilters.current = {
            savedQueryFilters: { t1: [0, 1, 2, 3] },
            allFilterableFields: all as FilterableDimension[],
            allFilterableMetrics: [],
            savedQueryMetricFilters: {},
            hiddenFilterableFieldIds: [],
            sourcesByTile: {
                t1: [
                    {
                        sourceId: 'orders',
                        label: 'Orders',
                        fieldIndexes: [0, 1],
                        hiddenKeyFields: [],
                        joinKeyTargetByFieldId: {},
                        isAvailable: true,
                        hiddenExecutableFieldIds: [],
                    },
                    {
                        sourceId: 'payments',
                        label: 'Payments',
                        fieldIndexes: [2, 3],
                        hiddenKeyFields: [],
                        joinKeyTargetByFieldId: {
                            orders_month: 'payments_month',
                            orders_country: 'payments_country',
                        },
                        isAvailable: true,
                        hiddenExecutableFieldIds: [],
                    },
                ],
            },
        };
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(ordersMonth));
        const onMonth = editedRule(result.current);
        expect(onMonth.tileTargets?.t1).toEqual(
            expect.objectContaining({
                sources: {
                    orders: { fieldId: 'orders_month', tableName: 'orders' },
                    payments: {
                        fieldId: 'payments_month',
                        tableName: 'payments',
                    },
                },
            }),
        );

        act(() =>
            result.current.updateFilter(
                setTileField(
                    onMonth,
                    { uuid: 't1' } as DashboardTile,
                    { fieldId: 'orders_country', tableName: 'orders' },
                    mockFieldsByTile.current as FieldsByTile,
                ),
            ),
        );

        expect(editedRule(result.current).tileTargets?.t1).toEqual({
            fieldId: 'orders_country',
            tableName: 'orders',
            sources: {
                orders: { fieldId: 'orders_country', tableName: 'orders' },
                payments: {
                    fieldId: 'payments_country',
                    tableName: 'payments',
                },
            },
        });
    });

    it('undoing a clear on a merged-chart tile puts it back as it ran, with no suggestions', () => {
        const field = (table: string) => ({
            ...statusField,
            name: 'a',
            table,
            tableLabel: table,
        });
        const all = [field('orders'), field('payments')];
        mockFieldsByTile.current = { t1: all };
        mockAvailableFilters.current = {
            savedQueryFilters: { t1: [0, 1] },
            allFilterableFields: all as FilterableDimension[],
            allFilterableMetrics: [],
            savedQueryMetricFilters: {},
            hiddenFilterableFieldIds: [],
            sourcesByTile: {
                t1: [
                    {
                        sourceId: 'orders',
                        label: 'Orders',
                        fieldIndexes: [0],
                        hiddenKeyFields: [],
                        joinKeyTargetByFieldId: {},
                        isAvailable: true,
                        hiddenExecutableFieldIds: [],
                    },
                    {
                        sourceId: 'payments',
                        label: 'Payments',
                        fieldIndexes: [1],
                        hiddenKeyFields: [],
                        joinKeyTargetByFieldId: { orders_a: 'payments_a' },
                        isAvailable: true,
                        hiddenExecutableFieldIds: [],
                    },
                ],
            },
        };
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.setHighlightedFieldId('orders_a'));
        act(() =>
            result.current.applyWithUndo(
                { ...rule('a', ['1']), tileTargets: { t1: false } },
                {
                    kind: 'clear',
                    fieldId: 'orders_a',
                    tileCount: 1,
                    replaced: 0,
                    acrossTabs: false,
                },
            ),
        );

        act(() => result.current.undoApply());

        expect(editedRule(result.current)).toEqual(rule('a', ['1']));
    });

    it('a first metric makes a metric filter', () => {
        const revenue = {
            ...statusField,
            fieldType: FieldType.METRIC,
            type: MetricType.SUM,
            name: 'revenue',
            label: 'Revenue',
        } as DashboardFilterableField;
        mockFieldsByTile.current = { t1: [revenue] };
        const { result } = setup();
        act(() => result.current.openNew());
        const placeholder = result.current.editingRule;

        act(() => result.current.addFirstField(revenue));
        expect(result.current.editingRule?.id).toBe(placeholder?.id);
        expect(result.current.isPlaceholder).toBe(false);
        act(() => result.current.close());

        expect(latest.filters.dimensions).toEqual(initialFilters.dimensions);
        expect(latest.filters.metrics).toHaveLength(1);
        expect(latest.filters.metrics[0].id).toBe(placeholder?.id);
        expect(latest.filters.metrics[0].target.fieldId).toBe('orders_revenue');
    });

    it('a first SQL column makes a filter on every SQL chart tile that has it', () => {
        const country: ResultColumn = {
            reference: 'country',
            type: DimensionType.STRING,
        };
        const total: ResultColumn = {
            reference: 'total',
            type: DimensionType.NUMBER,
        };
        const { result } = setup();
        act(() => result.current.openNew());
        const placeholder = result.current.editingRule;
        if (!placeholder) throw new Error('expected a placeholder');
        act(() => result.current.updateFilter({ ...placeholder, label: 'S' }));

        act(() =>
            result.current.addFirstSqlColumn(total, {
                s1: [country, total],
                s2: [country],
                s3: [total],
            }),
        );

        const added = result.current.editingRule;
        if (!added) throw new Error('expected a rule');
        expect(added.id).toBe(placeholder.id);
        expect(added.label).toBe('S');
        expect(added.target).toEqual({
            fieldId: 'total',
            tableName: 'sql_chart',
            isSqlColumn: true,
            fallbackType: DimensionType.NUMBER,
        });
        expect(Object.keys(added.tileTargets ?? {})).toEqual(['s1', 's3']);
        expect(added.disabled).toBe(true);
        expect(result.current.isPlaceholder).toBe(false);
        expect(result.current.isNew).toBe(true);
        expect(latest.changed).toBe(false);

        act(() => result.current.discard());
        expect(latest.filters).toEqual(initialFilters);
    });

    it('a SQL column does nothing once the control has a field', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() =>
            result.current.addFirstSqlColumn(
                { reference: 'total', type: DimensionType.NUMBER },
                {},
            ),
        );
        act(() => result.current.close());

        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[2].target.fieldId).toBe(
            'orders_status',
        );
    });

    it('tracks a new filter once it is kept, never when it is discarded', () => {
        const event = {
            name: EventName.ADD_FILTER_CLICKED,
            properties: { mode: 'edit' },
        };
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        expect(addFilterTracks()).toHaveLength(0);

        // Discarded, removed, or closed with no field: nothing was created
        act(() => result.current.discard());
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() =>
            result.current.removeFilterById(
                result.current.editing?.filterId ?? '',
            ),
        );
        act(() => result.current.openNew());
        act(() => result.current.close());
        expect(addFilterTracks()).toHaveLength(0);

        // Kept with Done, the X or the pill
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() => result.current.close());
        expect(addFilterTracks()).toHaveLength(1);
        expect(addFilterTracks().at(-1)).toEqual(event);

        // Kept by Apply when Add asks first, or on a SQL column
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() => result.current.openNew());
        expect(result.current.isAsking).toBe(true);
        expect(addFilterTracks()).toHaveLength(1);
        act(() => result.current.resolvePending(true));
        expect(addFilterTracks()).toHaveLength(2);
        expect(result.current.isPlaceholder).toBe(true);
        act(() =>
            result.current.addFirstSqlColumn(
                { reference: 'total', type: DimensionType.NUMBER },
                {},
            ),
        );
        act(() => result.current.close());
        expect(addFilterTracks()).toHaveLength(3);
        expect(addFilterTracks().at(-1)).toEqual(event);

        // Reopening and closing a filter that already existed tracks nothing
        const kept = latest.filters.dimensions[2];
        act(() => result.current.open(kept.id));
        act(() => result.current.close());
        expect(addFilterTracks()).toHaveLength(3);
    });

    describe('controls events', () => {
        const base = { dashboardUuid: 'dash-1', filtersCount: 2 };
        const sections = [{ id: 's1', name: 'Dates' }];
        afterEach(() => expectNoNames());

        it('tracks the editor opening from a pill, Add filter and a section', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.close());
            act(() => result.current.openNew());
            act(() => result.current.discard());
            act(() => result.current.openNew('s1'));
            expect(tracksOf(EventName.DASHBOARD_FILTER_EDITOR_OPENED)).toEqual([
                {
                    name: EventName.DASHBOARD_FILTER_EDITOR_OPENED,
                    properties: { ...base, source: 'pill', isNew: false },
                },
                {
                    name: EventName.DASHBOARD_FILTER_EDITOR_OPENED,
                    properties: { ...base, source: 'add_filter', isNew: true },
                },
                {
                    name: EventName.DASHBOARD_FILTER_EDITOR_OPENED,
                    properties: { ...base, source: 'section_add', isNew: true },
                },
            ]);
        });

        it('tracks every way out of the editor once, with its changes', () => {
            const closed = (outcome: string, hadChanges: boolean) => ({
                name: EventName.DASHBOARD_FILTER_EDITOR_CLOSED,
                properties: { ...base, outcome, hadChanges },
            });
            const { result, rerender } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.close());
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['8'])));
            act(() => result.current.discard());
            act(() => result.current.open('a'));
            act(() => result.current.open('b'));
            act(() => result.current.removeFilterById('b'));
            act(() => result.current.open('a'));
            mockParams.current = { mode: 'view' };
            rerender();
            const events = tracksOf(EventName.DASHBOARD_FILTER_EDITOR_CLOSED);
            expect(events).toEqual([
                closed('apply', true),
                closed('cancel', true),
                closed('switch', false),
                closed('remove', false),
                {
                    ...closed('mode_change', false),
                    // b was removed meanwhile
                    properties: {
                        ...closed('mode_change', false).properties,
                        filtersCount: 1,
                    },
                },
            ]);
        });

        it('tracks the switch question once per answer, and Escape withdrawing it', () => {
            const answered = (choice: string) => ({
                name: EventName.DASHBOARD_FILTER_EDITOR_SWITCH_ANSWERED,
                properties: { ...base, choice },
            });
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.open('b'));
            act(() => result.current.resolvePending(true));
            act(() => result.current.updateFilter(rule('b', ['9'])));
            act(() => result.current.open('a'));
            act(() => result.current.resolvePending(false));
            act(() => result.current.updateFilter(rule('a', ['7'])));
            act(() => result.current.open('b'));

            const editor = document.createElement('div');
            editor.setAttribute('data-controls-editor', '');
            document.body.appendChild(editor);
            act(() => {
                fireEvent.keyDown(editor, { key: 'Escape' });
            });
            editor.remove();

            expect(result.current.editing).toEqual({ filterId: 'a' });
            expect(
                tracksOf(EventName.DASHBOARD_FILTER_EDITOR_SWITCH_ANSWERED),
            ).toEqual([
                answered('apply'),
                answered('discard'),
                answered('withdrawn'),
            ]);
            // Both answers closed the edit as a switch; Escape closed nothing
            expect(
                tracksOf(EventName.DASHBOARD_FILTER_EDITOR_CLOSED).map(
                    ({ properties }) => properties.outcome,
                ),
            ).toEqual(['switch', 'switch']);
        });

        it("tracks the Section select's move as it is made, Cancel or Apply", () => {
            const { result } = setup();
            act(() => {
                currentStore.dispatch(
                    dashboardEditActions.syncControlSections(sections),
                );
            });
            const moved = {
                name: EventName.DASHBOARD_FILTERS_MOVED,
                properties: {
                    ...base,
                    method: 'editor_section_select',
                    count: 1,
                    whileEditing: true,
                },
            };
            act(() => result.current.open('a'));
            // A dangling section shows as none: no move
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    sectionId: 'gone',
                }),
            );
            expect(tracksOf(EventName.DASHBOARD_FILTERS_MOVED)).toEqual([]);
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    sectionId: 's1',
                }),
            );
            expect(tracksOf(EventName.DASHBOARD_FILTERS_MOVED)).toEqual([
                moved,
            ]);
            act(() => result.current.discard());

            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['9']),
                    sectionId: 's1',
                }),
            );
            act(() => result.current.close());
            expect(tracksOf(EventName.DASHBOARD_FILTERS_MOVED)).toEqual([
                moved,
            ]);
        });

        it('a new filter created in a section is no move', () => {
            const { result } = setup();
            act(() => result.current.openNew('s1'));
            act(() => result.current.addFirstField(statusField));
            act(() => result.current.close());
            expect(tracksOf(EventName.DASHBOARD_FILTERS_MOVED)).toEqual([]);
        });
    });

    describe('a first field', () => {
        const regionField: DashboardFilterableField = {
            ...statusField,
            name: 'region',
            label: 'Region',
        };
        const tiles = ['t1', 't2', 't3', 't4'].map(
            (uuid) => ({ uuid, properties: {} }) as DashboardTile,
        );
        const start = () => {
            const view = setup();
            act(() => view.result.current.openNew());
            const placeholder = view.result.current.editingRule;
            if (!placeholder) throw new Error('expected a placeholder');
            act(() =>
                view.result.current.updateFilter({
                    ...placeholder,
                    label: 'S',
                }),
            );
            return { ...view, placeholder };
        };

        beforeEach(() => {
            mockTiles.current = tiles;
            mockFieldsByTile.current = {
                t1: [statusField],
                t2: [statusField, regionField],
                t3: [regionField],
                t4: [statusField],
            };
        });

        it('picked in the editor filters every tile that offers it', () => {
            const { result } = start();

            act(() => result.current.addFirstField(statusField));
            act(() => result.current.close());

            const added = latest.filters.dimensions[2];
            expect(added.label).toBe('S');
            expect(
                getFieldCount(
                    added,
                    'orders_status',
                    tiles,
                    mockFieldsByTile.current as FieldsByTile,
                ),
            ).toEqual({ applied: 3, possible: 3 });
        });

        it('picked, it is on every tile with the field in the draft only, and Cancel leaves no rule', () => {
            const { result } = start();

            act(() => result.current.addFirstField(statusField));
            expect(result.current.isPlaceholder).toBe(false);
            const added = result.current.editingRule;
            if (!added) throw new Error('expected a rule');
            expect(
                getFieldCount(
                    added,
                    'orders_status',
                    tiles,
                    mockFieldsByTile.current as FieldsByTile,
                ),
            ).toEqual({ applied: 3, possible: 3 });
            expect(latest.filters).toEqual(initialFilters);

            act(() => result.current.discard());
            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });
    });

    it('Add on an untouched placeholder leaves it open', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        const id = result.current.editing?.filterId;
        act(() => result.current.openNew());
        expect(result.current.editing).toEqual({ filterId: id });
        expect(result.current.isNew).toBe(true);
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.isEditorOpen).toBe(true);
    });

    it('Add leaves a placeholder with a typed label as it is', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        const placeholder = result.current.editingRule;
        if (!placeholder) throw new Error('expected a placeholder');
        act(() => result.current.updateFilter({ ...placeholder, label: 'S' }));

        act(() => result.current.openNew());
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.editing?.filterId).toBe(placeholder.id);
        expect(result.current.editingRule?.label).toBe('S');
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('Add asks first on unapplied edits; Apply keeps them and opens a placeholder', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.setHighlightedFieldId('orders_a'));
        act(() => result.current.setHoveredFieldId('orders_a'));

        act(() => result.current.openNew());
        expect(result.current.isAsking).toBe(true);
        expect(result.current.editing).toEqual({ filterId: 'a' });
        expect(latest.filters.dimensions[0].values).toEqual(['1']);

        act(() => result.current.resolvePending(true));
        expect(result.current.isAsking).toBe(false);
        expect(result.current.isNew).toBe(true);
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.editing?.filterId).not.toBe('a');
        expect(result.current.activeFieldId).toBeNull();
        expect(latest.filters.dimensions[0].values).toEqual(['9']);

        // The snapshot is the dashboard with the kept edit
        act(() => result.current.discard());
        expect(latest.filters.dimensions[0].values).toEqual(['9']);
        expect(latest.changed).toBe(true);
        expect(result.current.isEditorOpen).toBe(false);
    });

    it('Add turns off an empty default value on the filter it closes', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() =>
            result.current.updateFilter({ ...rule('a', []), disabled: false }),
        );
        act(() => result.current.openNew());
        act(() => result.current.resolvePending(true));
        expect(result.current.isPlaceholder).toBe(true);
        expect(latest.filters.dimensions[0].disabled).toBe(true);
    });

    it('Add asks first on unapplied edits; Discard drops them and opens a placeholder in its section', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));

        act(() => result.current.openNew('s1'));
        expect(result.current.isAsking).toBe(true);
        act(() => result.current.resolvePending(false));
        expect(result.current.isAsking).toBe(false);
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.editingRule?.sectionId).toBe('s1');
        expect(latest.filters).toEqual(initialFilters);
    });

    it('Add on a clean edit closes it and opens a placeholder without asking', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.openNew());
        expect(result.current.isAsking).toBe(false);
        expect(result.current.isPlaceholder).toBe(true);
        expect(latest.filters).toEqual(initialFilters);
    });

    describe('a click outside the editor', () => {
        it('closes a clean edit', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            fireEvent.pointerDown(document.body);
            expect(result.current.isEditorOpen).toBe(false);
        });

        it('discards unapplied changes as Cancel does, with no question', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            fireEvent.pointerDown(document.body);
            expect(result.current.isAsking).toBe(false);
            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.filters).toEqual(initialFilters);
            expect(
                tracksOf(EventName.DASHBOARD_FILTER_EDITOR_CLOSED).map(
                    ({ properties }) => properties.outcome,
                ),
            ).toEqual(['cancel']);
        });

        it('leaves the press alone, so what was clicked acts at once', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            fireEvent.pointerDown(document.body);
            expect(fireEvent.mouseDown(document.body)).toBe(true);
        });

        it('discards over a pending switch question too', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            act(() => result.current.open('b'));
            expect(result.current.isAsking).toBe(true);
            fireEvent.pointerDown(document.body);
            expect(result.current.isAsking).toBe(false);
            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.filters).toEqual(initialFilters);
        });
    });

    describe('moving a pill', () => {
        const ids = (filters: DashboardFilters) =>
            filters.dimensions.map(({ id }) => id);

        it('writes the dashboard at once and announces the move', () => {
            const { result } = setup();
            act(() => result.current.moveFilter('b', 'left'));
            expect(ids(latest.filters)).toEqual(['b', 'a']);
            expect(latest.changed).toBe(true);
            expect(document.querySelector('[role="status"]')).toHaveTextContent(
                'orders_b moved before orders_a',
            );

            // At an end nothing moves
            act(() => result.current.moveFilter('b', 'left'));
            expect(ids(latest.filters)).toEqual(['b', 'a']);

            act(() => result.current.moveFilter('b', 'right'));
            expect(document.querySelector('[role="status"]')).toHaveTextContent(
                'orders_b moved after orders_a',
            );
            expect(ids(latest.filters)).toEqual(['a', 'b']);
        });

        it('has no status region outside edit mode', () => {
            mockParams.current = { mode: 'view' };
            setup();
            expect(document.querySelector('[role="status"]')).toBeNull();
        });

        it('is no edit: Cancel keeps it', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.moveFilter('a', 'right'));
            expect(result.current.isDirty).toBe(false);
            act(() => result.current.discard());
            expect(ids(latest.filters)).toEqual(['b', 'a']);
            expect(latest.changed).toBe(true);
        });
    });

    it('Add keeps a new filter that has a field but no label', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        const id = result.current.editing?.filterId;
        act(() => result.current.addFirstField(statusField));
        expect(latest.filters.dimensions).toHaveLength(2);

        act(() => result.current.openNew());
        act(() => result.current.resolvePending(true));
        expect(result.current.isNew).toBe(true);
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.editing?.filterId).not.toBe(id);
        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[2].id).toBe(id);
        expect(latest.filters.dimensions[2].label).toBeUndefined();

        // Discarding the new one leaves the kept one alone
        act(() => result.current.discard());
        expect(latest.filters.dimensions).toHaveLength(3);
    });

    it('Add keeps a new filter that has a field and a label', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        const added = result.current.editingRule;
        if (!added) throw new Error('expected a filter');
        act(() => result.current.updateFilter({ ...added, label: 'S' }));

        act(() => result.current.openNew());
        act(() => result.current.resolvePending(true));
        expect(result.current.isNew).toBe(true);
        expect(result.current.isPlaceholder).toBe(true);
        expect(result.current.editing?.filterId).not.toBe(added.id);
        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[2].label).toBe('S');

        act(() => result.current.discard());
        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[2].label).toBe('S');
    });

    it('opening another filter drops a new control that has no field', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        const placeholder = result.current.editingRule;
        if (!placeholder) throw new Error('expected a placeholder');
        act(() => result.current.updateFilter({ ...placeholder, label: 'S' }));

        act(() => result.current.open('a'));
        expect(result.current.editing).toEqual({ filterId: 'a' });
        expect(result.current.isNew).toBe(false);
        expect(result.current.isPlaceholder).toBe(false);
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('Create on the question keeps a new control that has a field but no label', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));

        act(() => result.current.open('a'));
        act(() => result.current.resolvePending(true));
        expect(result.current.editing).toEqual({ filterId: 'a' });
        expect(result.current.isNew).toBe(false);
        expect(latest.filters.dimensions).toHaveLength(3);

        // The snapshot is the dashboard with the kept control
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.discard());
        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[0].values).toEqual(['1']);
    });

    it('Create on the question keeps a new control that has a field and a label', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        const added = result.current.editingRule;
        if (!added) throw new Error('expected a filter');
        act(() => result.current.updateFilter({ ...added, label: 'S' }));

        act(() => result.current.open('a'));
        act(() => result.current.resolvePending(true));
        expect(result.current.editing).toEqual({ filterId: 'a' });
        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[2].label).toBe('S');

        // Discarding the second edit does not take the kept control with it
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.discard());
        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[0].values).toEqual(['1']);
    });

    describe('writes made outside the editor while it is open', () => {
        it('survive Discard, which only puts the edited rule back', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(rule('a', ['9'])));
            writeOutsideTheEditor(excludeTileFromB);

            act(() => result.current.discard());

            expect(latest.filters.dimensions[0]).toBe(
                initialFilters.dimensions[0],
            );
            expect(latest.filters.dimensions[1].tileTargets).toEqual({
                t2: false,
            });
            // Something else did change, so the dashboard still has to save
            expect(latest.changed).toBe(true);
        });

        it('survive discarding a new control, which only takes that control out', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            act(() => result.current.addFirstField(statusField));
            writeOutsideTheEditor(excludeTileFromB);

            act(() => result.current.discard());

            expect(latest.filters.dimensions.map((r) => r.id)).toEqual([
                'a',
                'b',
            ]);
            expect(latest.filters.dimensions[1].tileTargets).toEqual({
                t2: false,
            });
            expect(latest.changed).toBe(true);
        });

        it('survive Remove, which only takes the edited rule out', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            writeOutsideTheEditor(excludeTileFromB);

            act(() =>
                result.current.removeFilterById(
                    result.current.editing?.filterId ?? '',
                ),
            );

            expect(latest.filters.dimensions).toEqual([
                { ...initialFilters.dimensions[1], tileTargets: { t2: false } },
            ]);
            expect(latest.changed).toBe(true);
        });

        it('close the editor when they take the edited rule away', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            expect(result.current.isEditorOpen).toBe(true);

            writeOutsideTheEditor((filters) => ({
                ...filters,
                dimensions: filters.dimensions.filter((r) => r.id !== 'a'),
            }));

            expect(result.current.editingRule).toBeNull();
            expect(result.current.isEditorOpen).toBe(false);

            // The next open starts over, and the rule that was taken away
            // stays away
            act(() => result.current.open('b'));
            expect(result.current.editing).toEqual({ filterId: 'b' });
            expect(result.current.isEditorOpen).toBe(true);
            expect(latest.filters.dimensions).toEqual([rule('b', ['2'])]);
            expect(latest.changed).toBe(true);
        });

        it('are kept by Add after they took the edited rule away', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    label: 'x',
                }),
            );
            writeOutsideTheEditor((filters) => ({
                ...filters,
                dimensions: filters.dimensions.filter((r) => r.id !== 'a'),
            }));

            act(() => result.current.openNew());

            expect(result.current.isPlaceholder).toBe(true);
            expect(latest.filters.dimensions).toEqual([rule('b', ['2'])]);
            expect(latest.changed).toBe(true);
        });
    });

    it('the first field keeps the editor open on a rule only the draft holds', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        const id = result.current.editing?.filterId;

        act(() => result.current.addFirstField(statusField));
        expect(result.current.isPlaceholder).toBe(false);
        expect(result.current.isEditorOpen).toBe(true);
        expect(result.current.editingRule).toMatchObject({
            id,
            target: { fieldId: 'orders_status' },
        });

        writeOutsideTheEditor((filters) => ({
            ...filters,
            dimensions: filters.dimensions.filter((r) => r.id !== 'b'),
        }));
        expect(latest.filters.dimensions.map((r) => r.id)).toEqual(['a']);
        expect(result.current.isEditorOpen).toBe(true);
        act(() => result.current.close());
        expect(latest.filters.dimensions.map((r) => r.id)).toEqual(['a', id]);
    });

    describe("the editor's own writes to other filters", () => {
        // What adding B as a required alternative of A writes on B
        const asAlternative = (other: DashboardFilterRule) => ({
            ...other,
            requiredGroupId: 'group',
            disabled: true,
            values: [],
        });

        it('are undone by Discard, with the edited rule', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => {
                result.current.updateOtherFilters([
                    asAlternative(initialFilters.dimensions[1]),
                ]);
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    requiredGroupId: 'group',
                });
            });
            expect(latest.filters.dimensions[1].values).toEqual(['2']);
            expect(latest.changed).toBe(false);

            act(() => result.current.discard());

            expect(latest.filters).toEqual(initialFilters);
            expect(latest.filters.dimensions[1]).toBe(
                initialFilters.dimensions[1],
            );
            expect(latest.changed).toBe(false);
        });

        it('offer Discard when they are all the editor changed', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateOtherFilters([
                    asAlternative(initialFilters.dimensions[1]),
                ]),
            );

            expect(result.current.isDirty).toBe(true);
        });

        it('are undone by Remove', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateOtherFilters([
                    asAlternative(initialFilters.dimensions[1]),
                ]),
            );

            act(() =>
                result.current.removeFilterById(
                    result.current.editing?.filterId ?? '',
                ),
            );

            expect(latest.filters.dimensions).toEqual([
                initialFilters.dimensions[1],
            ]);
        });

        it('are undone when a new control with no field is closed', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            act(() =>
                result.current.updateOtherFilters([
                    asAlternative(initialFilters.dimensions[1]),
                ]),
            );

            act(() => result.current.close());

            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });

        it('are kept by Done', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateOtherFilters([
                    asAlternative(initialFilters.dimensions[1]),
                ]),
            );

            act(() => result.current.close());

            expect(latest.filters.dimensions[1].requiredGroupId).toBe('group');
            expect(latest.changed).toBe(true);
        });

        it('leave a rule written from outside the editor alone', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            writeOutsideTheEditor(excludeTileFromB);

            act(() => result.current.discard());

            expect(latest.filters.dimensions[1].tileTargets).toEqual({
                t2: false,
            });
        });

        it('are forgotten once another control opens', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateOtherFilters([
                    asAlternative(initialFilters.dimensions[1]),
                ]),
            );
            act(() => result.current.open('b'));
            act(() => result.current.resolvePending(true));

            act(() => result.current.discard());

            // B is the edited rule now, and it was opened as an alternative
            expect(latest.filters.dimensions[1].requiredGroupId).toBe('group');
        });
    });

    describe('the changed flag on close', () => {
        it('stays off when an edit was put back by hand', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    label: 'x',
                }),
            );
            act(() => result.current.updateFilter(rule('a', ['1'])));

            act(() => result.current.close());

            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });

        it('goes on when closing turns an empty default off', () => {
            saved.filters = {
                ...initialFilters,
                dimensions: [rule('a', []), rule('b', ['2'])],
            };
            const { result } = setup();
            act(() => result.current.open('a'));
            expect(latest.changed).toBe(false);

            act(() => result.current.close());

            expect(latest.filters.dimensions[0].disabled).toBe(true);
            expect(latest.changed).toBe(true);
        });

        // Shipped code raises the flag for a viewer's temporary filter too,
        // with the saved filters as they were
        const raiseForATemporaryFilter = (rerender: () => void) => {
            act(() => {
                currentStore.dispatch(
                    dashboardFiltersActions.setTemporaryFilters({
                        ...NO_TEMPORARY_FILTERS,
                        dimensions: [rule('temporary', ['x'])],
                    }),
                );
            });
            act(() => {
                (
                    mockDashboardContext.current as {
                        setHaveFiltersChanged: (changed: boolean) => void;
                    }
                ).setHaveFiltersChanged(true);
            });
            rerender();
        };

        it('is not lowered when something else raised it while the editor was open', () => {
            const { result, rerender } = setup();
            act(() => result.current.open('a'));
            raiseForATemporaryFilter(rerender);
            expect(latest.changed).toBe(true);

            act(() => result.current.close());

            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(true);
        });

        it('is not lowered by Discard either', () => {
            const { result, rerender } = setup();
            act(() => result.current.open('a'));
            raiseForATemporaryFilter(rerender);

            act(() => result.current.discard());

            expect(latest.changed).toBe(true);
        });

        it('is not lowered when a temporary filter changed after the editor raised it', () => {
            const { result, rerender } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...rule('a', ['1']),
                    label: 'x',
                }),
            );
            raiseForATemporaryFilter(rerender);
            act(() => result.current.updateFilter(rule('a', ['1'])));

            act(() => result.current.close());

            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(true);
        });

        it('stays on when it was on before the control opened', () => {
            const { result } = setup();
            writeOutsideTheEditor((filters) => ({ ...filters }));
            act(() => result.current.open('a'));

            act(() => result.current.close());

            expect(latest.changed).toBe(true);
        });
    });

    it('Apply on the question turns off an empty default on the one it leaves', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() =>
            result.current.updateFilter({ ...rule('a', []), disabled: false }),
        );

        act(() => result.current.open('b'));
        act(() => result.current.resolvePending(true));

        expect(result.current.editing).toEqual({ filterId: 'b' });
        expect(latest.filters.dimensions[0].disabled).toBe(true);
    });

    it('opening the control that is already open changes nothing', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.addWaitingField('orders_region'));

        act(() => result.current.open('a'));

        // Same snapshot, so the edit can still be discarded
        expect(result.current.isDirty).toBe(true);
        expect(result.current.waitingFieldIds).toEqual(['orders_region']);
        act(() => result.current.discard());
        expect(latest.filters).toEqual(initialFilters);
    });

    it('opening the new control that is already open keeps it new', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        const id = result.current.editing?.filterId ?? '';

        act(() => result.current.open(id));

        expect(result.current.isNew).toBe(true);
        expect(result.current.editing).toEqual({ filterId: id });
        // Still a control that Discard drops
        act(() => result.current.discard());
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('drops the waiting fields of a filter when another one opens', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.addWaitingField('orders_region'));

        act(() => result.current.open('b'));
        act(() => result.current.open('a'));

        expect(result.current.waitingFieldIds).toEqual([]);
    });

    it('a first field carries over no setting the placeholder did not have', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() => result.current.close());

        const added = latest.filters.dimensions[2];
        expect(
            [
                'lockedTabUuids',
                'required',
                'requiredGroupId',
                'singleValue',
            ].filter((key) => key in added),
        ).toEqual([]);
    });

    it('discarding a first field leaves the filters and the flag as they were', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        expect(result.current.isDirty).toBe(true);

        act(() => result.current.discard());

        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('removes the edited filter, edits and all', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() =>
            result.current.removeFilterById(
                result.current.editing?.filterId ?? '',
            ),
        );
        expect(latest.filters.dimensions.map((r) => r.id)).toEqual(['b']);
        expect(latest.changed).toBe(true);
        expect(result.current.editing).toBeNull();
    });

    describe('removing the last field', () => {
        const setting: DashboardFilterRule = {
            ...rule('a', ['1']),
            label: 'A',
            required: true,
            singleValue: true,
            tileTargets: { t1: false },
        };
        const openEmptied = (edited: DashboardFilterRule = setting) => {
            const hook = setup();
            act(() => hook.result.current.open('a'));
            act(() => hook.result.current.updateFilter(edited));
            act(() => hook.result.current.setHighlightedFieldId('orders_a'));
            act(() => hook.result.current.addWaitingField('orders_region'));
            act(() => hook.result.current.removeLastField('A'));
            return hook;
        };

        it('leaves the control open and empty, with its id and label', () => {
            const { result } = openEmptied();

            expect(result.current.isEditorOpen).toBe(true);
            expect(result.current.editing).toEqual({ filterId: 'a' });
            expect(result.current.isPlaceholder).toBe(true);
            expect(result.current.isNew).toBe(false);
            expect(result.current.isDirty).toBe(true);
            expect(result.current.editingRule).toEqual({
                id: 'a',
                label: 'A',
                target: { fieldId: '', tableName: '' },
                operator: FilterOperator.EQUALS,
                values: [],
                tileTargets: {},
                disabled: true,
                required: true,
                requiredGroupId: undefined,
                lockedTabUuids: undefined,
            });
            // Only the draft lost it
            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
            expect(result.current.highlightedFieldId).toBeNull();
            expect(result.current.waitingFieldIds).toEqual([]);
        });

        it('takes a label typed while it is empty', () => {
            const { result } = openEmptied();
            const empty = result.current.editingRule;
            if (!empty) throw new Error('expected an empty control');
            act(() => result.current.updateFilter({ ...empty, label: 'B' }));
            expect(result.current.editingRule?.label).toBe('B');
            expect(latest.filters).toEqual(initialFilters);
        });

        it('picking a field keeps the id, the label and the place on the bar', () => {
            const { result } = openEmptied();
            act(() => result.current.addFirstField(statusField));

            expect(result.current.isPlaceholder).toBe(false);
            expect(result.current.editing).toEqual({ filterId: 'a' });
            act(() => result.current.close());
            expect(latest.filters.dimensions.map((r) => r.id)).toEqual([
                'a',
                'b',
            ]);
            const picked = latest.filters.dimensions[0];
            expect(picked.label).toBe('A');
            expect(picked.target.fieldId).toBe('orders_status');
            expect(picked.required).toBe(true);
            // What came with the old field's type is gone
            expect(picked.values ?? []).toEqual([]);
            expect(picked.disabled).toBe(true);
            expect(picked.singleValue).toBeUndefined();
            // The control existed already, so nothing was created
            expect(addFilterTracks()).toHaveLength(0);
        });

        it('a metric picked for a dimension control goes to the metrics', () => {
            const { result } = openEmptied();
            act(() =>
                result.current.addFirstField({
                    fieldType: FieldType.METRIC,
                    type: MetricType.SUM,
                    name: 'revenue',
                    label: 'Revenue',
                    table: 'orders',
                    tableLabel: 'Orders',
                    sql: 'x',
                    hidden: false,
                }),
            );
            act(() => result.current.close());
            expect(latest.filters.dimensions.map((r) => r.id)).toEqual(['b']);
            expect(latest.filters.metrics.map((r) => r.id)).toEqual(['a']);
        });

        it('Discard takes a dimension control that got a metric back among the dimensions', () => {
            const { result } = openEmptied();
            act(() => result.current.addFirstField(revenueField));
            expect(result.current.editingRule?.target.fieldId).toBe(
                'orders_revenue',
            );

            act(() => result.current.discard());

            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });

        it('Discard takes a metric control that got a dimension back among the metrics', () => {
            const metricRule = rule('m', ['9']);
            saved.filters = { ...initialFilters, metrics: [metricRule] };
            const { result } = setup();
            act(() => result.current.open('m'));
            act(() => result.current.removeLastField('Revenue'));
            act(() => result.current.addFirstField(statusField));
            expect(result.current.editingRule?.target.fieldId).toBe(
                'orders_status',
            );

            act(() => result.current.discard());

            expect(latest.filters).toEqual(saved.filters);
            expect(latest.filters.metrics[0]).toBe(metricRule);
            expect(latest.changed).toBe(false);
        });

        it('Remove takes it out of the list it moved to', () => {
            const { result } = openEmptied();
            act(() => result.current.addFirstField(revenueField));

            act(() =>
                result.current.removeFilterById(
                    result.current.editing?.filterId ?? '',
                ),
            );

            expect(latest.filters.metrics).toEqual([]);
            expect(latest.filters.dimensions).toEqual([rule('b', ['2'])]);
        });

        it('carries the locks, and not "required" where no viewer could meet it', () => {
            const { result } = openEmptied({
                ...setting,
                lockedTabUuids: ['tab-1'],
            });
            expect(result.current.editingRule?.lockedTabUuids).toEqual([
                'tab-1',
            ]);
            act(() => result.current.addFirstField(statusField));
            act(() => result.current.close());
            const picked = latest.filters.dimensions[0];
            expect(picked.lockedTabUuids).toEqual(['tab-1']);
            expect(picked.required).toBe(false);
        });

        it('carries the shared rule it was in', () => {
            const { result } = openEmptied({
                ...rule('a', []),
                requiredGroupId: 'group',
            });
            act(() => result.current.addFirstField(statusField));
            act(() => result.current.close());
            expect(latest.filters.dimensions[0].requiredGroupId).toBe('group');
        });

        it('Done with no field drops the control', () => {
            const { result } = openEmptied();
            act(() => result.current.close());

            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.filters.dimensions).toEqual([rule('b', ['2'])]);
            expect(latest.changed).toBe(true);
        });

        it('Discard restores the control as it was opened, field included', () => {
            const { result } = openEmptied();
            act(() => result.current.discard());

            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });

        it('Discard puts it back and keeps what was written outside the editor', () => {
            const { result } = openEmptied();
            writeOutsideTheEditor(excludeTileFromB);
            act(() => result.current.discard());

            expect(latest.filters.dimensions.map((r) => r.id)).toEqual([
                'a',
                'b',
            ]);
            expect(latest.filters.dimensions[0]).toEqual(rule('a', ['1']));
            expect(latest.filters.dimensions[1].tileTargets).toEqual({
                t2: false,
            });
            expect(latest.changed).toBe(true);
        });

        it('Discard undoes its writes to other filters too', () => {
            const { result } = openEmptied();
            act(() =>
                result.current.updateOtherFilters([
                    { ...rule('b', []), disabled: true },
                ]),
            );
            act(() => result.current.discard());

            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });

        it('asks on the pill of another control: Discard puts it back and opens that one', () => {
            const { result } = openEmptied();
            act(() => result.current.open('b'));
            expect(result.current.isAsking).toBe(true);
            act(() => result.current.resolvePending(false));

            expect(result.current.editing).toEqual({ filterId: 'b' });
            expect(result.current.isPlaceholder).toBe(false);
            expect(result.current.emptiedFieldLabel).toBeNull();
            expect(latest.filters).toEqual(initialFilters);
        });

        it('a new control that got a field and lost it leaves nothing on Discard', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            act(() => result.current.addFirstField(statusField));
            act(() => result.current.removeLastField('Status'));
            act(() => result.current.discard());

            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });

        it('keeps no name for a field that was not known', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.removeLastField(null));

            expect(result.current.isPlaceholder).toBe(true);
            expect(result.current.emptiedFieldLabel).toBeNull();
        });

        it('Discard restores it after another field was picked', () => {
            const { result } = openEmptied();
            act(() => result.current.addFirstField(statusField));
            act(() => result.current.discard());
            expect(latest.filters).toEqual(initialFilters);
        });

        it('Apply on the question, or Add, drops it as Remove does', () => {
            const first = openEmptied();
            act(() => first.result.current.open('b'));
            act(() => first.result.current.resolvePending(true));
            expect(first.result.current.editing).toEqual({ filterId: 'b' });
            expect(first.result.current.isPlaceholder).toBe(false);
            expect(latest.filters.dimensions.map((r) => r.id)).toEqual(['b']);
            first.unmount();

            const second = openEmptied();
            act(() => second.result.current.openNew());
            act(() => second.result.current.resolvePending(true));
            expect(second.result.current.isNew).toBe(true);
            expect(second.result.current.editing?.filterId).not.toBe('a');
            expect(latest.filters.dimensions.map((r) => r.id)).toEqual(['b']);
        });

        it('a new control goes back to "pick a field" and is dropped on Done', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            const id = result.current.editing?.filterId;
            act(() => result.current.addFirstField(statusField));
            mockTrack.mockClear();
            act(() => result.current.removeLastField('A'));
            expect(result.current.isPlaceholder).toBe(true);
            expect(latest.filters).toEqual(initialFilters);

            act(() => result.current.addFirstField(statusField));
            expect(result.current.editingRule?.id).toBe(id);
            expect(addFilterTracks()).toHaveLength(0);

            act(() => result.current.removeLastField('A'));
            act(() => result.current.close());
            expect(latest.filters).toEqual(initialFilters);
            expect(latest.changed).toBe(false);
        });

        it('remembers the name of the field it lost until it has one again', () => {
            const { result } = openEmptied();
            expect(result.current.emptiedFieldLabel).toBe('A');

            act(() => result.current.addFirstField(statusField));
            expect(result.current.emptiedFieldLabel).toBeNull();
        });

        it('does nothing on a control with no field yet', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            const before = result.current.editingRule;
            act(() => result.current.removeLastField('A'));
            expect(result.current.editingRule).toBe(before);
        });
    });

    it('closing a new filter keeps it once it has a field, label or not', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.close());
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);

        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() => result.current.close());
        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[2].label).toBeUndefined();
        expect(latest.changed).toBe(true);
        expect(result.current.isEditorOpen).toBe(false);
    });

    it('closing with a default value switched on but empty turns it off', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() =>
            result.current.updateFilter({
                ...rule('a', []),
                disabled: false,
            }),
        );
        act(() => result.current.close());
        expect(latest.filters.dimensions[0].disabled).toBe(true);
        expect(latest.filters.dimensions[0].values).toEqual([]);
    });

    it('keeps an added field waiting until it is removed or another filter opens', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.addWaitingField('orders_region'));
        expect(result.current.waitingFieldIds).toEqual(['orders_region']);
        expect(latest.filters).toEqual(initialFilters);

        act(() => result.current.removeWaitingField('orders_region'));
        expect(result.current.waitingFieldIds).toEqual([]);

        act(() => result.current.addWaitingField('orders_region'));
        act(() => result.current.open('b'));
        expect(result.current.waitingFieldIds).toEqual([]);
    });

    it.each(['close', 'discard'] as const)(
        'a waiting field is gone when the filter is reopened after %s',
        (action) => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.addWaitingField('orders_region'));
            act(() => result.current[action]());

            act(() => result.current.open('a'));
            expect(result.current.waitingFieldIds).toEqual([]);
        },
    );

    it('drops a field that loses its last tile', () => {
        const { result } = setup();
        const peer = { fieldId: 'orders_region', tableName: 'orders' };
        act(() => result.current.open('a'));
        act(() =>
            result.current.updateFilter({
                ...rule('a', ['1']),
                tileTargets: { t1: peer },
            }),
        );
        expect(result.current.waitingFieldIds).toEqual([]);

        act(() => result.current.updateFilter(rule('a', ['1'])));
        expect(result.current.waitingFieldIds).toEqual([]);

        // Back on a tile, it is a field of the filter again
        act(() =>
            result.current.updateFilter({
                ...rule('a', ['1']),
                tileTargets: { t1: peer },
            }),
        );
        expect(result.current.waitingFieldIds).toEqual([]);
    });

    describe('a field that loses its last tile', () => {
        const regionField: DashboardFilterableField = {
            ...statusField,
            name: 'region',
            label: 'Region',
        };
        const status = { fieldId: 'orders_status', tableName: 'orders' };
        const region = { fieldId: 'orders_region', tableName: 'orders' };
        const onStatus = (
            tileTargets: DashboardFilterRule['tileTargets'],
        ): DashboardFilterRule => ({
            ...rule('a', ['1']),
            target: status,
            tileTargets,
        });

        beforeEach(() => {
            mockTiles.current = [{ uuid: 't1' }, { uuid: 't2' }];
            mockFieldsByTile.current = {
                t1: [statusField, regionField],
                t2: [statusField, regionField],
            };
        });

        it('promotes the next field once no tile is on the first one', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(onStatus({ t1: region })));
            act(() => result.current.setHighlightedFieldId('orders_status'));
            act(() =>
                result.current.updateFilter(
                    onStatus({ t1: region, t2: region }),
                ),
            );

            expect(result.current.editingRule?.target).toEqual(region);
            expect(result.current.highlightedFieldId).toBeNull();
        });

        describe('with Undo', () => {
            const APPLY = {
                kind: 'apply' as const,
                fieldId: 'orders_region',
                tileCount: 2,
                replaced: 1,
                acrossTabs: false,
            };
            // Status on t2, Region on t1; then Region on both
            const applyRegionToAll = (result: {
                current: ControlsEditorContextValue;
            }) => {
                act(() => result.current.open('a'));
                act(() =>
                    result.current.updateFilter(onStatus({ t1: region })),
                );
                act(() =>
                    result.current.setHighlightedFieldId('orders_region'),
                );
                act(() =>
                    result.current.applyWithUndo(
                        onStatus({ t1: region, t2: region }),
                        APPLY,
                    ),
                );
            };

            it('puts the rule back as it was, with the field it promoted away, and ends', () => {
                const { result } = setup();
                applyRegionToAll(result);
                expect(result.current.editingRule?.target).toEqual(region);
                expect(result.current.fieldUndo).toEqual(APPLY);

                act(() => result.current.undoApply());
                expect(result.current.editingRule).toEqual(
                    onStatus({ t1: region }),
                );
                expect(result.current.fieldUndo).toBeNull();
            });

            it('ends with any later edit to the rule, and then does nothing', () => {
                const { result } = setup();
                applyRegionToAll(result);
                const edited = {
                    ...(result.current.editingRule as DashboardFilterRule),
                    label: 'Renamed',
                };
                act(() => result.current.updateFilter(edited));
                expect(result.current.fieldUndo).toBeNull();

                act(() => result.current.undoApply());
                expect(result.current.editingRule).toEqual(edited);
            });

            it('outlives a write from outside the editor, which the draft never sees', () => {
                const { result } = setup();
                applyRegionToAll(result);
                writeOutsideTheEditor((filters) => ({
                    ...filters,
                    dimensions: filters.dimensions.map((r) =>
                        r.id === 'a' ? { ...r, label: 'Outside' } : r,
                    ),
                }));
                expect(result.current.fieldUndo).toEqual(APPLY);
            });

            it('ends when another field is clicked, not when the same one is', () => {
                const { result } = setup();
                applyRegionToAll(result);
                act(() =>
                    result.current.setHighlightedFieldId('orders_region'),
                );
                expect(result.current.fieldUndo).toEqual(APPLY);
                act(() =>
                    result.current.setHighlightedFieldId('orders_status'),
                );
                expect(result.current.fieldUndo).toBeNull();
            });

            it('ends when the field is unclicked, either way', () => {
                const { result } = setup();
                applyRegionToAll(result);
                act(() => result.current.setHighlightedFieldId(null));
                expect(result.current.fieldUndo).toBeNull();

                act(() => result.current.undoApply());
                expect(result.current.editingRule?.target).toEqual(region);

                act(() =>
                    result.current.setHighlightedFieldId('orders_region'),
                );
                act(() =>
                    result.current.applyWithUndo(
                        onStatus({ t1: region }),
                        APPLY,
                    ),
                );
                expect(result.current.fieldUndo).toEqual(APPLY);
                act(() => result.current.clearHighlightedField());
                expect(result.current.fieldUndo).toBeNull();
            });

            it('is made only for the clicked field, as the bar is the only one to show it', () => {
                const { result } = setup();
                act(() => result.current.open('a'));
                act(() =>
                    result.current.updateFilter(onStatus({ t1: region })),
                );
                // A tile card's follow-up while nothing is clicked
                act(() =>
                    result.current.applyWithUndo(
                        onStatus({ t1: region, t2: region }),
                        APPLY,
                    ),
                );
                expect(result.current.editingRule?.target).toEqual(region);
                expect(result.current.fieldUndo).toBeNull();
            });

            it('brings back a waiting field the apply put on tiles', () => {
                const { result } = setup();
                act(() => result.current.open('a'));
                act(() => result.current.updateFilter(onStatus(undefined)));
                act(() => result.current.addWaitingField('orders_region'));
                act(() =>
                    result.current.setHighlightedFieldId('orders_region'),
                );
                act(() =>
                    result.current.applyWithUndo(
                        onStatus({ t1: region }),
                        APPLY,
                    ),
                );
                expect(result.current.waitingFieldIds).toEqual([]);

                act(() => result.current.undoApply());
                expect(result.current.editingRule).toEqual(onStatus(undefined));
                expect(result.current.waitingFieldIds).toEqual([
                    'orders_region',
                ]);
            });

            it('is gone on another tab after a this-tab apply, and back on its tab', () => {
                const TAB_1 = { uuid: 'tab-1', name: 'One', order: 0 };
                const TAB_2 = { uuid: 'tab-2', name: 'Two', order: 1 };
                const { result } = setup();
                act(() => {
                    currentStore.dispatch(
                        dashboardEditActions.setActiveTab(TAB_1),
                    );
                });
                applyRegionToAll(result);
                expect(result.current.fieldUndo).toEqual(APPLY);

                act(() => {
                    currentStore.dispatch(
                        dashboardEditActions.setActiveTab(TAB_2),
                    );
                });
                expect(result.current.fieldUndo).toBeNull();
                const written = result.current.editingRule;
                act(() => result.current.undoApply());
                expect(result.current.editingRule).toEqual(written);
            });

            it('stays on every tab after an apply across tabs', () => {
                const TAB_1 = { uuid: 'tab-1', name: 'One', order: 0 };
                const TAB_2 = { uuid: 'tab-2', name: 'Two', order: 1 };
                const { result } = setup();
                act(() => {
                    currentStore.dispatch(
                        dashboardEditActions.setActiveTab(TAB_1),
                    );
                });
                act(() => result.current.open('a'));
                act(() =>
                    result.current.updateFilter(onStatus({ t1: region })),
                );
                act(() =>
                    result.current.setHighlightedFieldId('orders_region'),
                );
                const ACROSS = { ...APPLY, acrossTabs: true };
                act(() =>
                    result.current.applyWithUndo(
                        onStatus({ t1: region, t2: region }),
                        ACROSS,
                    ),
                );
                act(() => {
                    currentStore.dispatch(
                        dashboardEditActions.setActiveTab(TAB_2),
                    );
                });
                expect(result.current.fieldUndo).toEqual(ACROSS);
            });

            it('is not kept for a clear that promoted its field away, which unclicks it', () => {
                const { result } = setup();
                act(() => result.current.open('a'));
                act(() =>
                    result.current.updateFilter(onStatus({ t1: region })),
                );
                act(() =>
                    result.current.setHighlightedFieldId('orders_status'),
                );
                const CLEAR = {
                    kind: 'clear' as const,
                    fieldId: 'orders_status',
                    tileCount: 1,
                    replaced: 0,
                    acrossTabs: false,
                };
                // Status off its last tile: Region is promoted
                act(() =>
                    result.current.applyWithUndo(
                        onStatus({ t1: region, t2: false }),
                        CLEAR,
                    ),
                );
                expect(result.current.editingRule?.target).toEqual(region);

                // Promotion unclicks Status: no bar is left to show Undo
                expect(result.current.highlightedFieldId).toBeNull();
                expect(result.current.fieldUndo).toBeNull();
            });

            it('takes back a clear', () => {
                const { result } = setup();
                act(() => result.current.open('a'));
                act(() =>
                    result.current.updateFilter(onStatus({ t1: region })),
                );
                act(() =>
                    result.current.setHighlightedFieldId('orders_region'),
                );
                const CLEAR = {
                    kind: 'clear' as const,
                    fieldId: 'orders_region',
                    tileCount: 1,
                    replaced: 0,
                    acrossTabs: false,
                };
                act(() =>
                    result.current.applyWithUndo(
                        onStatus({ t1: false }),
                        CLEAR,
                    ),
                );
                act(() =>
                    result.current.setHighlightedFieldId('orders_region'),
                );
                expect(result.current.fieldUndo).toEqual(CLEAR);

                act(() => result.current.undoApply());
                expect(result.current.editingRule).toEqual(
                    onStatus({ t1: region }),
                );
                expect(result.current.fieldUndo).toBeNull();
            });

            it('ends when a waiting field is removed, so Undo cannot bring it back', () => {
                const { result } = setup();
                act(() => result.current.open('a'));
                act(() => result.current.updateFilter(onStatus(undefined)));
                act(() => result.current.addWaitingField('orders_region'));
                act(() =>
                    result.current.setHighlightedFieldId('orders_status'),
                );
                act(() =>
                    result.current.applyWithUndo(onStatus({ t1: false }), {
                        kind: 'clear',
                        fieldId: 'orders_status',
                        tileCount: 1,
                        replaced: 0,
                        acrossTabs: false,
                    }),
                );
                expect(result.current.fieldUndo).not.toBeNull();

                act(() => result.current.removeWaitingField('orders_region'));
                expect(result.current.fieldUndo).toBeNull();
                act(() => result.current.undoApply());
                expect(result.current.waitingFieldIds).toEqual([]);
            });

            describe('a clicked field a clear took off its last tile', () => {
                const CLEAR_REGION = {
                    kind: 'clear' as const,
                    fieldId: 'orders_region',
                    tileCount: 1,
                    replaced: 0,
                    acrossTabs: false,
                };
                const clearRegion = (result: {
                    current: ControlsEditorContextValue;
                }) => {
                    act(() => result.current.open('a'));
                    act(() =>
                        result.current.updateFilter(onStatus({ t1: region })),
                    );
                    act(() =>
                        result.current.setHighlightedFieldId('orders_region'),
                    );
                    act(() =>
                        result.current.applyWithUndo(
                            onStatus({ t1: false }),
                            CLEAR_REGION,
                        ),
                    );
                };

                it('is never clicked when it is not a field of the filter', () => {
                    const { result } = setup();
                    act(() => result.current.open('a'));
                    act(() =>
                        result.current.setHighlightedFieldId('orders_region'),
                    );
                    expect(result.current.highlightedFieldId).toBeNull();
                });

                it('stays clicked while its undo lives, and is no field once it ends', () => {
                    const { result } = setup();
                    clearRegion(result);
                    expect(result.current.highlightedFieldId).toBe(
                        'orders_region',
                    );
                    expect(result.current.activeFieldId).toBe('orders_region');

                    act(() =>
                        result.current.updateFilter({
                            ...(result.current
                                .editingRule as DashboardFilterRule),
                            values: ['2'],
                        }),
                    );
                    expect(result.current.fieldUndo).toBeNull();
                    expect(result.current.highlightedFieldId).toBeNull();
                    expect(result.current.activeFieldId).toBeNull();
                });

                it('is not clicked again when it comes back as a waiting field', () => {
                    const { result } = setup();
                    clearRegion(result);
                    act(() =>
                        result.current.updateFilter({
                            ...(result.current
                                .editingRule as DashboardFilterRule),
                            values: ['2'],
                        }),
                    );
                    act(() => result.current.addWaitingField('orders_region'));
                    expect(result.current.waitingFieldIds).toContain(
                        'orders_region',
                    );
                    expect(result.current.highlightedFieldId).toBeNull();
                });

                it('is hidden on another tab and back with its live undo', () => {
                    const TAB_1 = { uuid: 'tab-1', name: 'One', order: 0 };
                    const TAB_2 = { uuid: 'tab-2', name: 'Two', order: 1 };
                    const { result } = setup();
                    act(() => {
                        currentStore.dispatch(
                            dashboardEditActions.setActiveTab(TAB_1),
                        );
                    });
                    clearRegion(result);
                    act(() => {
                        currentStore.dispatch(
                            dashboardEditActions.setActiveTab(TAB_2),
                        );
                    });
                    expect(result.current.highlightedFieldId).toBeNull();

                    act(() => {
                        currentStore.dispatch(
                            dashboardEditActions.setActiveTab(TAB_1),
                        );
                    });
                    expect(result.current.fieldUndo).toEqual(CLEAR_REGION);
                    expect(result.current.highlightedFieldId).toBe(
                        'orders_region',
                    );
                });
            });

            it('ends when the editor writes another filter', () => {
                const { result } = setup();
                applyRegionToAll(result);
                act(() =>
                    result.current.updateOtherFilters([
                        { ...rule('b', ['2']), label: 'Other' },
                    ]),
                );
                expect(result.current.fieldUndo).toBeNull();
            });

            it('ends once another control opens, and Undo does nothing there', () => {
                const { result } = setup();
                applyRegionToAll(result);
                const written = result.current.editingRule;
                act(() => result.current.open('b'));
                act(() => result.current.resolvePending(true));
                expect(result.current.fieldUndo).toBeNull();

                act(() => result.current.undoApply());
                expect(
                    latest.filters.dimensions.find((r) => r.id === 'a'),
                ).toEqual(written);
            });

            it('ends when the editor closes', () => {
                const { result } = setup();
                applyRegionToAll(result);
                act(() => result.current.close());
                expect(result.current.fieldUndo).toBeNull();
            });

            it('is not offered for a press that changed nothing', () => {
                const { result } = setup();
                applyRegionToAll(result);
                act(() => result.current.undoApply());
                act(() =>
                    result.current.applyWithUndo(
                        result.current.editingRule as DashboardFilterRule,
                        APPLY,
                    ),
                );
                expect(result.current.fieldUndo).toBeNull();
            });
        });

        it('leaves a first field that was already on no tile alone', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter(
                    onStatus({ t1: false, t2: region }),
                ),
            );
            act(() =>
                result.current.updateFilter({
                    ...onStatus({ t1: false, t2: region }),
                    label: 'Renamed',
                }),
            );

            expect(result.current.editingRule?.target).toEqual(status);
        });

        it('keeps the first field when it is the only one', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter(onStatus({ t1: false, t2: false })),
            );

            expect(result.current.editingRule?.target).toEqual(status);
        });

        it('does not bring back a waiting field once it was on a tile', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(onStatus(undefined)));
            act(() => result.current.addWaitingField('orders_region'));
            expect(result.current.waitingFieldIds).toEqual(['orders_region']);

            act(() => result.current.updateFilter(onStatus({ t1: region })));
            act(() => result.current.updateFilter(onStatus(undefined)));

            expect(result.current.waitingFieldIds).toEqual([]);
        });
    });

    it('the hovered field wins over the highlighted one', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.setHighlightedFieldId('orders_a'));
        expect(result.current.activeFieldId).toBe('orders_a');
        act(() => result.current.setHoveredFieldId('y'));
        expect(result.current.activeFieldId).toBe('y');
        act(() => result.current.close());
        expect(result.current.activeFieldId).toBeNull();
    });

    it('unclicking a field drops its hover too, and leaves another hover alone', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        // The pointer is still on the card that was clicked
        act(() => result.current.setHoveredFieldId('x'));
        act(() => result.current.setHighlightedFieldId('x'));
        act(() => result.current.clearHighlightedField());
        expect(result.current.highlightedFieldId).toBeNull();
        expect(result.current.hoveredFieldId).toBeNull();
        expect(result.current.activeFieldId).toBeNull();

        act(() => result.current.setHighlightedFieldId('x'));
        act(() => result.current.setHoveredFieldId('y'));
        act(() => result.current.clearHighlightedField());
        expect(result.current.highlightedFieldId).toBeNull();
        expect(result.current.hoveredFieldId).toBe('y');
    });

    it('closes when the dashboard leaves edit mode', () => {
        const { result, rerender } = setup();
        act(() => result.current.open('a'));
        mockParams.current = { mode: 'view' };
        rerender();
        expect(result.current.editing).toBeNull();
    });

    it('keeps a new filter whose label is written in the same event as close', () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        const added = result.current.editingRule;
        if (!added) throw new Error('expected a filter');

        // Enter in the label input: the pending label, then close, with no render between
        act(() => {
            result.current.updateFilter({ ...added, label: 'S' });
            result.current.close();
        });

        expect(latest.filters.dimensions).toHaveLength(3);
        expect(latest.filters.dimensions[2].label).toBe('S');
        expect(result.current.isEditorOpen).toBe(false);
    });

    it('keeps every callback stable across edits, hovers and other controls', () => {
        const { result } = setup();
        const callbacks = () =>
            Object.fromEntries(
                Object.entries(result.current).filter(
                    ([, value]) => typeof value === 'function',
                ),
            );
        const initial = callbacks();
        expect(Object.keys(initial)).toHaveLength(24);
        expect(initial).toHaveProperty('endMapping');
        expect(initial).toHaveProperty('updateOtherFilters');
        // A pill hover marks tiles only; nothing in the editor follows it
        expect(initial).not.toHaveProperty('setHoveredFilterId');
        expect(initial).toHaveProperty('removeLastField');
        expect(initial).toHaveProperty('addFirstSqlColumn');
        expect(initial).toHaveProperty('clearHighlightedField');
        expect(initial).not.toHaveProperty('clearFields');
        expect(initial).not.toHaveProperty('addFirstFieldOnTile');

        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.updateOtherFilters([rule('b', ['8'])]));
        act(() => result.current.setHoveredFieldId('orders_a'));
        act(() => result.current.setHighlightedFieldId('orders_a'));
        act(() => result.current.clearHighlightedField());

        const changed = Object.entries(callbacks())
            .filter(([name, callback]) => callback !== initial[name])
            .map(([name]) => name);
        expect(changed).toEqual([]);
    });

    it('re-renders below a selector only when its slice changes', () => {
        const renders = { whole: 0, sliced: 0 };
        const editor: { current: ControlsEditorContextValue | null } = {
            current: null,
        };
        // A bailed-out consumer never reaches its children
        const Probe: FC<{ name: 'whole' | 'sliced' }> = ({ name }) => {
            renders[name] += 1;
            return null;
        };
        const Whole: FC = () => {
            editor.current = useControlsEditor();
            return <Probe name="whole" />;
        };
        const Sliced: FC = () => {
            useControlsEditorSelector((c) => c.editing);
            useControlsEditorSelector((c) => c.updateFilter);
            return <Probe name="sliced" />;
        };
        render(
            <Wrapper>
                <Whole />
                <Sliced />
            </Wrapper>,
        );
        const current = () => {
            if (editor.current === null) throw new Error('not rendered');
            return editor.current;
        };

        act(() => current().open('a'));
        const afterOpen = { ...renders };
        expect(afterOpen.sliced).toBe(2);

        act(() => current().setHoveredFieldId('orders_a'));
        act(() => current().setHighlightedFieldId('orders_a'));
        act(() => current().updateFilter({ ...rule('a', ['1']), label: 'A' }));

        expect(renders.sliced).toBe(afterOpen.sliced);
        expect(renders.whole).toBe(afterOpen.whole + 3);
    });

    describe('an edit put back by hand', () => {
        // As a saved dashboard arrives: JSON has no undefined
        const asSaved = (filters: DashboardFilters): DashboardFilters =>
            JSON.parse(JSON.stringify(filters));

        it('leaves nothing changed after a lock is switched on and off', () => {
            saved.filters = asSaved(initialFilters);
            const savedA = saved.filters.dimensions[0];
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...savedA,
                    lockedTabUuids: ['tab-1'],
                }),
            );
            act(() =>
                result.current.updateFilter({
                    ...savedA,
                    lockedTabUuids: undefined,
                }),
            );
            expect(result.current.isDirty).toBe(false);

            act(() => result.current.close());
            expect(latest.changed).toBe(false);
        });

        const leaveOutAndPutBack = (
            onTile: DashboardFilterRule,
            tile: DashboardTile,
            updateFilter: (next: DashboardFilterRule) => void,
        ) => {
            const fields = mockFieldsByTile.current as FieldsByTile;
            const leftOut = setTileField(onTile, tile, null, fields);
            act(() => updateFilter(leftOut));
            act(() =>
                updateFilter(
                    setTileField(leftOut, tile, onTile.target, fields),
                ),
            );
        };
        const statusTarget = { fieldId: 'orders_status', tableName: 'orders' };

        it('leaves nothing changed after a tile is left out and put back', () => {
            const onTile = {
                ...rule('status', ['x']),
                target: statusTarget,
                tileTargets: { t1: statusTarget, t2: statusTarget },
            };
            saved.filters = asSaved({
                ...initialFilters,
                dimensions: [onTile],
            });
            mockTiles.current = [{ uuid: 't1' }, { uuid: 't2' }];
            mockFieldsByTile.current = {
                t1: [statusField],
                t2: [statusField],
            };
            const { result } = setup();
            act(() => result.current.open('status'));
            leaveOutAndPutBack(
                onTile,
                mockTiles.current[0] as DashboardTile,
                result.current.updateFilter,
            );
            expect(result.current.isDirty).toBe(false);

            act(() => result.current.close());
            expect(latest.changed).toBe(false);
        });

        // Tabs apply a rule with no tile targets everywhere, so losing the last
        // entry is a change even when it only said the default
        it('sees a tile put back that leaves the rule with no tile targets as a change', () => {
            const onTile = {
                ...rule('status', ['x']),
                target: statusTarget,
                tileTargets: { t1: statusTarget },
            };
            saved.filters = asSaved({
                ...initialFilters,
                dimensions: [onTile],
            });
            mockFieldsByTile.current = { t1: [statusField] };
            const { result } = setup();
            act(() => result.current.open('status'));
            leaveOutAndPutBack(
                onTile,
                mockTiles.current[0] as DashboardTile,
                result.current.updateFilter,
            );
            expect(result.current.isDirty).toBe(true);

            act(() => result.current.close());
            expect(latest.changed).toBe(true);
        });

        it('leaves nothing changed after a tab is unlocked and locked again', () => {
            saved.filters = asSaved({
                ...initialFilters,
                dimensions: [
                    { ...rule('a', ['1']), lockedTabUuids: ['t1', 't2'] },
                ],
            });
            const savedA = saved.filters.dimensions[0];
            // What the pill and "Viewer access" write for tab t1
            const toggleLockOnT1 = (
                filterRule: DashboardFilterRule,
                isLocked: boolean,
            ) => {
                const toggle = getFilterLockToggle(filterRule, {
                    isLocked,
                    hasTabs: true,
                    activeTabUuid: 't1',
                    dashboardUuid: 'dashboard',
                });
                if (toggle === null) throw new Error('No lock key');
                return toggle.filterRule;
            };
            const unlocked = toggleLockOnT1(savedA, true);
            const relocked = toggleLockOnT1(unlocked, false);
            expect(relocked.lockedTabUuids).toEqual(['t2', 't1']);

            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(unlocked));
            act(() => result.current.updateFilter(relocked));
            expect(result.current.isDirty).toBe(false);

            act(() => result.current.close());
            expect(latest.changed).toBe(false);
        });

        // The editor's "Required" switch, with the shipped disabled rule
        const switchRequired = (
            from: DashboardFilterRule,
            savedRule: DashboardFilterRule,
            checked: boolean,
        ) =>
            getFilterRuleWithDisabledState(
                getFilterRuleWithRequired(
                    FilterType.STRING,
                    statusField,
                    from,
                    savedRule,
                    checked,
                    savedRule,
                ),
                true,
            );

        it('leaves nothing changed after "Required" is switched on and off', () => {
            saved.filters = asSaved({
                ...initialFilters,
                dimensions: [{ ...rule('a', []), disabled: true }],
            });
            const savedA = saved.filters.dimensions[0];
            const required = switchRequired(savedA, savedA, true);
            const notRequired = switchRequired(required, savedA, false);
            expect(notRequired.required).toBe(false);

            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(required));
            act(() => result.current.updateFilter(notRequired));
            expect(result.current.isDirty).toBe(false);

            act(() => result.current.close());
            expect(latest.changed).toBe(false);
        });

        it('keeps the default value when "Required" is switched on and off', () => {
            saved.filters = asSaved({
                ...initialFilters,
                dimensions: [
                    { ...rule('a', ['credit_card']), disabled: false },
                ],
            });
            const savedA = saved.filters.dimensions[0];
            const required = switchRequired(savedA, savedA, true);
            expect(required.values).toEqual(['credit_card']);
            const notRequired = switchRequired(required, savedA, false);
            expect(notRequired.values).toEqual(['credit_card']);
            expect(notRequired.disabled).toBe(false);

            const { result } = setup();
            act(() => result.current.open('a'));
            act(() => result.current.updateFilter(required));
            act(() => result.current.updateFilter(notRequired));
            expect(result.current.isDirty).toBe(false);
        });

        // Tabs apply a rule with no tile targets everywhere, but one with empty
        // tile targets only where a tile has its field
        it('sees a rule saved with empty tile targets that loses them as a change', () => {
            const onTile = {
                ...rule('status', ['x']),
                target: { fieldId: 'orders_status', tableName: 'orders' },
                tileTargets: {},
            };
            saved.filters = asSaved({
                ...initialFilters,
                dimensions: [onTile],
            });
            expect(saved.filters.dimensions[0].tileTargets).toEqual({});
            mockFieldsByTile.current = { t1: [statusField] };
            const tile = mockTiles.current[0] as DashboardTile;
            const { result } = setup();
            act(() => result.current.open('status'));
            const leftOut = setTileField(
                saved.filters.dimensions[0],
                tile,
                null,
                mockFieldsByTile.current as FieldsByTile,
            );
            act(() => result.current.updateFilter(leftOut));
            const putBack = setTileField(
                leftOut,
                tile,
                onTile.target,
                mockFieldsByTile.current as FieldsByTile,
            );
            expect(putBack).not.toHaveProperty('tileTargets');
            act(() => result.current.updateFilter(putBack));
            expect(result.current.isDirty).toBe(true);

            act(() => result.current.close());
            expect(latest.changed).toBe(true);
        });

        it('still sees a lock moved to another tab as a change', () => {
            saved.filters = asSaved({
                ...initialFilters,
                dimensions: [{ ...rule('a', ['1']), lockedTabUuids: ['t1'] }],
            });
            const savedA = saved.filters.dimensions[0];
            const { result } = setup();
            act(() => result.current.open('a'));
            act(() =>
                result.current.updateFilter({
                    ...savedA,
                    lockedTabUuids: ['t2'],
                }),
            );
            expect(result.current.isDirty).toBe(true);

            act(() => result.current.close());
            expect(latest.changed).toBe(true);
        });
    });

    describe('link prompts', () => {
        it('a tile is new until the dashboard that holds it is saved', () => {
            mockTiles.current = [{ uuid: 't1' }, { uuid: 't2' }];
            const { result } = setup();
            expect(result.current.newTileUuids).toEqual(['t2']);
            mockTiles.current = [{ uuid: 't1' }];
        });

        it('remembers skipped prompts until edit mode ends', () => {
            const { result, rerender } = setup();
            act(() => result.current.dismissLink('t2', 'a'));
            expect(result.current.dismissedLinks).toEqual(['t2|a']);
            mockParams.current = { mode: 'view' };
            rerender();
            expect(result.current.dismissedLinks).toEqual([]);
        });
    });
});

// What the value input writes once a viewer picks a value
const withValue = (filterRule: DashboardFilterRule): DashboardFilterRule => ({
    ...filterRule,
    values: ['done'],
    disabled: false,
});

describe('ControlsEditorProvider in view mode', () => {
    beforeEach(() => {
        saved.filters = initialFilters;
        latest.filters = initialFilters;
        latest.temporaryFilters = NO_TEMPORARY_FILTERS;
        latest.changed = false;
        mockParams.current = { mode: 'view' };
        providerMode.isEditMode = undefined;
        mockTiles.current = [{ uuid: 't1' }];
        mockFieldsByTile.current = {};
        mockTrack.mockClear();
    });

    it("adds a viewer's filter to the temporary filters, never the saved ones", () => {
        const { result } = setup();
        expect(result.current.isViewer).toBe(true);
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));

        expect(latest.filters).toEqual(initialFilters);
        expect(latest.temporaryFilters).toEqual(NO_TEMPORARY_FILTERS);
        const added = result.current.editingRule;
        if (!added) throw new Error('expected a rule');
        expect(added.target.fieldId).toBe('orders_status');
        // No value yet: "any value", as the shipped popover writes it
        expect(added.disabled).toBe(true);

        act(() => result.current.updateFilter(withValue(added)));
        act(() => result.current.close());
        expect(latest.temporaryFilters.dimensions).toHaveLength(1);
        expect(mockTrack).toHaveBeenCalledWith({
            name: EventName.ADD_FILTER_CLICKED,
            properties: { mode: 'viewer' },
        });
    });

    it("tracks none of the editor's events for a viewer", () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() =>
            result.current.updateFilter(withValue(editedRule(result.current))),
        );
        act(() => result.current.close());
        act(() =>
            result.current.open(latest.temporaryFilters.dimensions[0].id),
        );
        act(() => result.current.discard());
        expect(controlsTracks()).toEqual([]);
        expect(addFilterTracks()).toHaveLength(1);
    });

    it("keeps a viewer's new filter left with no value on Apply, as any value", () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        expect(latest.temporaryFilters.dimensions).toHaveLength(0);

        act(() => result.current.close());
        expect(latest.temporaryFilters.dimensions).toEqual([
            expect.objectContaining({ disabled: true }),
        ]);
        expect(latest.filters).toEqual(initialFilters);
        expect(result.current.editing).toBeNull();
        expect(addFilterTracks()).toHaveLength(1);
    });

    it("adds a viewer's filter on a SQL column to the temporary filters", () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() =>
            result.current.addFirstSqlColumn(
                { reference: 'total', type: DimensionType.NUMBER },
                { s1: [{ reference: 'total', type: DimensionType.NUMBER }] },
            ),
        );

        expect(latest.filters).toEqual(initialFilters);
        expect(latest.temporaryFilters).toEqual(NO_TEMPORARY_FILTERS);
        const added = result.current.editingRule;
        if (!added) throw new Error('expected a rule');
        expect(added.target).toEqual(
            expect.objectContaining({ fieldId: 'total', isSqlColumn: true }),
        );
        // No value yet: "any value", as the shipped popover writes it
        expect(added.disabled).toBe(true);

        act(() => result.current.updateFilter(withValue(added)));
        act(() => result.current.close());
        expect(latest.temporaryFilters.dimensions).toHaveLength(1);
        expect(mockTrack).toHaveBeenCalledWith({
            name: EventName.ADD_FILTER_CLICKED,
            properties: { mode: 'viewer' },
        });
    });

    it("discarding a viewer's new filter leaves nothing behind", () => {
        const { result } = setup();
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));

        act(() => result.current.discard());
        expect(latest.temporaryFilters).toEqual(NO_TEMPORARY_FILTERS);
        expect(latest.changed).toBe(false);
        expect(result.current.isEditorOpen).toBe(false);
        expect(addFilterTracks()).toHaveLength(0);
    });

    const seedOwn = (rules: DashboardFilterRule[]) =>
        act(() => {
            currentStore.dispatch(
                dashboardFiltersActions.setTemporaryFilters({
                    ...NO_TEMPORARY_FILTERS,
                    dimensions: rules,
                }),
            );
        });

    it('discarding a new filter leaves their other filters and closes the editor', () => {
        const { result } = setup();
        seedOwn([rule('own', ['x'])]);
        act(() => result.current.openNew());
        act(() => result.current.addFirstField(statusField));
        act(() => result.current.discard());
        expect(latest.temporaryFilters.dimensions.map((r) => r.id)).toEqual([
            'own',
        ]);
        expect(result.current.isEditorOpen).toBe(false);
    });

    it('the X of their edited filter removes it and closes the editor', () => {
        const { result } = setup();
        seedOwn([rule('one', ['x']), rule('two', ['y'])]);
        act(() => result.current.open('one'));
        act(() => result.current.removeFilterById('one'));
        expect(latest.temporaryFilters.dimensions.map((r) => r.id)).toEqual([
            'two',
        ]);
        expect(result.current.isEditorOpen).toBe(false);
    });

    it("edits, puts back and removes a viewer's own filter", () => {
        const own = rule('own', ['x']);
        const { result } = setup();
        act(() => {
            currentStore.dispatch(
                dashboardFiltersActions.setTemporaryFilters({
                    ...NO_TEMPORARY_FILTERS,
                    dimensions: [own],
                }),
            );
        });
        act(() => result.current.open('own'));
        act(() => result.current.updateFilter(rule('own', ['y'])));
        expect(latest.temporaryFilters.dimensions[0].values).toEqual(['x']);
        expect(result.current.isDirty).toBe(true);

        act(() => result.current.discard());
        expect(latest.temporaryFilters.dimensions[0].values).toEqual(['x']);

        act(() => result.current.open('own'));
        act(() =>
            result.current.removeFilterById(
                result.current.editing?.filterId ?? '',
            ),
        );
        expect(latest.temporaryFilters.dimensions).toEqual([]);
        expect(latest.filters).toEqual(initialFilters);
    });

    it('removes a pill of their own by id', () => {
        const { result } = setup();
        act(() => {
            currentStore.dispatch(
                dashboardFiltersActions.setTemporaryFilters({
                    ...NO_TEMPORARY_FILTERS,
                    dimensions: [rule('own', ['x'])],
                }),
            );
        });
        act(() => result.current.removeFilterById('own'));
        expect(latest.temporaryFilters.dimensions).toEqual([]);
        expect(latest.filters).toEqual(initialFilters);
    });

    describe('choosing tiles', () => {
        it('maps their own filter and writes the tiles to their own filters only', () => {
            const { result } = setup();
            seedOwn([rule('own', ['x'])]);
            act(() => result.current.open('own'));
            expect(result.current.canChooseTiles).toBe(true);

            act(() => result.current.startMapping());
            expect(result.current.isMapping).toBe(true);
            act(() =>
                result.current.updateFilter({
                    ...rule('own', ['x']),
                    tileTargets: { t1: false },
                }),
            );
            expect(latest.temporaryFilters.dimensions[0].tileTargets).toBe(
                undefined,
            );

            act(() => result.current.close());
            expect(latest.temporaryFilters.dimensions[0].tileTargets).toEqual({
                t1: false,
            });
            expect(latest.filters).toEqual(initialFilters);
            expect(result.current.isMapping).toBe(false);
        });

        it('maps a new filter of theirs once it has a field', () => {
            const { result } = setup();
            act(() => result.current.openNew());
            expect(result.current.canChooseTiles).toBe(true);
            act(() => result.current.startMapping());
            expect(result.current.isMapping).toBe(false);

            act(() => result.current.addFirstField(statusField));
            act(() => result.current.startMapping());
            expect(result.current.isMapping).toBe(true);
        });

        it('never maps a saved filter, as the shipped popover offers no tiles there', () => {
            const { result } = setup();
            act(() => result.current.open('a'));
            expect(result.current.canChooseTiles).toBe(false);
            act(() => result.current.startMapping());
            expect(result.current.isMapping).toBe(false);
        });
    });

    it('opens a saved filter and applies it as the shipped popover does, never to their own filters', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        expect(result.current.isEditorOpen).toBe(true);
        act(() =>
            result.current.updateFilter(
                getFilterRuleWithDisabledState(rule('a', ['9']), false),
            ),
        );
        expect(latest.filters).toEqual(initialFilters);

        act(() => result.current.close());
        expect(latest.filters.dimensions[0].values).toEqual(['9']);
        expect(latest.filters.dimensions[1]).toBe(initialFilters.dimensions[1]);
        expect(latest.temporaryFilters).toEqual(NO_TEMPORARY_FILTERS);
        expect(result.current.isEditorOpen).toBe(false);
    });

    it('drops a draft of a saved filter on Cancel', () => {
        const { result } = setup();
        act(() => result.current.open('a'));
        act(() => result.current.updateFilter(rule('a', ['9'])));
        act(() => result.current.discard());
        expect(latest.filters).toEqual(initialFilters);
        expect(latest.changed).toBe(false);
    });

    it('keeps every callback across a mode switch', () => {
        const { result, rerender } = setup();
        const callbacksOf = () =>
            Object.entries(result.current).filter(
                ([, value]) => typeof value === 'function',
            );
        const before = callbacksOf();
        mockParams.current = { mode: 'edit' };
        rerender();
        mockParams.current = { mode: 'view' };
        rerender();
        callbacksOf().forEach(([name, callback], index) => {
            expect([name, callback]).toEqual(before[index]);
        });
        expect(before.length).toBeGreaterThan(18);
    });

    describe('a mode change closes the edit as Done does', () => {
        it('drops a new filter with no field, on the filters it started in', () => {
            const { result, rerender } = setup();
            act(() => result.current.openNew());
            mockParams.current = { mode: 'edit' };
            rerender();
            expect(result.current.isEditorOpen).toBe(false);
            expect(result.current.editingRule).toBeNull();
            expect(latest.temporaryFilters).toEqual(NO_TEMPORARY_FILTERS);
            expect(latest.filters).toEqual(initialFilters);
            expect(addFilterTracks()).toHaveLength(0);

            mockParams.current = { mode: 'view' };
            rerender();
            expect(result.current.isEditorOpen).toBe(false);
        });

        it('keeps a new viewer filter with no value as any value', () => {
            const { result, rerender } = setup();
            act(() => result.current.openNew());
            act(() => result.current.addFirstField(statusField));
            mockParams.current = { mode: 'edit' };
            rerender();
            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.temporaryFilters.dimensions).toEqual([
                expect.objectContaining({ disabled: true }),
            ]);
            expect(addFilterTracks()).toHaveLength(1);
        });

        it('keeps and tracks a new viewer filter with a value, as temporary', () => {
            const { result, rerender } = setup();
            act(() => result.current.openNew());
            act(() => result.current.addFirstField(statusField));
            act(() =>
                result.current.updateFilter(
                    withValue(editedRule(result.current)),
                ),
            );
            mockParams.current = { mode: 'edit' };
            rerender();
            expect(result.current.isEditorOpen).toBe(false);
            expect(latest.temporaryFilters.dimensions).toHaveLength(1);
            expect(latest.filters).toEqual(initialFilters);
            expect(mockTrack).toHaveBeenCalledWith({
                name: EventName.ADD_FILTER_CLICKED,
                properties: { mode: 'viewer' },
            });

            mockParams.current = { mode: 'view' };
            rerender();
            expect(latest.temporaryFilters.dimensions).toHaveLength(1);
            expect(result.current.isEditorOpen).toBe(false);
        });

        it('keeps an editor filter in the saved filters on the way back to view mode', () => {
            mockParams.current = { mode: 'edit' };
            const { result, rerender } = setup();
            act(() => result.current.openNew());
            act(() => result.current.addFirstField(statusField));
            mockParams.current = { mode: 'view' };
            rerender();
            expect(latest.filters.dimensions).toHaveLength(3);
            expect(latest.temporaryFilters).toEqual(NO_TEMPORARY_FILTERS);
            expect(mockTrack).toHaveBeenCalledWith({
                name: EventName.ADD_FILTER_CLICKED,
                properties: { mode: 'edit' },
            });
            expect(result.current.isEditorOpen).toBe(false);
        });

        it('follows the mode an embed gives it, where no route says one', () => {
            mockParams.current = { mode: '' };
            providerMode.isEditMode = false;
            const { result, rerender } = setup();
            expect(result.current.isViewer).toBe(true);
            act(() => result.current.openNew());
            act(() => result.current.addFirstField(statusField));
            act(() =>
                result.current.updateFilter(
                    withValue(editedRule(result.current)),
                ),
            );

            providerMode.isEditMode = true;
            rerender();
            expect(result.current.isViewer).toBe(false);
            expect(result.current.isEditorOpen).toBe(false);
            expect(result.current.editing).toBeNull();
            expect(latest.temporaryFilters.dimensions).toHaveLength(1);

            providerMode.isEditMode = false;
            rerender();
            expect(result.current.isEditorOpen).toBe(false);
            expect(result.current.editing).toBeNull();
        });
    });

    it('closes the editor when the dashboard enters edit mode', () => {
        const { result, rerender } = setup();
        act(() => result.current.openNew());
        expect(result.current.isEditorOpen).toBe(true);
        mockParams.current = { mode: 'edit' };
        rerender();
        expect(result.current.isEditorOpen).toBe(false);
        expect(result.current.isViewer).toBe(false);
    });
});
