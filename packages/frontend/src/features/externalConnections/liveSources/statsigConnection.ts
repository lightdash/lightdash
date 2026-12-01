import {
    ApiConnectorType,
    STATSIG_API_KEY_HEADER,
    STATSIG_ORIGIN,
    STATSIG_PATHS,
} from '@lightdash/common';
import { type TokenLiveSourceForm } from './tokenLiveSource';

export const STATSIG_TOKEN_FORM = {
    origin: STATSIG_ORIGIN,
    // A Console API key belongs to one project, so it alone decides what the source reads
    account: null,
    tokenLabel: 'Console API key',
    tokenHint:
        'From Project Settings, API Keys. A personal key on a read-only role is safest',
    apiKeyHeader: STATSIG_API_KEY_HEADER,
    toApiSource: () => ({ connector: ApiConnectorType.STATSIG }),
    getAccountId: () => '',
    getAccess: () => ({
        allowedMethods: ['GET'],
        allowedPathPrefixes: Object.values(STATSIG_PATHS),
        allowedContentTypes: ['application/json'],
    }),
    getTestRequest: () => ({
        method: 'GET',
        path: STATSIG_PATHS.experiments,
        query: { limit: '1' },
    }),
} satisfies TokenLiveSourceForm;
