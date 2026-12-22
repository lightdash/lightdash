import { subject } from '@casl/ability';
import {
    assertUnreachable,
    DownloadFileType,
    ForbiddenError,
    NotFoundError,
    ParameterError,
    PersistentDownloadFileAccessMode,
    PersistentDownloadFileStorage,
    S3_PRESIGNED_URL_MAX_EXPIRATION_SECONDS,
    type Account,
} from '@lightdash/common';
import { createHmac } from 'crypto';
import jwt from 'jsonwebtoken';
import { nanoid } from 'nanoid';
import { type Readable } from 'stream';
import {
    ANONYMOUS_TRACKING_UUID,
    type LightdashAnalytics,
} from '../../analytics/LightdashAnalytics';
import { type FileStorageClient } from '../../clients/FileStorage/FileStorageClient';
import { LightdashConfig } from '../../config/parseConfig';
import { type DbPersistentDownloadFile } from '../../database/entities/persistentDownloadFile';
import { ScreenshotContext } from '../../logging/captureAudit';
import { logStoredFileServed } from '../../logging/dataAccessAudit';
import { hashAuditDestination } from '../../logging/hashAuditDestination';
import {
    getStorageAuditContext,
    logStoredObject,
    recordStoredObjectLink,
    withStorageAudit,
    type StorageAuditContext,
} from '../../logging/storageAudit';
import { isOperationalAuditEnabled } from '../../logging/winston';
import { PersistentDownloadFileModel } from '../../models/PersistentDownloadFileModel';
import { type ProjectModel } from '../../models/ProjectModel/ProjectModel';
import { BaseService } from '../BaseService';
import { type ProjectService } from '../ProjectService/ProjectService';

export type PersistentDownloadFileSource =
    | 'chart'
    | 'dashboard'
    | 'sql_chart'
    | 'pivot'
    | 'analytics'
    | 'async_query'
    | 'scheduler'
    | 'other';

type PersistentDownloadFileServiceArguments = {
    analytics: LightdashAnalytics;
    lightdashConfig: LightdashConfig;
    persistentDownloadFileModel: PersistentDownloadFileModel;
    fileStorageClient: FileStorageClient;
    uploadsFileStorageClient: FileStorageClient | null;
    projectModel: Pick<ProjectModel, 'getSummary'>;
    getProjectService: () => Pick<
        ProjectService,
        'assertAnalyticsProjectAccess'
    >;
};

type CreatePersistentUrlData = {
    s3Key: string;
    fileType: string;
    organizationUuid: string;
    projectUuid: string | null;
    createdByUserUuid: string | null;
    accessMode: Exclude<
        PersistentDownloadFileAccessMode,
        PersistentDownloadFileAccessMode.LEGACY_PUBLIC
    >;
    expirationSeconds?: number;
    source?: PersistentDownloadFileSource;
};

const PERSISTENT_URL_S3_EXPIRY_SECONDS = 300; // 5 minutes
const DOWNLOAD_TOKEN_TYPE = 'persistent-download';
const DOWNLOAD_TOKEN_ISSUER = 'lightdash';
const DOWNLOAD_TOKEN_AUDIENCE = 'persistent-download';
const PERSISTENT_URL_PATH_REGEX = /^\/api\/v1\/file\/([\w-]{21})$/;
const DATA_EXPORT_FILE_TYPES = new Set<string>([
    DownloadFileType.CSV,
    DownloadFileType.XLSX,
    DownloadFileType.JSONL,
    DownloadFileType.S3_JSONL,
    'zip',
]);

type DownloadTokenPayload = {
    type: typeof DOWNLOAD_TOKEN_TYPE;
    fileId: string;
};

type PersistentDownloadRequestContext = {
    account: Account | undefined;
    downloadToken: string | undefined;
    ip: string | undefined;
    userAgent: string | undefined;
};

const deriveDownloadSigningKey = (lightdashSecret: string): Buffer =>
    createHmac('sha256', lightdashSecret)
        .update('persistent-download-token')
        .digest();

export class PersistentDownloadFileService extends BaseService {
    private readonly analytics: LightdashAnalytics;

    private readonly lightdashConfig: LightdashConfig;

    private readonly persistentDownloadFileModel: PersistentDownloadFileModel;

    private readonly fileStorageClient: FileStorageClient;

    private readonly uploadsFileStorageClient: FileStorageClient | null;

    private readonly projectModel: PersistentDownloadFileServiceArguments['projectModel'];

    private readonly getProjectService: PersistentDownloadFileServiceArguments['getProjectService'];

    constructor({
        analytics,
        lightdashConfig,
        persistentDownloadFileModel,
        fileStorageClient,
        uploadsFileStorageClient,
        projectModel,
        getProjectService,
    }: PersistentDownloadFileServiceArguments) {
        super();
        this.analytics = analytics;
        this.lightdashConfig = lightdashConfig;
        this.persistentDownloadFileModel = persistentDownloadFileModel;
        this.fileStorageClient = fileStorageClient;
        this.uploadsFileStorageClient = uploadsFileStorageClient;
        this.projectModel = projectModel;
        this.getProjectService = getProjectService;
    }

    private storageClient(
        storage: PersistentDownloadFileStorage,
    ): FileStorageClient {
        switch (storage) {
            case PersistentDownloadFileStorage.EXPORTS:
                return this.fileStorageClient;
            case PersistentDownloadFileStorage.UPLOADS:
                return this.uploadsFileStorageClient ?? this.fileStorageClient;
            default:
                return assertUnreachable(
                    storage,
                    'Unknown persistent download file storage',
                );
        }
    }

    /** Links an object already written to the exports bucket. */
    async createPersistentUrl(data: CreatePersistentUrlData): Promise<string> {
        return this.createPersistentUrlForStorage(
            data,
            PersistentDownloadFileStorage.EXPORTS,
        );
    }

    private static getStorageAttribution(
        data: CreatePersistentUrlData,
    ): StorageAuditContext {
        let purpose:
            | ScreenshotContext.EXPORT_DASHBOARD
            | ScreenshotContext.EXPORT_CHART
            | 'persistent_download' = 'persistent_download';
        if (data.source === 'dashboard')
            purpose = ScreenshotContext.EXPORT_DASHBOARD;
        if (data.source === 'chart' || data.source === 'sql_chart')
            purpose = ScreenshotContext.EXPORT_CHART;
        return (
            getStorageAuditContext() ?? {
                organizationUuid: data.organizationUuid,
                projectUuid: data.projectUuid,
                userUuid: data.createdByUserUuid,
                purpose,
            }
        );
    }

    private recordPersistentObjectLink(
        data: CreatePersistentUrlData,
        storage: PersistentDownloadFileStorage,
        signedLinkLifetimeSeconds: number | null,
        persistentDownloadId?: string,
    ) {
        if (!isOperationalAuditEnabled()) return;
        const client = this.storageClient(storage);
        const location = client.getObjectLocation?.(data.s3Key);
        if (
            !location ||
            recordStoredObjectLink(
                location,
                signedLinkLifetimeSeconds,
                persistentDownloadId,
            )
        )
            return;
        const context =
            PersistentDownloadFileService.getStorageAttribution(data);
        const metadata = client.getStoredObjectMetadata?.(data.s3Key);
        if (!metadata) return;
        void metadata
            .catch(() => undefined)
            .then((object) => {
                logStoredObject({
                    ...context,
                    ...location,
                    contentType: object?.contentType ?? null,
                    sizeBytes: object?.sizeBytes ?? null,
                    signedLinkLifetimeSeconds,
                    ...(persistentDownloadId === undefined
                        ? {}
                        : { persistentDownloadId }),
                });
            });
    }

    /** Stores an image where it will outlive export retention and links it. */
    async uploadPersistentImage({
        image,
        storageId,
        ...data
    }: { image: Buffer; storageId: string } & Omit<
        CreatePersistentUrlData,
        's3Key' | 'fileType'
    >): Promise<string> {
        const storage = this.uploadsFileStorageClient
            ? PersistentDownloadFileStorage.UPLOADS
            : PersistentDownloadFileStorage.EXPORTS;
        const linkData = {
            ...data,
            s3Key: `${storageId}.png`,
            fileType: 'image',
        };
        return withStorageAudit(
            PersistentDownloadFileService.getStorageAttribution(linkData),
            async () => {
                await this.storageClient(storage).uploadImage(image, storageId);
                return this.createPersistentUrlForStorage(linkData, storage);
            },
        );
    }

    private async createPersistentUrlForStorage(
        data: CreatePersistentUrlData,
        storage: PersistentDownloadFileStorage,
    ): Promise<string> {
        const exceedsS3Limit =
            data.expirationSeconds !== undefined &&
            data.expirationSeconds > S3_PRESIGNED_URL_MAX_EXPIRATION_SECONDS;
        if (
            data.accessMode === PersistentDownloadFileAccessMode.SIGNED &&
            !this.lightdashConfig.persistentDownloadUrls.enabled &&
            !exceedsS3Limit
        ) {
            const client = this.storageClient(storage);
            const url = await client.getFileUrl(
                data.s3Key,
                data.expirationSeconds,
            );
            this.recordPersistentObjectLink(
                data,
                storage,
                data.expirationSeconds ??
                    client.signedLinkLifetimeSeconds ??
                    null,
            );
            return url;
        }

        const fileNanoid = nanoid();
        const expirationSeconds =
            data.expirationSeconds ??
            this.lightdashConfig.persistentDownloadUrls.expirationSeconds;
        const expiresAt = new Date(Date.now() + expirationSeconds * 1000);
        const source = data.source ?? 'other';
        const createStartedAt = Date.now();
        this.analytics.track({
            event: 'persistent_file.generation_requested',
            userId: data.createdByUserUuid ?? ANONYMOUS_TRACKING_UUID,
            properties: {
                fileUuid: fileNanoid,
                organizationId: data.organizationUuid,
                projectId: data.projectUuid,
                createdByUserUuid: data.createdByUserUuid,
                fileType: data.fileType,
                source,
                accessMode: data.accessMode,
                expirationSeconds,
            },
        });
        await this.persistentDownloadFileModel.create({
            nanoid: fileNanoid,
            s3Key: data.s3Key,
            fileType: data.fileType,
            organizationUuid: data.organizationUuid,
            projectUuid: data.projectUuid,
            createdByUserUuid: data.createdByUserUuid,
            accessMode: data.accessMode,
            storage,
            expiresAt,
        });
        this.analytics.track({
            event: 'persistent_file.generation_completed',
            userId: data.createdByUserUuid ?? ANONYMOUS_TRACKING_UUID,
            properties: {
                fileUuid: fileNanoid,
                organizationId: data.organizationUuid,
                projectId: data.projectUuid,
                createdByUserUuid: data.createdByUserUuid,
                fileType: data.fileType,
                source,
                accessMode: data.accessMode,
                expirationSeconds,
                durationMs: Date.now() - createStartedAt,
            },
        });

        const url = new URL(
            `/api/v1/file/${fileNanoid}`,
            this.lightdashConfig.siteUrl,
        );

        if (data.accessMode === PersistentDownloadFileAccessMode.SIGNED) {
            url.searchParams.set(
                'downloadToken',
                this.createDownloadToken(fileNanoid, expirationSeconds),
            );
        }

        this.logger.debug('Created persistent download URL', {
            persistentDownloadIdHash: hashAuditDestination(
                'persistent_download',
                fileNanoid,
            ),
            fileType: data.fileType,
            accessMode: data.accessMode,
            expiresAt: expiresAt.toISOString(),
        });

        this.recordPersistentObjectLink(
            data,
            storage,
            data.accessMode === PersistentDownloadFileAccessMode.SIGNED
                ? Math.max(1, expirationSeconds)
                : null,
            fileNanoid,
        );
        return url.href;
    }

    /**
     * Adds a short-lived download token to an existing persistent URL so
     * viewers that cannot send credentials (e.g. embed `<img>`) can load it.
     */
    signPersistentUrl(
        persistentUrl: string,
        expirationSeconds: number,
    ): string {
        const url = new URL(persistentUrl);
        const fileNanoid = url.pathname.match(PERSISTENT_URL_PATH_REGEX)?.[1];
        if (!fileNanoid) {
            throw new ParameterError('URL is not a persistent file URL');
        }
        url.searchParams.set(
            'downloadToken',
            this.createDownloadToken(fileNanoid, expirationSeconds),
        );
        return url.href;
    }

    private createDownloadToken(
        fileNanoid: string,
        expirationSeconds: number,
    ): string {
        return jwt.sign(
            {
                type: DOWNLOAD_TOKEN_TYPE,
                fileId: fileNanoid,
            } satisfies DownloadTokenPayload,
            deriveDownloadSigningKey(
                this.lightdashConfig.lightdashSecrets.active,
            ),
            {
                expiresIn: Math.max(1, expirationSeconds),
                issuer: DOWNLOAD_TOKEN_ISSUER,
                audience: DOWNLOAD_TOKEN_AUDIENCE,
                algorithm: 'HS256',
            },
        );
    }

    /**
     * Deletes the stored object and its persistent-URL row. The caller must
     * pass the S3 key prefix it owns so a link can never delete a file
     * belonging to another feature.
     */
    async deleteFileWithKeyPrefix(
        fileNanoid: string,
        s3KeyPrefix: string,
    ): Promise<void> {
        const file = await this.persistentDownloadFileModel.get(fileNanoid);
        if (!file.s3_key.startsWith(s3KeyPrefix)) {
            throw new ParameterError(
                `File ${fileNanoid} is not stored under ${s3KeyPrefix}`,
            );
        }
        await this.storageClient(file.storage).deleteFile(file.s3_key);
        await this.persistentDownloadFileModel.delete(fileNanoid);
    }

    private async getValidFile(fileNanoid: string) {
        const file = await this.persistentDownloadFileModel.get(fileNanoid);

        if (file.expires_at < new Date()) {
            this.logger.debug('Persistent download link expired', {
                persistentDownloadIdHash: hashAuditDestination(
                    'persistent_download',
                    fileNanoid,
                ),
                expiredAt: file.expires_at.toISOString(),
            });
            throw new NotFoundError('This download link has expired');
        }

        return file;
    }

    private isActiveRegisteredAccount(
        account: Account | undefined,
    ): account is Account & { user: Account['user'] & { userUuid: string } } {
        return Boolean(
            account &&
            account.user.type === 'registered' &&
            (account.authentication.type === 'service-account' ||
                account.user.isActive),
        );
    }

    private async getAuthorizedFile(
        fileNanoid: string,
        requestContext: PersistentDownloadRequestContext,
    ): Promise<DbPersistentDownloadFile> {
        const file = await this.getValidFile(fileNanoid);
        let requiresAnalyticsAccess = false;
        // Scheduled deliveries deliberately share SIGNED files with recipients.
        // Protected data exports must instead retain current Analytics access,
        // even if someone attaches a valid download token to their URL.
        if (
            (file.access_mode ===
                PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR ||
                file.access_mode ===
                    PersistentDownloadFileAccessMode.AUTHENTICATED_PROJECT) &&
            DATA_EXPORT_FILE_TYPES.has(file.file_type)
        ) {
            // The project FK becomes NULL on deletion; do not turn a deleted
            // project's protected export into an organization-wide download.
            if (file.project_uuid === null) {
                throw new NotFoundError('Cannot find file');
            }
            try {
                const project = await this.projectModel.getSummary(
                    file.project_uuid,
                );
                if (project.provisioningSource === 'analytics') {
                    requiresAnalyticsAccess = true;
                    const { account } = requestContext;
                    if (
                        !this.isActiveRegisteredAccount(account) ||
                        project.organizationUuid !== file.organization_uuid
                    ) {
                        throw new NotFoundError('Cannot find file');
                    }
                    await this.getProjectService().assertAnalyticsProjectAccess(
                        account,
                        project,
                    );
                }
            } catch (error) {
                if (
                    error instanceof ForbiddenError ||
                    error instanceof NotFoundError
                ) {
                    throw new NotFoundError('Cannot find file');
                }
                throw error;
            }
        }
        const canViewFileProject = (): boolean => {
            const { account } = requestContext;
            if (!this.isActiveRegisteredAccount(account)) return false;
            if (
                account.organization.organizationUuid !== file.organization_uuid
            ) {
                return false;
            }
            if (file.project_uuid === null) return true;

            return this.createAuditedAbility(account).can(
                'view',
                subject('Project', {
                    organizationUuid: file.organization_uuid,
                    projectUuid: file.project_uuid,
                }),
            );
        };
        const canCreatorAccess = (): boolean => {
            const { account } = requestContext;
            return (
                this.isActiveRegisteredAccount(account) &&
                file.created_by_user_uuid !== null &&
                file.created_by_user_uuid === account.user.userUuid &&
                canViewFileProject()
            );
        };
        const hasValidDownloadToken = (): boolean => {
            const { downloadToken } = requestContext;
            if (!downloadToken) return false;

            // Tokens are minted with the active secret only; fallback
            // candidates keep links signed before a rotation valid.
            return this.lightdashConfig.lightdashSecrets.all.some(
                (candidateSecret) => {
                    try {
                        const decoded = jwt.verify(
                            downloadToken,
                            deriveDownloadSigningKey(candidateSecret),
                            {
                                algorithms: ['HS256'],
                                issuer: DOWNLOAD_TOKEN_ISSUER,
                                audience: DOWNLOAD_TOKEN_AUDIENCE,
                            },
                        );
                        return (
                            typeof decoded !== 'string' &&
                            decoded.type === DOWNLOAD_TOKEN_TYPE &&
                            decoded.fileId === fileNanoid
                        );
                    } catch {
                        return false;
                    }
                },
            );
        };
        let isAuthorized: boolean;

        switch (file.access_mode) {
            case PersistentDownloadFileAccessMode.LEGACY_PUBLIC:
                isAuthorized = true;
                break;
            case PersistentDownloadFileAccessMode.AUTHENTICATED_CREATOR:
                isAuthorized = canCreatorAccess();
                break;
            case PersistentDownloadFileAccessMode.AUTHENTICATED_PROJECT:
                isAuthorized =
                    canViewFileProject() ||
                    (!requiresAnalyticsAccess && hasValidDownloadToken());
                break;
            case PersistentDownloadFileAccessMode.SIGNED:
                isAuthorized = hasValidDownloadToken() || canCreatorAccess();
                break;
            default:
                return assertUnreachable(
                    file.access_mode,
                    'Unknown persistent download access mode',
                );
        }

        if (!isAuthorized) {
            this.logger.warn('Persistent download denied', {
                persistentDownloadIdHash: hashAuditDestination(
                    'persistent_download',
                    fileNanoid,
                ),
                accessMode: file.access_mode,
                ip: requestContext.ip,
                userAgent: requestContext.userAgent,
            });
            throw new NotFoundError('Cannot find file');
        }

        return file;
    }

    /**
     * @deprecated Prefer `getFileStream` to avoid exposing internal S3
     * endpoints to end users. Kept for backwards compatibility.
     */
    async getSignedUrl(
        fileNanoid: string,
        requestContext: PersistentDownloadRequestContext,
    ): Promise<string> {
        const file = await this.getAuthorizedFile(fileNanoid, requestContext);

        const signedUrl = await this.storageClient(file.storage).getFileUrl(
            file.s3_key,
            PERSISTENT_URL_S3_EXPIRY_SECONDS,
        );

        this.logger.info('Serving persistent download redirect', {
            persistentDownloadIdHash: hashAuditDestination(
                'persistent_download',
                fileNanoid,
            ),
            accessMode: file.access_mode,
            ip: requestContext.ip,
            userAgent: requestContext.userAgent,
        });
        return signedUrl;
    }

    async getFileStream(
        fileNanoid: string,
        requestContext: PersistentDownloadRequestContext,
    ): Promise<{
        stream: Readable;
        fileType: string;
        s3Key: string;
        contentDisposition: string | null;
    }> {
        const file = await this.getAuthorizedFile(fileNanoid, requestContext);
        const requestStartedAt = Date.now();
        const requestedByUserUuid = this.isActiveRegisteredAccount(
            requestContext.account,
        )
            ? requestContext.account.user.userUuid
            : null;
        this.analytics.track({
            event: 'persistent_file.url_requested',
            userId: requestedByUserUuid ?? ANONYMOUS_TRACKING_UUID,
            properties: {
                fileUuid: fileNanoid,
                organizationId: file.organization_uuid,
                projectId: file.project_uuid,
                createdByUserUuid: file.created_by_user_uuid,
                requestedByUserUuid,
                accessMode: file.access_mode,
                source: 'api',
            },
        });

        const { stream, contentDisposition, sizeBytes } =
            await this.storageClient(file.storage).getFileStream(file.s3_key);

        this.analytics.track({
            event: 'persistent_file.url_responded',
            userId: requestedByUserUuid ?? ANONYMOUS_TRACKING_UUID,
            properties: {
                fileUuid: fileNanoid,
                organizationId: file.organization_uuid,
                projectId: file.project_uuid,
                createdByUserUuid: file.created_by_user_uuid,
                requestedByUserUuid,
                accessMode: file.access_mode,
                source: 'api',
                statusCode: 200,
                responseMs: Date.now() - requestStartedAt,
            },
        });

        this.logger.info('Serving persistent download stream', {
            persistentDownloadIdHash: hashAuditDestination(
                'persistent_download',
                fileNanoid,
            ),
            accessMode: file.access_mode,
            ip: requestContext.ip,
            userAgent: requestContext.userAgent,
        });
        logStoredFileServed({
            requester: this.isActiveRegisteredAccount(requestContext.account)
                ? requestContext.account
                : null,
            requestContext: {
                ip: requestContext.ip,
                userAgent: requestContext.userAgent,
                requestId: requestContext.account?.requestContext?.requestId,
            },
            organizationUuid: file.organization_uuid,
            projectUuid: file.project_uuid,
            fileType: file.file_type,
            sizeBytes: sizeBytes ?? null,
            link: { kind: 'persistent_download', id: fileNanoid },
            accessMode: file.access_mode,
        });

        return {
            stream,
            fileType: file.file_type,
            s3Key: file.s3_key,
            contentDisposition,
        };
    }
}
