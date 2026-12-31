import { inject } from 'vitest';
import { ApiClient } from './api-client';
import { hasFabricCredentials, waitForProjectRefresh } from './projects';

/**
 * One project per credentialed remote warehouse, created and refreshed once
 * per run by `vitest.global-setup.ts` and shared by every parity suite. The
 * refresh job is still running when tests start; `useSharedWarehouseProject`
 * waits for it. Suites must not mutate these projects (settings, timezone,
 * connection): a suite that needs its own configuration creates its own.
 * The exception is the timezone projects below, mutated only by the suites
 * `tests/timezone.test.ts` runs in order on one worker.
 */
export const TIMEZONE_POSTGRES_PROJECT = 'timezone-postgres';
export const TIMEZONE_BIGQUERY_PROJECT = 'timezone-bigquery';
export const TIMEZONE_SNOWFLAKE_PROJECT = 'timezone-snowflake';

export type QueryTimezoneTarget = {
    warehouse: string;
    sharedProject: string;
    // Only the dedicated timezone projects may have their data timezone reset
    resetsDataTimezone: boolean;
};

export function getQueryTimezoneTargets(): QueryTimezoneTarget[] {
    return [
        {
            warehouse: 'postgres',
            sharedProject: TIMEZONE_POSTGRES_PROJECT,
            resetsDataTimezone: true,
        },
        ...(hasFabricCredentials()
            ? [
                  {
                      warehouse: 'fabric',
                      sharedProject: 'fabric',
                      resetsDataTimezone: false,
                  },
              ]
            : []),
    ];
}

export type SharedWarehouseProject = {
    name: string;
    projectUuid: string;
    jobUuid: string;
};

declare module 'vitest' {
    export interface ProvidedContext {
        sharedWarehouseProjects: SharedWarehouseProject[];
    }
}

export function sharedWarehouseProjectName(warehouseName: string): string {
    return `shared ${warehouseName} parity project`;
}

export async function useSharedWarehouseProject(
    client: ApiClient,
    warehouseName: string,
): Promise<string> {
    const shared = inject('sharedWarehouseProjects').find(
        (project) => project.name === warehouseName,
    );
    if (!shared) {
        throw new Error(
            `No shared ${warehouseName} project exists: global setup only creates projects for warehouses with credentials.`,
        );
    }
    await waitForProjectRefresh(
        client,
        sharedWarehouseProjectName(warehouseName),
        shared.jobUuid,
    );
    return shared.projectUuid;
}
