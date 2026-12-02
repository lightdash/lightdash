import {
    TableSelectionType,
    WarehouseTypes,
    type Project as LightdashProject,
    type SummaryExplore,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type FC } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { agentSearchKey, parseFieldSearch } from './exposure';
import { FieldAgentsHint } from './FieldAgents';
import { buildRealProject } from './realProject';
import { useModelExposure } from './useModelExposure';
import { useSemanticStudio } from './useSemanticStudio';
import { WorkspaceRail } from './WorkspaceRail';

// The compiled orders model: one field tagged for Sales, one not
const compiledOrders = {
    name: 'orders',
    tags: ['finance', 'sales'],
    baseTable: 'orders',
    tables: {
        orders: {
            dimensions: {
                id: { name: 'id', table: 'orders', tags: ['sales'] },
                note: { name: 'note', table: 'orders' },
            },
            metrics: {},
        },
    },
};

vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi:
        () =>
        ({ url }: { url: string }) =>
            url.endsWith('/explores/orders')
                ? Promise.resolve(compiledOrders)
                : new Promise(() => {}),
}));

const summary = (name: string, tags: string[]): SummaryExplore => ({
    name,
    label: name,
    tags,
    schemaName: 'public',
    databaseName: 'db',
    warehouseConnectionUuid: null,
});

const buildProject = (draftedModels: string[]) =>
    buildRealProject({
        project: {
            projectUuid: 'p',
            name: 'Shop',
            warehouseConnection: { type: WarehouseTypes.POSTGRES },
            dbtConnection: { type: 'none' },
        } as unknown as LightdashProject,
        explores: [
            summary('orders', ['finance', 'sales']),
            summary('payments', ['finance']),
            summary('staging_events', ['staging']),
        ],
        externalSources: [],
        liveConnections: [],
        tablesConfiguration: {
            tableSelection: {
                type: TableSelectionType.WITH_TAGS,
                value: ['finance'],
            },
        },
        agents: [
            { uuid: 'a-sales', name: 'Sales', tags: ['sales'] },
            { uuid: 'a-all', name: 'Everything', tags: null },
        ],
        draftedModels,
    });

const permissions = {
    modelled: false,
    sqlViews: false,
    files: false,
    live: false,
};

const Rail: FC<{ drafted: string[] }> = ({ drafted }) => {
    const view = useSemanticStudio({
        project: buildProject(drafted),
        permissions,
        canOpenSettings: true,
        isLiveAvailable: false,
        route: { ref: null },
        onNavigate: () => {},
    });
    return (
        <WorkspaceRail
            view={view}
            openTable={null}
            onOpenTable={() => {}}
            onOpenFiles={null}
            openFile={null}
            onStatusSlot={() => {}}
            onActionsSlot={() => {}}
            counts={new Map()}
            codeFiles={null}
            appFiles={[]}
            codeModel={null}
        />
    );
};

// The model page's view of orders: the agents each field is hidden from
// The model page's view of orders: the hint under the field search, and the fields its filter keeps
const OrdersFields: FC = () => {
    const project = buildProject([]);
    const orders = project.explores.find(({ name }) => name === 'orders')!;
    const { exposure, visibleTo } = useModelExposure(project, orders);
    const [search, setSearch] = useState('');
    const { hiddenFrom } = parseFieldSearch(search);
    const sales = visibleTo.get('a-sales');
    const hidden = ['orders_id', 'orders_note'].filter(
        (id) => sales && !sales.has(id),
    );
    return (
        <>
            <FieldAgentsHint
                missing={exposure.agents
                    .filter(({ agent }) => agent.uuid === 'a-sales' && sales)
                    .map((agent) => ({
                        exposure: agent,
                        count: hidden.length,
                    }))}
                blocked={[]}
                onFilter={setSearch}
            />
            <span data-testid="orders-fields">
                {hiddenFrom === null ? 'every field' : hidden.join(', ')}
            </span>
        </>
    );
};

const Studio: FC<{ drafted: string[] }> = ({ drafted }) => (
    <>
        <Rail drafted={drafted} />
        <OrdersFields />
    </>
);

const render = (drafted: string[] = []) =>
    renderWithProviders(
        <MemoryRouter>
            <Studio drafted={drafted} />
        </MemoryRouter>,
    );

describe('Studio exposure', () => {
    it('leaves out models outside the table selection', () => {
        render();
        expect(screen.getByText('orders')).toBeInTheDocument();
        expect(screen.queryByText('staging_events')).not.toBeInTheDocument();
    });

    it('keeps a drafted model outside the selection, marked hidden', () => {
        render(['staging_events']);
        expect(screen.getByText('staging_events')).toBeInTheDocument();
        expect(screen.getAllByLabelText('Hidden from Explore')).toHaveLength(1);
    });

    it("filters the fields to those an agent can't see from the hint", async () => {
        render();
        await userEvent.click(await screen.findByText('1 from Sales'));
        expect(screen.getByTestId('orders-fields')).toHaveTextContent(
            'orders_note',
        );
    });

    it.each([
        ['note', { needle: 'note', hiddenFrom: null }],
        ['hidden: note', { needle: 'note', hiddenFrom: '' }],
        [
            'Hidden:Customer-Insights id',
            { needle: 'id', hiddenFrom: 'customer-insights' },
        ],
    ])('reads the field search %j', (search, expected) => {
        expect(parseFieldSearch(search)).toEqual(expected);
    });

    it('names an agent as one word for the search', () => {
        expect(agentSearchKey('Customer insights (EU)')).toBe(
            'customer-insights-eu',
        );
    });
});
