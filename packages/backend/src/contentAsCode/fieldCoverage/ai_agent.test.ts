import { describeContentAsCodeSchemaContract } from './schemaContractTestUtils';

describeContentAsCodeSchemaContract({
    resource: 'ai_agent',
    modelSchema: 'AiAgent',
    documentSchema: 'AgentAsCode',
    skippedModelFields: [
        // Encoded as portable users and groups in the YAML access block.
        'adminOnly',
        'createdAt',
        'groupAccess',
        'imageUrlSource',
        'integrations',
        // Set by the product; only ordinary agents are written as code.
        'kind',
        'organizationUuid',
        'projectUuid',
        // Credential pins reference org-specific credential uuids, which do
        // not port across organizations or instances.
        'providerCredentialUuid',
        'spaceAccess',
        'userAccess',
        // Display metadata for userAccess.
        'userAccessDetails',
        'uuid',
    ],
    documentOnlyFields: [
        'access',
        'agentVersion',
        'contentType',
        'downloadedAt',
        'evaluations',
        'knowledgeDocuments',
        'skills',
        'slug',
    ],
});
