import type { McpQueryPath } from './mcpQueryPath';
import type { McpServerToolOptions } from './McpService';

export const classicQueryPath = (sqlRunnerEnabled: boolean): McpQueryPath => ({
    type: 'classic',
    sqlRunnerEnabled,
});

export const makeMcpServerOptions = (
    featureAvailability: Partial<
        McpServerToolOptions['featureAvailability']
    > = {},
    pinnedProjectUuid?: string,
): McpServerToolOptions => ({
    req: {
        pinnedAgent: null,
        pinnedProjectUuid,
        user: undefined,
        account: undefined,
    },
    featureAvailability: {
        mcpContentWritesEnabled: true,
        scheduledDeliveryEnabled: true,
        queryPath: { type: 'contentOnly' },
        documentsEnabled: false,
        dataAppBuildsEnabled: false,
        chartTypeBuildsEnabled: false,
        customChartTypesEnabled: false,
        agentIdentityEnabled: false,
        ...featureAvailability,
    },
});
