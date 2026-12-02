import {
    FeatureFlags,
    ProjectType,
    WarehouseTypes,
    type Project,
    type WarehouseConnection,
    type WarehouseConnectionSwitchPlan,
} from '@lightdash/common';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
    act,
    screen,
    waitFor,
    within,
    fireEvent,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { renderWithProviders } from '../../testing/testUtils';
import ConnectionsPanel from './ConnectionsPanel';

const panelFor = async (label: string) => {
    const name = label.replace(/^Settings for /, '');
    const tab = await screen.findByRole('tab', { name });
    if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab);
    return screen.findByRole('tabpanel', { name: label });
};

const flag = vi.hoisted(() => ({ enabled: true, mixedTypesEnabled: false }));

vi.mock('../../api');

vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: (id: FeatureFlags) => ({
        data: {
            enabled:
                id === FeatureFlags.MixedWarehouseConnections
                    ? flag.mixedTypesEnabled
                    : flag.enabled,
        },
    }),
}));

const mockApi = sharedLightdashApi as unknown as Mock;

const projectUuid = 'project-uuid';
const organizationUuid = 'organization-uuid';
const listUrl = `/projects/${projectUuid}/warehouse-connections`;
const switchUrl = `/projects/${projectUuid}/warehouse-connection-mode`;
const listQueryKey = ['projects', projectUuid, 'warehouse-connections'];
const LIST_DELAY_MS = 120;

const original: WarehouseConnection = {
    warehouseConnectionUuid: 'original-uuid',
    projectUuid,
    name: 'PostgreSQL',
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

const plan: WarehouseConnectionSwitchPlan = {
    planHash: 'plan-hash',
    original: {
        name: 'PostgreSQL',
        warehouseType: WarehouseTypes.POSTGRES,
        listAllDatabases: false,
        additionalDatabases: [],
    },
    connection: {
        name: 'Finance',
        warehouseType: WarehouseTypes.POSTGRES,
        database: 'finance',
        usesOrganizationCredentials: false,
    },
    staysOnOriginal: {
        explores: 3,
        sqlCharts: 0,
        sqlChartVersions: 0,
        dbtSources: 0,
        scheduledDeliveries: 0,
        dashboards: 1,
    },
    personalCredentials: {
        usersWithPersonalCredentials: 0,
        requireUserCredentials: false,
    },
};

const apiError = (name: string, statusCode: number, message: string) => ({
    status: 'error',
    error: { name, message, statusCode, data: {} },
});

type ListState =
    | 'single'
    | 'multiple'
    | 'failure'
    | 'forbidden'
    | 'otherConflict'
    | 'singleNameWithout409';
type Call = { url: string; method: string; body?: string };
type HeldResponse = {
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
};

const server: { list: ListState; holdList: boolean; held: HeldResponse[] } = {
    list: 'single',
    holdList: false,
    held: [],
};

const later = <T,>(respond: () => T): Promise<T> =>
    new Promise((resolve, reject) => {
        setTimeout(() => {
            try {
                resolve(respond());
            } catch (error) {
                reject(error);
            }
        }, LIST_DELAY_MS);
    });

const listResponse = () => {
    switch (server.list) {
        case 'single':
            throw apiError(
                'SingleConnectionProjectError',
                409,
                'This project uses a single warehouse connection. Enable multiple connections first.',
            );
        case 'multiple':
            return {
                connections: [original, extra],
                capabilities: { canAddConnection: true, reason: null },
            };
        case 'failure':
            throw apiError('UnexpectedServerError', 500, 'Server failed');
        case 'forbidden':
            throw apiError('ForbiddenError', 403, 'Forbidden');
        case 'otherConflict':
            throw apiError('ConflictError', 409, 'Conflict');
        case 'singleNameWithout409':
            throw apiError(
                'SingleConnectionProjectError',
                500,
                'This project uses a single warehouse connection. Enable multiple connections first.',
            );
        default:
            throw new Error('Unknown list state');
    }
};

const routeApi = () => {
    mockApi.mockImplementation(async ({ url, method }: Call) => {
        if (url === listUrl && method === 'GET') {
            if (server.holdList) {
                return new Promise((resolve, reject) => {
                    server.held.push({ resolve, reject });
                });
            }
            return later(listResponse);
        }
        if (url === switchUrl && method === 'GET') {
            return later(() => ({
                canSwitch: true,
                reason: null,
                originalWarehouseType: WarehouseTypes.POSTGRES,
            }));
        }
        if (url === `${switchUrl}/preview`) return later(() => plan);
        if (url === `${switchUrl}/switch`) {
            return later(() => {
                server.list = 'multiple';
                return {
                    eventUuid: 'event-uuid',
                    originalWarehouseConnectionUuid: 'original-uuid',
                    warehouseConnectionUuid: 'extra-uuid',
                };
            });
        }
        throw new Error(`Unexpected call ${method} ${url}`);
    });
};

const listCalls = () =>
    mockApi.mock.calls
        .map(([call]) => call as Call)
        .filter((call) => call.url === listUrl && call.method === 'GET');

const captured: { client: QueryClient | null } = { client: null };

const CaptureQueryClient = () => {
    captured.client = useQueryClient();
    return null;
};

const manageRule = {
    action: 'manage' as const,
    subject: 'Project' as const,
    conditions: { organizationUuid, projectUuid },
};

const renderPanel = () => {
    renderWithProviders(
        <MemoryRouter>
            <CaptureQueryClient />
            <ConnectionsPanel
                savedProject={
                    {
                        projectUuid,
                        organizationUuid,
                        type: ProjectType.DEFAULT,
                    } as Project
                }
            />
        </MemoryRouter>,
        { user: { abilityRules: [manageRule] } },
    );
    return userEvent.setup();
};

const refetchListAndHold = async () => {
    const callsBefore = listCalls().length;
    server.holdList = true;
    act(() => {
        void captured.client!.invalidateQueries(listQueryKey);
    });
    await waitFor(() => expect(listCalls()).toHaveLength(callsBefore + 1));
    expect(server.held).toHaveLength(1);
};

const answerHeldList = async (state: ListState) => {
    const held = server.held.shift();
    if (!held) throw new Error('No held list request');
    server.holdList = false;
    server.list = state;
    await act(async () => {
        try {
            held.resolve(listResponse());
        } catch (error) {
            held.reject(error);
        }
    });
};

const settle = (ms = LIST_DELAY_MS * 3) =>
    act(
        () =>
            new Promise<void>((resolve) => {
                setTimeout(resolve, ms);
            }),
    );

const addFooter = () => {
    const button = screen.queryByRole('button', {
        name: 'Add connection',
        hidden: true,
    });
    return button?.getAttribute('aria-current') === 'true' ? null : button;
};

const findAddFooter = () =>
    waitFor(
        () => {
            const button = addFooter();
            if (!button) throw new Error('Add connection is still selected');
            return button;
        },
        { timeout: 3_000 },
    );

const openSwitchDialog = async (user: ReturnType<typeof userEvent.setup>) => {
    const button = await screen.findByRole(
        'button',
        { name: 'Add connection' },
        { timeout: 3_000 },
    );
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    return screen.findByRole('tabpanel', { name: 'New connection' });
};

const fillForm = async (
    user: ReturnType<typeof userEvent.setup>,
    dialog: HTMLElement,
) => {
    for (const [label, value] of [
        [/^Name\s*\*?$/, 'Finance'],
        [/^Host/, 'finance.internal'],
        [/^User/, 'analyst'],
        [/^Password/, 'secret'],
        [/^DB name/, 'finance'],
        [/^Schema/, 'public'],
    ] as const) {
        await user.click(within(dialog).getByLabelText(label));
        await user.paste(value);
    }
};

describe('Enable multiple connections dialog lifecycle', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        flag.enabled = true;
        flag.mixedTypesEnabled = false;
        server.list = 'single';
        server.holdList = false;
        server.held = [];
        captured.client = null;
        routeApi();
    });

    it('stays open when the single-connection list answers 409 after a delay', async () => {
        const user = renderPanel();
        await openSwitchDialog(user);

        await settle();

        const dialog = screen.getByRole('tabpanel', { name: 'New connection' });
        expect(within(dialog).getByLabelText(/^Host/)).toBeInTheDocument();
        expect(addFooter()).not.toBeInTheDocument();
    }, 20_000);

    it('stays open and keeps typed values while a list refetch is pending and after it answers 409', async () => {
        const user = renderPanel();
        const dialog = await openSwitchDialog(user);
        await settle();
        await user.click(within(dialog).getByLabelText(/^Name\s*\*?$/));
        await user.paste('Finance');

        await refetchListAndHold();
        expect(screen.getByRole('tabpanel', { name: 'New connection' })).toBe(
            dialog,
        );
        expect(within(dialog).getByLabelText(/^Name\s*\*?$/)).toHaveValue(
            'Finance',
        );

        await answerHeldList('single');
        await settle();
        expect(screen.getByRole('tabpanel', { name: 'New connection' })).toBe(
            dialog,
        );
        expect(within(dialog).getByLabelText(/^Name\s*\*?$/)).toHaveValue(
            'Finance',
        );
    }, 20_000);

    it('opens again after cancel and stays open the second time', async () => {
        const user = renderPanel();
        const dialog = await openSwitchDialog(user);
        await settle();
        await user.click(
            within(dialog).getByRole('button', { name: 'Cancel' }),
        );
        await waitFor(() =>
            expect(
                screen.queryByRole('tabpanel', { name: 'New connection' }),
            ).toBeNull(),
        );

        const reopened = await openSwitchDialog(user);
        await settle();

        expect(screen.getByRole('tabpanel', { name: 'New connection' })).toBe(
            reopened,
        );
        expect(within(reopened).getByLabelText(/^Name\s*\*?$/)).toHaveValue('');
    }, 20_000);

    it('completes the switch and then lists both connections', async () => {
        const user = renderPanel();
        const dialog = await openSwitchDialog(user);
        await settle();
        await fillForm(user, dialog);
        await user.click(
            within(dialog).getByRole('button', {
                name: 'Test and add',
            }),
        );

        expect(
            await screen.findByRole(
                'tab',
                { name: 'Finance' },
                { timeout: 3_000 },
            ),
        ).toBeInTheDocument();
        expect(screen.getAllByRole('tab')).toHaveLength(2);
        await waitFor(() =>
            expect(
                screen.queryByRole('tabpanel', { name: 'New connection' }),
            ).toBeNull(),
        );
        expect(
            mockApi.mock.calls
                .map(([call]) => call as Call)
                .filter((call) => call.url === `${switchUrl}/switch`),
        ).toHaveLength(1);
    }, 30_000);

    it('keeps the new connection row open in multi-connection mode while the list refetches', async () => {
        server.list = 'multiple';
        const user = renderPanel();
        const addButton = await screen.findByRole('button', {
            name: 'Add connection',
        });
        await waitFor(() => expect(addButton).toBeEnabled(), {
            timeout: 3_000,
        });
        await user.click(addButton);
        const region = await screen.findByRole('tabpanel', {
            name: 'New connection',
        });
        await act(async () => {
            await captured.client!.invalidateQueries(listQueryKey);
        });
        await settle();

        expect(screen.getByRole('tabpanel', { name: 'New connection' })).toBe(
            region,
        );
        expect(await panelFor('Settings for Finance')).toBeInTheDocument();
    }, 20_000);

    it('still reports a failed list and offers no switch', async () => {
        server.list = 'failure';
        renderPanel();

        expect(
            await screen.findByText(
                "Couldn't load the connection list",
                undefined,
                {
                    timeout: 3_000,
                },
            ),
        ).toBeInTheDocument();
        expect(
            screen.queryByRole('button', {
                name: 'Add connection',
            }),
        ).toBeNull();
    });

    it.each([
        { failure: 'failure' as const, dialogOpen: true },
        { failure: 'failure' as const, dialogOpen: false },
        { failure: 'forbidden' as const, dialogOpen: true },
        { failure: 'forbidden' as const, dialogOpen: false },
    ])(
        'a cached single answer yields to a completed $failure refetch (dialog open: $dialogOpen), then recovers on 409',
        async ({ failure, dialogOpen }) => {
            const user = renderPanel();
            if (dialogOpen) {
                const dialog = await openSwitchDialog(user);
                await user.click(within(dialog).getByLabelText(/^Name\s*\*?$/));
                await user.paste('Finance');
            } else {
                await findAddFooter();
            }

            await refetchListAndHold();
            if (!dialogOpen) expect(addFooter()).toBeInTheDocument();
            if (dialogOpen) {
                expect(
                    within(
                        screen.getByRole('tabpanel', {
                            name: 'New connection',
                        }),
                    ).getByLabelText(/^Name\s*\*?$/),
                ).toHaveValue('Finance');
            }

            await answerHeldList(failure);
            await waitFor(() => expect(addFooter()).toBeNull());
            expect(
                screen.queryByRole('tabpanel', { name: 'New connection' }),
            ).toBeNull();
            expect(
                screen.queryByRole('button', {
                    name: 'Add connection',
                }),
            ).toBeNull();
            if (failure === 'failure') {
                expect(
                    screen.getByText("Couldn't refresh the connection list"),
                ).toBeInTheDocument();
            } else {
                expect(
                    screen.queryByText("Couldn't refresh the connection list"),
                ).toBeNull();
            }

            await refetchListAndHold();
            if (failure === 'failure') {
                expect(
                    screen.getByText("Couldn't refresh the connection list"),
                ).toBeInTheDocument();
            } else {
                expect(
                    screen.queryByText("Couldn't refresh the connection list"),
                ).toBeNull();
            }
            expect(addFooter()).toBeNull();

            await answerHeldList('single');
            expect(await findAddFooter()).toBeInTheDocument();
            expect(
                screen.queryByText("Couldn't refresh the connection list"),
            ).toBeNull();
            const reopened = await openSwitchDialog(user);
            await settle();
            expect(
                screen.getByRole('tabpanel', { name: 'New connection' }),
            ).toBe(reopened);
            expect(within(reopened).getByLabelText(/^Name\s*\*?$/)).toHaveValue(
                '',
            );
        },
        30_000,
    );

    it.each([
        { state: 'otherConflict' as const, name: 'another 409 conflict' },
        {
            state: 'singleNameWithout409' as const,
            name: 'a single-connection error name without status 409',
        },
    ])(
        'reports $name as a failed list and offers no switch',
        async ({ state }) => {
            server.list = state;
            renderPanel();

            expect(
                await screen.findByText(
                    "Couldn't load the connection list",
                    undefined,
                    { timeout: 3_000 },
                ),
            ).toBeInTheDocument();
            expect(addFooter()).toBeNull();
            expect(
                screen.queryByRole('button', {
                    name: 'Add connection',
                }),
            ).toBeNull();
        },
    );
});
