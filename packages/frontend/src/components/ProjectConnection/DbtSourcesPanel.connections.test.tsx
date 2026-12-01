import { DbtProjectType } from '@lightdash/common';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { renderWithProviders } from '../../testing/testUtils';
import DbtSourcesPanel from './DbtSourcesPanel';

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

const routeApi = (bindError?: unknown) => {
    mockApi.mockImplementation(async ({ url, method }: Call) => {
        if (url === sourcesUrl && method === 'GET') {
            return [
                summary('primary-uuid', 'dbt_project', true),
                summary('marketing-uuid', 'marketing', false),
                summary('finance-source-uuid', 'finance', false),
            ];
        }
        if (url === bindingsUrl && method === 'GET') return bindings;
        if (method === 'PUT' && url.startsWith(bindUrl(''))) {
            if (bindError) throw bindError;
            return undefined;
        }
        throw new Error(`Unexpected call ${method} ${url}`);
    });
};

const callsTo = (url: string, method: string) =>
    mockApi.mock.calls
        .map(([call]) => call as Call)
        .filter((call) => call.url === url && call.method === method);

const renderPanel = (connectionRoute: 'single' | 'multi') => {
    renderWithProviders(
        <MemoryRouter>
            <DbtSourcesPanel
                project={{ projectUuid: 'project-uuid', connectionRoute }}
            />
        </MemoryRouter>,
    );
    return userEvent.setup();
};

const editSource = async (
    user: ReturnType<typeof userEvent.setup>,
    sourceName: string,
) => {
    await user.click(
        await screen.findByRole('button', {
            name: `Settings for ${sourceName}`,
        }),
    );
    const region = await screen.findByRole('region', {
        name: `Settings for ${sourceName}`,
    });
    await user.click(within(region).getByRole('button', { name: 'Edit' }));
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
        routeApi();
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
                .filter((url) => !url.includes('/compile-logs')),
        ).toEqual([sourcesUrl]);
        expect(
            screen.queryByRole('radiogroup', { name: /Connection for/ }),
        ).not.toBeInTheDocument();
    });

    it('shows the connection of each source, and opens a source to change it', async () => {
        const user = renderPanel('multi');

        await waitFor(() =>
            expect(screen.getAllByText('Main warehouse')).toHaveLength(2),
        );
        expect(screen.getByText('Finance warehouse')).toBeInTheDocument();
        expect(
            screen.queryByRole('radiogroup', { name: /Connection for/ }),
        ).not.toBeInTheDocument();

        const pills = await editSource(user, 'marketing');
        expect(
            within(
                screen.getByRole('region', { name: 'Settings for marketing' }),
            ).getByRole('link', { name: 'New connection' }),
        ).toHaveAttribute(
            'href',
            '/generalSettings/projectManagement/project-uuid/dataConnections/warehouse?connection=new',
        );
        expect(
            within(pills).getByRole('radio', { name: 'Main warehouse' }),
        ).toBeChecked();
        expect(
            screen.queryByRole('button', { name: 'Settings for dbt_project' }),
        ).not.toBeInTheDocument();
    });

    it('binds a source to an extra connection, says the next compile moves its explores, and offers to compile', async () => {
        const user = renderPanel('multi');

        await pick(user, 'marketing', 'Finance warehouse');

        await waitFor(() =>
            expect(callsTo(bindUrl('marketing-uuid'), 'PUT')).toHaveLength(1),
        );
        expect(
            JSON.parse(callsTo(bindUrl('marketing-uuid'), 'PUT')[0].body!),
        ).toEqual({ warehouseConnectionUuid: 'finance-uuid' });
        expect(
            await screen.findByText(
                /marketing now compiles against Finance warehouse\. Its tables move to Finance warehouse on the next compile/,
            ),
        ).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: 'Compile now' }));
        expect(compile).toHaveBeenCalledWith(
            { syncContent: false },
            expect.anything(),
        );
        await act(async () => {
            compile.mock.lastCall?.[1]?.onSuccess({ jobUuid: 'job-uuid' });
        });
        expect(screen.getByText(/on the next compile/)).toBeInTheDocument();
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

    it('dismisses the rebinding note when the accepted compile completes', async () => {
        const user = renderPanel('multi');
        await pick(user, 'marketing', 'Finance warehouse');
        await screen.findByText(/on the next compile/);
        await user.click(screen.getByRole('button', { name: 'Compile now' }));
        compile.mock.lastCall?.[1]?.onSuccess({ jobUuid: 'job-uuid' });
        act(() => {
            jobObserver.onSuccess?.({ jobUuid: 'job-uuid', jobStatus: 'DONE' });
        });
        await waitFor(() =>
            expect(
                screen.queryByText(/on the next compile/),
            ).not.toBeInTheDocument(),
        );
    });

    it('shows the server error and no compile note when the binding is refused', async () => {
        routeApi({
            status: 'error',
            error: {
                name: 'NotFoundError',
                message: 'Connection not found',
                statusCode: 404,
                data: {},
            },
        });
        const user = renderPanel('multi');

        await pick(user, 'marketing', 'Finance warehouse');

        expect(
            await screen.findByText('Connection not found'),
        ).toBeInTheDocument();
        expect(
            screen.queryByText(/on the next compile/),
        ).not.toBeInTheDocument();
    });
});
