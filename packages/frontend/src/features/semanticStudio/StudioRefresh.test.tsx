import { DbtProjectType } from '@lightdash/common';
import { Menu } from '@mantine/core';
import { screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { type ModelSourceCompileState } from '../../hooks/useModelSourceCompileState';
import { renderWithProviders } from '../../testing/testUtils';
import { StudioRefreshItems } from './StudioRefresh';

const state = vi.hoisted(() => ({
    dbtConnectionType: 'none' as string,
    compileState: undefined as ModelSourceCompileState | undefined,
}));

vi.mock('../../hooks/useProject', () => ({
    useProject: () => ({
        data: { dbtConnection: { type: state.dbtConnectionType } },
    }),
}));
vi.mock('../../hooks/useModelSourceCompileState', () => ({
    useModelSourceCompileState: () => state.compileState,
}));
vi.mock('../../hooks/useRefreshServer', () => ({
    useRefreshServer: () => ({ mutate: vi.fn(), isLoading: false }),
}));
vi.mock('../../providers/Ability/useAbilityContext', () => ({
    useAbilityContext: () => ({ cannot: () => false }),
}));
vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => ({ activeJob: undefined }),
}));

const renderItems = () =>
    renderWithProviders(
        <MemoryRouter>
            <Menu opened>
                <Menu.Target>
                    <button type="button">Open</button>
                </Menu.Target>
                <Menu.Dropdown>
                    <StudioRefreshItems projectUuid="project-uuid" />
                </Menu.Dropdown>
            </Menu>
        </MemoryRouter>,
    );

describe('StudioRefreshItems', () => {
    beforeEach(() => {
        state.dbtConnectionType = DbtProjectType.NONE;
        state.compileState = undefined;
    });

    it('offers a refresh when the server compiles the model sources of a project with no dbt connection of its own', async () => {
        state.compileState = 'model_sources';

        renderItems();

        expect(
            await screen.findByRole('menuitem', { name: 'Refresh models' }),
        ).toBeInTheDocument();
    });

    it.each([
        ['the Lightdash CLI deploys the project', 'cli_only' as const],
        ['the sources are still loading', undefined],
    ])('offers no refresh when %s', async (_name, compileState) => {
        state.compileState = compileState;

        renderItems();

        expect(
            await screen.findByRole('button', { name: 'Open' }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('menuitem')).not.toBeInTheDocument();
    });

    it('keeps the dbt refresh of a project with its own connection', async () => {
        state.dbtConnectionType = DbtProjectType.GITLAB;
        state.compileState = 'project_connection';

        renderItems();

        expect(
            await screen.findByRole('menuitem', { name: 'Refresh dbt' }),
        ).toBeInTheDocument();
    });
});
