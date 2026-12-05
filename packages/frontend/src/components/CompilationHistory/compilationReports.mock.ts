import {
    type CompilationHistoryReport,
    type ProjectCompileLog,
} from '@lightdash/common';

export const crmSkippedMessage =
    "Source \"crm\" failed: could not parse, list models, or validate the manifest; kept its 1 explores from the last successful refresh.\nModel 'payments' depends on a node named 'stg_payments' which was not found";

export const singleSourceReport: CompilationHistoryReport = {
    totalExploresCount: 3,
    successfulExploresCount: 3,
    errorExploresCount: 0,
    metricsCount: 8,
    dimensionsCount: 12,
    exploresWithErrors: [],
    baseTableNames: ['orders', 'customers', 'payments'],
};

export const sourcesReport: CompilationHistoryReport = {
    totalExploresCount: 2,
    successfulExploresCount: 2,
    errorExploresCount: 0,
    metricsCount: 8,
    dimensionsCount: 12,
    exploresWithErrors: [],
    baseTableNames: ['orders', 'customers'],
    connectionWarnings: [crmSkippedMessage],
    skippedSources: [
        { kind: 'source', name: 'crm', message: crmSkippedMessage },
    ],
    savedExploresCount: 7,
    strategy: 'individual_sources',
    sources: [
        {
            sourceUuid: 'shop-uuid',
            sourceName: 'shop',
            status: 'compiled',
            exploreCount: 2,
            keptExploreCount: 1,
        },
        {
            sourceUuid: 'crm-uuid',
            sourceName: 'crm',
            status: 'skipped',
            exploreCount: 0,
            keptExploreCount: 1,
        },
        {
            sourceUuid: 'events-uuid',
            sourceName: 'events',
            status: 'not_read',
            exploreCount: 0,
            keptExploreCount: 3,
        },
    ],
    keptExplores: [
        {
            name: 'orders',
            joins: [{ alias: 'crm_accounts', sourceName: 'crm' }],
        },
    ],
    keptJoiningExploresCount: 1,
    failsRefresh: false,
};

export const allUpdatedReport: CompilationHistoryReport = {
    ...singleSourceReport,
    successfulExploresCount: 4,
    totalExploresCount: 4,
    strategy: 'individual_sources',
    sources: [
        {
            sourceUuid: 'shop-uuid',
            sourceName: 'shop',
            status: 'compiled',
            exploreCount: 2,
            keptExploreCount: 0,
        },
        {
            sourceUuid: 'crm-uuid',
            sourceName: 'crm',
            status: 'compiled',
            exploreCount: 2,
            keptExploreCount: 0,
        },
    ],
};

export const cliDeployReport: CompilationHistoryReport = {
    ...singleSourceReport,
    savedExploresCount: 7,
    deploy: {
        sourceUuid: 'events-uuid',
        sourceName: 'events',
        selection: 'named',
        complete: true,
    },
    cliVersion: '0.2108.0',
};

export const makeCompileLog = (
    overrides: Partial<ProjectCompileLog>,
): ProjectCompileLog => ({
    projectCompileLogId: 'log-uuid',
    projectUuid: 'project-uuid',
    jobUuid: null,
    userUuid: 'user-uuid',
    userName: 'Ada Lovelace',
    organizationUuid: 'organization-uuid',
    createdAt: new Date('2026-12-04T21:45:00Z'),
    compilationSource: 'refresh_dbt',
    dbtConnectionType: 'github',
    requestMethod: 'WEB_APP',
    warehouseType: 'postgres',
    report: singleSourceReport,
    ...overrides,
});
