import { DbtProjectType } from '@lightdash/common';
import { fireEvent, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import RefreshDbtButton from './index';

const renderButton = () =>
    renderWithProviders(
        <MemoryRouter>
            <RefreshDbtButton />
        </MemoryRouter>,
    );

const state = vi.hoisted(() => ({
    dbtType: 'none' as string,
    flagOn: true,
    sources: [] as { isPrimary: boolean; name: string; type?: string }[],
    refresh: vi.fn(),
}));

vi.mock('../../hooks/useProject', () => ({
    useProject: () => ({
        data: {
            organizationUuid: 'org',
            dbtConnection: { type: state.dbtType },
        },
    }),
}));
vi.mock('../../hooks/useProjectUuid', () => ({
    useProjectUuid: () => 'project',
}));
vi.mock('../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => state.flagOn,
}));
vi.mock('../../hooks/useProjectDbtSources', () => ({
    useProjectDbtSources: (projectUuid?: string) => ({
        data: projectUuid ? state.sources : undefined,
        isError: false,
    }),
}));
vi.mock('../../hooks/useRefreshServer', () => ({
    useRefreshServer: () => ({ mutate: state.refresh }),
}));
vi.mock('../../providers/Ability/useAbilityContext', () => ({
    useAbilityContext: () => ({ can: () => true, cannot: () => false }),
}));
vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => ({ activeJob: undefined }),
}));
vi.mock('../../providers/Tracking/useTracking', () => ({
    default: () => ({ track: vi.fn() }),
}));
vi.mock('../../features/contentAsCode/hooks/useContentAsCodeSettings', () => ({
    useContentAsCodeSettings: () => ({ data: undefined }),
}));
vi.mock('../Explorer/WriteBackModal/hooks', () => ({
    useIsGitProject: () => false,
}));

beforeEach(() => {
    state.dbtType = DbtProjectType.NONE;
    state.flagOn = true;
    state.sources = [];
    state.refresh.mockReset();
});

describe('RefreshDbtButton', () => {
    it('refreshes a project with its own dbt connection', () => {
        state.dbtType = DbtProjectType.GITHUB;
        renderButton();

        fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));

        expect(state.refresh).toHaveBeenCalledTimes(1);
    });

    it('refreshes a project whose models are only in its sources', () => {
        state.sources = [{ isPrimary: false, name: 'pg_orders' }];
        renderButton();

        const button = screen.getByRole('button', { name: /Refresh/ });
        expect(button).toBeEnabled();
        fireEvent.click(button);

        expect(state.refresh).toHaveBeenCalledTimes(1);
        expect(
            screen.queryByText(/deployed using the CLI/),
        ).not.toBeInTheDocument();
    });

    it('says a project with no sources has no model sources', () => {
        renderButton();

        const button = screen.getByRole('button', { name: 'Refresh project' });
        expect(button).toBeDisabled();
        fireEvent.click(button.parentElement!);

        expect(
            screen.getByText(/Lightdash reads no model sources/),
        ).toBeInTheDocument();
        expect(screen.getByText(/project settings/)).toBeInTheDocument();
        expect(
            screen.queryByText(/deployed using the CLI/),
        ).not.toBeInTheDocument();
    });

    it('does not refresh a project whose only sources are CLI sources', () => {
        state.sources = [
            { isPrimary: false, name: 'cli_models', type: DbtProjectType.NONE },
        ];
        renderButton();

        const button = screen.getByRole('button', { name: 'Refresh project' });
        expect(button).toBeDisabled();
        fireEvent.click(button.parentElement!);

        expect(
            screen.getByText(/Lightdash reads no model sources/),
        ).toBeInTheDocument();
        expect(state.refresh).not.toHaveBeenCalled();
    });

    it('refreshes a project with a CLI source and a source that Lightdash reads', () => {
        state.sources = [
            { isPrimary: false, name: 'cli_models', type: DbtProjectType.NONE },
            {
                isPrimary: false,
                name: 'pg_orders',
                type: DbtProjectType.GITHUB,
            },
        ];
        renderButton();

        const button = screen.getByRole('button', { name: /Refresh/ });
        expect(button).toBeEnabled();
        fireEvent.click(button);

        expect(state.refresh).toHaveBeenCalledTimes(1);
    });

    it('keeps the CLI text when the flag is off', () => {
        state.flagOn = false;
        state.sources = [
            { isPrimary: true, name: 'dbt_project' },
            { isPrimary: false, name: 'pg_orders' },
        ];
        renderButton();

        const button = screen.getByRole('button', { name: 'Refresh project' });
        expect(button).toBeDisabled();
        fireEvent.click(button.parentElement!);

        expect(
            screen.getByText(/This project is deployed using the CLI/),
        ).toBeInTheDocument();
    });
});
