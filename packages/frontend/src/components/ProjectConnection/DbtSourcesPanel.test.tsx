import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';
import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
    type Mock,
} from 'vitest';
import { sharedLightdashApi } from '../../api';
import { renderWithProviders } from '../../testing/testUtils';
import DbtSourcesPanel from './DbtSourcesPanel';

vi.mock('../../api');

const activeJobState = vi.hoisted(() => ({
    activeJob: undefined as unknown,
    setIsJobsDrawerOpen: vi.fn(),
}));

vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => activeJobState,
}));

const compile = vi.hoisted(() => vi.fn());

vi.mock('../../hooks/useRefreshServer', () => ({
    useRefreshServer: () => ({ mutate: compile, isLoading: false }),
    useJob: () => undefined,
}));

vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({ data: { enabled: true } }),
}));

const mockApi = sharedLightdashApi as unknown as Mock;

const renderInRouter = (ui: ReactElement, initialPath = '/') =>
    renderWithProviders(
        <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>,
    );

const singleProject = {
    projectUuid: 'project-uuid',
    connectionRoute: 'single' as const,
};

const source = {
    projectDbtSourceUuid: 'source-uuid',
    name: 'my source!',
    isPrimary: false,
    precedence: 1,
    hasCredentialError: false,
    type: DbtProjectType.GITHUB,
    repository: 'org/old-repo',
    branch: 'main',
    projectSubPath: '/',
    warehouseLocation: { database: null, schema: null },
};

const primarySource = {
    projectDbtSourceUuid: 'primary-source-uuid',
    name: 'dbt_project',
    isPrimary: true,
    precedence: 0,
    hasCredentialError: false,
    type: DbtProjectType.GITHUB,
    repository: 'org/primary',
    branch: 'main',
    projectSubPath: '/',
    warehouseLocation: { database: null, schema: null },
};

const connection = {
    type: DbtProjectType.GITHUB,
    environment: [],
    target: '',
    selector: '',
    repository: 'org/old-repo',
    personal_access_token: '',
    installation_id: '',
    authorization_method: 'personal_access_token' as const,
    branch: 'main',
    project_sub_path: '/',
    host_domain: 'github.com',
};

const routeApi = (sourceName?: string) => {
    mockApi.mockImplementation(
        ({ url, method }: { url: string; method: string }) => {
            if (url === '/projects/project-uuid/dbt-sources') {
                if (method === 'POST') {
                    return Promise.resolve({
                        projectDbtSourceUuid: 'source-uuid',
                        name: 'marketing',
                        isPrimary: false,
                        hasCredentialError: false,
                        type: DbtProjectType.GITHUB,
                        repository: 'org/repo',
                        branch: 'main',
                        projectSubPath: '/',
                        warehouseLocation: { database: null, schema: null },
                    });
                }
                return Promise.resolve(
                    sourceName === undefined
                        ? [primarySource]
                        : [primarySource, { ...source, name: sourceName }],
                );
            }
            if (
                url === '/projects/project-uuid/dbt-sources/source-uuid' &&
                sourceName !== undefined
            ) {
                if (method === 'GET') {
                    return Promise.resolve({
                        ...source,
                        name: sourceName,
                        dbtConnection: connection,
                    });
                }
                return Promise.resolve({ ...source, name: sourceName });
            }
            if (
                url ===
                    '/projects/project-uuid/dbt-sources/primary-source-uuid' &&
                method === 'PATCH'
            ) {
                return Promise.resolve({
                    ...primarySource,
                    name: 'core_analytics',
                });
            }
            if (url.startsWith('/projects/project-uuid/compile-logs')) {
                return Promise.resolve({
                    data: [],
                    pagination: { page: 1, pageSize: 1, totalPageCount: 0 },
                });
            }
            if (url === '/github/config') {
                return Promise.resolve({
                    enabled: true,
                    installationId: 'installation-id',
                });
            }
            if (url === '/github/repos/list') {
                return Promise.resolve([{ fullName: 'org/repo' }]);
            }
            return Promise.resolve(undefined);
        },
    );
};

const openAddSourceModal = async () => {
    const user = userEvent.setup();
    renderInRouter(<DbtSourcesPanel project={singleProject} />);
    await user.click(await screen.findByRole('button', { name: 'Add source' }));
    return {
        dialog: await screen.findByRole('region', { name: 'New source' }),
        user,
    };
};

const openEditSourceModal = async (sourceName: string) => {
    const user = userEvent.setup();
    renderInRouter(<DbtSourcesPanel project={singleProject} />);
    await user.click(
        await screen.findByRole('button', {
            name: `Settings for ${sourceName}`,
        }),
    );
    const dialog = await screen.findByRole('region', {
        name: `Settings for ${sourceName}`,
    });
    await user.click(within(dialog).getByRole('button', { name: 'Edit' }));
    await within(dialog).findByRole('button', { name: 'Save and compile' });
    return { dialog, user };
};

describe('DbtSourcesPanel', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        routeApi();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('adds a source in a new row instead of a dialog', async () => {
        const { dialog } = await openAddSourceModal();

        expect(
            within(dialog).getByRole('button', { name: 'Cancel' }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Add source' }),
        ).not.toBeInTheDocument();
    });

    it('links the repository, branch and folder of an open source to the git host', async () => {
        routeApi(source.name);
        const user = userEvent.setup();
        renderInRouter(<DbtSourcesPanel project={singleProject} />);
        await user.click(
            await screen.findByRole('button', {
                name: `Settings for ${source.name}`,
            }),
        );
        const region = screen.getByRole('region', {
            name: `Settings for ${source.name}`,
        });

        const repository = await within(region).findByRole('link', {
            name: 'org/old-repo',
        });
        expect(repository).toHaveAttribute(
            'href',
            'https://github.com/org/old-repo',
        );
        expect(repository).toHaveAttribute('target', '_blank');
        expect(
            within(region).getByRole('link', { name: 'main' }),
        ).toHaveAttribute('href', 'https://github.com/org/old-repo/tree/main');
    });

    it('shows a Lightdash YAML project as one source with adding disabled', async () => {
        const user = userEvent.setup();
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
                primaryIsLightdashYaml
                primaryConnection={
                    {
                        ...connection,
                        repository: 'org/primary',
                        semanticLayer: 'lightdash',
                    } as DbtProjectConfig
                }
                addDisabledReason="More sources need dbt projects."
            />,
        );

        expect(
            await screen.findByRole('button', { name: 'Add source' }),
        ).toBeDisabled();
        await user.click(
            screen.getByRole('button', { name: 'Settings for dbt_project' }),
        );
        const region = screen.getByRole('region', {
            name: 'Settings for dbt_project',
        });
        expect(within(region).getByText('Lightdash YAML')).toBeInTheDocument();
        expect(
            within(region).getByRole('link', { name: 'org/primary' }),
        ).toHaveAttribute('href', 'https://github.com/org/primary');
        expect(mockApi).not.toHaveBeenCalledWith(
            expect.objectContaining({
                url: '/projects/project-uuid/dbt-sources/primary-source-uuid',
                method: 'GET',
            }),
        );
    });

    it('fills the name in from the chosen repository', async () => {
        const { dialog, user } = await openAddSourceModal();
        expect(
            within(dialog).queryByRole('textbox', { name: /Name/ }),
        ).not.toBeInTheDocument();
        expect(
            within(dialog).queryByRole('button', { name: 'Add and compile' }),
        ).not.toBeInTheDocument();
        expect(
            within(dialog).getByRole('button', { name: 'Cancel' }),
        ).toBeInTheDocument();

        await user.click(
            await within(dialog).findByRole('textbox', { name: /Repository/ }),
        );
        await user.click(
            await screen.findByRole('option', { name: 'org/repo' }),
        );
        await waitFor(() =>
            expect(
                within(dialog).getByRole('textbox', { name: /Name/ }),
            ).toHaveValue('repo'),
        );
        expect(
            within(dialog).getByRole('button', { name: 'Add and compile' }),
        ).toBeEnabled();
    });

    it('closes after a source is created without waiting for list invalidation', async () => {
        vi.spyOn(QueryClient.prototype, 'invalidateQueries').mockReturnValue(
            new Promise(() => {}),
        );
        const { dialog, user } = await openAddSourceModal();

        await user.click(
            await within(dialog).findByRole('textbox', { name: /Repository/ }),
        );
        await user.click(
            await screen.findByRole('option', { name: 'org/repo' }),
        );
        await waitFor(() =>
            expect(
                within(dialog).getByRole('textbox', { name: /Name/ }),
            ).toHaveValue('repo'),
        );
        await user.click(
            within(dialog).getByRole('button', { name: 'Add and compile' }),
        );

        await waitFor(() =>
            expect(mockApi).toHaveBeenCalledWith(
                expect.objectContaining({
                    url: '/projects/project-uuid/dbt-sources',
                    method: 'POST',
                }),
            ),
        );
        await waitFor(() =>
            expect(
                screen.queryByRole('region', { name: 'New source' }),
            ).not.toBeInTheDocument(),
        );
        expect(compile).toHaveBeenCalledWith({ syncContent: false });
    });

    it('updates a legacy source connection without resubmitting its invalid name', async () => {
        routeApi(source.name);
        const { dialog, user } = await openEditSourceModal(source.name);
        const repository = within(dialog).getByRole('textbox', {
            name: 'Repository',
        });

        await user.clear(repository);
        await user.type(repository, 'org/new-repo');
        await user.click(
            within(dialog).getByRole('button', { name: 'Save and compile' }),
        );

        await waitFor(() =>
            expect(mockApi).toHaveBeenCalledWith(
                expect.objectContaining({
                    url: '/projects/project-uuid/dbt-sources/source-uuid',
                    method: 'PATCH',
                    body: expect.not.stringContaining('"name"'),
                }),
            ),
        );
        await waitFor(() =>
            expect(compile).toHaveBeenCalledWith({ syncContent: false }),
        );
    });

    it('compiles after an extra source is removed', async () => {
        routeApi(source.name);
        const user = userEvent.setup();
        renderInRouter(<DbtSourcesPanel project={singleProject} />);
        await user.click(
            await screen.findByRole('button', {
                name: `Settings for ${source.name}`,
            }),
        );
        const region = screen.getByRole('region', {
            name: `Settings for ${source.name}`,
        });
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        await user.click(
            await within(region).findByRole('button', {
                name: 'Remove source',
            }),
        );
        const dialog = await screen.findByRole('dialog');
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        await waitFor(() =>
            expect(mockApi).toHaveBeenCalledWith(
                expect.objectContaining({
                    url: '/projects/project-uuid/dbt-sources/source-uuid',
                    method: 'DELETE',
                }),
            ),
        );
        await waitFor(() =>
            expect(compile).toHaveBeenCalledWith({ syncContent: false }),
        );
    });

    it('rejects the same legacy value when it is an actual rename', async () => {
        routeApi('analytics');
        const { dialog, user } = await openEditSourceModal('analytics');
        const name = within(dialog).getByRole('textbox', { name: 'Name' });

        await user.clear(name);
        await user.type(name, source.name);
        await user.click(
            within(dialog).getByRole('button', { name: 'Save and compile' }),
        );

        expect(
            within(dialog).getByText(
                'Use only letters, numbers, and underscores',
            ),
        ).toBeInTheDocument();
        expect(mockApi).not.toHaveBeenCalledWith(
            expect.objectContaining({ method: 'PATCH' }),
        );
    });

    it('rejects the reserved qualifier separator on an actual rename', async () => {
        routeApi('analytics');
        const { dialog, user } = await openEditSourceModal('analytics');
        const name = within(dialog).getByRole('textbox', { name: 'Name' });

        await user.clear(name);
        await user.type(name, 'sales__orders');
        await user.click(
            within(dialog).getByRole('button', { name: 'Save and compile' }),
        );

        expect(
            within(dialog).getByText('Name cannot contain "__"'),
        ).toBeInTheDocument();
        expect(mockApi).not.toHaveBeenCalledWith(
            expect.objectContaining({ method: 'PATCH' }),
        );
    });

    it('marks the access token as optional for public repositories', async () => {
        const { dialog, user } = await openAddSourceModal();

        await user.click(
            within(dialog).getByRole('button', {
                name: 'Use a personal access token instead',
            }),
        );

        expect(
            within(dialog).getByLabelText(/Personal access token/),
        ).not.toBeRequired();
        expect(
            within(dialog).getByText('Required for private repositories'),
        ).toBeInTheDocument();
    });

    it('starts app authentication with no repository selected', async () => {
        const { dialog } = await openAddSourceModal();
        const repository = await within(dialog).findByRole('textbox', {
            name: 'Repository',
        });

        expect(repository).toHaveValue('');
        expect(repository).toHaveAttribute(
            'placeholder',
            'Select a repository',
        );
    });

    it('shows a running compile in the summary and blocks another', async () => {
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'RUNNING',
            steps: [{ stepStatus: 'RUNNING', stepLabel: 'Compiling' }],
        };
        renderInRouter(<DbtSourcesPanel project={singleProject} />);

        expect(await screen.findByText('dbt_project')).toBeInTheDocument();
        expect(screen.getAllByText(/Compiling/).length).toBeGreaterThan(0);
        expect(screen.getByRole('button', { name: 'Compile' })).toBeDisabled();
        activeJobState.activeJob = undefined;
    });

    it('shows a failed compile with its error and a link to the log', async () => {
        const user = userEvent.setup();
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'ERROR',
            steps: [
                {
                    stepStatus: 'ERROR',
                    stepLabel: 'Compiling',
                    stepError: 'Schema jaffle was not found',
                },
            ],
        };
        renderInRouter(<DbtSourcesPanel project={singleProject} />);

        expect(
            await screen.findByText('Schema jaffle was not found'),
        ).toBeInTheDocument();
        expect(screen.getByText(/^Compile failed/)).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'View log' }));
        expect(activeJobState.setIsJobsDrawerOpen).toHaveBeenCalledWith(true);
        activeJobState.activeJob = undefined;
    });

    it('opens the primary source settings in place', async () => {
        const user = userEvent.setup();
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
                singleConnectionName="PostgreSQL"
            />,
        );

        expect(await screen.findByText('dbt_project')).toBeInTheDocument();
        expect(screen.getByText('PostgreSQL')).toBeInTheDocument();
        expect(
            screen.queryByText('Primary settings form'),
        ).not.toBeInTheDocument();

        const toggle = screen.getByRole('button', {
            name: 'Settings for dbt_project',
        });
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await user.click(toggle);
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        const region = screen.getByRole('region', {
            name: 'Settings for dbt_project',
        });
        expect(
            screen.queryByText('Primary settings form'),
        ).not.toBeInTheDocument();
        expect(within(region).getByText('Repository')).toBeInTheDocument();
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(screen.getByText('Primary settings form')).toBeInTheDocument();
    });

    it('opens and closes a row from a click anywhere on it', async () => {
        const user = userEvent.setup();
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
            />,
        );

        await user.click(await screen.findByText('dbt_project'));
        expect(
            screen.getByRole('region', { name: 'Settings for dbt_project' }),
        ).toBeInTheDocument();
        await user.click(screen.getByText('dbt_project'));
        expect(
            screen.queryByRole('region', { name: 'Settings for dbt_project' }),
        ).not.toBeInTheDocument();
    });

    it('links each source to its connection on Warehouse connections', async () => {
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                singleConnectionName="PostgreSQL"
            />,
        );

        expect(
            await screen.findByRole('link', {
                name: 'Open PostgreSQL on Warehouse connections',
            }),
        ).toHaveAttribute(
            'href',
            '/generalSettings/projectManagement/project-uuid/dataConnections/warehouse?connection=project',
        );
    });

    it('opens the linked source row from the address', async () => {
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
            />,
            '/settings?source=primary-source-uuid',
        );

        expect(
            await screen.findByRole('region', {
                name: 'Settings for dbt_project',
            }),
        ).toBeInTheDocument();
    });

    it('saves the project source from its open row', async () => {
        const user = userEvent.setup();
        const onPrimaryCancel = vi.fn();
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
                primarySaveLabel="Save and compile"
                onPrimaryCancel={onPrimaryCancel}
            />,
        );

        await user.click(
            await screen.findByRole('button', {
                name: 'Settings for dbt_project',
            }),
        );
        const region = screen.getByRole('region', {
            name: 'Settings for dbt_project',
        });
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(
            within(region).getByRole('button', { name: 'Save and compile' }),
        ).toHaveAttribute('type', 'submit');

        await user.click(
            within(region).getByRole('button', { name: 'Cancel' }),
        );
        expect(onPrimaryCancel).toHaveBeenCalled();
        expect(
            within(region).queryByText('Primary settings form'),
        ).not.toBeInTheDocument();
        expect(
            within(region).getByRole('button', { name: 'Edit' }),
        ).toBeInTheDocument();
    });

    it('compiles from the summary under the list', async () => {
        const user = userEvent.setup();
        renderInRouter(<DbtSourcesPanel project={singleProject} />);

        expect(await screen.findByText('Not compiled yet')).toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Compile' }));
        expect(compile).toHaveBeenCalledWith({ syncContent: false });
    });

    it('keeps the primary source settings open while the form has errors', async () => {
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
                primaryEditorForcedOpen
            />,
        );

        expect(
            await screen.findByText('Primary settings form'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Settings for dbt_project' }),
        ).toBeDisabled();
    });

    it('lists the project source without a primary label or a row menu', async () => {
        renderInRouter(<DbtSourcesPanel project={singleProject} />);

        expect(await screen.findByText('dbt_project')).toBeInTheDocument();
        expect(screen.queryByText('org/primary')).not.toBeInTheDocument();
        expect(screen.queryByText('Primary source')).not.toBeInTheDocument();
        expect(
            screen.queryByText('Additional sources'),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: /^Actions for/ }),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: /^Rename/ }),
        ).not.toBeInTheDocument();
    });

    it('renames the project source from its open form on save', async () => {
        const user = userEvent.setup();
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
                primarySaveLabel="Save and compile"
            />,
        );

        await user.click(
            await screen.findByRole('button', {
                name: 'Settings for dbt_project',
            }),
        );
        const region = screen.getByRole('region', {
            name: 'Settings for dbt_project',
        });
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(
            within(region).getByText(
                'Renaming this source changes qualified explore names on the next compile.',
            ),
        ).toBeInTheDocument();
        const nameInput = within(region).getByRole('textbox', {
            name: /Name/,
        });

        await user.clear(nameInput);
        await user.type(nameInput, 'core-analytics');
        await user.click(
            within(region).getByRole('button', { name: 'Save and compile' }),
        );
        expect(
            within(region).getByText(
                'Use only letters, numbers, and underscores',
            ),
        ).toBeInTheDocument();

        await user.clear(nameInput);
        await user.type(nameInput, 'core_analytics');
        await user.click(
            within(region).getByRole('button', { name: 'Save and compile' }),
        );
        await waitFor(() =>
            expect(mockApi).toHaveBeenCalledWith(
                expect.objectContaining({
                    url: '/projects/project-uuid/dbt-sources/primary-source-uuid',
                    method: 'PATCH',
                    body: JSON.stringify({ name: 'core_analytics' }),
                }),
            ),
        );
    });
});
