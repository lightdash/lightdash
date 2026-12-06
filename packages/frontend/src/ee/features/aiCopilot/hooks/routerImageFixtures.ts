import {
    type AiAgentSummary,
    type AiPromptContext,
    type AiPromptContextInput,
} from '@lightdash/common';

export const imageContext: AiPromptContextInput = [
    { type: 'thread_image', fileUuid: 'image-1' },
];

export const imageSnapshot: AiPromptContext = [
    {
        type: 'thread_image',
        fileUuid: 'image-1',
        fileName: 'chart.png',
        sizeBytes: 1024,
        mediaType: 'image/png',
        width: 800,
        height: 600,
    },
];

export const agentSummary: AiAgentSummary = {
    uuid: 'agent-1',
    name: 'Data agent',
    kind: 'user',
    description: null,
    integrations: [],
    tags: null,
    projectUuid: 'project-1',
    organizationUuid: 'org-1',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    instruction: null,
    imageUrl: null,
    imageUrlSource: null,
    groupAccess: [],
    userAccess: [],
    userAccessDetails: [],
    spaceAccess: [],
    enableDataAccess: true,
    enableSelfImprovement: false,
    enableContentTools: true,
    enableUserContext: false,
    enableSqlMode: false,
    enableSqlAutoApproval: false,
    enableComposerQueries: false,
    adminOnly: false,
    modelConfig: null,
    providerCredentialUuid: null,
    version: 1,
    threadRetentionHours: null,
};
