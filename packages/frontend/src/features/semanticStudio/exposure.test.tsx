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
import { buildRealProject } from './realProject';
import { useSemanticStudio } from './useSemanticStudio';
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

const Studio: FC<{ drafted: string[] }> = ({ drafted }) => {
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

    it('filters the rail by agent, together with search', async () => {
        render();
        await userEvent.click(screen.getByDisplayValue('All models'));
        await userEvent.click(
            screen.getByRole('option', { name: 'Used by Sales' }),
        );
        expect(screen.getByText('orders')).toBeInTheDocument();
        expect(screen.queryByText('payments')).not.toBeInTheDocument();

        await userEvent.type(screen.getByPlaceholderText('Search'), 'pay');
        expect(screen.queryByText('orders')).not.toBeInTheDocument();
    });
});
