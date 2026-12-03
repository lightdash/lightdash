import { describeContentAsCodeSchemaContract } from './schemaContractTestUtils';

describeContentAsCodeSchemaContract({
    resource: 'live_source',
    modelSchema: 'ExternalConnection',
    documentSchema: 'LiveSourceAsCode',
    skippedModelFields: [
        // Set in the app by those who manage the live source.
        'accessRule',
        'adminRateLimits',
        'aiHint',
        'cachePurgedAt',
        'cacheTtlSeconds',
        'tags',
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
        // Carried by the document as `explorePrefix`.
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
        'authType',
        'contentType',
        'explorePrefix',
        'integration',
        'settings',
        'version',
    ],
});
