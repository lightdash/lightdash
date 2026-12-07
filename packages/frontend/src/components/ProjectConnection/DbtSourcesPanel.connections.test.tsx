import { DbtProjectType } from '@lightdash/common';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { renderWithProviders } from '../../testing/testUtils';
import DbtSourcesPanel from './DbtSourcesPanel';

const panelFor = async (label: string) => {
    const name = label.replace(/^Settings for /, '');
    const tab = await screen.findByRole('tab', { name });
    if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab);
    return screen.findByRole('tabpanel', { name: label });
};

const compile = vi.hoisted(() => vi.fn());
const jobObserver = vi.hoisted(() => ({
    onSuccess: undefined as
        | ((job: { jobUuid: string; jobStatus: 'DONE' | 'RUNNING' }) => void)
        | undefined,
}));

vi.mock('../../api');

const activeJobState = vi.hoisted(() => ({
    activeJob: undefined as unknown,
    setIsJobsDrawerOpen: vi.fn(),
}));

vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => activeJobState,
}));

const individualCompile = vi.hoisted(() => ({ enabled: true }));
vi.mock('../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => individualCompile.enabled,
}));

vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({ data: { enabled: true } }),
}));

vi.mock('../../hooks/useRefreshServer', () => ({
    useRefreshServer: () => ({ mutate: compile, isLoading: false }),
    useJob: (
        _jobId: string | undefined,
        onSuccess: typeof jobObserver.onSuccess,
    ) => {
        jobObserver.onSuccess = onSuccess;
    },
}));

const mockApi = sharedLightdashApi as unknown as Mock;

const sourcesUrl = '/projects/project-uuid/dbt-sources';
const bindingsUrl =
    '/projects/project-uuid/warehouse-connections/dbt-sources/bindings';
const bindUrl = (sourceUuid: string) =>
    `/projects/project-uuid/warehouse-connections/dbt-sources/${sourceUuid}`;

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
});

const bindings = {
    connections: [
        {
            warehouseConnectionUuid: 'original-uuid',
            name: 'Main warehouse',
            isOriginal: true,
        },
        {
            warehouseConnectionUuid: 'finance-uuid',
            name: 'Finance warehouse',
            isOriginal: false,
        },
    ],
    sources: [
        {
            projectDbtSourceUuid: 'marketing-uuid',
            warehouseConnectionUuid: null,
        },
        {
            projectDbtSourceUuid: 'finance-source-uuid',
            warehouseConnectionUuid: 'finance-uuid',
        },
    ],
};

type Call = { url: string; method: string; body?: string };

const routeApi = (
    bindError?: unknown,
    currentBindings: typeof bindings = bindings,
) => {
    mockApi.mockImplementation(async ({ url, method }: Call) => {
        if (url === sourcesUrl && method === 'GET') {
            return [
                summary('primary-uuid', 'dbt_project', true),
                summary('marketing-uuid', 'marketing', false),
                summary('finance-source-uuid', 'finance', false),
            ];
        }
        if (url === bindingsUrl && method === 'GET') return currentBindings;
        if (url.startsWith(`${sourcesUrl}/`) && method === 'GET') {
            const uuid = url.slice(sourcesUrl.length + 1);
            return {
                ...summary(uuid, uuid, false),
                dbtConnection: {
                    type: DbtProjectType.GITHUB,
                    repository: `org/${uuid}`,
                    branch: 'main',
                    project_sub_path: '/',
                    personal_access_token: '',
                    authorization_method: 'personal_access_token',
                },
            };
        }
        if (method === 'PUT' && url.startsWith(bindUrl(''))) {
            if (bindError) throw bindError;
            return undefined;
        }
        if (url === '/github/config') return { enabled: false };
        throw new Error(`Unexpected call ${method} ${url}`);
    });
};

const callsTo = (url: string, method: string) =>
    mockApi.mock.calls
        .map(([call]) => call as Call)
        .filter((call) => call.url === url && call.method === method);

const renderPanel = (
    connectionRoute: 'single' | 'multi',
    { includeFirstSourceEditor = false } = {},
) => {
    renderWithProviders(
        <MemoryRouter>
            <DbtSourcesPanel
                project={{ projectUuid: 'project-uuid', connectionRoute }}
                primaryEditor={
                    includeFirstSourceEditor ? 'Repository settings' : undefined
                }
                primarySaveLabel={
                    includeFirstSourceEditor ? 'Save and compile' : undefined
                }
            />
        </MemoryRouter>,
    );
    return userEvent.setup();
};

const editSource = async (
    user: ReturnType<typeof userEvent.setup>,
    sourceName: string,
) => {
    await panelFor(`Settings for ${sourceName}`);
    return screen.findByRole('radiogroup', {
        name: `Connection for ${sourceName}`,
    });
};

const pick = async (
    user: ReturnType<typeof userEvent.setup>,
    sourceName: string,
    connectionName: string,
) => {
    const pills = await editSource(user, sourceName);
    await user.click(
        within(pills).getByRole('radio', { name: connectionName }),
    );
};

describe('DbtSourcesPanel connections', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        jobObserver.onSuccess = undefined;
        individualCompile.enabled = true;
        routeApi();
    });

    describe('a first source bound to an extra connection', () => {
        const firstSourceOnFinance = {
            ...bindings,
            sources: [
                {
                    projectDbtSourceUuid: 'primary-uuid',
                    warehouseConnectionUuid: 'finance-uuid',
                },
                ...bindings.sources,
            ],
        };

        it('moves the first source to another connection and compiles', async () => {
            routeApi(undefined, firstSourceOnFinance);
            const user = renderPanel('multi', {
                includeFirstSourceEditor: true,
            });

            const pills = await editSource(user, 'dbt_project');
            expect(
                within(pills).getByRole('radio', { name: 'Finance warehouse' }),
            ).toBeChecked();
            await user.click(
                within(pills).getByRole('radio', { name: 'Main warehouse' }),
            );

            await waitFor(() =>
                expect(callsTo(bindUrl('primary-uuid'), 'PUT')).toHaveLength(1),
            );
            expect(callsTo(bindUrl('primary-uuid'), 'PUT')[0].body).toBe(
                JSON.stringify({ warehouseConnectionUuid: null }),
            );
            await waitFor(() =>
                expect(compile).toHaveBeenCalledWith({ syncContent: false }),
            );
        });

        it('links the first source to the original connection with the flag off', async () => {
            individualCompile.enabled = false;
            routeApi(undefined, firstSourceOnFinance);
            renderPanel('multi', { includeFirstSourceEditor: true });

            const panel = await panelFor('Settings for dbt_project');
            expect(
                await within(panel).findByRole('link', {
                    name: 'Open Main warehouse on Warehouse connections',
                }),
            ).toBeInTheDocument();
            expect(
                within(panel).queryByRole('radiogroup', {
                    name: 'Connection for dbt_project',
                }),
            ).not.toBeInTheDocument();
        });
    });

    it('renders the single-project panel with no connection controls and no binding request', async () => {
        renderPanel('single');

        expect(await screen.findByText('marketing')).toBeInTheDocument();
        await new Promise((resolve) => {
            setTimeout(resolve, 50);
        });
        expect(
            mockApi.mock.calls
                .map(([call]) => (call as Call).url)
                .filter(
                    (url) =>
                        !url.includes('/compile-logs') &&
                        !url.startsWith(`${sourcesUrl}/`),
                ),
        ).toEqual([sourcesUrl]);
        expect(callsTo(bindingsUrl, 'GET')).toHaveLength(0);
        expect(
            screen.queryByRole('radiogroup', { name: /Connection for/ }),
        ).not.toBeInTheDocument();
    });

    it('shows the connection of each source, and opens a source to change it', async () => {
        const user = renderPanel('multi');

        expect(
            await screen.findByRole('link', {
                name: 'Open Main warehouse on Warehouse connections',
            }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('radiogroup', { name: /Connection for/ }),
        ).not.toBeInTheDocument();

        const pills = await editSource(user, 'marketing');
        expect(
            within(await panelFor('Settings for marketing')).getByRole('link', {
                name: 'New connection',
            }),
        ).toHaveAttribute(
            'href',
            '/generalSettings/projectManagement/project-uuid/dataConnections/warehouse?connection=new',
        );
        expect(
            within(pills).getByRole('radio', { name: 'Main warehouse' }),
        ).toBeChecked();
        expect(
            screen.queryByRole('radiogroup', {
                name: 'Connection for finance',
            }),
        ).not.toBeInTheDocument();
    });

    it('binds a source to an extra connection and compiles straight away', async () => {
        const user = renderPanel('multi');

        await pick(user, 'marketing', 'Finance warehouse');

        await waitFor(() =>
            expect(callsTo(bindUrl('marketing-uuid'), 'PUT')).toHaveLength(1),
        );
        expect(
            JSON.parse(callsTo(bindUrl('marketing-uuid'), 'PUT')[0].body!),
        ).toEqual({ warehouseConnectionUuid: 'finance-uuid' });
        await waitFor(() =>
            expect(compile).toHaveBeenCalledWith({ syncContent: false }),
        );
        expect(
            screen.queryByRole('button', { name: 'Compile now' }),
        ).not.toBeInTheDocument();
    });

    it('binds a source back to the original with a null binding', async () => {
        const user = renderPanel('multi');

        await pick(user, 'finance', 'Main warehouse');

        await waitFor(() =>
            expect(callsTo(bindUrl('finance-source-uuid'), 'PUT')).toHaveLength(
                1,
            ),
        );
        expect(
            JSON.parse(callsTo(bindUrl('finance-source-uuid'), 'PUT')[0].body!),
        ).toEqual({ warehouseConnectionUuid: null });
    });

    it.each([
        { source: 'marketing', includeFirstSourceEditor: false },
        { source: 'dbt_project', includeFirstSourceEditor: true },
    ])(
        'shows the server error and does not compile when a binding for $source is refused',
        async ({ source, includeFirstSourceEditor }) => {
            routeApi({
                status: 'error',
                error: {
                    name: 'NotFoundError',
                    message: 'Connection not found',
                    statusCode: 404,
                    data: {},
                },
            });
            const user = renderPanel('multi', { includeFirstSourceEditor });

            await pick(user, source, 'Finance warehouse');

            expect(
                await screen.findByText('Connection not found'),
            ).toBeInTheDocument();
            expect(
                screen.getByText(
                    `Couldn't switch ${source} to Finance warehouse`,
                ),
            ).toBeInTheDocument();
            expect(compile).not.toHaveBeenCalled();
        },
    );
});
