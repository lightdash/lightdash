import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { renderWithProviders } from '../../testing/testUtils';
import DbtSourcesPanel from './DbtSourcesPanel';

const compile = vi.hoisted(() => vi.fn());
const activeJobState = vi.hoisted(() => ({
    activeJob: undefined as unknown,
    setIsJobsDrawerOpen: vi.fn(),
}));

vi.mock('../../api');
vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => activeJobState,
}));
vi.mock('../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => true,
}));
vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({ data: { enabled: true } }),
}));
vi.mock('../../hooks/useRefreshServer', () => ({
    useRefreshServer: () => ({ mutate: compile, isLoading: false }),
    useJob: () => undefined,
}));

const mockApi = sharedLightdashApi as unknown as Mock;
const sourcesUrl = '/projects/project-uuid/dbt-sources';

const project = {
    projectUuid: 'project-uuid',
    connectionRoute: 'single' as const,
};

const summary = (
    projectDbtSourceUuid: string,
    name: string,
    isPrimary: boolean,
) => ({
    projectDbtSourceUuid,
    name,
    isPrimary,
    precedence: isPrimary ? 0 : 1,
    hasCredentialError: false,
    type: DbtProjectType.GITHUB,
    repository: `org/${name}`,
    branch: 'main',
    projectSubPath: '/',
    warehouseLocation: { database: null, schema: null },
    semanticLayer: 'dbt' as const,
});

const githubConnection = (repository: string) => ({
    type: DbtProjectType.GITHUB,
    environment: [],
    target: '',
    selector: '',
    repository,
    personal_access_token: '',
    installation_id: '',
    authorization_method: 'personal_access_token' as const,
    branch: 'main',
    project_sub_path: '/',
    host_domain: 'github.com',
});

const noConnection = { type: DbtProjectType.NONE } as DbtProjectConfig;

const apiError = (message: string) => ({
    status: 'error',
    error: { name: 'ParameterError', message, statusCode: 400, data: {} },
});

type Handler = (body: unknown) => unknown;

const routeApi = (
    sources: () => ReturnType<typeof summary>[],
    handlers: Record<string, Handler> = {},
) => {
    mockApi.mockImplementation(
        ({
            url,
            method,
            body,
        }: {
            url: string;
            method: string;
            body?: string;
        }) => {
            const handler = handlers[`${method} ${url}`];
            if (handler) {
                try {
                    return Promise.resolve(
                        handler(body ? JSON.parse(body) : undefined),
                    );
                } catch (error) {
                    return Promise.reject(error);
                }
            }
            if (url === sourcesUrl && method === 'GET') {
                return Promise.resolve(sources());
            }
            const single = sources().find(
                (source) =>
                    url === `${sourcesUrl}/${source.projectDbtSourceUuid}`,
            );
            if (single && method === 'GET') {
                return Promise.resolve({
                    ...single,
                    dbtConnection: githubConnection(single.repository),
                });
            }
            if (url.startsWith('/projects/project-uuid/compile-logs')) {
                return Promise.resolve({
                    data: [],
                    pagination: { page: 1, pageSize: 1, totalPageCount: 0 },
                });
            }
            if (url === '/github/config') {
                return Promise.resolve({ enabled: false });
            }
            if (url === '/github/repos/list') {
                return Promise.resolve([]);
            }
            if (url === '/github/user') {
                return Promise.resolve(null);
            }
            return Promise.resolve(undefined);
        },
    );
};

const OLD_PROJECT_FORM = 'Old project dbt form';

const renderPanel = (primaryConnection: DbtProjectConfig = noConnection) =>
    renderWithProviders(
        <MemoryRouter>
            <DbtSourcesPanel
                project={project}
                primaryEditor={<div>{OLD_PROJECT_FORM}</div>}
                primaryConnection={primaryConnection}
                primarySaveLabel="Save and compile"
            />
        </MemoryRouter>,
    );

const openRow = async (name: string) => {
    const tab = await screen.findByRole('tab', { name });
    if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab);
    return screen.findByRole('tabpanel', { name: `Settings for ${name}` });
};

const removeFrom = async (
    user: ReturnType<typeof userEvent.setup>,
    name: string,
) => {
    await openRow(name);
    await user.click(
        await screen.findByRole('button', { name: 'Remove source' }),
    );
    return screen.findByRole('dialog');
};

const deleteCalls = () =>
    mockApi.mock.calls.filter(([request]) => request.method === 'DELETE');

describe('DbtSourcesPanel with individual source compile on', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('shows an empty source list with Add source when the project has no sources', async () => {
        routeApi(() => []);
        const user = userEvent.setup();
        renderPanel();

        expect(
            await screen.findByText('This project has no model sources yet.'),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                /Add a source to compile its models into tables you can explore/,
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('link', { name: 'lightdash deploy' }),
        ).toBeInTheDocument();
        expect(screen.queryByText(OLD_PROJECT_FORM)).not.toBeInTheDocument();
        expect(screen.queryByRole('tab')).not.toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Add source' }));
        const newRow = await screen.findByRole('tabpanel', {
            name: 'New source',
        });
        expect(
            within(newRow).getByText('What kind of project is this?'),
        ).toBeInTheDocument();
        expect(
            screen.queryByText('This project has no model sources yet.'),
        ).not.toBeInTheDocument();
    });

    it('shows only the sources when the first source was removed and others remain', async () => {
        routeApi(() => [summary('marketing-uuid', 'marketing', false)]);
        renderPanel();

        expect(await openRow('marketing')).toBeInTheDocument();
        expect(screen.queryByText(OLD_PROJECT_FORM)).not.toBeInTheDocument();
        expect(
            screen.queryByText('This project has no model sources yet.'),
        ).not.toBeInTheDocument();
    });

    it('offers to remove the first source and says the other sources stay', async () => {
        let listed = [
            summary('primary-uuid', 'dbt_project', true),
            summary('marketing-uuid', 'marketing', false),
        ];
        routeApi(() => listed, {
            [`DELETE ${sourcesUrl}/primary-uuid`]: () => {
                listed = listed.filter((source) => !source.isPrimary);
                return undefined;
            },
        });
        const user = userEvent.setup();
        renderPanel(githubConnection('org/dbt_project') as DbtProjectConfig);

        const dialog = await removeFrom(user, 'dbt_project');
        expect(
            within(dialog).getByText(
                /This removes the source and its explores at once/,
            ),
        ).toBeInTheDocument();
        expect(
            within(dialog).getByText(
                /Charts on those explores stop working until you add a source with the same models again/,
            ),
        ).toBeInTheDocument();
        expect(
            within(dialog).getByText(/The project keeps its other sources/),
        ).toBeInTheDocument();
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        await waitFor(() => expect(deleteCalls()).toHaveLength(1));
        expect(deleteCalls()[0][0].url).toBe(`${sourcesUrl}/primary-uuid`);
        await waitFor(() =>
            expect(
                screen.queryByRole('tab', { name: 'dbt_project' }),
            ).not.toBeInTheDocument(),
        );
        expect(screen.getByRole('tab', { name: 'marketing' })).toHaveAttribute(
            'aria-selected',
            'true',
        );
        expect(
            await screen.findByRole('tabpanel', {
                name: 'Settings for marketing',
            }),
        ).toBeInTheDocument();
        expect(screen.queryByText(OLD_PROJECT_FORM)).not.toBeInTheDocument();
        expect(compile).toHaveBeenCalledWith({ syncContent: false });
    });

    it('says the project will have no model sources when the last source goes, and does not compile', async () => {
        let listed = [summary('marketing-uuid', 'marketing', false)];
        routeApi(() => listed, {
            [`DELETE ${sourcesUrl}/marketing-uuid`]: () => {
                listed = [];
                return undefined;
            },
        });
        const user = userEvent.setup();
        renderPanel();

        const dialog = await removeFrom(user, 'marketing');
        expect(
            within(dialog).getByText(
                /This is the last source, so the project will have no model sources/,
            ),
        ).toBeInTheDocument();
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        expect(
            await screen.findByText('This project has no model sources yet.'),
        ).toBeInTheDocument();
        expect(compile).not.toHaveBeenCalled();
    });

    it('shows the reason when the removal is refused', async () => {
        routeApi(
            () => [
                summary('primary-uuid', 'dbt_project', true),
                summary('marketing-uuid', 'marketing', false),
            ],
            {
                [`DELETE ${sourcesUrl}/primary-uuid`]: () => {
                    throw apiError('A compile is running');
                },
            },
        );
        const user = userEvent.setup();
        renderPanel(githubConnection('org/dbt_project') as DbtProjectConfig);

        const dialog = await removeFrom(user, 'dbt_project');
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        expect(
            await within(dialog).findByText('A compile is running'),
        ).toBeInTheDocument();
        expect(compile).not.toHaveBeenCalled();
    });

    it('keeps the kind of project when Change goes back to the places', async () => {
        routeApi(() => []);
        const user = userEvent.setup();
        renderPanel();

        await user.click(
            await screen.findByRole('button', { name: 'Add source' }),
        );
        const newRow = await screen.findByRole('tabpanel', {
            name: 'New source',
        });
        await user.click(
            within(newRow).getByRole('button', { name: /^Lightdash YAML/ }),
        );
        await user.click(
            within(newRow).getByRole('button', { name: /^GitHub/ }),
        );
        await user.click(
            await within(newRow).findByRole('button', { name: 'Change' }),
        );

        expect(
            within(newRow).getByRole('button', { name: /^Lightdash YAML/ }),
        ).toHaveAttribute('aria-pressed', 'true');
        expect(
            within(newRow).getByRole('button', { name: /^GitHub/ }),
        ).toBeEnabled();
    });

    it('moves focus to the first control of each step of the add flow', async () => {
        routeApi(() => []);
        const user = userEvent.setup();
        renderPanel();

        await user.click(
            await screen.findByRole('button', { name: 'Add source' }),
        );
        const newRow = await screen.findByRole('tabpanel', {
            name: 'New source',
        });
        await waitFor(() =>
            expect(
                within(newRow).getByRole('button', { name: /^dbt$/ }),
            ).toHaveFocus(),
        );

        await user.click(
            within(newRow).getByRole('button', { name: /^Lightdash YAML/ }),
        );
        await user.click(
            within(newRow).getByRole('button', { name: /^GitHub/ }),
        );
        await waitFor(() =>
            expect(document.activeElement).toHaveTextContent(
                /Sign in with GitHub/,
            ),
        );

        await user.click(
            within(newRow).getByRole('button', {
                name: 'Use a personal access token',
            }),
        );
        await waitFor(() =>
            expect(
                within(newRow).getByLabelText(/Personal access token/),
            ).toHaveFocus(),
        );

        await user.click(
            within(newRow).getByRole('button', { name: 'Change' }),
        );
        await waitFor(() =>
            expect(
                within(newRow).getByRole('button', { name: /^dbt$/ }),
            ).toHaveFocus(),
        );
    });
});
