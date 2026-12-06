import {
    ApiConnectorType,
    getPylonCustomObjectSearchPath,
    isPylonCustomObjectType,
    LIVE_INTEGRATION_CATALOG,
    ParameterError,
    PYLON_ACCOUNTS_SEARCH_PATH,
    PYLON_CONTACTS_SEARCH_PATH,
    PYLON_ISSUES_SEARCH_PATH,
    PYLON_REGION_ORIGINS,
    PYLON_USERS_PATH,
} from '@lightdash/common';
import { z } from 'zod';
import {
    formatTestCount,
    readRule,
    type LiveConnection,
    type LiveTestSummary,
} from '../../sdk';
import { PYLON_CUSTOM_FIELDS_PATH } from './customFields';

// The setup test lists the workspace's users
const testResponseSchema = z.object({ data: z.array(z.unknown()) });

export const summarizePylonTest = (body: unknown): LiveTestSummary | null => {
    const parsed = testResponseSchema.safeParse(body);
    if (!parsed.success) return null;
    return {
        summary: 'Connected to your Pylon workspace',
        facts: [
            {
                label: 'Workspace users',
                value: formatTestCount(parsed.data.data.length),
            },
        ],
    };
};

const CATALOG = LIVE_INTEGRATION_CATALOG[ApiConnectorType.PYLON];

export const pylonConnection: LiveConnection<ApiConnectorType.PYLON> = {
    settings: CATALOG.settings,
    origins: [PYLON_REGION_ORIGINS.us, PYLON_REGION_ORIGINS.eu],
    // Searches are POSTs but only read; nothing else on the API is reachable
    access: ({ customObjectTypes = [] }, explores) => ({
        rules: [
            readRule('POST', PYLON_ISSUES_SEARCH_PATH),
            readRule('POST', PYLON_ACCOUNTS_SEARCH_PATH),
            readRule('POST', PYLON_CONTACTS_SEARCH_PATH),
            readRule('GET', PYLON_USERS_PATH),
            // A Refresh lists the custom fields of issues, accounts and contacts
            readRule('GET', PYLON_CUSTOM_FIELDS_PATH, { exact: true }),
            // Only the custom object types the source names: a Refresh
            // reads each one, and its explore queries it
            ...customObjectTypes.filter(isPylonCustomObjectType).map((type) => {
                const explore = explores.find(
                    ({ apiName }) => apiName === type,
                );
                return readRule('POST', getPylonCustomObjectSearchPath(type), {
                    exact: true,
                    ...(explore ? { entry: explore.name } : {}),
                });
            }),
        ],
    }),
    checkAuth: ({ type }) => {
        if (type !== 'bearer_token') {
            throw new ParameterError(
                'Pylon connections authenticate with an API token',
            );
        }
    },
    describeTarget: ({ settings, origin, targetLabel }) => {
        const types = settings.customObjectTypes ?? [];
        return `Pylon workspace${targetLabel ? ` ${targetLabel}` : ''}${
            origin === PYLON_REGION_ORIGINS.eu ? ', EU region' : ''
        }: support issues, customer accounts and contacts${
            types.length > 0 ? `, and custom objects ${types.join(', ')}` : ''
        }`;
    },
    summarizeTest: summarizePylonTest,
    testRequest: () => ({
        method: 'GET',
        path: PYLON_USERS_PATH,
        body: undefined,
    }),
};
