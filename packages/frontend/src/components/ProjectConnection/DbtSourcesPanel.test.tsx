import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';
import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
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

const panelFor = async (label: string) => {
    const name = label.replace(/^Settings for /, '');
    const tab = await screen.findByRole('tab', { name });
    if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab);
    return screen.findByRole('tabpanel', { name: label });
};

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

vi.mock('../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => false,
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
    const dialog = await screen.findByRole('tabpanel', { name: 'New source' });
    await user.click(within(dialog).getByRole('button', { name: /^GitHub/ }));
    return { dialog, user };
};

const openEditSourceModal = async (sourceName: string) => {
    const user = userEvent.setup();
    renderInRouter(<DbtSourcesPanel project={singleProject} />);
    await panelFor(`Settings for ${sourceName}`);
    const dialog = await panelFor(`Settings for ${sourceName}`);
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

    it('adds a source in the panel with Add source selected', async () => {
        const { dialog } = await openAddSourceModal();

        expect(
            within(dialog).queryByRole('button', { name: 'Cancel' }),
        ).not.toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Add source' }),
        ).toHaveAttribute('aria-current', 'true');
    });

    it('links the repository, branch and folder of a read-only source to the git host', async () => {
        routeApi(source.name);
        renderInRouter(<DbtSourcesPanel project={singleProject} readOnly />);
        await panelFor(`Settings for ${source.name}`);
        const region = await panelFor(`Settings for ${source.name}`);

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
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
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
        await panelFor('Settings for dbt_project');
        const region = await panelFor('Settings for dbt_project');
        expect(within(region).getByText(/Lightdash YAML/)).toBeInTheDocument();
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
            within(dialog).queryByRole('button', { name: 'Cancel' }),
        ).not.toBeInTheDocument();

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
        expect(
            within(dialog).getByRole('button', { name: 'Cancel' }),
        ).toBeInTheDocument();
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
                screen.queryByRole('tabpanel', { name: 'New source' }),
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
        await panelFor(`Settings for ${source.name}`);
        const region = await panelFor(`Settings for ${source.name}`);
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

    it('offers no remove control on the first source', async () => {
        routeApi(source.name);
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Project dbt form</div>}
                primarySaveLabel="Save and compile"
            />,
        );
        const region = await panelFor('Settings for dbt_project');
        expect(within(region).getByText('Project dbt form')).toBeVisible();
        expect(
            screen.queryByRole('button', { name: 'Remove source' }),
        ).not.toBeInTheDocument();
    });

    it('shows the project form when the project has no sources', async () => {
        const routed = mockApi.getMockImplementation()!;
        mockApi.mockImplementation((request: { url: string }) =>
            request.url === '/projects/project-uuid/dbt-sources'
                ? Promise.resolve([])
                : routed(request),
        );
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Project dbt form</div>}
            />,
        );

        expect(await screen.findByText('Project dbt form')).toBeVisible();
        expect(
            screen.queryByText('This project has no model sources yet.'),
        ).not.toBeInTheDocument();
        expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    });

    it('does not ask for the explores that the CLI deployed', async () => {
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Project dbt form</div>}
            />,
        );

        await panelFor('Settings for dbt_project');
        expect(
            mockApi.mock.calls.filter(([request]) =>
                request.url.endsWith('/cli-deployed-explores'),
            ),
        ).toHaveLength(0);
        expect(
            screen.queryByRole('tab', {
                name: 'Deployed with the Lightdash CLI',
            }),
        ).not.toBeInTheDocument();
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

    it('asks where the project lives before showing a source form', async () => {
        const user = userEvent.setup();
        renderInRouter(<DbtSourcesPanel project={singleProject} />);
        await user.click(
            await screen.findByRole('button', { name: 'Add source' }),
        );
        const dialog = await screen.findByRole('tabpanel', {
            name: 'New source',
        });

        expect(
            within(dialog).getByText('Where is this dbt project?'),
        ).toBeInTheDocument();
        expect(
            within(dialog).queryByRole('textbox', { name: /Repository/ }),
        ).not.toBeInTheDocument();
        expect(
            within(dialog).getByRole('button', { name: /^GitLab/ }),
        ).toBeDisabled();
        expect(
            within(dialog).getByRole('button', { name: /^Azure DevOps/ }),
        ).toBeDisabled();
        expect(
            within(dialog).getByRole('button', { name: /^dbt Cloud/ }),
        ).toBeDisabled();
        expect(
            within(dialog).queryByRole('button', {
                name: /^Local dbt project/,
            }),
        ).not.toBeInTheDocument();
        expect(
            within(dialog).queryByRole('button', { name: /^Lightdash CLI/ }),
        ).not.toBeInTheDocument();
        expect(
            within(dialog).getByRole('button', { name: /^Bitbucket/ }),
        ).toBeEnabled();

        await user.click(
            within(dialog).getByRole('button', { name: /^GitHub/ }),
        );
        expect(
            within(dialog).getByRole('button', { name: 'Change' }),
        ).toBeInTheDocument();
        await user.click(
            within(dialog).getByRole('button', { name: 'Change' }),
        );
        expect(
            within(dialog).getByText('Where is this dbt project?'),
        ).toBeInTheDocument();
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

    it('shows a running compile on Save and compile and locks the fields', async () => {
        routeApi(source.name);
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'RUNNING',
            steps: [{ stepStatus: 'RUNNING', stepLabel: 'Compiling' }],
        };
        const { dialog } = await openEditSourceModal(source.name);

        expect(
            within(dialog).getByRole('button', { name: 'Save and compile' }),
        ).toHaveAttribute('data-loading');
        expect(
            within(dialog).getByRole('textbox', { name: /^Name/ }),
        ).toBeDisabled();
        expect(
            screen.queryByRole('button', { name: 'Compile all' }),
        ).not.toBeInTheDocument();
        activeJobState.activeJob = undefined;
    });

    it('shows a failed compile above the buttons with a link to the log', async () => {
        routeApi(source.name);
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
        const { dialog, user } = await openEditSourceModal(source.name);

        expect(
            await within(dialog).findByText(/^Couldn't compile/),
        ).toBeInTheDocument();
        expect(
            screen.queryByText('Schema jaffle was not found'),
        ).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'View log' }));
        expect(activeJobState.setIsJobsDrawerOpen).toHaveBeenCalledWith(true);
        activeJobState.activeJob = undefined;
    });

    it('names a source that did not compile and keeps the button plain', async () => {
        routeApi(source.name);
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'DONE',
            steps: [],
            jobResults: {
                total: 12,
                errorCount: 0,
                connectionWarnings: [
                    `Source "${source.name}" failed: could not find the branch.`,
                ],
            },
        };
        const { dialog } = await openEditSourceModal(source.name);

        expect(
            within(dialog).getByText(`Couldn't compile ${source.name}`, {
                exact: false,
            }),
        ).toBeInTheDocument();
        expect(
            within(dialog).getByText(
                'Could not find the branch. The other sources compiled.',
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('tab', { name: source.name }),
        ).toHaveAccessibleDescription("Didn't compile");
        expect(
            within(dialog).getByRole('button', { name: 'Save and compile' }),
        ).toBeInTheDocument();
        activeJobState.activeJob = undefined;
    });

    it('does not ask for bindings on a single-connection project', async () => {
        routeApi(source.name);
        await openEditSourceModal(source.name);

        expect(
            mockApi.mock.calls.some(([request]) =>
                String((request as { url: string }).url).endsWith('/bindings'),
            ),
        ).toBe(false);
    });

    it('shows the primary source settings in place', async () => {
        renderInRouter(
            <DbtSourcesPanel
                project={singleProject}
                primaryEditor={<div>Primary settings form</div>}
                primarySaveLabel="Save and compile"
                singleConnectionName="PostgreSQL"
            />,
        );

        const region = await panelFor('Settings for dbt_project');
        expect(
            within(region).getByText('Primary settings form'),
        ).toBeInTheDocument();
        expect(
            within(region).getByRole('link', {
                name: 'Open PostgreSQL on Warehouse connections',
            }),
        ).toBeInTheDocument();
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

        expect(await panelFor('Settings for dbt_project')).toBeInTheDocument();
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
                primaryDirty
            />,
        );

        await panelFor('Settings for dbt_project');
        const region = await panelFor('Settings for dbt_project');
        expect(
            within(region).getByRole('button', { name: 'Save and compile' }),
        ).toHaveAttribute('type', 'submit');

        await user.click(
            within(region).getByRole('button', { name: 'Discard changes' }),
        );
        expect(onPrimaryCancel).toHaveBeenCalled();
        expect(
            within(region).getByText('Primary settings form'),
        ).toBeInTheDocument();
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
            within(await panelFor('Settings for dbt_project')).queryByRole(
                'button',
                { name: 'Edit' },
            ),
        ).not.toBeInTheDocument();
    });

    it('lists the project source without a primary label or a row menu', async () => {
        renderInRouter(<DbtSourcesPanel project={singleProject} />);

        expect(await screen.findByText('dbt_project')).toBeInTheDocument();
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

        await panelFor('Settings for dbt_project');
        const region = await panelFor('Settings for dbt_project');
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
