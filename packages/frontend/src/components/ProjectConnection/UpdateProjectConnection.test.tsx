import { Ability } from '@casl/ability';
import {
    DbtProjectType,
    ProjectType,
    WarehouseTypes,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { screen, waitFor, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { sharedLightdashApi } from '../../api';
import { AbilityContext } from '../../providers/Ability/context';
import { renderWithProviders } from '../../testing/testUtils';
import UpdateProjectConnection from './UpdateProjectConnection';

const panelFor = async (label: string) => {
    const name = label.replace(/^Settings for /, '');
    const tab = await screen.findByRole('tab', { name });
    if (tab.getAttribute('aria-selected') !== 'true') fireEvent.click(tab);
    return screen.findByRole('tabpanel', { name: label });
};

vi.mock('../../api');

vi.mock('../../providers/ActiveJob/useActiveJob', () => ({
    default: () => ({ activeJob: undefined, setIsJobsDrawerOpen: vi.fn() }),
}));

vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag: () => ({ data: { enabled: true } }),
}));

const mockApi = sharedLightdashApi as unknown as Mock;

const projectUuid = 'project-uuid';
const organizationUuid = 'organization-uuid';
const projectUrl = `/projects/${projectUuid}`;
const listUrl = `${projectUrl}/warehouse-connections`;
const testUrl = `${projectUrl}/warehouse/test`;
const credentialsUrl = `${projectUrl}/warehouse-credentials`;

const project = {
    projectUuid,
    organizationUuid,
    name: 'Jaffle',
    type: ProjectType.DEFAULT,
    dbtConnection: {
        type: DbtProjectType.GITHUB,
        authorization_method: 'personal_access_token',
        repository: 'org/jaffle',
        branch: 'main',
        project_sub_path: '/',
    },
    warehouseConnection: {
        type: WarehouseTypes.POSTGRES,
        host: 'db.internal',
        user: 'lightdash',
        port: 5432,
        dbname: 'analytics',
        schema: 'public',
        sslmode: 'prefer',
        requireUserCredentials: false,
    },
};

const source: ProjectDbtSourceSummary = {
    projectDbtSourceUuid: 'primary',
    name: 'jaffle_shop',
    isPrimary: true,
    precedence: 0,
    type: DbtProjectType.GITHUB,
    repository: 'org/jaffle',
    branch: 'main',
    projectSubPath: '/',
    warehouseLocation: { database: null, schema: null },
    hasCredentialError: false,
};

type Call = { url: string; method: string; body?: string };

const callsTo = (url: string, method: string) =>
    mockApi.mock.calls
        .map(([call]) => call as Call)
        .filter((call) => call.url === url && call.method === method);

const abilityRules = (['update', 'manage'] as const).map((action) => ({
    action,
    subject: 'Project' as const,
    conditions: { organizationUuid, projectUuid },
}));

const renderPage = () => {
    renderWithProviders(
        <MemoryRouter>
            <AbilityContext.Provider
                value={
                    new Ability([
                        { action: 'update', subject: 'Project' },
                        { action: 'manage', subject: 'Project' },
                    ])
                }
            >
                <UpdateProjectConnection
                    projectUuid={projectUuid}
                    section="warehouse"
                />
            </AbilityContext.Provider>
        </MemoryRouter>,
        { user: { abilityRules } },
    );
    return userEvent.setup();
};

const testResult: {
    current: {
        ok: boolean;
        hops: { stage: string; status: string; message: string | null }[];
    };
} = { current: { ok: true, hops: [] } };

describe('UpdateProjectConnection warehouse section', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockApi.mockImplementation(async ({ url, method }: Call) => {
            if (url === projectUrl && method === 'GET') return project;
            if (url === listUrl && method === 'GET')
                throw {
                    status: 'error',
                    error: {
                        name: 'SingleConnectionProjectError',
                        message:
                            'This project uses a single warehouse connection.',
                        statusCode: 409,
                        data: {},
                    },
                };
            if (url === `${projectUrl}/dbt-sources`) return [source];
            if (url === `${projectUrl}/warehouse-connection-mode`)
                return {
                    canSwitch: true,
                    reason: null,
                    originalWarehouseType: WarehouseTypes.POSTGRES,
                };
            if (url === testUrl) return testResult.current;
            return undefined;
        });
        testResult.current = { ok: true, hops: [] };
    });

    it('tests and saves the project connection from its row, with no page footer', async () => {
        const user = renderPage();

        expect(
            await screen.findByRole('button', { name: 'Add connection' }),
        ).toBeInTheDocument();
        await panelFor('Settings for PostgreSQL');
        const region = await panelFor('Settings for PostgreSQL');
        expect(
            within(region).getByDisplayValue('db.internal'),
        ).toBeInTheDocument();
        expect(
            screen.getAllByRole('button', { name: 'Test and save' }),
        ).toHaveLength(1);
        expect(
            screen.queryByRole('button', { name: 'Test connection' }),
        ).not.toBeInTheDocument();
        expect(screen.getByText('jaffle_shop')).toBeInTheDocument();

        await user.click(within(region).getByLabelText(/^Password/));
        await user.paste('secret');
        await user.click(
            within(region).getByRole('button', { name: 'Test and save' }),
        );
        expect(
            await screen.findByText('Connected to PostgreSQL'),
        ).toBeInTheDocument();
        expect(callsTo(testUrl, 'POST')).toHaveLength(1);
        await waitFor(() =>
            expect(callsTo(credentialsUrl, 'PUT')).toHaveLength(1),
        );
        expect(
            JSON.parse(callsTo(credentialsUrl, 'PUT')[0].body!),
        ).toMatchObject({
            warehouseConnection: {
                type: WarehouseTypes.POSTGRES,
                host: 'db.internal',
                password: 'secret',
            },
        });
        expect(
            await within(region).findByRole('button', {
                name: 'Test and save',
            }),
        ).toBeInTheDocument();
    }, 20_000);

    it('keeps the old credentials when the test fails', async () => {
        testResult.current = {
            ok: false,
            hops: [
                {
                    stage: 'database',
                    status: 'failed',
                    message: 'password authentication failed',
                },
            ],
        };
        const user = renderPage();
        const region = await panelFor('Settings for PostgreSQL');

        await user.click(within(region).getByLabelText(/^Password/));
        await user.paste('wrong');
        await user.click(
            within(region).getByRole('button', { name: 'Test and save' }),
        );

        expect(
            await screen.findByText("Couldn't connect to PostgreSQL"),
        ).toBeInTheDocument();
        expect(
            screen.getByText(
                'Database login and test query: password authentication failed',
            ),
        ).toBeInTheDocument();
        expect(callsTo(credentialsUrl, 'PUT')).toHaveLength(0);
    }, 20_000);
});
