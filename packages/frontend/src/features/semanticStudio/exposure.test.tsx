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
import { AgentLensContext } from './exposure';
import { FieldAgentsHint } from './FieldAgents';
import { type StudioAgent } from './model';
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

const AGENTS: StudioAgent[] = [
    { uuid: 'a-sales', name: 'Sales', tags: ['sales'], imageUrl: null },
    { uuid: 'a-all', name: 'Everything', tags: null, imageUrl: null },
];

const buildProject = (draftedModels: string[], agents = AGENTS) =>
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
        agents,
        draftedModels,
    });

const permissions = {
    modelled: false,
    sqlViews: false,
    files: false,
    live: false,
};

const Rail: FC<{ drafted: string[]; agents?: StudioAgent[] }> = ({
    drafted,
    agents,
}) => {
    const view = useSemanticStudio({
        project: buildProject(drafted, agents),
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

// The model page's view of orders: the hint under the field search, and the fields hidden from the agent it filters to
const OrdersFields: FC = () => {
    const project = buildProject([]);
    const orders = project.explores.find(({ name }) => name === 'orders')!;
    const { exposure, visibleTo } = useModelExposure(project, orders);
    const [lensUuid, setLensUuid] = useState<string | null>(null);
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
                onFilter={setLensUuid}
            />
            <span data-testid="orders-fields">
                {lensUuid === 'a-sales' ? hidden.join(', ') : 'every field'}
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

// The rail with the agent filter wired up, as the Studio page provides it
const FilteredRail: FC<{ agents?: StudioAgent[] }> = ({ agents }) => {
    const [agentUuid, setAgentUuid] = useState<string | null>(null);
    return (
        <AgentLensContext.Provider value={{ agentUuid, setAgentUuid }}>
            <Rail drafted={[]} agents={agents} />
        </AgentLensContext.Provider>
    );
};

const renderFiltered = (agents?: StudioAgent[]) =>
    renderWithProviders(
        <MemoryRouter>
            <FilteredRail agents={agents} />
        </MemoryRouter>,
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

    it("turns on an agent's filter from the hint", async () => {
        render();
        await userEvent.click(await screen.findByText('1 from Sales'));
        expect(screen.getByTestId('orders-fields')).toHaveTextContent(
            'orders_note',
        );
    });

    it('narrows the rail to what the picked agent can use, until cleared', async () => {
        renderFiltered();
        expect(screen.getByText('payments')).toBeInTheDocument();
        await userEvent.click(screen.getByLabelText('View as an AI agent'));
        await userEvent.click(await screen.findByText('Sales'));
        expect(screen.getByText('Filters')).toBeInTheDocument();
        expect(screen.getByText('orders')).toBeInTheDocument();
        expect(screen.queryByText('payments')).not.toBeInTheDocument();
        await userEvent.click(
            screen.getByLabelText('Stop viewing as this agent'),
        );
        expect(screen.getByText('payments')).toBeInTheDocument();
    });

    it('finds an agent by name once there are many', async () => {
        const many = Array.from({ length: 9 }, (_, index) => ({
            uuid: `a-${index}`,
            name: `Agent ${index}`,
            tags: null,
            imageUrl: null,
        }));
        renderFiltered(many);
        await userEvent.click(screen.getByLabelText('View as an AI agent'));
        await userEvent.type(
            await screen.findByLabelText('Find an agent'),
            '7',
        );
        expect(screen.getByText('Agent 7')).toBeInTheDocument();
        expect(screen.queryByText('Agent 3')).not.toBeInTheDocument();
    });
});
