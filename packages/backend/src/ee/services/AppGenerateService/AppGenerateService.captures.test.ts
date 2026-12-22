import { GetObjectCommand, NoSuchKey } from '@aws-sdk/client-s3';
import { Ability } from '@casl/ability';
import {
    FeatureFlags,
    ForbiddenError,
    MissingConfigError,
    NotFoundError,
    ProjectType,
    type SessionUser,
} from '@lightdash/common';
import { Readable } from 'node:stream';
import { type AppThumbnailClientArgs } from '../../clients/AppThumbnailClient';
import {
    buildAppThumbnailClientMock,
    createInMemoryAppThumbnailStorage,
    download,
    organizationSettingsModelWith,
} from '../../clients/AppThumbnailClient.mock';
import { AppGenerateService } from './AppGenerateService';

vi.mock('e2b', () => ({
    Sandbox: class {},
    CommandExitError: class extends Error {},
    ALL_TRAFFIC: '*',
}));
vi.mock('ai', async (importOriginal) => ({
    ...(await importOriginal<typeof import('ai')>()),
    generateText: vi.fn(),
}));

const ORGANIZATION_UUID = 'organization';
const PROJECT_UUID = 'project';
const APP_UUID = 'revenue-app';
const IMAGE_ID = '0f4c5d6e-7a8b-4c9d-8e0f-1a2b3c4d5e6f';

const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('a screenshot of real data'),
]);

const ability = new Ability(
    ['manage', 'create', 'view'].map((action) => ({
        action,
        subject: 'DataApp',
        conditions: { projectUuid: PROJECT_UUID },
    })),
);
const builder = {
    userUuid: 'builder',
    organizationUuid: ORGANIZATION_UUID,
    isActive: true,
    ability,
    abilityRules: ability.rules,
} as unknown as SessionUser;

type AppModelFake = AppThumbnailClientArgs['appModel'];
type AppRow = Awaited<ReturnType<AppModelFake['getApp']>>;
type VersionRow = NonNullable<Awaited<ReturnType<AppModelFake['getVersion']>>>;

/**
 * A service whose org has the given stored captures choice (changeable while
 * the test runs), on an instance whose `LIGHTDASH_APP_CAPTURES_ENABLED` is
 * `capturesEnabledOnInstance`.
 */
const buildService = ({
    storedCapturesChoice = null,
    capturesEnabledOnInstance = true,
    designModeFlags = ['builder'],
    ownProviderKeys = false,
}: {
    storedCapturesChoice?: boolean | null;
    capturesEnabledOnInstance?: boolean;
    /** Which Design Mode flags are on: the builder's, the dashboard's. */
    designModeFlags?: Array<'builder' | 'dashboard'>;
    /** The project runs on its own AI provider keys, with no OpenAI key. */
    ownProviderKeys?: boolean;
} = {}) => {
    const captures = { stored: storedCapturesChoice };
    const appRow = {
        app_id: APP_UUID,
        project_uuid: PROJECT_UUID,
        organization_uuid: ORGANIZATION_UUID,
        space_uuid: null,
        created_by_user_uuid: 'builder',
        name: 'Revenue app',
        template: 'dashboard',
    } as AppRow;
    const version = {
        app_id: APP_UUID,
        version: 1,
        status: 'ready',
        created_by_user_uuid: 'builder',
        thumbnail_captured_at: null,
        thumbnail_is_manual: null,
    } as VersionRow;
    const appImageExists = vi.fn(async () => true);
    // The app-runtime bucket, holding what was attached under each key.
    const attached = new Map([
        [
            `apps/${APP_UUID}/uploads/${IMAGE_ID}`,
            { body: png, type: 'image/png' },
        ],
    ]);
    const appRuntimeS3 = {
        bucket: 'app-runtime',
        client: {
            send: async (command: GetObjectCommand) => {
                const object = attached.get(command.input.Key ?? '');
                if (!object) {
                    throw new NoSuchKey({
                        message: 'missing',
                        $metadata: { httpStatusCode: 404 },
                    });
                }
                return {
                    Body: Readable.from(object.body),
                    ContentType: object.type,
                    ContentLength: object.body.length,
                };
            },
        },
    };
    const appModel: AppModelFake & {
        findApp: () => Promise<AppRow>;
        appImageExists: typeof appImageExists;
    } = {
        getApp: async () => appRow,
        findApp: async () => appRow,
        appImageExists,
        getVersion: async () => version,
        getLatestReadyVersion: async () => version,
        hasAnyVersionThumbnail: async () =>
            version.thumbnail_captured_at !== null,
        setVersionThumbnail: async () => {
            version.thumbnail_captured_at = new Date();
            version.thumbnail_is_manual = true;
            return true;
        },
        clearVersionThumbnail: async () => {
            version.thumbnail_captured_at = null;
            version.thumbnail_is_manual = null;
        },
    };
    const { storage } = createInMemoryAppThumbnailStorage();
    const appThumbnailClient = buildAppThumbnailClientMock({
        appModel,
        storage,
        capturesEnabledOnInstance,
        organizationSettingsModel: organizationSettingsModelWith(
            () => captures.stored,
        ),
    });
    const service = new AppGenerateService({
        agentActionLogModel: { insert: vi.fn().mockResolvedValue(undefined) },
        aiCreditService: { assertAiCreditsAvailable: async () => undefined },
        lightdashConfig: {
            appRuntime: {},
            ai: { copilot: { providers: {} } },
        } as never,
        analytics: { track: () => undefined } as never,
        analyticsModel: {} as never,
        catalogModel: {} as never,
        userModel: {} as never,
        appModel: appModel as never,
        featureFlagModel: {
            get: async ({ featureFlagId }: { featureFlagId: string }) => {
                if (featureFlagId === FeatureFlags.DataAppCapture) {
                    return { enabled: designModeFlags.includes('builder') };
                }
                if (featureFlagId === FeatureFlags.DashboardCapture) {
                    return {
                        enabled: designModeFlags.includes('dashboard'),
                    };
                }
                return { enabled: true };
            },
        } as never,
        organizationSettingsModel: {} as never,
        organizationDesignModel: {} as never,
        pinnedListModel: {} as never,
        projectModel: {
            getSummary: async () => ({
                organizationUuid: ORGANIZATION_UUID,
                type: ProjectType.DEFAULT,
                createdByUserUuid: 'project-owner',
                upstreamProjectUuid: null,
            }),
        } as never,
        projectParametersModel: {} as never,
        spaceModel: {} as never,
        savedChartModel: {} as never,
        schedulerClient: {} as never,
        savedChartService: {} as never,
        spacePermissionService: {
            resolveAccess: async () => ({
                organizationUuid: ORGANIZATION_UUID,
                projectUuid: PROJECT_UUID,
                inheritsFromOrgOrProject: true,
                access: [],
                admins: [],
                directOnly: false,
            }),
        } as never,
        coderService: {} as never,
        documentService: {} as never,
        composerChartService: {} as never,
        dashboardService: {} as never,
        projectService: {} as never,
        promoteService: {} as never,
        externalConnectionModel: {} as never,
        sandboxRegistryModel: {} as never,
        orgAiCopilotConfigResolver: {
            // The instance has an OpenAI key only where a test says so.
            getCopilotConfig: async () => ({
                providers: ownProviderKeys
                    ? { openai: { apiKey: 'instance-key' } }
                    : {},
                byoProviders: [],
            }),
            isOrgOnOwnProviderKeys: async () => ownProviderKeys,
        } as never,
        sandboxManager: null,
        appRuntimeS3: appRuntimeS3 as never,
        appThumbnailClient,
        chartRegistryClient: {} as never,
        contentDraftModel: {} as never,
        contentVerificationModel: {} as never,
    });

    const uploadScreenshot = () => {
        const body = Readable.from([png]);
        const read = vi.spyOn(body, 'read');
        return {
            result: service.uploadFile(
                builder,
                PROJECT_UUID,
                'image/png',
                body,
                png.length,
                APP_UUID,
                'screenshot.png',
                'screenshot',
            ),
            bodyWasRead: () => read.mock.calls.length > 0,
        };
    };
    const uploadThumbnail = () =>
        service.uploadThumbnail(
            builder,
            PROJECT_UUID,
            'image/png',
            Readable.from([png]),
            png.length,
            APP_UUID,
            null,
        );
    /** The served app thumbnail, or null when the API says there is none. */
    const appThumbnail = async () => {
        try {
            return await download(
                await service.getThumbnail(
                    builder,
                    PROJECT_UUID,
                    APP_UUID,
                    null,
                ),
            );
        } catch (error) {
            if (error instanceof NotFoundError) return null;
            throw error;
        }
    };
    const versionThumbnail = async () => {
        try {
            return await download(
                await service.getThumbnail(builder, PROJECT_UUID, APP_UUID, 1),
            );
        } catch (error) {
            if (error instanceof NotFoundError) return null;
            throw error;
        }
    };

    const attachedImage = async () =>
        download(
            await service.getImage(builder, PROJECT_UUID, APP_UUID, IMAGE_ID),
        );

    return {
        service,
        captures,
        appImageExists,
        attached,
        uploadScreenshot,
        uploadThumbnail,
        appThumbnail,
        versionThumbnail,
        attachedImage,
    };
};

describe('AppGenerateService data app captures switch', () => {
    it('is on for an organization that never changed it', async () => {
        const { service } = buildService();

        expect(await service.areDataAppCapturesEnabled(ORGANIZATION_UUID)).toBe(
            true,
        );
    });

    it('is off when the organization turned it off', async () => {
        const { service } = buildService({ storedCapturesChoice: false });

        expect(await service.areDataAppCapturesEnabled(ORGANIZATION_UUID)).toBe(
            false,
        );
    });

    it('cannot be turned on past the instance env', async () => {
        const { service } = buildService({
            storedCapturesChoice: true,
            capturesEnabledOnInstance: false,
        });

        expect(await service.areDataAppCapturesEnabled(ORGANIZATION_UUID)).toBe(
            false,
        );
    });

    it('refuses a screenshot upload before reading its body while off', async () => {
        const { uploadScreenshot } = buildService({
            storedCapturesChoice: false,
        });

        const { result, bodyWasRead } = uploadScreenshot();

        await expect(result).rejects.toThrow(ForbiddenError);
        await expect(result).rejects.toThrow(
            'Screenshots and file attachments are disabled for this organization',
        );
        expect(bodyWasRead()).toBe(false);
    });

    it('tells a caller without project access about permissions, not the switch', async () => {
        const { service } = buildService({ storedCapturesChoice: false });
        const noAbility = new Ability([]);
        const stranger = {
            ...builder,
            userUuid: 'stranger',
            ability: noAbility,
            abilityRules: noAbility.rules,
        } as unknown as SessionUser;

        await expect(
            service.uploadFile(
                stranger,
                PROJECT_UUID,
                'image/png',
                Readable.from([png]),
                png.length,
                APP_UUID,
                'screenshot.png',
                'screenshot',
            ),
        ).rejects.toThrow('Insufficient permissions to upload app files');
    });

    it('refuses a manual thumbnail while off', async () => {
        const { uploadThumbnail } = buildService({
            storedCapturesChoice: false,
        });

        await expect(uploadThumbnail()).rejects.toThrow(ForbiddenError);
    });

    it('refuses both when the instance env has captures off, whatever the org set', async () => {
        const { uploadScreenshot, uploadThumbnail } = buildService({
            storedCapturesChoice: true,
            capturesEnabledOnInstance: false,
        });

        await expect(uploadScreenshot().result).rejects.toThrow(ForbiddenError);
        await expect(uploadThumbnail()).rejects.toThrow(ForbiddenError);
    });

    it('hides stored thumbnails while off and shows them again when turned back on', async () => {
        const s = buildService();
        await s.uploadThumbnail();
        expect(await s.appThumbnail()).toBe(png.toString());
        expect(await s.versionThumbnail()).toBe(png.toString());

        s.captures.stored = false;
        expect(await s.appThumbnail()).toBeNull();
        expect(await s.versionThumbnail()).toBeNull();

        s.captures.stored = true;
        expect(await s.appThumbnail()).toBe(png.toString());
        expect(await s.versionThumbnail()).toBe(png.toString());
    });

    it('hides images attached to earlier builds while off, before looking them up', async () => {
        const s = buildService({ storedCapturesChoice: false });

        await expect(s.attachedImage()).rejects.toThrow(NotFoundError);
        expect(s.appImageExists).not.toHaveBeenCalled();
    });

    it('serves attached images while on', async () => {
        const s = buildService();

        expect(await s.attachedImage()).toBe(png.toString());
        expect(s.appImageExists).toHaveBeenCalledWith(APP_UUID, IMAGE_ID);
    });

    it('stops serving an image from an issued URL once turned off, and serves it again once back on', async () => {
        const s = buildService();
        const { imageUrl } = await s.service.getImageUrl(
            builder,
            PROJECT_UUID,
            APP_UUID,
            IMAGE_ID,
        );
        expect(imageUrl).toMatch(
            new RegExp(
                `/api/v1/ee/projects/${PROJECT_UUID}/apps/${APP_UUID}/images/${IMAGE_ID}/content$`,
            ),
        );

        s.captures.stored = false;
        await expect(s.attachedImage()).rejects.toThrow(NotFoundError);

        s.captures.stored = true;
        expect(await s.attachedImage()).toBe(png.toString());
    });

    it('does not serve a stored file that is not a raster image', async () => {
        const s = buildService();
        s.attached.set(`apps/${APP_UUID}/uploads/${IMAGE_ID}`, {
            body: Buffer.from('<svg onload="alert(1)"/>'),
            type: 'image/svg+xml',
        });

        await expect(s.attachedImage()).rejects.toThrow(NotFoundError);
    });
});

describe('AppGenerateService Design Mode transcription', () => {
    const transcribe = (
        service: AppGenerateService,
        user: SessionUser = builder,
        appsAvailable = true,
    ) => {
        // Apps are available unless a test says otherwise.
        vi.spyOn(service, 'isChartStudioAvailable').mockReturnValue(
            appsAvailable,
        );
        const body = Readable.from([Buffer.from('audio')]);
        const read = vi.spyOn(body, 'read');
        return {
            result: service.transcribeCapture(
                user,
                PROJECT_UUID,
                'audio/webm',
                body,
                5,
            ),
            bodyWasRead: () => read.mock.calls.length > 0,
        };
    };

    it('refuses before reading the audio while both flags are off', async () => {
        const { service } = buildService({ designModeFlags: [] });
        const { result, bodyWasRead } = transcribe(service);

        await expect(result).rejects.toThrow(ForbiddenError);
        expect(bodyWasRead()).toBe(false);
    });

    it.each([[['builder' as const]], [['dashboard' as const]]])(
        'passes the flag check while %s is on',
        async (designModeFlags) => {
            const { service } = buildService({ designModeFlags });

            // No transcription provider is configured in this test.
            await expect(transcribe(service).result).rejects.toThrow(
                MissingConfigError,
            );
        },
    );

    it('refuses before reading the audio in a project on its own keys, even with an instance OpenAI key', async () => {
        const { service } = buildService({ ownProviderKeys: true });
        const { result, bodyWasRead } = transcribe(service);

        await expect(result).rejects.toThrow(
            'this project runs on its own AI provider keys',
        );
        expect(bodyWasRead()).toBe(false);
    });

    // Can talk to an agent in the project, cannot build data apps.
    const viewerAbility = new Ability([
        {
            action: 'create',
            subject: 'AiAgentThread',
            conditions: { projectUuid: PROJECT_UUID },
        },
    ]);
    const dashboardViewer = {
        userUuid: 'viewer',
        organizationUuid: ORGANIZATION_UUID,
        isActive: true,
        ability: viewerAbility,
        abilityRules: viewerAbility.rules,
    } as unknown as SessionUser;

    it('on a dashboard, asks for what a message to an agent asks for, not for data apps', async () => {
        const { service } = buildService({
            designModeFlags: ['dashboard'],
            storedCapturesChoice: false,
        });

        // Data apps are off and so are their captures: neither is asked for.
        await expect(
            transcribe(service, dashboardViewer, false).result,
        ).rejects.toThrow(MissingConfigError);
    });

    it('refuses someone who can only talk to an agent while the dashboard flag is off', async () => {
        const { service } = buildService({ designModeFlags: ['builder'] });
        const { result, bodyWasRead } = transcribe(service, dashboardViewer);

        await expect(result).rejects.toThrow(ForbiddenError);
        expect(bodyWasRead()).toBe(false);
    });

    it('refuses someone who can neither talk to an agent nor build data apps', async () => {
        const nobody = {
            ...dashboardViewer,
            ability: new Ability([]),
            abilityRules: [],
        } as unknown as SessionUser;
        const { service } = buildService({
            designModeFlags: ['builder', 'dashboard'],
        });

        await expect(transcribe(service, nobody).result).rejects.toThrow(
            ForbiddenError,
        );
    });

    it('still asks a data app builder for captures while only the builder flag is on', async () => {
        const { service } = buildService({
            designModeFlags: ['builder'],
            storedCapturesChoice: false,
        });

        await expect(transcribe(service).result).rejects.toThrow(
            ForbiddenError,
        );
    });
});
