import {
    DbtProjectType,
    WarehouseTypes,
    type DbtProjectConfig,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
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
    setActiveJobId: vi.fn(),
    setQuietActiveJobId: vi.fn(),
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
const cliDeployedExploresUrl = `${sourcesUrl}/cli-deployed-explores`;
const CLI_DEPLOYED_ROW = 'Via CLI';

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
    sources: () => ProjectDbtSourceSummary[],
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
                    dbtConnection: githubConnection(single.repository ?? ''),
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

const renderPanel = (
    primaryConnection: DbtProjectConfig = noConnection,
    localDbtEnabled = false,
) =>
    renderWithProviders(
        <MemoryRouter>
            <DbtSourcesPanel
                project={project}
                primaryEditor={<div>{OLD_PROJECT_FORM}</div>}
                primaryConnection={primaryConnection}
                primarySaveLabel="Save and compile"
            />
        </MemoryRouter>,
        { health: { localDbtEnabled } },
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

const requestBodies = (method: string, url: string) =>
    mockApi.mock.calls
        .filter(([request]) => request.method === method && request.url === url)
        .map(([request]) => JSON.parse(request.body));

const createdSource = (body: unknown) => {
    const { name } = body as { name: string };
    return {
        ...summary('created-uuid', name, false),
        type: DbtProjectType.GITLAB,
    };
};

const noLocation = { database: null, schema: null };

const placeSummary = (
    projectDbtSourceUuid: string,
    name: string,
    type: DbtProjectType,
    place: { repository: string; branch: string } | null,
) => ({
    ...summary(projectDbtSourceUuid, name, false),
    type,
    repository: place?.repository ?? null,
    branch: place?.branch ?? null,
    projectSubPath: place ? '/' : null,
    semanticLayer: place ? ('dbt' as const) : undefined,
});

const gitlabConnection = {
    type: DbtProjectType.GITLAB,
    target: '',
    environment: [],
    selector: '',
    repository: 'analytics/marketing',
    branch: 'main',
    project_sub_path: '/',
    host_domain: 'gitlab.com',
};

const azureConnection = {
    type: DbtProjectType.AZURE_DEVOPS,
    target: '',
    environment: [],
    selector: '',
    organization: 'example-org',
    project: 'analytics',
    repository: 'finance',
    branch: 'main',
    project_sub_path: '/',
};

const dbtCloudConnection = {
    type: DbtProjectType.DBT_CLOUD_IDE,
    environment_id: '4242',
    discovery_api_endpoint: '',
    tags: [],
};

const localConnection = {
    type: DbtProjectType.DBT,
    target: '',
    environment: [],
    selector: '',
};

const startAdding = async (
    user: ReturnType<typeof userEvent.setup>,
    placeName: string,
) => {
    await user.click(await screen.findByRole('button', { name: 'Add source' }));
    const newRow = await screen.findByRole('tabpanel', { name: 'New source' });
    await user.click(within(newRow).getByRole('button', { name: /^dbt$/ }));
    await user.click(
        within(newRow).getByRole('button', {
            name: new RegExp(`^${placeName}`),
        }),
    );
    return newRow;
};

const addAndCompile = async (
    user: ReturnType<typeof userEvent.setup>,
    newRow: HTMLElement,
) => {
    await user.click(
        within(newRow).getByRole('button', { name: 'Add and compile' }),
    );
    await waitFor(() =>
        expect(requestBodies('POST', sourcesUrl)).toHaveLength(1),
    );
    return requestBodies('POST', sourcesUrl)[0];
};

const saveAndCompile = async (
    user: ReturnType<typeof userEvent.setup>,
    panel: HTMLElement,
    url: string,
) => {
    await user.click(
        within(panel).getByRole('button', { name: 'Save and compile' }),
    );
    await waitFor(() => expect(requestBodies('PATCH', url)).toHaveLength(1));
    return requestBodies('PATCH', url)[0];
};

const githubAppInstalled: Record<string, Handler> = {
    'GET /github/config': () => ({ enabled: true, installationId: '42' }),
    'GET /github/repos/list': () => [
        { name: 'analytics', ownerLogin: 'org', fullName: 'org/analytics' },
    ],
};

const typeInto = async (
    user: ReturnType<typeof userEvent.setup>,
    field: HTMLElement,
    value: string,
) => {
    await user.clear(field);
    await user.type(field, value);
};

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

    describe('Hide refresh button on a project with no dbt connection of its own', () => {
        const projectUrl = '/projects/project-uuid';
        const savedProject = (hideRefreshButton: boolean) => ({
            projectUuid: 'project-uuid',
            name: 'Jaffle shop',
            dbtConnection: { type: DbtProjectType.NONE, hideRefreshButton },
            warehouseConnection: {
                type: WarehouseTypes.POSTGRES,
                host: 'warehouse.internal',
                port: 5432,
                dbname: 'analytics',
                schema: 'public',
            },
            dbtVersion: 'v1.10',
        });

        it('shows the switch with the saved value and saves a change', async () => {
            let saved = savedProject(false);
            routeApi(() => [summary('marketing-uuid', 'marketing', false)], {
                [`GET ${projectUrl}`]: () => saved,
                [`PATCH ${projectUrl}`]: (body) => {
                    saved = {
                        ...saved,
                        dbtConnection: (body as typeof saved).dbtConnection,
                    };
                    return { jobUuid: 'job-uuid' };
                },
            });
            const user = userEvent.setup();
            renderPanel();

            const toggle = await screen.findByRole('switch', {
                name: /^Hide refresh button in the app/,
            });
            expect(toggle).not.toBeChecked();

            await user.click(toggle);

            await waitFor(() =>
                expect(requestBodies('PATCH', projectUrl)).toHaveLength(1),
            );
            expect(requestBodies('PATCH', projectUrl)[0]).toEqual(
                expect.objectContaining({
                    name: 'Jaffle shop',
                    dbtConnection: {
                        type: DbtProjectType.NONE,
                        hideRefreshButton: true,
                    },
                    dbtVersion: 'v1.10',
                    warehouseConnection: expect.objectContaining({
                        type: WarehouseTypes.POSTGRES,
                        host: 'warehouse.internal',
                    }),
                }),
            );
            await waitFor(() => expect(toggle).toBeChecked());
            expect(activeJobState.setQuietActiveJobId).toHaveBeenCalledWith(
                'job-uuid',
                'project-uuid',
            );
        });

        it('shows the switch on an empty source list', async () => {
            routeApi(() => [], {
                [`GET ${projectUrl}`]: () => savedProject(true),
            });
            renderPanel();

            expect(
                await screen.findByRole('switch', {
                    name: /^Hide refresh button in the app/,
                }),
            ).toBeChecked();
        });

        it('disables the switch on a read-only page', async () => {
            routeApi(() => [], {
                [`GET ${projectUrl}`]: () => savedProject(true),
            });
            renderWithProviders(
                <MemoryRouter>
                    <DbtSourcesPanel
                        project={project}
                        primaryEditor={<div>{OLD_PROJECT_FORM}</div>}
                        primaryConnection={noConnection}
                        readOnly
                    />
                </MemoryRouter>,
            );

            expect(
                await screen.findByRole('switch', {
                    name: /^Hide refresh button in the app/,
                }),
            ).toBeDisabled();
        });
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

    describe('explores that the CLI deployed to the project itself', () => {
        const withCliDeployedExplores = (
            exploreCount: number,
            sources: ProjectDbtSourceSummary[] = [],
        ) =>
            routeApi(() => sources, {
                [`GET ${cliDeployedExploresUrl}`]: () => ({ exploreCount }),
            });

        it('shows a read-only row instead of the empty state on a CLI project with no source', async () => {
            withCliDeployedExplores(3);
            renderPanel();

            const panel = await openRow(CLI_DEPLOYED_ROW);
            expect(
                screen.getByRole('tab', { name: CLI_DEPLOYED_ROW }),
            ).toHaveAccessibleDescription('3 explores');
            expect(panel).toHaveTextContent(
                '3 explores of this project come from the Lightdash CLI. They change each time someone runs lightdash deploy.',
            );
            expect(
                within(panel).getByRole('link', { name: 'lightdash deploy' }),
            ).toBeInTheDocument();
            expect(
                screen.queryByText('This project has no model sources yet.'),
            ).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Remove source' }),
            ).not.toBeInTheDocument();
            expect(
                within(panel).queryByRole('textbox'),
            ).not.toBeInTheDocument();
            expect(
                screen.getByRole('button', { name: 'Add source' }),
            ).toBeEnabled();
        });

        it('names one explore in the singular', async () => {
            withCliDeployedExplores(1);
            renderPanel();

            expect(
                await screen.findByRole('tab', { name: CLI_DEPLOYED_ROW }),
            ).toHaveAccessibleDescription('1 explore');
        });

        it('lists the row before the sources of a CLI project with a source', async () => {
            withCliDeployedExplores(68, [
                summary('addon-uuid', 'addon', false),
            ]);
            renderPanel();

            await screen.findByRole('tab', { name: CLI_DEPLOYED_ROW });
            expect(
                screen.getAllByRole('tab').map((tab) => tab.textContent),
            ).toEqual([
                expect.stringContaining(CLI_DEPLOYED_ROW),
                expect.stringContaining('addon'),
            ]);
            const panel = await openRow('addon');
            expect(
                await within(panel).findByRole('button', {
                    name: 'Save and compile',
                }),
            ).toBeInTheDocument();
        });

        it('shows no row when the project has no such explores', async () => {
            routeApi(() => [summary('marketing-uuid', 'marketing', false)], {
                [`GET ${cliDeployedExploresUrl}`]: () => null,
            });
            renderPanel();

            await openRow('marketing');
            expect(
                screen.queryByRole('tab', { name: CLI_DEPLOYED_ROW }),
            ).not.toBeInTheDocument();
        });

        it('shows the empty state when the project has no source and no such explores', async () => {
            routeApi(() => [], {
                [`GET ${cliDeployedExploresUrl}`]: () => null,
            });
            renderPanel();

            expect(
                await screen.findByText(
                    'This project has no model sources yet.',
                ),
            ).toBeInTheDocument();
            expect(screen.queryByRole('tab')).not.toBeInTheDocument();
        });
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
            within(dialog).getByText(/Charts on those explores stop working\./),
        ).toBeInTheDocument();
        expect(
            within(dialog).queryByText(/with the same explore names/),
        ).not.toBeInTheDocument();
        expect(
            within(dialog).getByText(
                'To restore them, add the same models in a new source. Give it another name, because dbt_project cannot be used again. An explore gets its old name back when no other source has a model with the same name. When another source has a model with the same name, edit each chart on that model to use one of the two explores.',
            ),
        ).toBeInTheDocument();
        expect(
            within(dialog).getByText(
                'The connection settings for this source are deleted and cannot be restored.',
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
        expect(
            within(dialog).getByText(
                /To restore them, add the same models with the same explore names\./,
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

    it('does not open the repository list by moving focus to it when GitHub is chosen', async () => {
        routeApi(() => [], githubAppInstalled);
        const user = userEvent.setup();
        renderPanel();

        const newRow = await startAdding(user, 'GitHub');
        await within(newRow).findByRole('textbox', { name: /^Repository/ });
        await user.click(
            within(newRow).getByRole('button', { name: 'Change' }),
        );
        await user.click(
            within(newRow).getByRole('button', { name: /^GitHub/ }),
        );
        const repository = await within(newRow).findByRole('textbox', {
            name: /^Repository/,
        });

        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(repository).not.toHaveFocus();
        expect(
            screen.queryByRole('option', { name: 'org/analytics' }),
        ).not.toBeInTheDocument();
    });
});

describe('DbtSourcesPanel adds and edits a source in every place', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        activeJobState.activeJob = undefined;
    });

    const tokenInput = (container: HTMLElement) =>
        within(container).getByLabelText(/^Personal access token/, {
            selector: 'input',
        });

    it('adds a GitLab source with the GitLab form and sends its connection', async () => {
        routeApi(() => [], { [`POST ${sourcesUrl}`]: createdSource });
        const user = userEvent.setup();
        renderPanel();

        const newRow = await startAdding(user, 'GitLab');
        expect(
            within(newRow).getByLabelText(/^Host domain/),
        ).toBeInTheDocument();
        expect(
            within(newRow).queryByText(/dbt version/),
        ).not.toBeInTheDocument();
        await typeInto(user, tokenInput(newRow), 'made-up-token');
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Repository/),
            'analytics/marketing',
        );
        expect(within(newRow).getByLabelText(/^Name/)).toHaveValue('marketing');

        expect(await addAndCompile(user, newRow)).toEqual({
            name: 'marketing',
            dbtConnection: {
                ...gitlabConnection,
                personal_access_token: 'made-up-token',
            },
            warehouseLocation: noLocation,
        });
    });

    it('adds an Azure DevOps source with the Azure DevOps form and sends its connection', async () => {
        routeApi(() => [], { [`POST ${sourcesUrl}`]: createdSource });
        const user = userEvent.setup();
        renderPanel();

        const newRow = await startAdding(user, 'Azure DevOps');
        await typeInto(user, tokenInput(newRow), 'made-up-token');
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Organization/),
            'example-org',
        );
        await typeInto(
            user,
            within(newRow).getByRole('textbox', { name: /^Project(\s\*)?$/ }),
            'analytics',
        );
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Repository/),
            'finance',
        );
        expect(within(newRow).getByLabelText(/^Name/)).toHaveValue('finance');

        expect(await addAndCompile(user, newRow)).toEqual({
            name: 'finance',
            dbtConnection: {
                ...azureConnection,
                personal_access_token: 'made-up-token',
            },
            warehouseLocation: noLocation,
        });
    });

    it('adds a dbt Cloud source without the fields only the project connection uses', async () => {
        routeApi(() => [], { [`POST ${sourcesUrl}`]: createdSource });
        const user = userEvent.setup();
        renderPanel();

        const newRow = await startAdding(user, 'dbt Cloud');
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Name/),
            'cloud_models',
        );
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Service token/, {
                selector: 'input',
            }),
            'made-up-key',
        );
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Environment ID/),
            '4242',
        );
        await user.click(
            within(newRow).getByRole('button', { name: 'More settings' }),
        );
        expect(
            within(newRow).queryByLabelText(/^Webhook secret/),
        ).not.toBeInTheDocument();
        expect(
            within(newRow).queryByLabelText(/^Target name/),
        ).not.toBeInTheDocument();
        expect(
            within(newRow).queryByText('Environment variables'),
        ).not.toBeInTheDocument();

        expect(await addAndCompile(user, newRow)).toEqual({
            name: 'cloud_models',
            dbtConnection: {
                ...dbtCloudConnection,
                api_key: 'made-up-key',
                webhook_hmac_secret: '',
            },
            warehouseLocation: noLocation,
        });
    });

    it('adds a local dbt project when the server allows it', async () => {
        routeApi(() => [], { [`POST ${sourcesUrl}`]: createdSource });
        const user = userEvent.setup();
        renderPanel(noConnection, true);

        const newRow = await startAdding(user, 'Local dbt project');
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Name/),
            'local_models',
        );

        expect(await addAndCompile(user, newRow)).toEqual({
            name: 'local_models',
            dbtConnection: localConnection,
            warehouseLocation: noLocation,
        });
    });

    it('sends the folder of a local dbt project', async () => {
        routeApi(() => [], { [`POST ${sourcesUrl}`]: createdSource });
        const user = userEvent.setup();
        renderPanel(noConnection, true);

        const newRow = await startAdding(user, 'Local dbt project');
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Name/),
            'finance_models',
        );
        await typeInto(
            user,
            within(newRow).getByLabelText(/^Project folder/),
            '/srv/dbt/finance',
        );

        expect(await addAndCompile(user, newRow)).toEqual({
            name: 'finance_models',
            dbtConnection: {
                ...localConnection,
                project_dir: '/srv/dbt/finance',
            },
            warehouseLocation: noLocation,
        });
    });

    it('offers no local dbt project when the server does not allow it', async () => {
        routeApi(() => []);
        const user = userEvent.setup();
        renderPanel(noConnection, false);

        await user.click(
            await screen.findByRole('button', { name: 'Add source' }),
        );
        const newRow = await screen.findByRole('tabpanel', {
            name: 'New source',
        });
        expect(
            within(newRow).getByRole('button', { name: /^dbt Cloud/ }),
        ).toBeInTheDocument();
        expect(
            within(newRow).queryByRole('button', {
                name: /^Local dbt project/,
            }),
        ).not.toBeInTheDocument();
    });

    it.each([
        {
            kind: 'GitLab',
            type: DbtProjectType.GITLAB,
            connection: gitlabConnection,
            secretLabel: /^Personal access token/,
            secretKey: 'personal_access_token',
            field: /^Branch/,
            fieldKey: 'branch',
            value: 'release',
        },
        {
            kind: 'Azure DevOps',
            type: DbtProjectType.AZURE_DEVOPS,
            connection: azureConnection,
            secretLabel: /^Personal access token/,
            secretKey: 'personal_access_token',
            field: /^Branch/,
            fieldKey: 'branch',
            value: 'release',
        },
        {
            kind: 'dbt Cloud',
            type: DbtProjectType.DBT_CLOUD_IDE,
            connection: dbtCloudConnection,
            secretLabel: /^Service token/,
            secretKey: 'api_key',
            field: /^Environment ID/,
            fieldKey: 'environment_id',
            value: '4343',
        },
    ])(
        'edits a $kind source with its saved values and keeps an empty secret out of the request',
        async ({
            type,
            connection,
            secretLabel,
            secretKey,
            field,
            fieldKey,
            value,
        }) => {
            const listed = placeSummary('placed-uuid', 'placed', type, null);
            const url = `${sourcesUrl}/placed-uuid`;
            routeApi(() => [listed], {
                [`GET ${url}`]: () => ({
                    ...listed,
                    dbtConnection: connection,
                }),
                [`PATCH ${url}`]: () => listed,
            });
            const user = userEvent.setup();
            renderPanel();

            const panel = await openRow('placed');
            const secret = await within(panel).findByLabelText(secretLabel, {
                selector: 'input',
            });
            expect(secret).toHaveValue('');
            expect(secret).not.toBeRequired();
            expect(secret).toHaveAttribute('placeholder', '**************');
            const edited = within(panel).getByLabelText(field);
            expect(edited).toHaveValue(
                String(Reflect.get(connection, fieldKey)),
            );
            await typeInto(user, edited, value);

            const body = await saveAndCompile(user, panel, url);
            expect(body).toEqual({
                dbtConnection: { ...connection, [fieldKey]: value },
                warehouseLocation: noLocation,
            });
            expect(body.dbtConnection).not.toHaveProperty(secretKey);
        },
    );

    it('edits a local dbt project source', async () => {
        const listed = placeSummary(
            'local-uuid',
            'local_models',
            DbtProjectType.DBT,
            null,
        );
        const url = `${sourcesUrl}/local-uuid`;
        routeApi(() => [listed], {
            [`GET ${url}`]: () => ({
                ...listed,
                dbtConnection: localConnection,
            }),
            [`PATCH ${url}`]: () => listed,
        });
        const user = userEvent.setup();
        renderPanel(noConnection, true);

        const panel = await openRow('local_models');
        await typeInto(
            user,
            within(panel).getByLabelText(/^Name/),
            'local_finance',
        );

        expect(await saveAndCompile(user, panel, url)).toEqual({
            name: 'local_finance',
            dbtConnection: localConnection,
            warehouseLocation: noLocation,
        });
    });

    it('shows a refusal for a missing token next to the token when the place changed', async () => {
        const listed = placeSummary(
            'gitlab-uuid',
            'marketing',
            DbtProjectType.GITLAB,
            { repository: 'analytics/marketing', branch: 'main' },
        );
        const url = `${sourcesUrl}/gitlab-uuid`;
        const refusal =
            'A GitLab source needs a personal access token. Enter the token again when you change the repository or host.';
        routeApi(() => [listed], {
            [`GET ${url}`]: () => ({
                ...listed,
                dbtConnection: gitlabConnection,
            }),
            [`PATCH ${url}`]: () => {
                throw apiError(refusal);
            },
        });
        const user = userEvent.setup();
        renderPanel();

        const panel = await openRow('marketing');
        await typeInto(
            user,
            within(panel).getByLabelText(/^Repository/),
            'analytics/finance',
        );
        await user.click(
            within(panel).getByRole('button', { name: 'Save and compile' }),
        );

        await waitFor(() =>
            expect(tokenInput(panel)).toHaveAttribute('data-invalid', 'true'),
        );
        expect(within(panel).getByText(refusal)).toBeInTheDocument();
        expect(
            within(panel).queryByText("Couldn't save the source"),
        ).not.toBeInTheDocument();
        expect(compile).not.toHaveBeenCalled();
    });

    it('keeps other refusals in the form alert when the place did not change', async () => {
        const listed = placeSummary(
            'gitlab-uuid',
            'marketing',
            DbtProjectType.GITLAB,
            { repository: 'analytics/marketing', branch: 'main' },
        );
        const url = `${sourcesUrl}/gitlab-uuid`;
        routeApi(() => [listed], {
            [`GET ${url}`]: () => ({
                ...listed,
                dbtConnection: gitlabConnection,
            }),
            [`PATCH ${url}`]: () => {
                throw apiError('The schema does not exist');
            },
        });
        const user = userEvent.setup();
        renderPanel();

        const panel = await openRow('marketing');
        await typeInto(user, within(panel).getByLabelText(/^Name/), 'mkt');
        await user.click(
            within(panel).getByRole('button', { name: 'Save and compile' }),
        );

        expect(
            await within(panel).findByText("Couldn't save the source"),
        ).toBeInTheDocument();
        expect(
            within(panel).getByText('The schema does not exist'),
        ).toBeInTheDocument();
        expect(tokenInput(panel)).not.toHaveAttribute('data-invalid');
    });

    it('shows the repository and branch of a read-only GitLab source and the type of a dbt Cloud source', async () => {
        const gitlab = placeSummary(
            'gitlab-uuid',
            'marketing',
            DbtProjectType.GITLAB,
            { repository: 'analytics/marketing', branch: 'main' },
        );
        const cloud = placeSummary(
            'cloud-uuid',
            'cloud_models',
            DbtProjectType.DBT_CLOUD_IDE,
            null,
        );
        routeApi(() => [gitlab, cloud], {
            [`GET ${sourcesUrl}/gitlab-uuid`]: () => ({
                ...gitlab,
                dbtConnection: gitlabConnection,
            }),
            [`GET ${sourcesUrl}/cloud-uuid`]: () => ({
                ...cloud,
                dbtConnection: dbtCloudConnection,
            }),
        });
        renderWithProviders(
            <MemoryRouter>
                <DbtSourcesPanel project={project} readOnly />
            </MemoryRouter>,
        );

        const gitlabPanel = await openRow('marketing');
        expect(within(gitlabPanel).getByText('GitLab')).toBeInTheDocument();
        expect(
            await within(gitlabPanel).findByRole('link', {
                name: 'analytics/marketing',
            }),
        ).toHaveAttribute('href', 'https://gitlab.com/analytics/marketing');
        expect(within(gitlabPanel).getByText('main')).toBeInTheDocument();

        const cloudPanel = await openRow('cloud_models');
        expect(within(cloudPanel).getByText('dbt cloud')).toBeInTheDocument();
        expect(
            within(cloudPanel).queryByText('Repository'),
        ).not.toBeInTheDocument();
    });

    it('names a GitLab source that did not compile with its reason', async () => {
        const listed = placeSummary(
            'gitlab-uuid',
            'marketing',
            DbtProjectType.GITLAB,
            { repository: 'analytics/marketing', branch: 'main' },
        );
        routeApi(() => [listed], {
            [`GET ${sourcesUrl}/gitlab-uuid`]: () => ({
                ...listed,
                dbtConnection: gitlabConnection,
            }),
        });
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'DONE',
            steps: [],
            jobResults: {
                total: 3,
                errorCount: 0,
                connectionWarnings: [
                    'Source "marketing" failed: could not read the repository.',
                ],
            },
        };
        renderPanel();

        const panel = await openRow('marketing');
        expect(
            screen.getByRole('tab', { name: 'marketing' }),
        ).toHaveAccessibleDescription("Didn't compile");
        expect(
            within(panel).getByText(
                'Could not read the repository. The other sources compiled.',
            ),
        ).toBeInTheDocument();
        activeJobState.activeJob = undefined;
    });
});

describe('DbtSourcesPanel with a source that the Lightdash CLI deploys', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        activeJobState.activeJob = undefined;
    });

    const cliSummary = (projectDbtSourceUuid: string, name: string) =>
        placeSummary(projectDbtSourceUuid, name, DbtProjectType.NONE, null);

    const NOTE =
        'Lightdash does not read this source. Deploy its models with the Lightdash CLI.';

    const deployCommandIn = (container: HTMLElement) =>
        container.querySelector('pre code')?.textContent;

    const startAddingCli = async (
        user: ReturnType<typeof userEvent.setup>,
        kindName: string,
    ) => {
        await user.click(
            await screen.findByRole('button', { name: 'Add source' }),
        );
        const newRow = await screen.findByRole('tabpanel', {
            name: 'New source',
        });
        await user.click(
            within(newRow).getByRole('button', {
                name: new RegExp(`^${kindName}$`),
            }),
        );
        await user.click(
            within(newRow).getByRole('button', { name: /^Lightdash CLI/ }),
        );
        return newRow;
    };

    it.each(['dbt', 'Lightdash YAML'])(
        'adds a CLI source to a %s project with only a name, and does not compile',
        async (kindName) => {
            routeApi(() => [], {
                [`POST ${sourcesUrl}`]: (body) =>
                    cliSummary('created-uuid', (body as { name: string }).name),
            });
            const user = userEvent.setup();
            renderPanel();

            const newRow = await startAddingCli(user, kindName);
            expect(within(newRow).getByText(NOTE)).toBeInTheDocument();
            [
                /^Repository/,
                /^Branch/,
                /^Personal access token/,
                /^Target name/,
                /^Database/,
                /^Schema/,
            ].forEach((label) =>
                expect(
                    within(newRow).queryByLabelText(label),
                ).not.toBeInTheDocument(),
            );
            expect(
                within(newRow).queryByText(/dbt version/),
            ).not.toBeInTheDocument();
            expect(
                within(newRow).queryByText('Environment variables'),
            ).not.toBeInTheDocument();
            expect(
                within(newRow).queryByText(/deployed using the CLI/),
            ).not.toBeInTheDocument();
            expect(
                within(newRow).queryByRole('button', {
                    name: 'Add and compile',
                }),
            ).not.toBeInTheDocument();

            await typeInto(
                user,
                within(newRow).getByLabelText(/^Name/),
                'cli_models',
            );
            expect(deployCommandIn(newRow)).toBe(
                'lightdash deploy --source cli_models',
            );
            expect(
                within(newRow).getByRole('button', { name: 'Copy command' }),
            ).toBeInTheDocument();

            await user.click(
                within(newRow).getByRole('button', { name: 'Add' }),
            );
            await waitFor(() =>
                expect(requestBodies('POST', sourcesUrl)).toHaveLength(1),
            );
            expect(requestBodies('POST', sourcesUrl)[0]).toEqual({
                name: 'cli_models',
                dbtConnection: { type: DbtProjectType.NONE },
                warehouseLocation: noLocation,
            });
            await waitFor(() =>
                expect(
                    screen.queryByRole('tabpanel', { name: 'New source' }),
                ).not.toBeInTheDocument(),
            );
            expect(compile).not.toHaveBeenCalled();
        },
    );

    it('keeps an invalid name out of the deploy command of a new CLI source', async () => {
        routeApi(() => []);
        const user = userEvent.setup();
        renderPanel();

        const newRow = await startAddingCli(user, 'dbt');
        const name = within(newRow).getByLabelText(/^Name/);
        await typeInto(user, name, 'scout-qa-cli');
        await user.tab();

        expect(
            await within(newRow).findByText(
                'Use only letters, numbers, and underscores',
            ),
        ).toBeInTheDocument();
        expect(deployCommandIn(newRow)).toBe(
            'lightdash deploy --source <name>',
        );

        await typeInto(user, name, 'cli_models');
        expect(deployCommandIn(newRow)).toBe(
            'lightdash deploy --source cli_models',
        );
    });

    it('shows a terminal icon and no compile status on a CLI source row', async () => {
        routeApi(() => [cliSummary('cli-uuid', 'cli_models')]);
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'DONE',
            steps: [],
            jobResults: {
                total: 1,
                errorCount: 0,
                connectionWarnings: [
                    'Source "cli_models" failed: could not read the repository.',
                ],
            },
        };
        renderPanel();

        const tab = await screen.findByRole('tab', { name: 'cli_models' });
        expect(tab.querySelector('.tabler-icon-terminal-2')).not.toBeNull();
        expect(tab.querySelector('img')).toBeNull();
        expect(tab).not.toHaveAccessibleDescription();
        const panel = await openRow('cli_models');
        expect(
            within(panel).queryByText(/Couldn't compile/),
        ).not.toBeInTheDocument();
    });

    it('does not name a CLI source in the compile failure of another source', async () => {
        routeApi(() => [
            summary('marketing-uuid', 'marketing', false),
            cliSummary('cli-uuid', 'cli_models'),
        ]);
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'DONE',
            steps: [],
            jobResults: {
                total: 1,
                errorCount: 0,
                connectionWarnings: [
                    'Source "cli_models" failed: could not read the repository.',
                ],
            },
        };
        renderPanel();

        const panel = await openRow('marketing');
        expect(
            await within(panel).findByRole('button', {
                name: 'Save and compile',
            }),
        ).toBeInTheDocument();
        expect(
            within(panel).queryByText(/Couldn't compile/),
        ).not.toBeInTheDocument();
    });

    it('shows the name, the note and the deploy command when a CLI source is opened', async () => {
        routeApi(() => [cliSummary('cli-uuid', 'cli_models')]);
        renderPanel();

        const panel = await openRow('cli_models');
        expect(within(panel).getByLabelText(/^Name/)).toHaveValue('cli_models');
        expect(within(panel).getByText(NOTE)).toBeInTheDocument();
        expect(deployCommandIn(panel)).toBe(
            'lightdash deploy --source cli_models',
        );
        expect(
            within(panel).queryByRole('button', { name: 'Save and compile' }),
        ).not.toBeInTheDocument();
        expect(
            within(panel).queryByLabelText(/^Repository/),
        ).not.toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Remove source' }),
        ).toBeInTheDocument();
    });

    it('renames a CLI source with only its name, and does not compile', async () => {
        const url = `${sourcesUrl}/cli-uuid`;
        let listed = cliSummary('cli-uuid', 'cli_models');
        routeApi(() => [listed], {
            [`PATCH ${url}`]: (body) => {
                listed = cliSummary(
                    'cli-uuid',
                    (body as { name: string }).name,
                );
                return listed;
            },
        });
        const user = userEvent.setup();
        renderPanel();

        const panel = await openRow('cli_models');
        await typeInto(
            user,
            within(panel).getByLabelText(/^Name/),
            'finance_cli',
        );
        await user.click(within(panel).getByRole('button', { name: 'Save' }));

        await waitFor(() =>
            expect(requestBodies('PATCH', url)).toHaveLength(1),
        );
        expect(requestBodies('PATCH', url)[0]).toEqual({ name: 'finance_cli' });
        const renamed = await openRow('finance_cli');
        await waitFor(() =>
            expect(deployCommandIn(renamed)).toBe(
                'lightdash deploy --source finance_cli',
            ),
        );
        expect(compile).not.toHaveBeenCalled();
    });

    describe('Enter in a field inside the project form', () => {
        const submitProject = vi.fn((event: { preventDefault: () => void }) =>
            event.preventDefault(),
        );

        const renderPanelInProjectForm = () =>
            renderWithProviders(
                <MemoryRouter>
                    <form onSubmit={submitProject}>
                        <DbtSourcesPanel
                            project={project}
                            primaryEditor={<div>{OLD_PROJECT_FORM}</div>}
                            primaryConnection={noConnection}
                            primarySaveLabel="Save and compile"
                        />
                    </form>
                </MemoryRouter>,
            );

        it('adds the CLI source and does not save the project', async () => {
            routeApi(() => [], {
                [`POST ${sourcesUrl}`]: (body) =>
                    cliSummary('created-uuid', (body as { name: string }).name),
            });
            const user = userEvent.setup();
            renderPanelInProjectForm();

            const newRow = await startAddingCli(user, 'dbt');
            await user.type(
                within(newRow).getByLabelText(/^Name/),
                'cli_models{Enter}',
            );

            await waitFor(() =>
                expect(requestBodies('POST', sourcesUrl)).toEqual([
                    {
                        name: 'cli_models',
                        dbtConnection: { type: DbtProjectType.NONE },
                        warehouseLocation: noLocation,
                    },
                ]),
            );
            expect(submitProject).not.toHaveBeenCalled();
        });

        it('renames the CLI source and does not save the project', async () => {
            const url = `${sourcesUrl}/cli-uuid`;
            let listed = cliSummary('cli-uuid', 'cli_models');
            routeApi(() => [listed], {
                [`PATCH ${url}`]: (body) => {
                    listed = cliSummary(
                        'cli-uuid',
                        (body as { name: string }).name,
                    );
                    return listed;
                },
            });
            const user = userEvent.setup();
            renderPanelInProjectForm();

            const panel = await openRow('cli_models');
            const name = within(panel).getByLabelText(/^Name/);
            await user.clear(name);
            await user.type(name, 'finance_cli{Enter}');

            await waitFor(() =>
                expect(requestBodies('PATCH', url)).toEqual([
                    { name: 'finance_cli' },
                ]),
            );
            expect(submitProject).not.toHaveBeenCalled();
        });

        it('does nothing when the CLI source name did not change', async () => {
            routeApi(() => [cliSummary('cli-uuid', 'cli_models')]);
            const user = userEvent.setup();
            renderPanelInProjectForm();

            const panel = await openRow('cli_models');
            await user.type(within(panel).getByLabelText(/^Name/), '{Enter}');

            expect(
                requestBodies('PATCH', `${sourcesUrl}/cli-uuid`),
            ).toHaveLength(0);
            expect(submitProject).not.toHaveBeenCalled();
        });
    });

    it('shows the note and the deploy command on a read-only CLI source', async () => {
        routeApi(() => [cliSummary('cli-uuid', 'cli_models')]);
        renderWithProviders(
            <MemoryRouter>
                <DbtSourcesPanel project={project} readOnly />
            </MemoryRouter>,
        );

        const panel = await openRow('cli_models');
        expect(within(panel).getByText(NOTE)).toBeInTheDocument();
        expect(deployCommandIn(panel)).toBe(
            'lightdash deploy --source cli_models',
        );
        expect(within(panel).queryByText('Type')).not.toBeInTheDocument();
    });

    it('removes a CLI source with a DELETE and compiles the pulled sources that remain', async () => {
        let listed = [
            summary('marketing-uuid', 'marketing', false),
            cliSummary('cli-uuid', 'cli_models'),
        ];
        routeApi(() => listed, {
            [`DELETE ${sourcesUrl}/cli-uuid`]: () => {
                listed = listed.slice(0, 1);
                return undefined;
            },
        });
        const user = userEvent.setup();
        renderPanel();

        const dialog = await removeFrom(user, 'cli_models');
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        await waitFor(() => expect(deleteCalls()).toHaveLength(1));
        expect(deleteCalls()[0][0].url).toBe(`${sourcesUrl}/cli-uuid`);
        await waitFor(() => expect(compile).toHaveBeenCalledTimes(1));
    });

    it('does not compile after a removal that leaves only CLI sources', async () => {
        let listed = [
            summary('marketing-uuid', 'marketing', false),
            cliSummary('cli-uuid', 'cli_models'),
        ];
        routeApi(() => listed, {
            [`DELETE ${sourcesUrl}/marketing-uuid`]: () => {
                listed = listed.slice(1);
                return undefined;
            },
        });
        const user = userEvent.setup();
        renderPanel();

        const dialog = await removeFrom(user, 'marketing');
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        await waitFor(() => expect(deleteCalls()).toHaveLength(1));
        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
        expect(compile).not.toHaveBeenCalled();
    });
});
