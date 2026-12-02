import {
    TableSelectionType,
    WarehouseTypes,
    type Project as LightdashProject,
    type SummaryExplore,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import { type FC } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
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
const OrdersFields: FC = () => {
    const project = buildProject([]);
    const orders = project.explores.find(({ name }) => name === 'orders')!;
    const { hiddenFrom } = useModelExposure(project, orders);
    return (
        <span data-testid="orders-fields">
            {[...hiddenFrom]
                .map(([id, agents]) => `${id}: ${agents.join(', ')}`)
                .join('; ')}
        </span>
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

    it('marks each field with the agents that cannot see it', async () => {
        render();
        expect(
            await screen.findByText('orders_note: Sales'),
        ).toBeInTheDocument();
    });
});
