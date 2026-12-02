import { DbtProjectType } from '@lightdash/common';
import { screen, within, fireEvent } from '@testing-library/react';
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
const activeJobState = vi.hoisted(() => ({
    activeJob: undefined as unknown,
    setIsJobsDrawerOpen: vi.fn(),
}));

vi.mock('../../api');
vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => activeJobState,
}));
vi.mock('../../hooks/useIndividualDbtSourceCompileEnabled', () => ({
    useIndividualDbtSourceCompileEnabled: () => false,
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
const sourceUrl = `${sourcesUrl}/marketing-uuid`;
const bindingsUrl =
    '/projects/project-uuid/warehouse-connections/dbt-sources/bindings';
const bindUrl = (sourceUuid: string) =>
    `/projects/project-uuid/warehouse-connections/dbt-sources/${sourceUuid}`;

const apiError = (name: string, message: string, statusCode = 500) => ({
    status: 'error',
    error: { name, message, statusCode, data: {} },
});

const summary = (
    projectDbtSourceUuid: string,
    name: string,
    isPrimary: boolean,
    hasCredentialError = false,
) => ({
    projectDbtSourceUuid,
    name,
    isPrimary,
    precedence: isPrimary ? 0 : 1,
    hasCredentialError,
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
    ],
};

const gitConnection = {
    type: DbtProjectType.GITHUB,
    environment: [],
    target: '',
    selector: '',
    repository: 'org/marketing',
    personal_access_token: '',
    installation_id: '',
    authorization_method: 'personal_access_token' as const,
    branch: 'main',
    project_sub_path: '/',
    host_domain: 'github.com',
};

type Call = { url: string; method: string; body?: string };
type Handler = (call: Call) => unknown;

const routeApi = (overrides: Record<string, Handler> = {}) => {
    const handlers: Record<string, Handler> = {
        [`GET ${sourcesUrl}`]: () => [
            summary('primary-uuid', 'dbt_project', true),
            summary('marketing-uuid', 'marketing', false),
        ],
        [`GET ${bindingsUrl}`]: () => bindings,
        [`GET ${sourceUrl}`]: () => ({
            ...summary('marketing-uuid', 'marketing', false),
            dbtConnection: gitConnection,
        }),
        ...overrides,
    };
    mockApi.mockImplementation(async (call: Call) => {
        const handler = handlers[`${call.method} ${call.url}`];
        if (handler) return handler(call);
        if (call.url.startsWith('/projects/project-uuid/compile-logs')) {
            return {
                data: [],
                pagination: { page: 1, pageSize: 1, totalPageCount: 0 },
            };
        }
        if (call.url === '/github/config') {
            return { enabled: true, installationId: 'installation-id' };
        }
        if (call.url === '/github/repos/list') {
            return [{ fullName: 'org/repo' }];
        }
        throw apiError(
            'NotFoundError',
            `Unexpected ${call.method} ${call.url}`,
        );
    });
};

const callsTo = (url: string, method: string) =>
    mockApi.mock.calls
        .map(([call]) => call as Call)
        .filter((call) => call.url === url && call.method === method);

const renderPanel = () => {
    renderWithProviders(
        <MemoryRouter>
            <DbtSourcesPanel
                project={{
                    projectUuid: 'project-uuid',
                    connectionRoute: 'multi',
                }}
            />
        </MemoryRouter>,
    );
    return userEvent.setup();
};

const openRow = async (
    user: ReturnType<typeof userEvent.setup>,
    name: string,
) => {
    await panelFor(`Settings for ${name}`);
    return panelFor(`Settings for ${name}`);
};

describe('DbtSourcesPanel failure states', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        activeJobState.activeJob = undefined;
    });

    it('offers a retry when the source list fails, and recovers', async () => {
        let fail = true;
        routeApi({
            [`GET ${sourcesUrl}`]: () => {
                if (fail) throw apiError('UnexpectedServerError', 'Boom');
                return [summary('primary-uuid', 'dbt_project', true)];
            },
        });
        const user = renderPanel();

        expect(
            await screen.findByText("Couldn't load sources"),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Add source' }),
        ).not.toBeInTheDocument();

        fail = false;
        await user.click(screen.getByRole('button', { name: 'Try again' }));
        expect(await screen.findByText('dbt_project')).toBeInTheDocument();
    });

    it('reports a failed bindings load once under the list, never a dash per row', async () => {
        let fail = true;
        routeApi({
            [`GET ${bindingsUrl}`]: () => {
                if (fail) throw apiError('UnexpectedServerError', 'Boom');
                return bindings;
            },
        });
        const user = renderPanel();

        expect(
            await screen.findByText(
                "Couldn't load which connection each source compiles against",
            ),
        ).toBeInTheDocument();
        expect(screen.queryByText('—')).not.toBeInTheDocument();
        expect(
            screen.getAllByRole('button', { name: 'Try again' }),
        ).toHaveLength(1);

        fail = false;
        await user.click(screen.getByRole('button', { name: 'Try again' }));
        expect(
            await screen.findByRole('link', {
                name: /Open Main warehouse on Warehouse connections/,
            }),
        ).toBeInTheDocument();
        expect(
            screen.queryByText(
                "Couldn't load which connection each source compiles against",
            ),
        ).not.toBeInTheDocument();
    });

    it('stops loading the edit form when the source fails to load', async () => {
        routeApi({
            [`GET ${sourceUrl}`]: () => {
                throw apiError('UnexpectedServerError', 'Boom');
            },
        });
        const user = renderPanel();
        const region = await openRow(user, 'marketing');

        expect(
            await within(region).findByText("Couldn't load this source"),
        ).toBeInTheDocument();
        expect(within(region).getByText('Boom')).toBeInTheDocument();
        expect(
            within(region).queryByRole('button', { name: 'Cancel' }),
        ).not.toBeInTheDocument();
    });

    it('shows a failed save in the form and does not compile', async () => {
        routeApi({
            [`PATCH ${sourceUrl}`]: () => {
                throw apiError(
                    'ParameterError',
                    'Branch release-2024 was not found',
                    400,
                );
            },
        });
        const user = renderPanel();
        const region = await openRow(user, 'marketing');
        await user.click(
            await within(region).findByRole('button', {
                name: 'Save and compile',
            }),
        );

        expect(
            await within(region).findByText("Couldn't save the source"),
        ).toBeInTheDocument();
        expect(
            within(region).getByText('Branch release-2024 was not found'),
        ).toBeInTheDocument();
        expect(compile).not.toHaveBeenCalled();
    });

    it('puts a taken name on the Name field', async () => {
        routeApi({
            [`PATCH ${sourceUrl}`]: () => {
                throw apiError(
                    'AlreadyExistsError',
                    'A dbt source named "finance" already exists on this project',
                    409,
                );
            },
        });
        const user = renderPanel();
        const region = await openRow(user, 'marketing');
        const name = await within(region).findByRole('textbox', {
            name: /Name/,
        });
        await user.clear(name);
        await user.type(name, 'finance');
        await user.click(
            within(region).getByRole('button', { name: 'Save and compile' }),
        );

        expect(
            await within(region).findByText(
                'A dbt source named "finance" already exists on this project',
            ),
        ).toBeInTheDocument();
        expect(
            within(region).queryByText("Couldn't save the source"),
        ).not.toBeInTheDocument();
    });

    it('locks the connection pills and says why Save and compile is off while a compile runs', async () => {
        activeJobState.activeJob = {
            jobUuid: 'job',
            projectUuid: 'project-uuid',
            jobType: 'COMPILE_PROJECT',
            jobStatus: 'RUNNING',
            steps: [],
        };
        routeApi();
        const user = renderPanel();
        const region = await openRow(user, 'marketing');
        const save = await within(region).findByRole('button', {
            name: 'Save and compile',
        });
        expect(save).toBeDisabled();

        for (const pill of within(region).getAllByRole('radio')) {
            expect(pill).toBeDisabled();
        }
        await user.hover(save.parentElement as HTMLElement);
        expect(
            await screen.findByText(
                'A compile is running. Save once it finishes.',
            ),
        ).toBeInTheDocument();
    });

    it('marks unreadable credentials in the list and offers removal, not editing', async () => {
        routeApi({
            [`GET ${sourcesUrl}`]: () => [
                summary('primary-uuid', 'dbt_project', true),
                summary('marketing-uuid', 'marketing', false, true),
            ],
        });
        const user = renderPanel();

        const region = await openRow(user, 'marketing');
        expect(
            within(region).getByText("Couldn't read the git credentials"),
        ).toBeInTheDocument();
        expect(
            within(screen.getByRole('tablist')).getByText(
                'Credentials unreadable',
            ),
        ).toBeInTheDocument();
        expect(
            within(region).queryByRole('button', { name: 'Edit' }),
        ).not.toBeInTheDocument();
        await user.click(
            within(region).getByRole('button', { name: 'Remove source' }),
        );
        expect(await screen.findByRole('dialog')).toBeInTheDocument();
        expect(callsTo(sourceUrl, 'GET')).toHaveLength(0);
    });

    it('keeps a failed removal in the dialog', async () => {
        routeApi({
            [`DELETE ${sourceUrl}`]: () => {
                throw apiError('ForbiddenError', 'Only admins can remove', 403);
            },
        });
        const user = renderPanel();
        const region = await openRow(user, 'marketing');
        await user.click(
            await within(region).findByRole('button', {
                name: 'Remove source',
            }),
        );
        const dialog = await screen.findByRole('dialog');
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        expect(
            await within(dialog).findByText("Couldn't remove the source"),
        ).toBeInTheDocument();
        expect(
            within(dialog).getByText('Only admins can remove'),
        ).toBeInTheDocument();
        expect(compile).not.toHaveBeenCalled();
    });

    it('closes the add row, compiles and flags the source when its connection switch fails', async () => {
        const created = summary('new-uuid', 'repo', false);
        let listed = [
            summary('primary-uuid', 'dbt_project', true),
            summary('marketing-uuid', 'marketing', false),
        ];
        routeApi({
            [`GET ${sourcesUrl}`]: () => listed,
            [`POST ${sourcesUrl}`]: () => {
                listed = [...listed, created];
                return created;
            },
            [`PUT ${bindUrl('new-uuid')}`]: () => {
                throw apiError(
                    'NotFoundError',
                    'Warehouse connection not found',
                    404,
                );
            },
        });
        const user = renderPanel();
        await user.click(
            await screen.findByRole('button', { name: 'Add source' }),
        );
        const addRow = await screen.findByRole('tabpanel', {
            name: 'New source',
        });
        await user.click(
            within(addRow).getByRole('button', { name: /^GitHub/ }),
        );
        await user.click(
            await within(addRow).findByRole('textbox', { name: /Repository/ }),
        );
        await user.click(
            await screen.findByRole('option', { name: 'org/repo' }),
        );
        await user.click(
            await within(addRow).findByRole('radio', {
                name: /Finance warehouse/,
            }),
        );
        await user.click(
            within(addRow).getByRole('button', { name: 'Add and compile' }),
        );

        expect(
            await screen.findByText(
                "Couldn't switch repo to Finance warehouse",
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByText('Lightdash added repo on Main warehouse instead.'),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('tabpanel', { name: 'New source' }),
        ).not.toBeInTheDocument();
        expect(compile).toHaveBeenCalledWith({ syncContent: false });
        expect(callsTo(sourcesUrl, 'POST')).toHaveLength(1);
    });
});
