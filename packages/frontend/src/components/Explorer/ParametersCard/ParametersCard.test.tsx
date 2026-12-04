import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ExplorerStore from '../../../features/explorer/store';
import { renderWithProviders } from '../../../testing/testUtils';
import ParametersCard from './ParametersCard';

const state = vi.hoisted(() => ({
    parameterValues: {} as Record<string, string>,
    explorerQuery: {} as Record<string, unknown>,
    dataDefaults: undefined as unknown,
}));

vi.mock('../../../features/explorer/store', async (importOriginal) => {
    const actual = await importOriginal<typeof ExplorerStore>();
    return {
        ...actual,
        useExplorerDispatch: () => vi.fn(),
        useExplorerSelector: (selector: unknown) =>
            selector === actual.selectParameters
                ? state.parameterValues
                : selector === actual.selectParameterDefinitions
                  ? {
                        as_of: {
                            label: 'As of',
                            type: 'date',
                            default_from_dimension: {
                                model: 'orders',
                                dimension: 'order_date',
                                aggregate: 'max',
                            },
                        },
                    }
                  : selector === actual.selectIsParametersExpanded,
    };
});
vi.mock('../../../hooks/useExplorerQuery', () => ({
    useExplorerQuery: () => state.explorerQuery,
}));
vi.mock('../../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project-uuid',
}));
vi.mock('../../common/CollapsableCard/CollapsableCard', () => ({
    default: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('../../../features/parameters', () => ({
    ParameterSelection: ({ dataDefaults }: { dataDefaults: unknown }): null => {
        state.dataDefaults = dataDefaults;
        return null;
    },
}));

const ranWith = (
    sent: Record<string, string>,
    used: Record<string, string>,
    isPreviousData = false,
) => ({
    missingRequiredParameters: null as string[] | null,
    validQueryArgs: { parameters: sent },
    query: {
        data: { usedParametersValues: used },
        isPreviousData,
        error: null as unknown,
    },
});

describe('ParametersCard data defaults', () => {
    beforeEach(() => {
        state.dataDefaults = undefined;
    });

    it('shows the value the server looked up', () => {
        state.parameterValues = {};
        state.explorerQuery = ranWith({}, { as_of: '2024-01-31' });
        renderWithProviders(<ParametersCard />);
        expect(state.dataDefaults).toEqual({ as_of: '2024-01-31' });
    });

    it('does not show a cleared pick as the default before a rerun', () => {
        state.parameterValues = {};
        state.explorerQuery = ranWith(
            { as_of: '2023-06-01' },
            { as_of: '2023-06-01' },
        );
        renderWithProviders(<ParametersCard />);
        expect(state.dataDefaults).toEqual({});
    });

    it('ignores results kept from the previous run while rerunning', () => {
        state.parameterValues = {};
        state.explorerQuery = ranWith({}, { as_of: '2023-06-01' }, true);
        renderWithProviders(<ParametersCard />);
        expect(state.dataDefaults).toEqual({});
    });
});
