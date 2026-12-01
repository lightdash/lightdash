import {
    ApiConnectorType,
    getPylonCustomObjectSearchPath,
    getPylonOrigin,
    isPylonCustomObjectType,
    PYLON_ACCOUNTS_SEARCH_PATH,
    PYLON_CONTACTS_SEARCH_PATH,
    PYLON_ISSUES_SEARCH_PATH,
    PYLON_MAX_CUSTOM_OBJECT_TYPES,
    PYLON_USERS_PATH,
} from '@lightdash/common';
import { type TokenLiveSourceForm } from './tokenLiveSource';

// The account id holds the custom object types, comma-separated
const toTypes = (accountId: string) => accountId.split(',').filter(Boolean);

const isValidTypes = (accountId: string) => {
    const types = toTypes(accountId);
    return (
        types.length <= PYLON_MAX_CUSTOM_OBJECT_TYPES &&
        types.every(isPylonCustomObjectType) &&
        new Set(types).size === types.length
    );
};

const INVALID_TYPES = `Add up to ${PYLON_MAX_CUSTOM_OBJECT_TYPES} custom object type slugs, each once: lowercase letters, digits, dashes or underscores`;

export const PYLON_TOKEN_FORM = {
    // EU workspaces' tokens only work on Pylon's EU host
    origin: getPylonOrigin,
    // The token picks the workspace. Pylon can't list custom object types,
    // so the admin names the ones to read; none is fine.
    account: {
        label: 'Custom object types',
        description: 'Optional',
        placeholder: 'renewals',
        invalidMessage: INVALID_TYPES,
        normalize: (value) => value.toLowerCase().replace(/\s+/g, ''),
        isValid: isValidTypes,
        parts: {
            fields: [
                {
                    label: 'Custom object types',
                    description:
                        "Optional. Slugs from Pylon's Settings, Account data, Objects; each is a table after a Refresh",
                    placeholder: 'renewals',
                    kind: 'tags',
                    invalidMessage: INVALID_TYPES,
                    isValid: (value) => isValidTypes(value.toLowerCase()),
                },
            ],
            split: (accountId) => [accountId],
            join: ([types]) => types,
        },
    },
    tokenLabel: 'API token',
    toApiSource: (accountId) => {
        const customObjectTypes = toTypes(accountId);
        return {
            connector: ApiConnectorType.PYLON,
            ...(customObjectTypes.length > 0 ? { customObjectTypes } : {}),
        };
    },
    getAccountId: ({ apiSource }) =>
        apiSource?.connector === ApiConnectorType.PYLON
            ? (apiSource.customObjectTypes ?? []).join(',')
            : '',
    getAccess: (accountId) => ({
        allowedMethods: ['GET', 'POST'],
        allowedPathPrefixes: [
            PYLON_ISSUES_SEARCH_PATH,
            PYLON_ACCOUNTS_SEARCH_PATH,
            PYLON_CONTACTS_SEARCH_PATH,
            PYLON_USERS_PATH,
            '/custom-fields',
            ...toTypes(accountId).map(getPylonCustomObjectSearchPath),
        ],
        allowedContentTypes: ['application/json'],
    }),
    getTestRequest: () => ({
        method: 'GET',
        path: PYLON_USERS_PATH,
        query: {},
    }),
} satisfies TokenLiveSourceForm;
