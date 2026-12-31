import {
    RequestMethod,
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageCredentialCall,
    type DeprecatedApiUsageCredentialFix,
    type DeprecatedApiUsageEndpoint,
    type DeprecatedApiUsageFilterOptions,
} from '@lightdash/common';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import nock from 'nock';
import { describe, expect, it } from 'vitest';
import { BASE_API_URL } from '../../../api';
import { renderWithProviders } from '../../../testing/testUtils';
import DeprecatedApiUsagePanel from './index';

const BASE_PATH = '/api/v1/org/deprecated-api-usage';
const CREDENTIAL_ID = 'c0ffee';

const sqlQuery: DeprecatedApiUsageEndpoint = {
    method: 'POST',
    routePattern: '/api/v1/projects/{projectUuid}/sqlQuery',
    deprecatedOn: '2025-02-17',
    removeOn: '2027-01-15',
    replacementHint: 'Use the v2 query endpoint.',
};

const credential = (
    overrides: Partial<DeprecatedApiUsageCredential> = {},
): DeprecatedApiUsageCredential => ({
    credentialId: CREDENTIAL_ID,
    authType: 'service-account',
    label: 'airflow nightly export',
    userName: null,
    userEmail: null,
    oauthClientName: null,
    credentialExists: true,
    lastClient: {
        requestMethod: RequestMethod.UNKNOWN,
        clientVersion: null,
        userAgent: 'python-requests/2.31.0',
    },
    callCount: 5518,
    previousPeriodCallCount: null,
    endpointCount: 1,
    lastSeenAt: new Date().toISOString(),
    ...overrides,
});

const call: DeprecatedApiUsageCredentialCall = {
    endpoint: sqlQuery,
    projectUuid: '3675b69e-8324-4110-bdca-059031aa8da3',
    projectName: 'Finance',
    client: credential().lastClient,
    callCount: 5518,
    previousPeriodCallCount: null,
    lastSeenAt: new Date().toISOString(),
};

const fix: DeprecatedApiUsageCredentialFix = {
    kind: 'script',
    callCount: 5518,
    clients: [credential().lastClient],
    endpoints: [sqlQuery],
};

const NO_FILTER_OPTIONS: DeprecatedApiUsageFilterOptions = {
    removalStatuses: [],
    authTypes: [],
    requestMethods: [],
    projects: [],
};

const ok = <T,>(results: T) => ({ status: 'ok', results });

const page = <T,>(data: T[], totalResults = data.length) =>
    ok({
        data,
        pagination: {
            page: 1,
            pageSize: 25,
            totalPageCount: Math.ceil(totalResults / 25),
            totalResults,
        },
    });

const mockPage = (credentials: DeprecatedApiUsageCredential[]) => {
    nock(BASE_API_URL)
        .get(`${BASE_PATH}/filter-options`)
        .query({ periodDays: '30' })
        .reply(200, ok(NO_FILTER_OPTIONS));
    nock(BASE_API_URL)
        .get(`${BASE_PATH}/credentials`)
        .query({
            periodDays: '30',
            sortBy: 'calls',
            sortDirection: 'desc',
            page: '1',
            pageSize: '25',
        })
        .reply(200, page(credentials));
};

describe('DeprecatedApiUsagePanel', () => {
    it('lists the credentials the API returns, busiest first by default', async () => {
        mockPage([
            credential(),
            credential({
                credentialId: 'deleted',
                authType: 'pat',
                label: 'old laptop',
                userName: 'Priya Nair',
                userEmail: 'priya@example.com',
                credentialExists: false,
                callCount: 12,
            }),
        ]);
        renderWithProviders(<DeprecatedApiUsagePanel />);

        expect(
            await screen.findByText('airflow nightly export'),
        ).toBeInTheDocument();
        expect(screen.getByText('5,518')).toBeInTheDocument();
        const deletedRow = screen.getByText('old laptop').closest('tr');
        if (!deletedRow) throw new Error('Expected a table row');
        expect(within(deletedRow).getByText('Deleted')).toBeInTheDocument();
        expect(
            within(deletedRow).getByText('priya@example.com'),
        ).toBeInTheDocument();
        expect(
            screen.getByText('All 2 credentials loaded'),
        ).toBeInTheDocument();
    });

    it('says so when no deprecated endpoint was called', async () => {
        mockPage([]);
        renderWithProviders(<DeprecatedApiUsagePanel />);

        expect(
            await screen.findByText('No deprecated endpoints in use'),
        ).toBeInTheDocument();
    });

    it('opens a credential with how to fix it and what it called', async () => {
        mockPage([credential()]);
        nock(BASE_API_URL)
            .get(`${BASE_PATH}/credentials/${CREDENTIAL_ID}/fixes`)
            .query({ periodDays: '30' })
            .reply(200, ok([fix]));
        nock(BASE_API_URL)
            .get(`${BASE_PATH}/credentials/${CREDENTIAL_ID}/calls`)
            .query({ periodDays: '30', page: '1', pageSize: '25' })
            .reply(200, page([call]));
        renderWithProviders(<DeprecatedApiUsagePanel />);

        await userEvent.click(
            await screen.findByText('airflow nightly export'),
        );

        const drawer = await screen.findByRole('dialog');
        expect(
            await within(drawer).findByText('Update your scripts'),
        ).toBeInTheDocument();
        expect(
            within(drawer).getByText(
                /Migrate the scripts in this repository off the deprecated API endpoints/,
            ),
        ).toBeInTheDocument();

        await userEvent.click(
            within(drawer).getByRole('tab', { name: /Endpoints/ }),
        );
        expect(
            await within(drawer).findByText(
                '/api/v1/projects/{projectUuid}/sqlQuery',
            ),
        ).toBeInTheDocument();
        expect(
            within(drawer).getByText(/Finance · python-requests/),
        ).toBeInTheDocument();
    });

    it('offers a retry when the usage cannot be loaded', async () => {
        nock(BASE_API_URL)
            .get(`${BASE_PATH}/filter-options`)
            .query(true)
            .reply(200, ok(NO_FILTER_OPTIONS));
        nock(BASE_API_URL)
            .get(`${BASE_PATH}/credentials`)
            .query(true)
            .reply(500, {
                status: 'error',
                error: { name: 'Error', statusCode: 500, message: 'Broken' },
            });
        renderWithProviders(<DeprecatedApiUsagePanel />);

        expect(
            await screen.findByText('Could not load deprecated API usage.'),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Retry' }),
        ).toBeInTheDocument();
    });
});
