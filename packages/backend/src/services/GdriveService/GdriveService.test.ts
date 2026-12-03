import { detectSubjectType, subject } from '@casl/ability';
import {
    ForbiddenError,
    GoogleNotConnectedError,
    NotFoundError,
    ParameterError,
} from '@lightdash/common';
import { GdriveService } from './GdriveService';

describe('GdriveService', () => {
    const projectUuid = 'proj-1';
    const organizationUuid = 'org-1';

    const mkAccount = (userUuid: string) => ({
        user: {
            id: userUuid,
            userUuid,
            ability: { can: () => true, cannot: () => false },
        },
        organization: { organizationUuid },
    });

    const baseOptions = {
        projectUuid,
        title: 'My Export',
        columns: [{ key: 'a', label: 'A', type: 'string' as const }],
        rows: [{ a: 'hello' }],
    };

    function makeService(
        overrides: Partial<{
            ability: {
                can: import('vitest').Mock;
                cannot: import('vitest').Mock;
            };
            refreshTokenThrows: boolean;
        }> = {},
    ) {
        const projectModel = {
            getSummary: vi.fn().mockResolvedValue({
                projectUuid,
                organizationUuid,
                name: 'Proj',
            }),
        };
        const projectService = {
            getProject: vi.fn().mockResolvedValue({ organizationUuid }),
        };
        const userOAuthGrantsModel = {
            getRefreshToken: overrides.refreshTokenThrows
                ? vi
                      .fn()
                      .mockRejectedValue(
                          new NotFoundError('Cannot find refresh token'),
                      )
                : vi.fn().mockResolvedValue('rt'),
        };
        const schedulerClient = {
            uploadGsheetFromRowsJob: vi
                .fn()
                .mockResolvedValue({ jobId: 'job-1' }),
        };

        const googleDriveClient = {
            createNewSheet: vi.fn().mockResolvedValue({
                spreadsheetId: 'new-id',
                spreadsheetUrl:
                    'https://docs.google.com/spreadsheets/d/new-id/edit',
                properties: { title: 'Weekly results' },
            }),
        };
        const service = new GdriveService({
            googleDriveClient: googleDriveClient as never,
            lightdashConfig: {} as never,
            projectService: projectService as never,
            savedChartModel: {} as never,
            dashboardModel: {} as never,
            userModel: {} as never,
            userOAuthGrantsModel: userOAuthGrantsModel as never,
            schedulerClient: schedulerClient as never,
            projectModel: projectModel as never,
        });

        const ability = overrides.ability ?? {
            can: vi.fn(() => true),
            cannot: vi.fn(() => false),
        };
        (
            service as unknown as {
                createAuditedAbility: () => unknown;
            }
        ).createAuditedAbility = () => ability;

        return {
            service,
            schedulerClient,
            userOAuthGrantsModel,
            googleDriveClient,
            ability,
        };
    }

    describe('createSyncSpreadsheet', () => {
        const options = { projectUuid, title: ' Weekly results ' };

        it('creates a blank file with the caller’s grant and returns its destination', async () => {
            const { service, userOAuthGrantsModel, googleDriveClient } =
                makeService();
            const file = await service.createSyncSpreadsheet(
                mkAccount('owner') as never,
                options,
            );
            expect(userOAuthGrantsModel.getRefreshToken).toHaveBeenCalledWith(
                'owner',
                'google',
            );
            expect(googleDriveClient.createNewSheet).toHaveBeenCalledWith(
                'rt',
                'Weekly results',
            );
            expect(file).toEqual({
                gdriveId: 'new-id',
                gdriveName: 'Weekly results',
                url: 'https://docs.google.com/spreadsheets/d/new-id/edit',
            });
        });

        it('requires the project Google Sheets permission before using a grant', async () => {
            const { service, ability, userOAuthGrantsModel } = makeService({
                ability: { can: vi.fn(), cannot: vi.fn(() => true) },
            });
            await expect(
                service.createSyncSpreadsheet(
                    mkAccount('owner') as never,
                    options,
                ),
            ).rejects.toBeInstanceOf(ForbiddenError);
            expect(ability.cannot).toHaveBeenCalledWith(
                'manage',
                subject('GoogleSheets', {
                    projectUuid,
                    organizationUuid,
                    metadata: { projectName: 'Proj', projectUuid },
                }),
            );
            expect(userOAuthGrantsModel.getRefreshToken).not.toHaveBeenCalled();
        });

        it('rejects a blank title and a missing connection without creating a file', async () => {
            const { service, googleDriveClient } = makeService({
                refreshTokenThrows: true,
            });
            await expect(
                service.createSyncSpreadsheet(mkAccount('owner') as never, {
                    projectUuid,
                    title: '  ',
                }),
            ).rejects.toBeInstanceOf(ParameterError);
            await expect(
                service.createSyncSpreadsheet(
                    mkAccount('owner') as never,
                    options,
                ),
            ).rejects.toBeInstanceOf(GoogleNotConnectedError);
            expect(googleDriveClient.createNewSheet).not.toHaveBeenCalled();
        });
    });

    it('enqueues a rows job and returns the jobId', async () => {
        const { service, schedulerClient } = makeService();
        const result = await service.scheduleUploadGsheetFromRows(
            mkAccount('u-1') as never,
            baseOptions,
        );
        expect(result).toEqual({ jobId: 'job-1' });
        expect(schedulerClient.uploadGsheetFromRowsJob).toHaveBeenCalledWith(
            expect.objectContaining({
                source: 'rows',
                projectUuid,
                userUuid: 'u-1',
                organizationUuid,
                title: 'My Export',
                rows: baseOptions.rows,
            }),
        );
    });

    it('throws ForbiddenError when GoogleSheets ability is denied', async () => {
        const ability = {
            can: vi.fn(() => true),
            cannot: vi.fn(
                (
                    _action: string,
                    sub: Parameters<typeof detectSubjectType>[0],
                ) => detectSubjectType(sub) === 'GoogleSheets',
            ),
        };
        const { service } = makeService({ ability });
        await expect(
            service.scheduleUploadGsheetFromRows(
                mkAccount('u-1') as never,
                baseOptions,
            ),
        ).rejects.toBeInstanceOf(ForbiddenError);
    });

    it('throws GoogleNotConnectedError when refresh token is missing', async () => {
        const { service } = makeService({ refreshTokenThrows: true });
        await expect(
            service.scheduleUploadGsheetFromRows(
                mkAccount('u-1') as never,
                baseOptions,
            ),
        ).rejects.toBeInstanceOf(GoogleNotConnectedError);
    });

    it('throws ParameterError when rows exceed the cap', async () => {
        const { service } = makeService();
        const bigOpts = {
            ...baseOptions,
            rows: Array.from({ length: 100_001 }, (_, i) => ({ a: `r${i}` })),
        };
        await expect(
            service.scheduleUploadGsheetFromRows(
                mkAccount('u-1') as never,
                bigOpts,
            ),
        ).rejects.toBeInstanceOf(ParameterError);
    });
});
