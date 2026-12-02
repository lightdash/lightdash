import {
    FeatureFlags,
    ProjectType,
    WarehouseTypes,
    type Project,
    type ProjectDbtSourceSummary,
    type WarehouseConnection,
} from '@lightdash/common';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode } from 'react';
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
import ConnectionsPanel from './ConnectionsPanel';

const flag = vi.hoisted(() => ({
    enabled: true,
    mixedTypesEnabled: true,
    loading: false,
}));

vi.mock('../../api');

vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: (id: FeatureFlags) => ({
        isInitialLoading: flag.loading,
        data: flag.loading
            ? undefined
            : {
                  enabled:
                      id === FeatureFlags.MixedWarehouseConnections
                          ? flag.mixedTypesEnabled
                          : flag.enabled,
              },
    }),
}));

const mockApi = sharedLightdashApi as unknown as Mock;

const original: WarehouseConnection = {
    warehouseConnectionUuid: 'original-uuid',
    projectUuid: 'project-uuid',
    name: 'Warehouse',
    isOriginal: true,
    warehouseType: WarehouseTypes.POSTGRES,
    organizationWarehouseCredentialsUuid: null,
    listAllDatabases: false,
    additionalDatabases: [],
    createdAt: new Date('2026-09-01T00:00:00Z'),
    updatedAt: new Date('2026-09-01T00:00:00Z'),
};

const extra: WarehouseConnection = {
    ...original,
    warehouseConnectionUuid: 'extra-uuid',
    name: 'Finance',
    isOriginal: false,
};

const source = (
    projectDbtSourceUuid: string,
    name: string,
    isPrimary = false,
): ProjectDbtSourceSummary => ({
    projectDbtSourceUuid,
    name,
    isPrimary,
    precedence: 0,
    type: null,
    repository: null,
    branch: null,
    projectSubPath: null,
    warehouseLocation: { database: null, schema: null },
    hasCredentialError: false,
});

const listUrl = '/projects/project-uuid/warehouse-connections';
const sourcesUrl = '/projects/project-uuid/dbt-sources';
const bindingsUrl = `${listUrl}/dbt-sources/bindings`;
const switchUrl = '/projects/project-uuid/warehouse-connection-mode';

const singleConnectionError = {
    status: 'error',
    error: {
        name: 'SingleConnectionProjectError',
        message: 'This project uses a single warehouse connection.',
        statusCode: 409,
        data: {},
    },
};

const listing = (
    connections: WarehouseConnection[],
    capabilities: { canAddConnection: boolean; reason: string | null } = {
        canAddConnection: true,
        reason: null,
    },
) => ({ connections, capabilities });

type Call = { url: string; method: string; body?: string };
type Handler = (call: Call) => unknown;

const routeApi = (handlers: Record<string, unknown>) => {
    mockApi.mockImplementation(async (call: Call) => {
        const handler = handlers[`${call.method} ${call.url}`];
        if (handler === undefined) {
            if (call.url === sourcesUrl) return [];
            throw new Error(`Unexpected ${call.method} ${call.url}`);
        }
        const result =
            typeof handler === 'function'
                ? (handler as Handler)(call)
                : handler;
        return result instanceof Error ? Promise.reject(result) : result;
    });
};

const rejectWith = (error: unknown) => () => Promise.reject(error);

const callsTo = (url: string, method = 'GET') =>
    mockApi.mock.calls
        .map(([call]) => call as Call)
        .filter((call) => call.url === url && call.method === method);

const organizationUuid = 'organization-uuid';

const projectRule = (action: 'manage' | 'update') => ({
    action,
    subject: 'Project' as const,
    conditions: { organizationUuid, projectUuid: 'project-uuid' },
});

type PanelProps = {
    primaryEditor?: ReactNode;
    primaryEditorForcedOpen?: boolean;
    primaryHint?: ReactNode;
    primaryTestResults?: ReactNode;
    onPrimaryTest?: () => void;
    onPrimaryCancel?: () => void;
};

const queryClientRef: { client: QueryClient | null } = { client: null };

const CaptureQueryClient = () => {
    queryClientRef.client = useQueryClient();
    return null;
};

const renderPanel = ({
    type = ProjectType.DEFAULT,
    abilityRules = [projectRule('manage')],
    primaryRequiresUserCredentials = false,
    connectionRoute,
    props = {},
    initialPath = '/',
}: {
    type?: ProjectType;
    abilityRules?: ReturnType<typeof projectRule>[];
    primaryRequiresUserCredentials?: boolean;
    connectionRoute?: Project['connectionRoute'];
    props?: PanelProps;
    initialPath?: string;
} = {}) => {
    renderWithProviders(
        <MemoryRouter initialEntries={[initialPath]}>
            <CaptureQueryClient />
            <form onSubmit={(event) => event.preventDefault()}>
                <ConnectionsPanel
                    savedProject={
                        {
                            projectUuid: 'project-uuid',
                            organizationUuid,
                            type,
                            connectionRoute,
                            warehouseConnection: {
                                type: WarehouseTypes.SNOWFLAKE,
                                account: 'acme-eu',
                                database: 'ANALYTICS',
                                requireUserCredentials:
                                    primaryRequiresUserCredentials,
                            },
                        } as Project
                    }
                    primaryEditor={<div>Page warehouse form</div>}
                    {...props}
                />
            </form>
        </MemoryRouter>,
        { user: { abilityRules } },
    );
    return userEvent.setup();
};

const settle = () =>
    new Promise((resolve) => {
        setTimeout(resolve, 50);
    });

const addButton = () =>
    screen.queryByRole('button', { name: 'Add connection' });

const waitForSingleMode = () =>
    screen.findByRole('button', { name: 'Add connection' });

describe('ConnectionsPanel', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        flag.enabled = true;
        flag.mixedTypesEnabled = true;
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('shows only the project connection and never lists connections while the rollout flag is off', async () => {
        flag.enabled = false;
        routeApi({});
        renderPanel();

        expect(
            await screen.findByRole('region', {
                name: 'Settings for Snowflake',
            }),
        ).toBeInTheDocument();
        await settle();
        expect(callsTo(listUrl)).toHaveLength(0);
        expect(addButton()).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: /^Actions for/ }),
        ).not.toBeInTheDocument();
    });

    it('shows only the project connection and never lists connections for a preview project', async () => {
        routeApi({});
        renderPanel({ type: ProjectType.PREVIEW });

        expect(
            await screen.findByRole('region', {
                name: 'Settings for Snowflake',
            }),
        ).toBeInTheDocument();
        await settle();
        expect(mockApi).not.toHaveBeenCalled();
        expect(addButton()).not.toBeInTheDocument();
    });

    it('shows only the project connection when the viewer can update but not manage the project', async () => {
        routeApi({});
        renderPanel({ abilityRules: [projectRule('update')] });

        expect(
            await screen.findByRole('region', {
                name: 'Settings for Snowflake',
            }),
        ).toBeInTheDocument();
        await settle();
        expect(callsTo(listUrl)).toHaveLength(0);
        expect(addButton()).not.toBeInTheDocument();
    });

    it('shows the project connection without an add action when the server refuses the viewer (403)', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith({
                status: 'error',
                error: {
                    name: 'ForbiddenError',
                    message:
                        'You do not have permission to manage this project',
                    statusCode: 403,
                    data: {},
                },
            }),
        });
        renderPanel();

        await waitFor(() => expect(callsTo(listUrl)).toHaveLength(1));
        await settle();
        expect(
            screen.getByRole('region', { name: 'Settings for Snowflake' }),
        ).toBeInTheDocument();
        expect(addButton()).not.toBeInTheDocument();
        expect(
            screen.queryByText("Couldn't load the connection list"),
        ).not.toBeInTheDocument();
    });

    it('shows one row for a single-connection project, used by every dbt source', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith(singleConnectionError),
            [`GET ${sourcesUrl}`]: [
                source('primary', 'jaffle_shop', true),
                source('marketing', 'marketing'),
            ],
            [`GET ${switchUrl}`]: {
                canSwitch: true,
                reason: null,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            },
        });
        renderPanel();

        await waitForSingleMode();
        expect(
            await screen.findByRole('link', {
                name: 'Open jaffle_shop on Model sources',
            }),
        ).toHaveAttribute(
            'href',
            '/generalSettings/projectManagement/project-uuid/dataConnections/semanticLayer?source=primary',
        );
        expect(
            screen.getByRole('link', {
                name: 'Open marketing on Model sources',
            }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('region', { name: 'Settings for Snowflake' }),
        ).toBeInTheDocument();
        expect(screen.getByText('acme-eu · ANALYTICS')).toBeInTheDocument();
        expect(
            screen.getAllByRole('region', { name: /^Settings for/ }),
        ).toHaveLength(1);
        expect(
            screen.queryByRole('button', { name: /^Actions for/ }),
        ).not.toBeInTheDocument();
        expect(screen.queryByText(/original/i)).not.toBeInTheDocument();
    });

    it('shows a dash when no dbt source uses the single connection', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith(singleConnectionError),
            [`GET ${switchUrl}`]: {
                canSwitch: true,
                reason: null,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            },
        });
        renderPanel();

        await waitForSingleMode();
        expect(await screen.findByText('—')).toBeInTheDocument();
    });

    it('opens the page form in the single row with Test connection, Cancel and Save', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith(singleConnectionError),
            [`GET ${switchUrl}`]: {
                canSwitch: true,
                reason: null,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            },
        });
        const onPrimaryTest = vi.fn();
        const onPrimaryCancel = vi.fn();
        const user = renderPanel({
            props: {
                onPrimaryTest,
                onPrimaryCancel,
                primaryHint: <span>You changed the database.</span>,
                primaryTestResults: <span>Connection test passed</span>,
            },
        });

        await waitForSingleMode();
        expect(
            screen.queryByText('Page warehouse form'),
        ).not.toBeInTheDocument();
        await screen.findByRole('region', { name: 'Settings for Snowflake' });
        const region = screen.getByRole('region', {
            name: 'Settings for Snowflake',
        });
        expect(
            within(region).queryByText('Page warehouse form'),
        ).not.toBeInTheDocument();
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(within(region).getByText('Page warehouse form')).toBeVisible();
        expect(
            within(region).getByText('You changed the database.'),
        ).toBeInTheDocument();
        expect(
            within(region).getByText('Connection test passed'),
        ).toBeInTheDocument();
        expect(
            within(region).getByRole('button', { name: 'Save' }),
        ).toHaveAttribute('type', 'submit');

        await user.click(
            within(region).getByRole('button', { name: 'Test connection' }),
        );
        expect(onPrimaryTest).toHaveBeenCalledTimes(1);

        await user.click(
            within(region).getByRole('button', { name: 'Cancel' }),
        );
        expect(onPrimaryCancel).toHaveBeenCalledTimes(1);
        expect(
            within(region).queryByText('Page warehouse form'),
        ).not.toBeInTheDocument();
        expect(
            within(region).getByRole('button', { name: 'Edit' }),
        ).toBeInTheDocument();
    });

    it('keeps the project connection open while the page form has errors', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith(singleConnectionError),
            [`GET ${switchUrl}`]: {
                canSwitch: true,
                reason: null,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            },
        });
        renderPanel({ props: { primaryEditorForcedOpen: true } });

        expect(
            await screen.findByRole('region', {
                name: 'Settings for Snowflake',
            }),
        ).toBeInTheDocument();
        expect(
            within(
                screen.getByRole('region', { name: 'Settings for Snowflake' }),
            ).queryByRole('button', { name: 'Edit' }),
        ).not.toBeInTheDocument();
    });

    it('opens the enable flow from Add connection on a single-connection project', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith(singleConnectionError),
            [`GET ${switchUrl}`]: {
                canSwitch: true,
                reason: null,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            },
        });
        const user = renderPanel();

        const button = await screen.findByRole('button', {
            name: 'Add connection',
        });
        await waitFor(() => expect(button).toBeEnabled());
        await user.click(button);
        const dialog = await screen.findByRole('dialog');
        expect(
            within(dialog).getByLabelText(/^Name of the current connection/),
        ).toHaveValue('Snowflake');
        expect(
            within(dialog).getByRole('button', {
                name: 'Add additional connection',
            }),
        ).toBeInTheDocument();
    });

    it('lists every connection as an equal row with no Original badge', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${sourcesUrl}`]: [
                source('primary', 'jaffle_shop', true),
                source('finance', 'finance_models'),
            ],
            [`GET ${bindingsUrl}`]: {
                connections: [
                    {
                        warehouseConnectionUuid: 'original-uuid',
                        name: 'Warehouse',
                        isOriginal: true,
                    },
                    {
                        warehouseConnectionUuid: 'extra-uuid',
                        name: 'Finance',
                        isOriginal: false,
                    },
                ],
                sources: [
                    {
                        projectDbtSourceUuid: 'finance',
                        warehouseConnectionUuid: 'extra-uuid',
                    },
                ],
            },
        });
        renderPanel({ connectionRoute: 'multi' });

        expect(
            await screen.findByRole('region', {
                name: 'Settings for Warehouse',
            }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('region', { name: 'Settings for Finance' }),
        ).toBeInTheDocument();
        expect(await screen.findByText('jaffle_shop')).toBeInTheDocument();
        expect(screen.getByText('finance_models')).toBeInTheDocument();
        expect(screen.queryByText('PostgreSQL')).not.toBeInTheDocument();
        expect(screen.queryByText(/original/i)).not.toBeInTheDocument();
    });

    it('opens the add form from a new connection link', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([
                { ...original, warehouseType: WarehouseTypes.SNOWFLAKE },
            ]),
        });
        renderPanel({ initialPath: '/settings?connection=new' });

        expect(
            await screen.findByRole('region', { name: 'New connection' }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('opens the enable flow from a new connection link on a single-connection project', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith(singleConnectionError),
            [`GET ${switchUrl}`]: {
                canSwitch: true,
                reason: null,
                originalWarehouseType: WarehouseTypes.SNOWFLAKE,
            },
        });
        renderPanel({ initialPath: '/settings?connection=new' });

        const dialog = await screen.findByRole('dialog');
        expect(
            within(dialog).getByRole('button', {
                name: 'Add additional connection',
            }),
        ).toBeInTheDocument();
    });

    it('scrolls to the linked connection row from the address', async () => {
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        routeApi({ [`GET ${listUrl}`]: listing([original, extra]) });
        renderPanel({
            connectionRoute: 'multi',
            initialPath: '/settings?connection=project',
        });

        expect(
            await screen.findByRole('region', {
                name: 'Settings for Warehouse',
            }),
        ).toBeInTheDocument();
        await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
        expect(scrollIntoView.mock.contexts[0]).toHaveAttribute(
            'data-row-key',
            'project-connection',
        );
    });

    it('shows skeleton rows, not the single-connection row, while a multi-connection project loads', async () => {
        flag.loading = true;
        try {
            renderPanel({ connectionRoute: 'multi' });
            expect(screen.getByLabelText('Loading')).toBeInTheDocument();
            expect(
                screen.queryByRole('region', { name: /^Settings for/ }),
            ).not.toBeInTheDocument();
        } finally {
            flag.loading = false;
        }
    });

    it('opens the page form on the project connection row in multi-connection mode', async () => {
        routeApi({ [`GET ${listUrl}`]: listing([original, extra]) });
        const user = renderPanel();

        await screen.findByRole('region', { name: 'Settings for Warehouse' });
        const region = screen.getByRole('region', {
            name: 'Settings for Warehouse',
        });
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(within(region).getByText('Page warehouse form')).toBeVisible();
        expect(
            within(region).getByRole('button', { name: 'Test connection' }),
        ).toBeInTheDocument();
    });

    it('has no row menu, and keeps name, SQL runner databases and removal in the form', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${listUrl}/extra-uuid`]: {
                ...extra,
                warehouseConnection: {
                    type: WarehouseTypes.POSTGRES,
                    host: 'finance.internal',
                    dbname: 'finance',
                    schema: 'public',
                    port: 5432,
                },
            },
        });
        const user = renderPanel();

        expect(
            await screen.findByRole('region', { name: 'Settings for Finance' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: /^Actions for/ }),
        ).not.toBeInTheDocument();

        await screen.findByRole('region', { name: 'Settings for Warehouse' });
        const projectRegion = screen.getByRole('region', {
            name: 'Settings for Warehouse',
        });
        await user.click(
            within(projectRegion).getByRole('button', { name: 'Edit' }),
        );
        expect(
            within(projectRegion).getByRole('textbox', { name: /^Name/ }),
        ).toHaveValue('Warehouse');
        expect(
            within(projectRegion).queryByRole('button', {
                name: 'Remove connection',
            }),
        ).not.toBeInTheDocument();

        await screen.findByRole('region', { name: 'Settings for Finance' });
        const region = screen.getByRole('region', {
            name: 'Settings for Finance',
        });
        await user.click(
            await within(region).findByRole('button', { name: 'Edit' }),
        );
        expect(
            await within(region).findByRole('textbox', { name: /^Name/ }),
        ).toHaveValue('Finance');
        expect(
            within(region).getByRole('switch', { name: /List all databases/ }),
        ).toBeInTheDocument();
        expect(
            within(region).getByRole('button', { name: 'Remove connection' }),
        ).toBeEnabled();
    });

    it('renames an extra connection from its form', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${listUrl}/extra-uuid`]: {
                ...extra,
                warehouseConnection: {
                    type: WarehouseTypes.POSTGRES,
                    host: 'finance.internal',
                    dbname: 'finance',
                    schema: 'public',
                    port: 5432,
                },
            },
            [`PATCH ${listUrl}/extra-uuid/name`]: { ...extra, name: 'Money' },
            [`PATCH ${listUrl}/extra-uuid`]: extra,
        });
        const user = renderPanel();
        await screen.findByRole('region', { name: 'Settings for Finance' });
        const region = screen.getByRole('region', {
            name: 'Settings for Finance',
        });
        await user.click(
            await within(region).findByRole('button', { name: 'Edit' }),
        );
        const name = await within(region).findByRole('textbox', {
            name: /^Name/,
        });
        await user.clear(name);
        await user.type(name, 'Money');
        await user.click(
            within(region).getByRole('button', { name: 'Test and save' }),
        );

        await waitFor(() =>
            expect(callsTo(`${listUrl}/extra-uuid/name`, 'PATCH')).toHaveLength(
                1,
            ),
        );
        expect(
            JSON.parse(callsTo(`${listUrl}/extra-uuid/name`, 'PATCH')[0].body!),
        ).toEqual({ name: 'Money' });
    }, 20_000);

    it('hides SQL runner database settings for unsupported warehouse types', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([
                { ...original, warehouseType: WarehouseTypes.SNOWFLAKE },
                { ...extra, warehouseType: WarehouseTypes.SNOWFLAKE },
            ]),
        });
        const user = renderPanel();
        await screen.findByRole('region', { name: 'Settings for Warehouse' });
        const region = screen.getByRole('region', {
            name: 'Settings for Warehouse',
        });
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(
            within(region).queryByRole('switch', {
                name: /List all databases/,
            }),
        ).not.toBeInTheDocument();
    });

    it.each([false, true])(
        'gates adding to a Trino project with the resolved mixed flag %s',
        async (enabled) => {
            flag.mixedTypesEnabled = enabled;
            routeApi({
                [`GET ${listUrl}`]: listing([
                    { ...original, warehouseType: WarehouseTypes.TRINO },
                ]),
            });
            renderPanel();
            const button = await screen.findByRole('button', {
                name: 'Add connection',
            });
            await waitFor(() =>
                expect(button).toHaveProperty('disabled', !enabled),
            );
        },
    );

    it('disables adding a connection when the project cannot hold another', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original], {
                canAddConnection: false,
                reason: 'Extra connections are not enabled for this organisation yet.',
            }),
        });
        renderPanel();

        expect(
            await screen.findByRole('button', { name: 'Add connection' }),
        ).toBeDisabled();
    });

    it('opens the add form as a new row from Add connection in multi-connection mode', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([
                { ...original, warehouseType: WarehouseTypes.SNOWFLAKE },
            ]),
        });
        const user = renderPanel();
        await user.click(
            await screen.findByRole('button', { name: 'Add connection' }),
        );
        const dialog = await screen.findByRole('region', {
            name: 'New connection',
        });
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Add connection' }),
        ).not.toBeInTheDocument();
        expect(
            await within(dialog).findByRole('textbox', { name: 'Account' }),
        ).toBeInTheDocument();
        expect(
            within(dialog).getByRole('textbox', { name: 'Warehouse' }),
        ).toBeInTheDocument();
        expect(
            within(dialog).getAllByRole('textbox', { name: 'Schema' }),
        ).toHaveLength(1);
        expect(
            within(dialog).queryByRole('radio', {
                name: 'Use organization credentials',
            }),
        ).not.toBeInTheDocument();
        expect(callsTo('/org/warehouse-credentials')).toHaveLength(0);
    });

    // Full panel render plus a multi-step form; the default 5 s is not enough on a shared CI runner.
    it('saves manual credentials after changing the warehouse type', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([
                { ...original, warehouseType: WarehouseTypes.SNOWFLAKE },
            ]),
            [`POST ${listUrl}`]: extra,
        });
        const user = renderPanel();
        await user.click(
            await screen.findByRole('button', { name: 'Add connection' }),
        );
        const dialog = await screen.findByRole('region', {
            name: 'New connection',
        });
        await user.click(within(dialog).getByLabelText(/^Name\s*\*?$/));
        await user.paste('Reporting');
        await user.click(
            within(dialog).getByRole('combobox', { name: 'Type' }),
        );
        await user.click(screen.getByRole('option', { name: 'Trino' }));
        for (const [name, value] of [
            ['Host', 'trino.internal'],
            ['User', 'reporter'],
            ['DB name', 'analytics'],
            ['Schema', 'public'],
        ]) {
            await user.click(
                within(dialog).getByLabelText(new RegExp(`^${name}\\s*\\*?$`)),
            );
            await user.paste(value);
        }
        await user.click(within(dialog).getByLabelText(/^Password/));
        await user.paste('trino-password');
        await user.click(
            within(dialog).getByRole('button', { name: 'Test and add' }),
        );
        await waitFor(() =>
            expect(mockApi).toHaveBeenCalledWith(
                expect.objectContaining({
                    url: listUrl,
                    method: 'POST',
                    body: JSON.stringify({
                        name: 'Reporting',
                        warehouseConnection: {
                            type: WarehouseTypes.TRINO,
                            schema: 'public',
                            host: 'trino.internal',
                            user: 'reporter',
                            password: 'trino-password',
                            requireUserCredentials: false,
                            port: 443,
                            dbname: 'analytics',
                            http_scheme: 'https',
                            source: '',
                        },
                    }),
                }),
            ),
        );
    }, 20_000);

    it('shows that a project extra inherits the primary credential setting', async () => {
        routeApi({ [`GET ${listUrl}`]: listing([original]) });
        const user = renderPanel();
        await user.click(
            await screen.findByRole('button', { name: 'Add connection' }),
        );
        const dialog = await screen.findByRole('region', {
            name: 'New connection',
        });
        await user.click(
            within(dialog).getByRole('button', { name: /advanced/i }),
        );
        expect(
            within(dialog).getByText(
                'Require users to provide their own credentials follows the primary connection.',
            ),
        ).toBeInTheDocument();
        expect(
            within(dialog).queryByText(
                'Require users to provide their own credentials',
            ),
        ).not.toBeInTheDocument();
    });

    it.each([true, false])(
        'offers None in the Snowflake add form only when the primary requires personal credentials: %s',
        async (required) => {
            routeApi({
                [`GET ${listUrl}`]: listing([
                    { ...original, warehouseType: WarehouseTypes.SNOWFLAKE },
                ]),
            });
            const user = renderPanel({
                primaryRequiresUserCredentials: required,
            });
            await user.click(
                await screen.findByRole('button', { name: 'Add connection' }),
            );
            await user.click(
                await screen.findByRole('combobox', {
                    name: /Authentication Type/,
                }),
            );
            expect(
                screen.queryByRole('option', { name: 'None' }) !== null,
            ).toBe(required);
            if (required) {
                await user.click(screen.getByRole('option', { name: 'None' }));
                expect(
                    screen.getByText(
                        /No project-level credentials will be used/,
                    ),
                ).toBeInTheDocument();
            }
        },
    );

    it.each([true, false])(
        'offers None in the Snowflake switch form only when the primary requires personal credentials: %s',
        async (required) => {
            routeApi({
                [`GET ${listUrl}`]: rejectWith(singleConnectionError),
                [`GET ${switchUrl}`]: {
                    canSwitch: true,
                    reason: null,
                    originalWarehouseType: WarehouseTypes.SNOWFLAKE,
                },
            });
            const user = renderPanel({
                primaryRequiresUserCredentials: required,
            });
            const button = await screen.findByRole('button', {
                name: 'Add connection',
            });
            await waitFor(() => expect(button).toBeEnabled());
            await user.click(button);
            const dialog = await screen.findByRole('dialog');
            await user.click(
                await within(dialog).findByRole('combobox', {
                    name: /Authentication Type/,
                }),
            );
            expect(
                screen.queryByRole('option', { name: 'None' }) !== null,
            ).toBe(required);
            if (required) {
                await user.click(screen.getByRole('option', { name: 'None' }));
                expect(
                    within(dialog).getByText(
                        /No project-level credentials will be used/,
                    ),
                ).toBeInTheDocument();
            }
        },
    );

    it('edits an extra connection inline with the inherited user credential setting', async () => {
        const shared = { ...extra, name: 'Shared' };
        routeApi({
            [`GET ${listUrl}`]: listing([original, shared]),
            [`GET ${listUrl}/extra-uuid`]: {
                ...shared,
                warehouseConnection: {
                    type: WarehouseTypes.POSTGRES,
                    host: 'shared.internal',
                    dbname: 'analytics',
                    schema: 'public',
                    port: 5432,
                    requireUserCredentials: true,
                },
            },
            [`PATCH ${listUrl}/extra-uuid`]: shared,
        });
        const user = renderPanel();
        await screen.findByRole('region', { name: 'Settings for Shared' });
        const region = screen.getByRole('region', {
            name: 'Settings for Shared',
        });
        expect(
            await within(region).findByText('shared.internal'),
        ).toBeInTheDocument();
        expect(within(region).queryByText('Schema')).not.toBeInTheDocument();
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(
            await within(region).findByRole('button', {
                name: 'Test and save',
            }),
        ).toBeInTheDocument();
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        await user.click(
            within(region).getByRole('button', { name: /advanced/i }),
        );
        expect(
            within(region).getByText(
                'Require users to provide their own credentials follows the primary connection.',
            ),
        ).toBeInTheDocument();
        expect(
            within(region).queryByText(
                'Require users to provide their own credentials',
            ),
        ).not.toBeInTheDocument();
        await user.click(
            within(region).getByRole('button', { name: 'Test and save' }),
        );
        await waitFor(() =>
            expect(callsTo(`${listUrl}/extra-uuid`, 'PATCH')).toHaveLength(1),
        );
        const [patch] = callsTo(`${listUrl}/extra-uuid`, 'PATCH');
        expect(JSON.parse(patch.body!)).toMatchObject({
            warehouseConnection: {
                type: WarehouseTypes.POSTGRES,
                host: 'shared.internal',
                dbname: 'analytics',
                schema: 'public',
                port: 5432,
                requireUserCredentials: true,
            },
        });
        expect(
            await within(region).findByRole('button', { name: 'Edit' }),
        ).toBeInTheDocument();
    }, 20_000);

    it('shows a failed connection test inside the form', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${listUrl}/extra-uuid`]: {
                ...extra,
                warehouseConnection: {
                    type: WarehouseTypes.POSTGRES,
                    host: 'finance.internal',
                    dbname: 'finance',
                    schema: 'public',
                    port: 5432,
                },
            },
            [`PATCH ${listUrl}/extra-uuid`]: rejectWith({
                status: 'error',
                error: {
                    name: 'WarehouseConnectionError',
                    message: 'password authentication failed',
                    statusCode: 400,
                    data: {},
                },
            }),
        });
        const user = renderPanel();
        await screen.findByRole('region', { name: 'Settings for Finance' });
        const region = screen.getByRole('region', {
            name: 'Settings for Finance',
        });
        await user.click(
            await within(region).findByRole('button', { name: 'Edit' }),
        );
        await user.click(
            await within(region).findByRole('button', {
                name: 'Test and save',
            }),
        );

        expect(
            await within(region).findByText('password authentication failed'),
        ).toBeInTheDocument();
        expect(
            within(region).getByText("Couldn't connect to PostgreSQL"),
        ).toBeInTheDocument();
        expect(
            within(region).getByRole('button', { name: 'Test and save' }),
        ).toBeInTheDocument();
    }, 20_000);

    it('closes an inline edit on Cancel without saving', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${listUrl}/extra-uuid`]: {
                ...extra,
                warehouseConnection: {
                    type: WarehouseTypes.POSTGRES,
                    host: 'finance.internal',
                    dbname: 'finance',
                    schema: 'public',
                    port: 5432,
                },
            },
        });
        const user = renderPanel();
        await screen.findByRole('region', { name: 'Settings for Finance' });
        const region = screen.getByRole('region', {
            name: 'Settings for Finance',
        });
        await user.click(
            await within(region).findByRole('button', { name: 'Edit' }),
        );
        await user.click(
            await within(region).findByRole('button', { name: 'Cancel' }),
        );
        expect(
            await within(region).findByRole('button', { name: 'Edit' }),
        ).toBeInTheDocument();
        expect(callsTo(`${listUrl}/extra-uuid`, 'PATCH')).toHaveLength(0);
    });

    it('shows why a bound connection cannot be removed', async () => {
        const refusal =
            "Connection 'Finance' cannot be removed while content uses it. explores: orders.";
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${listUrl}/extra-uuid`]: {
                ...extra,
                warehouseConnection: {
                    type: WarehouseTypes.POSTGRES,
                    host: 'finance.internal',
                    dbname: 'finance',
                    schema: 'public',
                    port: 5432,
                },
            },
            [`DELETE ${listUrl}/extra-uuid`]: rejectWith({
                status: 'error',
                error: {
                    name: 'ConflictError',
                    message: refusal,
                    statusCode: 409,
                    data: {},
                },
            }),
        });
        const user = renderPanel();

        await screen.findByRole('region', { name: 'Settings for Finance' });
        const region = screen.getByRole('region', {
            name: 'Settings for Finance',
        });
        await user.click(
            await within(region).findByRole('button', { name: 'Edit' }),
        );
        await user.click(
            await within(region).findByRole('button', {
                name: 'Remove connection',
            }),
        );
        const dialog = (await screen.findAllByText('Remove connection'))
            .map((element) =>
                element.closest<HTMLElement>(
                    '[role="alertdialog"], [role="dialog"]',
                ),
            )
            .find((element) => element !== null)!;
        await user.click(
            within(dialog).getByRole('button', { name: 'Remove' }),
        );

        expect(await within(dialog).findByText(refusal)).toBeInTheDocument();
        expect(
            within(dialog).queryByText(/content still uses cannot be removed/),
        ).not.toBeInTheDocument();
        expect(callsTo(`${listUrl}/extra-uuid`, 'DELETE')).toHaveLength(1);
    });

    it("edits the project connection's SQL runner databases and keeps named databases while listing all", async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([
                { ...original, additionalDatabases: ['sales'] },
                extra,
            ]),
            [`PATCH ${listUrl}/original-uuid`]: {
                ...original,
                listAllDatabases: true,
            },
        });
        const user = renderPanel();

        await screen.findByRole('region', { name: 'Settings for Warehouse' });
        const dialog = screen.getByRole('region', {
            name: 'Settings for Warehouse',
        });
        await user.click(within(dialog).getByRole('button', { name: 'Edit' }));
        const additional = within(dialog).getByPlaceholderText(
            'Type a database name and press Enter',
        );
        expect(additional).toBeEnabled();
        expect(within(dialog).getByText('sales')).toBeInTheDocument();

        await user.click(
            within(dialog).getByRole('switch', { name: /List all databases/ }),
        );
        expect(additional).toBeDisabled();
        await user.click(within(dialog).getByRole('button', { name: 'Save' }));

        await waitFor(() =>
            expect(mockApi).toHaveBeenCalledWith({
                url: `${listUrl}/original-uuid`,
                method: 'PATCH',
                body: JSON.stringify({
                    listAllDatabases: true,
                    additionalDatabases: ['sales'],
                }),
            }),
        );
    });

    it('stops loading the edit form when the connection fails to load', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${listUrl}/extra-uuid`]: rejectWith({
                status: 'error',
                error: {
                    name: 'UnexpectedServerError',
                    message: 'Boom',
                    statusCode: 500,
                    data: {},
                },
            }),
        });
        const user = renderPanel();
        await screen.findByRole('region', { name: 'Settings for Finance' });
        const region = screen.getByRole('region', {
            name: 'Settings for Finance',
        });

        expect(
            await within(region).findByText(/Couldn't load this connection/),
        ).toBeInTheDocument();
        await user.click(within(region).getByRole('button', { name: 'Edit' }));
        expect(
            await within(region).findByText("Couldn't load this connection"),
        ).toBeInTheDocument();
        await user.click(
            within(region).getByRole('button', { name: 'Cancel' }),
        );
        expect(
            await within(region).findByRole('button', { name: 'Edit' }),
        ).toBeInTheDocument();
    });

    it('turns Remove off and names the sources that still use the connection', async () => {
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${listUrl}/extra-uuid`]: {
                ...extra,
                warehouseConnection: {
                    type: WarehouseTypes.POSTGRES,
                    host: 'finance.internal',
                    dbname: 'finance',
                    schema: 'public',
                    port: 5432,
                },
            },
            [`GET ${sourcesUrl}`]: [
                source('primary-uuid', 'dbt_project', true),
                source('finance-source-uuid', 'finance_dbt'),
            ],
            [`GET ${bindingsUrl}`]: {
                connections: [
                    {
                        warehouseConnectionUuid: 'original-uuid',
                        name: 'Warehouse',
                        isOriginal: true,
                    },
                    {
                        warehouseConnectionUuid: 'extra-uuid',
                        name: 'Finance',
                        isOriginal: false,
                    },
                ],
                sources: [
                    {
                        projectDbtSourceUuid: 'finance-source-uuid',
                        warehouseConnectionUuid: 'extra-uuid',
                    },
                ],
            },
        });
        const user = renderPanel({ connectionRoute: 'multi' });
        await screen.findByRole('region', { name: 'Settings for Finance' });
        const region = screen.getByRole('region', {
            name: 'Settings for Finance',
        });
        await user.click(
            await within(region).findByRole('button', { name: 'Edit' }),
        );
        const remove = await within(region).findByRole('button', {
            name: 'Remove connection',
        });

        await waitFor(() => expect(remove).toBeDisabled());
        await user.hover(remove.parentElement as HTMLElement);
        expect(
            await screen.findByText(
                'Used by finance_dbt. Point it at another connection on Model sources, then remove this one.',
            ),
        ).toBeInTheDocument();
    });

    it('reports a failed sources load once under the list, and retries', async () => {
        let fail = true;
        routeApi({
            [`GET ${listUrl}`]: listing([original, extra]),
            [`GET ${sourcesUrl}`]: () =>
                fail
                    ? Promise.reject({
                          status: 'error',
                          error: {
                              name: 'UnexpectedServerError',
                              message: 'Boom',
                              statusCode: 500,
                              data: {},
                          },
                      })
                    : [source('primary-uuid', 'dbt_project', true)],
            [`GET ${bindingsUrl}`]: {
                connections: [
                    {
                        warehouseConnectionUuid: 'original-uuid',
                        name: 'Warehouse',
                        isOriginal: true,
                    },
                ],
                sources: [],
            },
        });
        const user = renderPanel({ connectionRoute: 'multi' });

        expect(
            await screen.findByText(
                "Couldn't load which sources use each connection",
                undefined,
                { timeout: 5000 },
            ),
        ).toBeInTheDocument();
        expect(
            screen.getAllByRole('button', { name: 'Try again' }),
        ).toHaveLength(1);
        fail = false;
        await user.click(screen.getByRole('button', { name: 'Try again' }));
        await waitFor(() =>
            expect(
                screen.queryByText(
                    "Couldn't load which sources use each connection",
                ),
            ).not.toBeInTheDocument(),
        );
    }, 20_000);

    it('keeps a loaded list and says only that a refresh failed', async () => {
        let fail = false;
        routeApi({
            [`GET ${listUrl}`]: () =>
                fail
                    ? Promise.reject({
                          status: 'error',
                          error: {
                              name: 'UnexpectedServerError',
                              message: 'Server failed',
                              statusCode: 500,
                              data: {},
                          },
                      })
                    : listing([original, extra]),
        });
        renderPanel();
        expect(
            await screen.findByRole('region', { name: 'Settings for Finance' }),
        ).toBeInTheDocument();

        fail = true;
        await queryClientRef.client?.refetchQueries();

        expect(
            await screen.findByText("Couldn't refresh the connection list"),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('region', { name: 'Settings for Finance' }),
        ).toBeInTheDocument();
        expect(
            screen.queryByText("Couldn't load the connection list"),
        ).not.toBeInTheDocument();
    });

    it('reports a failed list and keeps the project connection reachable', async () => {
        routeApi({
            [`GET ${listUrl}`]: rejectWith({
                status: 'error',
                error: {
                    name: 'UnexpectedServerError',
                    message: 'Server failed',
                    statusCode: 500,
                    data: {},
                },
            }),
        });
        renderPanel();

        expect(
            await screen.findByText("Couldn't load the connection list"),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('region', { name: 'Settings for Snowflake' }),
        ).toBeInTheDocument();
        expect(addButton()).not.toBeInTheDocument();
    });
});
