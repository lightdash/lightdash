import {
    TableSelectionType,
    WarehouseTypes,
    type Project as LightdashProject,
    type SummaryExplore,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type FC } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { type Field } from './model';
import { ModelAgents } from './ModelAgents';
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
const ordersField = (name: string, label: string): Field => ({
    id: `orders_${name}`,
    name,
    label,
    fieldKind: 'dimension',
    type: 'string',
    table: 'orders',
    tableLabel: 'Orders',
    description: '',
    aiHint: '',
    group: '',
    inUse: true,
    definition: { label: 'SQL', value: `\${TABLE}.${name}` },
    visibleTo: null,
    isInternal: false,
    isRequired: false,
    chartUsage: null,
    lastEdit: null,
    draftState: null,
});

const ORDERS_FIELDS = [ordersField('id', 'Id'), ordersField('note', 'Note')];

// The model page's Agents tab for orders
const OrdersFields: FC = () => {
    const project = buildProject([]);
    const orders = project.explores.find(({ name }) => name === 'orders')!;
    const { exposure, visibleTo } = useModelExposure(project, orders);
    const agents = exposure.agents.map((agent) => {
        const visible = visibleTo.get(agent.agent.uuid);
        return {
            exposure: agent,
            hiddenIds: visible
                ? new Set(
                      ORDERS_FIELDS.filter(({ id }) => !visible.has(id)).map(
                          ({ id }) => id,
                      ),
                  )
                : agent.access === 'full'
                  ? new Set<string>()
                  : null,
        };
    });
    return (
        <ModelAgents
            projectUuid="p"
            agents={agents}
            fields={ORDERS_FIELDS}
            onOpenField={() => {}}
        />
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

    it("lists an agent's hidden fields in place, most hidden first", async () => {
        render();
        expect(
            await screen.findByRole('option', { name: /Sales\s*1 of 2/ }),
        ).toHaveAttribute('aria-selected', 'true');
        expect(screen.getByText('Note')).toBeInTheDocument();
        expect(screen.queryByText('Id')).not.toBeInTheDocument();

        await userEvent.click(screen.getByText('All 2'));
        expect(screen.getByText('Id')).toBeInTheDocument();

        await userEvent.click(
            screen.getByRole('option', { name: /Everything/ }),
        );
        await userEvent.click(screen.getByText('Hidden 0'));
        expect(
            screen.getByText('Everything sees every field.'),
        ).toBeInTheDocument();
    });
});
