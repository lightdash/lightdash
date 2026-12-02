import {
    TableSelectionType,
    WarehouseTypes,
    type Project as LightdashProject,
    type SummaryExplore,
} from '@lightdash/common';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type FC } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { buildRealProject } from './realProject';
import { useSemanticStudio } from './useSemanticStudio';
import { WorkspaceHome } from './WorkspaceHome';
import { WorkspaceRail } from './WorkspaceRail';

vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => () => new Promise(() => {}),
}));

const summary = (name: string, tags: string[]): SummaryExplore => ({
    name,
    label: name,
    tags,
    schemaName: 'public',
    databaseName: 'db',
    warehouseConnectionUuid: null,
});

const project = buildRealProject({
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
});

const permissions = {
    modelled: false,
    sqlViews: false,
    files: false,
    live: false,
};

const Studio: FC<{ part: 'rail' | 'home' }> = ({ part }) => {
    const view = useSemanticStudio({
        project,
        permissions,
        canOpenSettings: true,
        isLiveAvailable: false,
        route: { ref: null },
        onNavigate: () => {},
    });
    return part === 'home' ? (
        <WorkspaceHome view={view} canBuild={false} />
    ) : (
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

const render = (part: 'rail' | 'home') =>
    renderWithProviders(
        <MemoryRouter>
            <Studio part={part} />
        </MemoryRouter>,
    );

describe('Studio exposure', () => {
    it('lists models the table selection hides, marked hidden', () => {
        render('rail');
        expect(screen.getByText('staging_events')).toBeInTheDocument();
        expect(screen.getAllByLabelText('Hidden from Explore')).toHaveLength(1);
    });

    it('filters the rail by audience, together with search', async () => {
        render('rail');
        const filter = screen.getByDisplayValue('All models');
        await userEvent.click(filter);
        await userEvent.click(
            screen.getByRole('option', { name: 'Hidden from Explore' }),
        );
        expect(screen.queryByText('orders')).not.toBeInTheDocument();
        expect(screen.getByText('staging_events')).toBeInTheDocument();

        await userEvent.click(filter);
        await userEvent.click(
            screen.getByRole('option', { name: 'Used by Sales' }),
        );
        expect(screen.getByText('orders')).toBeInTheDocument();
        expect(screen.queryByText('payments')).not.toBeInTheDocument();

        await userEvent.type(screen.getByPlaceholderText('Search'), 'pay');
        expect(screen.queryByText('orders')).not.toBeInTheDocument();
    });

    it('counts models in Explore and per agent on the home page', () => {
        render('home');
        const section = screen.getByText('Where models go').parentElement!;
        expect(
            within(section).getByText('2 shown, 1 hidden'),
        ).toBeInTheDocument();
        expect(
            within(section).getByText(
                'The project shows models tagged `finance`',
            ),
        ).toBeInTheDocument();
        expect(
            within(section).getByText('Uses 1 of 3 models'),
        ).toBeInTheDocument();
        expect(
            within(section).getByText('Sees every model in Explore'),
        ).toBeInTheDocument();
    });
});
