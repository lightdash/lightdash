import { type OrganizationSettings } from '@lightdash/common';
import { Readable } from 'stream';
import { text } from 'stream/consumers';
import { lightdashConfigMock } from '../../config/lightdashConfig.mock';
import { type StoredObject } from '../services/AppGenerateService/s3Utils';
import {
    AppThumbnailClient,
    type AppThumbnailClientArgs,
    type AppThumbnailStorage,
} from './AppThumbnailClient';

/** Reads a served image's bytes as text; null when there is none. */
export const download = async (
    image: Pick<StoredObject, 'body'> | null,
): Promise<string | null> => (image ? text(image.body) : null);

/** A bucket held in memory. */
export const createInMemoryAppThumbnailStorage = () => {
    const objects = new Map<string, Buffer>();
    const revisions = new Map<string, number>();
    const write = (key: string, image: Buffer) => {
        objects.set(key, image);
        revisions.set(key, (revisions.get(key) ?? 0) + 1);
    };
    const storage: AppThumbnailStorage = {
        put: async (key, image) => write(key, image),
        revision: async (key) =>
            objects.has(key) ? String(revisions.get(key) ?? 0) : null,
        copy: async (fromKey, toKey) => {
            const image = objects.get(fromKey);
            if (!image) throw new Error(`No such object: ${fromKey}`);
            write(toKey, image);
        },
        delete: async (key) => {
            objects.delete(key);
        },
        open: async (key) => {
            const image = objects.get(key);
            if (!image) return null;
            return {
                body: Readable.from(image),
                contentType: 'image/png',
                sizeBytes: image.length,
            };
        },
    };
    return { storage, objects };
};

const NOTHING_STORED: OrganizationSettings = {
    oidcLinkingEnabled: null,
    oidcToEmailLinkingEnabled: null,
    supportImpersonationEnabled: null,
    semanticLayerPgwireEnabled: null,
    inviteLinkExpirationDays: null,
    sessionMaxLifetimeHours: null,
    scheduledDeliveryExpirationSeconds: null,
    scheduledDeliveryExpirationSecondsEmail: null,
    scheduledDeliveryExpirationSecondsSlack: null,
    scheduledDeliveryExpirationSecondsMsTeams: null,
    scheduledDeliveryExpirationSecondsGoogleChat: null,
    queryLimit: null,
    csvCellsLimit: null,
    corsAllowedDomains: null,
    dataAppCapturesEnabled: null,
    dataAppCustomDependenciesEnabled: false,
};

/** Organization settings where each org's captures switch is read on every call. */
export const organizationSettingsModelWith = (
    storedCapturesChoice: (organizationUuid: string) => boolean | null,
): AppThumbnailClientArgs['organizationSettingsModel'] => ({
    get: async (organizationUuid) => ({
        ...NOTHING_STORED,
        dataAppCapturesEnabled: storedCapturesChoice(organizationUuid),
    }),
});

type AppThumbnailClientMockArgs = {
    appModel: AppThumbnailClientArgs['appModel'];
    /** `LIGHTDASH_APP_CAPTURES_ENABLED`, the ceiling for the org switch. */
    capturesEnabledOnInstance: boolean;
    storage: AppThumbnailStorage;
    organizationSettingsModel: AppThumbnailClientArgs['organizationSettingsModel'];
};

/** A thumbnail client on fakes, with an empty bucket by default. */
export const buildAppThumbnailClientMock = ({
    appModel = {} as AppThumbnailClientArgs['appModel'],
    capturesEnabledOnInstance = true,
    storage = createInMemoryAppThumbnailStorage().storage,
    organizationSettingsModel = organizationSettingsModelWith(() => null),
}: Partial<AppThumbnailClientMockArgs> = {}): AppThumbnailClient =>
    new AppThumbnailClient({
        lightdashConfig: {
            ...lightdashConfigMock,
            appRuntime: {
                ...lightdashConfigMock.appRuntime,
                capturesEnabled: capturesEnabledOnInstance,
            },
        },
        appModel,
        storage,
        organizationSettingsModel,
    });
