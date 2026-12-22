import {
    WarehouseTypes,
    type CreateWarehouseCredentials,
} from '@lightdash/common';

/**
 * CLI updates only send what the dbt profile holds, so a missing limit means
 * "not mentioned". Web updates must not use this: there it means "cleared".
 */
export const keepSavedBytesBilledLimits = (
    incoming: CreateWarehouseCredentials,
    saved: CreateWarehouseCredentials | undefined,
): CreateWarehouseCredentials => {
    if (
        incoming.type !== WarehouseTypes.BIGQUERY ||
        saved?.type !== WarehouseTypes.BIGQUERY
    ) {
        return incoming;
    }
    return {
        ...incoming,
        maximumBytesBilled:
            incoming.maximumBytesBilled ?? saved.maximumBytesBilled,
        maximumBytesBilledByRole:
            incoming.maximumBytesBilledByRole ?? saved.maximumBytesBilledByRole,
        agentMaximumBytesBilled:
            incoming.agentMaximumBytesBilled ?? saved.agentMaximumBytesBilled,
    };
};
