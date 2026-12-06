import { DbtProjectType, ProjectType } from '@lightdash/common';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../testing/testUtils';
import { CreatePreviewModal } from './CreatePreviewProjectModal';

const state = vi.hoisted(() => ({
    flagOn: true,
    sources: [] as { isPrimary: boolean }[],
}));

vi.mock('../../providers/App/useApp', () => ({
    default: () => ({
        health: { data: undefined },
        user: {
            data: {
                organizationUuid: 'org',
                ability: { cannot: () => false, can: () => true },
            },
        },
    }),
}));
vi.mock('../../hooks/useProjects', () => ({
    useProjects: () => ({
        isInitialLoading: false,
        data: [
            {
                projectUuid: 'project',
                name: 'Jaffle shop',
                type: ProjectType.DEFAULT,
            },
        ],
    }),
}));
vi.mock('../../hooks/useActiveProject', () => ({
    useActiveProjectUuid: () => ({
        isLoading: false,
        activeProjectUuid: 'project',
    }),
}));
vi.mock('../../hooks/useProjectPreview', () => ({
    useCreatePreviewMutation: () => ({
        mutateAsync: vi.fn(),
        isLoading: false,
    }),
}));
vi.mock('../../hooks/useProject', () => ({
    useProject: () => ({
        data: { dbtConnection: { type: DbtProjectType.NONE } },
    }),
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
vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => vi.fn(async () => []),
}));

const renderModal = () =>
    renderWithProviders(
        <QueryClientProvider client={new QueryClient()}>
            <CreatePreviewModal isOpened onClose={vi.fn()} />
        </QueryClientProvider>,
    );

beforeEach(() => {
    state.flagOn = true;
    state.sources = [];
});

describe('CreatePreviewModal', () => {
    it('says a preview copies the model sources of a project whose models are in its sources', async () => {
        state.sources = [{ isPrimary: false }];
        renderModal();

        expect(
            await screen.findByText(
                /This preview copies the model sources of its upstream project/,
            ),
        ).toBeInTheDocument();
        expect(
            screen.queryByText(/copy the same connection details/),
        ).not.toBeInTheDocument();
    });

    it('keeps the CLI text for a project with no sources', async () => {
        renderModal();

        expect(
            await screen.findByText(/copy the same connection details/),
        ).toBeInTheDocument();
    });
});
