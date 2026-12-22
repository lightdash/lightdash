import { Ability } from '@casl/ability';
import {
    DimensionType,
    ExternalSourceScope,
    ExternalSourceStatus,
    ExternalSourceType,
    type PossibleAbilities,
} from '@lightdash/common';
import { analyticsMock } from '../../../analytics/LightdashAnalytics.mock';
import { buildAccount } from '../../../auth/account/account.mock';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import { ExternalSourceService } from './ExternalSourceService';

describe('ExternalSourceService preview', () => {
    test.each([
        {
            status: ExternalSourceStatus.SYNCING,
            scenario: 'a refresh is in progress',
        },
        {
            status: ExternalSourceStatus.ERROR,
            scenario: 'vendor credentials failed during a refresh',
        },
    ])('rejects retained v1 parquet while $scenario', async ({ status }) => {
        const account = buildAccount();
        account.user.ability = new Ability<PossibleAbilities>([
            { subject: 'ExternalSource', action: ['manage'] },
        ]);
        const sourceUuid = 'source-uuid';
        const tableUuid = 'table-uuid';
        const runQuery = vi.fn().mockResolvedValue({ rows: [{ id: 1 }] });
        const service = new ExternalSourceService({
            lightdashConfig: lightdashConfigMock,
            analytics: analyticsMock,
            projectModel: {
                getSummary: vi.fn(async () => ({
                    organizationUuid: account.organization.organizationUuid,
                })),
            },
            externalSourceModel: {
                getSource: vi.fn(async () => ({
                    sourceUuid,
                    scope: ExternalSourceScope.CATALOG,
                    createdByUserUuid: account.user.id,
                    status,
                    connection: {
                        type: ExternalSourceType.CSV,
                        originalFilename: 'targets.csv',
                    },
                })),
                findTableByUuid: vi.fn(async () => ({
                    external_source_uuid: sourceUuid,
                    external_source_table_uuid: tableUuid,
                    version: 1,
                    locator: {
                        format: 'parquet',
                        uri: 's3://bucket/table-v1.parquet',
                    },
                    columns: {
                        id: { reference: 'id', type: DimensionType.NUMBER },
                    },
                })),
            },
        } as never);
        Object.assign(service, {
            createIngestClient: () => ({ runQuery }),
        });

        await expect(
            service.getTablePreview(
                account,
                'project-uuid',
                sourceUuid,
                tableUuid,
            ),
        ).rejects.toThrow('The external source is not ready');
        expect(runQuery).not.toHaveBeenCalled();
    });
});

describe('ExternalSourceService ingest errors', () => {
    it('keeps private locators out of logs and the persisted failure', async () => {
        const failIngestAttempt = vi.fn();
        const logError = vi.fn();
        const service = new ExternalSourceService({
            externalSourceModel: { failIngestAttempt },
        } as never);
        Object.assign(service, { logger: { error: logError } });
        const locator =
            's3://canary-bucket/external-sources/project/source/deleted.parquet';

        await service.markIngestError(
            'attempt-uuid',
            new Error(`HTTP GET error reading '${locator}' (HTTP 404)`),
        );

        expect(logError).toHaveBeenCalledWith(
            "External source ingest attempt attempt-uuid failed: HTTP GET error reading '[external source data]' (HTTP 404)",
        );
        expect(failIngestAttempt).toHaveBeenCalledWith(
            'attempt-uuid',
            "HTTP GET error reading '[external source data]' (HTTP 404)",
            false,
        );
        expect(JSON.stringify({ logError, failIngestAttempt })).not.toContain(
            'canary-bucket',
        );
    });
});
