import {
    MetricType,
    type Explore,
    type FilterableField,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode } from 'react';
import { type SelectedField } from '../../../components/Explorer/ExploreTree/SelectedFieldsSection';
import { renderWithProviders } from '../../../testing/testUtils';
import { MergeQuerySidebar } from './MergeQuerySidebar';

const mocks = vi.hoisted(() => ({
    addSourceFilter: vi.fn(),
    addExplorerFilter: vi.fn(),
    setSourceFilters: vi.fn(),
    selectedFields: vi.fn(),
}));

const metric = (table: string) => ({
    name: 'total',
    label: 'Total',
    table,
    sql: '1',
    type: MetricType.SUM,
});
const dateField = { name: 'date', table: 'orders' } as FilterableField;

vi.mock('../../../components/Explorer/ExploreTree', () => ({
    // Stands in for the tree: without a filter target it filters the Explorer's own query
    default: ({
        filterTarget,
    }: {
        filterTarget?: { addFilter: (field: FilterableField) => void };
    }) => (
        <button
            onClick={() =>
                filterTarget
                    ? filterTarget.addFilter(dateField)
                    : mocks.addExplorerFilter(dateField)
            }
        >
            Filter on date
        </button>
    ),
}));
vi.mock(
    '../../../components/Explorer/ExploreTree/TableTree/ItemDetailProvider',
    () => ({
        ItemDetailProvider: ({ children }: { children: ReactNode }) => children,
    }),
);
vi.mock(
    '../../../components/Explorer/ExploreTree/SelectedFieldsSection',
    () => ({
        default: ({ fields }: { fields: SelectedField[] }) => {
            mocks.selectedFields(
                fields.map(({ fieldId, mergeSourceId }) => [
                    fieldId,
                    mergeSourceId,
                ]),
            );
            return null;
        },
    }),
);
vi.mock('./MergeSourceTree', () => ({ MergeSourceTree: () => null }));
vi.mock('../hooks/useMergeSourceFilter', () => ({
    useMergeSourceFilter: () => mocks.addSourceFilter,
}));
vi.mock('../../explorer/store', () => ({
    selectFilters: vi.fn(),
    selectMetricQuery: vi.fn(),
    useExplorerSelector: (selector: unknown) =>
        selector === undefined
            ? {}
            : { dimensions: [], metrics: ['orders_total'], filters: {} },
}));
vi.mock('../context/useMerge', () => ({
    useMerge: () => ({
        focus: { kind: 'source', sourceId: 'a' },
        additionalSources: [
            {
                id: 'b',
                exploreName: 'payments',
                dimensions: [],
                metrics: ['payments_count'],
                filters: {},
            },
        ],
        setFocus: vi.fn(),
        setSourceFilters: mocks.setSourceFilters,
    }),
}));
vi.mock('../hooks/useMergeSetup', () => ({
    useMergeSetup: () => ({
        primaryItemMap: { orders_total: metric('orders') },
        sourceLabels: ['Orders', 'Payments'],
        sourceSetups: [
            {
                label: 'Payments',
                additionalSource: {
                    id: 'b',
                    exploreName: 'payments',
                    dimensions: [],
                    metrics: ['payments_total'],
                },
                additionalItemMap: { payments_total: metric('payments') },
            },
        ],
        effectiveParts: [],
        sourceNames: { nameByHandle: {}, handleByName: {} },
    }),
}));

describe('MergeQuerySidebar', () => {
    it('marks which added source owns each selected field', () => {
        renderWithProviders(
            <MergeQuerySidebar
                primaryExplore={{ name: 'orders' } as Explore}
                onPrimaryFieldChange={vi.fn()}
                isChoosingAdditionalExplore={false}
                setIsChoosingAdditionalExplore={vi.fn()}
            />,
        );
        expect(mocks.selectedFields).toHaveBeenLastCalledWith([
            ['orders_total', undefined],
            ['payments_total', 'b'],
        ]);
    });

    // As on main: the first source's tree filters only the Explorer's own query
    it("filters only the first source from the first source's tree", async () => {
        renderWithProviders(
            <MergeQuerySidebar
                primaryExplore={{ name: 'orders' } as Explore}
                onPrimaryFieldChange={vi.fn()}
                isChoosingAdditionalExplore={false}
                setIsChoosingAdditionalExplore={vi.fn()}
            />,
        );

        await userEvent.click(
            screen.getByRole('button', { name: 'Filter on date' }),
        );

        expect(mocks.addExplorerFilter).toHaveBeenCalledWith(dateField);
        expect(mocks.addSourceFilter).not.toHaveBeenCalled();
        expect(mocks.setSourceFilters).not.toHaveBeenCalled();
    });
});
