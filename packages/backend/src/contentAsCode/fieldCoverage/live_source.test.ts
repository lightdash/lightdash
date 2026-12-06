import { describeContentAsCodeSchemaContract } from './schemaContractTestUtils';

describeContentAsCodeSchemaContract({
    resource: 'live_source',
    modelSchema: 'ExternalConnection',
    documentSchema: 'LiveSourceAsCode',
    skippedModelFields: [
        // Carried by the document as `access`, `rateLimits` and `cache.ttlSeconds`.
        'accessRule',
        'adminRateLimits',
        'cacheTtlSeconds',
        // Set in the app by those who manage the live source.
        'cachePurgedAt',
        'targetLabel',
        // Data app connection settings a live source doesn't use.
        'allowBrowserImages',
        'allowDataAppBuilderLinking',
        'allowedContentTypes',
        'allowedMethods',
        'allowedPathPrefixes',
        'customHeaders',
        'forwardUserIdentity',
        'instructions',
        'rateLimitPerMinute',
        'requestMaxBytes',
        'responseMaxBytes',
        'timeoutMs',
        // Carried by the document as `integration` and `settings`.
        'apiSource',
        // Carried by the document as `authType`.
        'type',
        // Set when someone connects in the app, never in the file.
        'apiKeyLocation',
        'apiKeyName',
        'oauthClientId',
        'oauthTokenUrl',
        // Sign-in details set when someone connects in the app.
        'oauthClientAuthMethod',
        'oauthScopes',
        // Carried by the document as `slug`.
        'liveSourceName',
        // Server-assigned or set when someone connects in the app.
        'createdAt',
        'createdByUserUuid',
        'externalConnectionUuid',
        'hasSecret',
        'kind',
        'organizationUuid',
        'projectUuid',
        'updatedAt',
        'updatedByUserUuid',
    ],
    documentOnlyFields: [
        'access',
        'authType',
        'cache',
        'contentType',
        'integration',
        'rateLimits',
        'settings',
        'version',
    ],
});
