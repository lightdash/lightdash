import { subject } from '@casl/ability';
import {
    ApiConnectorType,
    CONTENT_AS_CODE_VERSIONS,
    ContentAsCodeType,
    EXTERNAL_CONNECTION_METHODS,
    ForbiddenError,
    getExplorePrefixError,
    getLegacyLiveSourceName,
    LIVE_INTEGRATION_CATALOG,
    NotFoundError,
    ParameterError,
    PromotionAction,
    type CreateExternalConnection,
    type ExternalConnection,
    type ExternalConnectionApiSource,
    type ExternalConnectionAsCode,
    type ExternalConnectionAuthType,
    type ExternalConnectionMethod,
    type LiveSourceAsCode,
    type LiveSourceModelAsCode,
    type RegisteredAccount,
    type UpdateExternalConnection,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { type LightdashConfig } from '../../../config/parseConfig';
import { BaseService } from '../../../services/BaseService';
import { paginateAsCode } from '../../../services/CoderService/pagination';
import { type ExternalConnectionModel } from '../../models/ExternalConnectionModel';
import { type ExternalConnectionService } from '../ExternalConnectionService/ExternalConnectionService';
import { type LiveSourceService } from '../LiveSourceService/LiveSourceService';

const EXTERNAL_CONNECTION_AS_CODE_VERSION =
    CONTENT_AS_CODE_VERSIONS.external_connection;
const EXTERNAL_CONNECTION_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LIVE_SOURCE_AS_CODE_VERSION = CONTENT_AS_CODE_VERSIONS.live_source;

type LiveSourceConnection = ExternalConnection & {
    apiSource: ExternalConnectionApiSource;
};

const isLiveSourceConnection = <T extends ExternalConnection>(
    connection: T,
): connection is T & LiveSourceConnection =>
    connection.kind === 'live_source' && !!connection.apiSource;

const getExplorePrefix = ({
    liveSourceName,
    apiSource,
    externalConnectionUuid,
}: LiveSourceConnection): string =>
    liveSourceName ??
    getLegacyLiveSourceName(apiSource.connector, externalConnectionUuid);

const getLiveSourceSettings = ({
    connector,
    ...settings
}: ExternalConnectionApiSource): Record<string, unknown> => settings;

const toLiveSourceAsCode = (
    connection: LiveSourceConnection,
): LiveSourceAsCode => ({
    contentType: ContentAsCodeType.LIVE_SOURCE,
    version: LIVE_SOURCE_AS_CODE_VERSION,
    slug: getExplorePrefix(connection),
    name: connection.name,
    integration: connection.apiSource.connector,
    origin: connection.origin,
    // Never the credential, tokens or sign-in details
    authType: connection.type,
    settings: getLiveSourceSettings(connection.apiSource),
});

const AUTH_TYPES: readonly ExternalConnectionAuthType[] = [
    'none',
    'api_key',
    'bearer_token',
    'google_service_account',
    'oauth_client_credentials',
    'oauth_authorization_code',
];

const isAuthType = (value: unknown): value is ExternalConnectionAuthType =>
    AUTH_TYPES.some((type) => type === value);

const isApiConnectorType = (value: unknown): value is ApiConnectorType =>
    Object.values<unknown>(ApiConnectorType).includes(value);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** The integration's settings, as its own schema reads them. */
const parseLiveSourceSettings = (
    liveSource: LiveSourceAsCode,
): ExternalConnectionApiSource => {
    const { integration, settings, slug } = liveSource;
    if (!isApiConnectorType(integration)) {
        throw new ParameterError(
            `Live source '${slug}' has an unknown integration '${integration}'`,
        );
    }
    if (!isPlainObject(settings)) {
        throw new ParameterError(
            `Live source '${slug}' needs its settings as an object`,
        );
    }
    const parsed = LIVE_INTEGRATION_CATALOG[integration].settings.safeParse({
        ...settings,
        connector: integration,
    });
    if (!parsed.success) {
        throw new ParameterError(
            `Live source '${slug}' has invalid ${integration} settings: ${parsed.error.issues
                .map(({ path, message }) =>
                    path.length > 0 ? `${path.join('.')}: ${message}` : message,
                )
                .join('; ')}`,
        );
    }
    return parsed.data;
};

const sortMethods = (
    methods: ExternalConnectionMethod[],
): ExternalConnectionMethod[] =>
    [...methods].sort(
        (left, right) =>
            EXTERNAL_CONNECTION_METHODS.indexOf(left) -
            EXTERNAL_CONNECTION_METHODS.indexOf(right),
    );

const sortHeaders = (
    headers: Record<string, string> | null,
): Record<string, string> | null => {
    if (headers === null || Object.keys(headers).length === 0) return null;
    return Object.fromEntries(
        Object.entries(headers).sort(([left], [right]) =>
            left.localeCompare(right),
        ),
    );
};

/**
 * Collections are sorted for clean diffs on repeated downloads; empty
 * oauthScopes/customHeaders normalize to null to match what the model
 * persists, so a round-tripped document compares as unchanged.
 */
const toExternalConnectionAsCode = (
    connection: ExternalConnection,
): ExternalConnectionAsCode => ({
    contentType: ContentAsCodeType.EXTERNAL_CONNECTION,
    version: EXTERNAL_CONNECTION_AS_CODE_VERSION,
    slug: connection.slug,
    name: connection.name,
    authType: connection.type,
    origin: connection.origin,
    allowBrowserImages: connection.allowBrowserImages,
    allowDataAppBuilderLinking: connection.allowDataAppBuilderLinking ?? false,
    forwardUserIdentity: connection.forwardUserIdentity ?? false,
    instructions: connection.instructions,
    allowedPathPrefixes: [...connection.allowedPathPrefixes].sort(),
    allowedMethods: sortMethods(connection.allowedMethods),
    allowedContentTypes: [...connection.allowedContentTypes].sort(),
    responseMaxBytes: connection.responseMaxBytes,
    requestMaxBytes: connection.requestMaxBytes,
    timeoutMs: connection.timeoutMs,
    rateLimitPerMinute: connection.rateLimitPerMinute,
    apiKeyName: connection.apiKeyName,
    apiKeyLocation: connection.apiKeyLocation,
    oauthScopes: connection.oauthScopes?.length
        ? [...connection.oauthScopes].sort()
        : null,
    ...(connection.type === 'oauth_client_credentials'
        ? {
              oauthTokenUrl: connection.oauthTokenUrl ?? null,
              oauthClientId: connection.oauthClientId ?? null,
              oauthClientAuthMethod: connection.oauthClientAuthMethod ?? null,
          }
        : {}),
    customHeaders: sortHeaders(connection.customHeaders),
});

const getComparableConnection = (document: ExternalConnectionAsCode) => ({
    slug: document.slug,
    name: document.name,
    authType: document.authType,
    origin: document.origin,
    allowBrowserImages: document.allowBrowserImages ?? false,
    allowDataAppBuilderLinking: document.allowDataAppBuilderLinking ?? false,
    forwardUserIdentity: document.forwardUserIdentity ?? false,
    instructions: document.instructions,
    allowedPathPrefixes: [...document.allowedPathPrefixes].sort(),
    allowedMethods: sortMethods(document.allowedMethods),
    allowedContentTypes: [...document.allowedContentTypes].sort(),
    responseMaxBytes: document.responseMaxBytes,
    requestMaxBytes: document.requestMaxBytes,
    timeoutMs: document.timeoutMs,
    rateLimitPerMinute: document.rateLimitPerMinute,
    apiKeyName: document.apiKeyName,
    apiKeyLocation: document.apiKeyLocation,
    oauthScopes: document.oauthScopes?.length
        ? [...document.oauthScopes].sort()
        : null,
    oauthTokenUrl: document.oauthTokenUrl ?? null,
    oauthClientId: document.oauthClientId ?? null,
    oauthClientAuthMethod: document.oauthClientAuthMethod ?? null,
    customHeaders: sortHeaders(document.customHeaders),
});

type Dependencies = {
    externalConnectionModel: ExternalConnectionModel;
    externalConnectionService: ExternalConnectionService;
    liveSourceService: LiveSourceService;
    lightdashConfig: LightdashConfig;
};

export class ExternalConnectionCoderService extends BaseService {
    private readonly externalConnectionModel: ExternalConnectionModel;

    private readonly externalConnectionService: ExternalConnectionService;

    private readonly liveSourceService: LiveSourceService;

    private readonly lightdashConfig: LightdashConfig;

    constructor({
        externalConnectionModel,
        externalConnectionService,
        liveSourceService,
        lightdashConfig,
    }: Dependencies) {
        super({ serviceName: 'ExternalConnectionCoderService' });
        this.externalConnectionModel = externalConnectionModel;
        this.externalConnectionService = externalConnectionService;
        this.liveSourceService = liveSourceService;
        this.lightdashConfig = lightdashConfig;
    }

    /** Derive the org from the project — never trust the caller's org. */
    private async getProjectOrganizationUuid(
        projectUuid: string,
    ): Promise<string> {
        const organizationUuid =
            await this.externalConnectionModel.getProjectOrganizationUuid(
                projectUuid,
            );
        if (!organizationUuid) {
            throw new NotFoundError('Project not found');
        }
        return organizationUuid;
    }

    private async assertCanDownload(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<string> {
        const organizationUuid =
            await this.getProjectOrganizationUuid(projectUuid);
        const ability = this.createAuditedAbility(account);

        // Downloads require connection-manage (not just view): as-code files
        // exist to be edited and re-uploaded, which is a manage activity.
        if (
            ability.cannot(
                'view',
                subject('ContentAsCode', { organizationUuid, projectUuid }),
            ) ||
            ability.cannot(
                'manage',
                subject('ExternalConnection', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'You are not allowed to download external connections as code',
            );
        }

        return organizationUuid;
    }

    private async assertCanUpload(
        account: RegisteredAccount,
        projectUuid: string,
    ): Promise<string> {
        const organizationUuid =
            await this.getProjectOrganizationUuid(projectUuid);
        const ability = this.createAuditedAbility(account);

        if (
            ability.cannot(
                'manage',
                subject('ContentAsCode', { organizationUuid, projectUuid }),
            ) ||
            ability.cannot(
                'manage',
                subject('ExternalConnection', {
                    organizationUuid,
                    projectUuid,
                }),
            )
        ) {
            throw new ForbiddenError(
                'You are not allowed to upload external connections as code',
            );
        }

        return organizationUuid;
    }

    async downloadExternalConnections(
        account: RegisteredAccount,
        projectUuid: string,
        slugs?: string[],
        offset?: number,
    ): Promise<{
        externalConnections: ExternalConnectionAsCode[];
        missingSlugs: string[];
        total: number;
        offset: number;
    }> {
        const organizationUuid = await this.assertCanDownload(
            account,
            projectUuid,
        );

        // Live sources are set up in the app, not as code
        const connections = await this.externalConnectionModel.list(
            projectUuid,
            organizationUuid,
            { kind: 'data_app' },
        );
        const filtered =
            slugs === undefined
                ? connections
                : connections.filter(({ slug }) => slugs.includes(slug));
        const missingSlugs =
            slugs?.filter(
                (slug) =>
                    !connections.some((connection) => connection.slug === slug),
            ) ?? [];

        const sorted = [...filtered].sort((left, right) =>
            left.slug.localeCompare(right.slug),
        );
        const page = paginateAsCode({
            items: sorted,
            offset,
            pageSize: this.lightdashConfig.contentAsCode.maxDownloads,
        });

        return {
            externalConnections: page.page.map(toExternalConnectionAsCode),
            missingSlugs,
            total: page.total,
            offset: page.offset,
        };
    }

    async upsertExternalConnection(
        account: RegisteredAccount,
        projectUuid: string,
        slug: string,
        connection: ExternalConnectionAsCode,
        secret?: string,
        force = false,
    ): Promise<{
        action:
            | PromotionAction.CREATE
            | PromotionAction.UPDATE
            | PromotionAction.NO_CHANGES;
    }> {
        const organizationUuid = await this.assertCanUpload(
            account,
            projectUuid,
        );

        if (connection.contentType !== ContentAsCodeType.EXTERNAL_CONNECTION) {
            throw new ParameterError(
                `Invalid content type for external connection '${slug}'`,
            );
        }
        if (connection.version !== EXTERNAL_CONNECTION_AS_CODE_VERSION) {
            throw new ParameterError(
                `Unsupported external connection as-code version ${connection.version}`,
            );
        }
        if (connection.slug !== slug) {
            throw new ParameterError(
                `External connection slug '${connection.slug}' does not match the request path '${slug}'`,
            );
        }
        if (!EXTERNAL_CONNECTION_SLUG_PATTERN.test(slug)) {
            throw new ParameterError(
                `Invalid external connection slug '${slug}'`,
            );
        }

        const existing = await this.externalConnectionModel.findBySlug(
            projectUuid,
            organizationUuid,
            slug,
        );
        if (existing?.kind === 'live_source') {
            throw new ParameterError(
                `External connection '${slug}' is a live source and cannot be updated as code`,
            );
        }

        if (!existing) {
            const createData: CreateExternalConnection = {
                name: connection.name,
                type: connection.authType,
                origin: connection.origin,
                allowBrowserImages: connection.allowBrowserImages ?? false,
                allowDataAppBuilderLinking:
                    connection.allowDataAppBuilderLinking ?? false,
                forwardUserIdentity: connection.forwardUserIdentity ?? false,
                instructions: connection.instructions,
                allowedPathPrefixes: connection.allowedPathPrefixes,
                allowedMethods: connection.allowedMethods,
                allowedContentTypes: connection.allowedContentTypes,
                responseMaxBytes: connection.responseMaxBytes,
                requestMaxBytes: connection.requestMaxBytes,
                timeoutMs: connection.timeoutMs,
                rateLimitPerMinute: connection.rateLimitPerMinute,
                apiKeyName: connection.apiKeyName,
                apiKeyLocation: connection.apiKeyLocation,
                oauthScopes: connection.oauthScopes,
                oauthTokenUrl: connection.oauthTokenUrl,
                oauthClientId: connection.oauthClientId,
                oauthClientAuthMethod: connection.oauthClientAuthMethod,
                customHeaders: connection.customHeaders,
                ...(secret !== undefined ? { secret } : {}),
            };
            // Domain validation (secret requirements, origin/method/header
            // rules) runs in the delegated service — the single write path.
            await this.externalConnectionService.create(
                account,
                projectUuid,
                createData,
                { slug },
            );
            return { action: PromotionAction.CREATE };
        }

        const configUnchanged = isEqual(
            getComparableConnection(toExternalConnectionAsCode(existing)),
            getComparableConnection(connection),
        );

        if (configUnchanged && !force) {
            if (secret === undefined) {
                return { action: PromotionAction.NO_CHANGES };
            }
            // Secret idempotency: comparing against the stored plaintext keeps
            // repeated CI uploads (env var always set) at NO_CHANGES. Nothing
            // secret-derived leaves this method — only the action enum.
            const storedSecret =
                await this.externalConnectionModel.getDecryptedSecret(
                    existing.externalConnectionUuid,
                );
            if (storedSecret === secret) {
                return { action: PromotionAction.NO_CHANGES };
            }
            await this.externalConnectionService.update(
                account,
                projectUuid,
                existing.externalConnectionUuid,
                { secret },
            );
            return { action: PromotionAction.UPDATE };
        }

        const updateData: UpdateExternalConnection = {
            name: connection.name,
            type: connection.authType,
            origin: connection.origin,
            allowBrowserImages: connection.allowBrowserImages ?? false,
            allowDataAppBuilderLinking:
                connection.allowDataAppBuilderLinking ?? false,
            forwardUserIdentity: connection.forwardUserIdentity ?? false,
            instructions: connection.instructions,
            allowedPathPrefixes: connection.allowedPathPrefixes,
            allowedMethods: connection.allowedMethods,
            allowedContentTypes: connection.allowedContentTypes,
            responseMaxBytes: connection.responseMaxBytes,
            requestMaxBytes: connection.requestMaxBytes,
            timeoutMs: connection.timeoutMs,
            rateLimitPerMinute: connection.rateLimitPerMinute,
            apiKeyName: connection.apiKeyName,
            apiKeyLocation: connection.apiKeyLocation,
            oauthScopes: connection.oauthScopes,
            oauthTokenUrl: connection.oauthTokenUrl,
            oauthClientId: connection.oauthClientId,
            oauthClientAuthMethod: connection.oauthClientAuthMethod,
            customHeaders: connection.customHeaders,
            ...(secret !== undefined ? { secret } : {}),
        };
        // Full-field patch so the service's merged validation sees the
        // complete post-write config; its tri-state secret semantics apply
        // (a type change without a new secret fails loudly there).
        await this.externalConnectionService.update(
            account,
            projectUuid,
            existing.externalConnectionUuid,
            updateData,
        );
        return { action: PromotionAction.UPDATE };
    }
    /** Live sources need `manage:LiveSource`, not the data app connection permission. */
    private async assertCanUseLiveSourcesAsCode(
        account: RegisteredAccount,
        projectUuid: string,
        action: 'view' | 'manage',
    ): Promise<string> {
        const organizationUuid =
            await this.getProjectOrganizationUuid(projectUuid);
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                action,
                subject('ContentAsCode', { organizationUuid, projectUuid }),
            ) ||
            ability.cannot(
                'manage',
                subject('LiveSource', { organizationUuid, projectUuid }),
            )
        ) {
            throw new ForbiddenError(
                `You are not allowed to ${action === 'view' ? 'download' : 'upload'} live sources as code`,
            );
        }
        return organizationUuid;
    }

    private async listLiveSources(
        projectUuid: string,
        organizationUuid: string,
    ): Promise<LiveSourceConnection[]> {
        const connections = await this.externalConnectionModel.list(
            projectUuid,
            organizationUuid,
            { kind: 'live_source' },
        );
        return connections.filter(isLiveSourceConnection);
    }

    async downloadLiveSources(
        account: RegisteredAccount,
        projectUuid: string,
        slugs?: string[],
        offset?: number,
    ): Promise<{
        liveSources: LiveSourceAsCode[];
        missingSlugs: string[];
        total: number;
        offset: number;
    }> {
        const organizationUuid = await this.assertCanUseLiveSourcesAsCode(
            account,
            projectUuid,
            'view',
        );
        const liveSources = (
            await this.listLiveSources(projectUuid, organizationUuid)
        ).map(toLiveSourceAsCode);
        const filtered =
            slugs === undefined
                ? liveSources
                : liveSources.filter(({ slug }) => slugs.includes(slug));
        const missingSlugs =
            slugs?.filter(
                (slug) =>
                    !liveSources.some((liveSource) => liveSource.slug === slug),
            ) ?? [];
        const page = paginateAsCode({
            items: [...filtered].sort((left, right) =>
                left.slug.localeCompare(right.slug),
            ),
            offset,
            pageSize: this.lightdashConfig.contentAsCode.maxDownloads,
        });
        return {
            liveSources: page.page,
            missingSlugs,
            total: page.total,
            offset: page.offset,
        };
    }

    /**
     * Creates a missing live source disconnected, or updates the name and
     * settings of the one whose explore prefix is this slug. How an existing
     * source signs in belongs to the app, so its auth and origin are left
     * alone.
     */
    async upsertLiveSource(
        account: RegisteredAccount,
        projectUuid: string,
        slug: string,
        liveSource: LiveSourceAsCode,
        force = false,
    ): Promise<{
        action:
            | PromotionAction.CREATE
            | PromotionAction.UPDATE
            | PromotionAction.NO_CHANGES;
    }> {
        const organizationUuid = await this.assertCanUseLiveSourcesAsCode(
            account,
            projectUuid,
            'manage',
        );
        if (liveSource.contentType !== ContentAsCodeType.LIVE_SOURCE) {
            throw new ParameterError(
                `Invalid content type for live source '${slug}'`,
            );
        }
        if (liveSource.version !== LIVE_SOURCE_AS_CODE_VERSION) {
            throw new ParameterError(
                `Unsupported live source as-code version ${liveSource.version}`,
            );
        }
        if (liveSource.slug !== slug) {
            throw new ParameterError(
                `Live source slug '${liveSource.slug}' does not match the request path '${slug}'`,
            );
        }
        const name =
            typeof liveSource.name === 'string' ? liveSource.name.trim() : '';
        if (!name) {
            throw new ParameterError(`Live source '${slug}' needs a name`);
        }
        const slugError = getExplorePrefixError(slug);
        if (slugError) {
            throw new ParameterError(
                `Invalid live source slug '${slug}': ${slugError}`,
            );
        }
        const apiSource = parseLiveSourceSettings(liveSource);

        const existing = (
            await this.listLiveSources(projectUuid, organizationUuid)
        ).find((connection) => getExplorePrefix(connection) === slug);

        if (!existing) {
            if (!isAuthType(liveSource.authType)) {
                throw new ParameterError(
                    `Live source '${slug}' needs an auth type: one of ${AUTH_TYPES.join(', ')}`,
                );
            }
            // The integration knows its key header; sign-in sets the rest
            const { apiKeyHeader } =
                LIVE_INTEGRATION_CATALOG[apiSource.connector];
            if (liveSource.authType === 'api_key' && !apiKeyHeader) {
                throw new ParameterError(
                    `Live source '${slug}': ${apiSource.connector} doesn't sign in with an API key`,
                );
            }
            const usesApiKey = liveSource.authType === 'api_key';
            await this.liveSourceService.createDisconnectedLiveSource(
                account,
                projectUuid,
                {
                    name,
                    type: liveSource.authType,
                    origin: liveSource.origin,
                    apiKeyName: usesApiKey ? (apiKeyHeader ?? null) : null,
                    apiKeyLocation: usesApiKey ? 'header' : null,
                    oauthTokenUrl: null,
                    oauthClientId: null,
                    // The integration's own rules replace these
                    allowedPathPrefixes: [],
                    allowedMethods: [],
                    allowedContentTypes: [],
                    apiSource,
                    explorePrefix: slug,
                },
            );
            return { action: PromotionAction.CREATE };
        }

        if (existing.apiSource.connector !== apiSource.connector) {
            throw new ParameterError(
                `Live source '${slug}' is a ${existing.apiSource.connector} source, not ${apiSource.connector}`,
            );
        }
        const isUnchanged =
            existing.name === name && isEqual(existing.apiSource, apiSource);
        if (isUnchanged && !force) {
            return { action: PromotionAction.NO_CHANGES };
        }
        await this.externalConnectionService.update(
            account,
            projectUuid,
            existing.externalConnectionUuid,
            { name, apiSource },
        );
        return { action: PromotionAction.UPDATE };
    }

    /** The live source whose explore prefix is this slug, for its model files. */
    private async findLiveSourceBySlug(
        account: RegisteredAccount,
        projectUuid: string,
        slug: string,
        action: 'view' | 'manage',
    ): Promise<LiveSourceConnection> {
        const organizationUuid = await this.assertCanUseLiveSourcesAsCode(
            account,
            projectUuid,
            action,
        );
        const liveSource = (
            await this.listLiveSources(projectUuid, organizationUuid)
        ).find((connection) => getExplorePrefix(connection) === slug);
        if (!liveSource) {
            throw new NotFoundError(`Live source '${slug}' was not found`);
        }
        return liveSource;
    }

    /**
     * A live source's model files, one per explore in use: the YAML saved
     * for it, or the generated YAML while nothing is saved.
     */
    async downloadLiveSourceModels(
        account: RegisteredAccount,
        projectUuid: string,
        slug: string,
    ): Promise<{ models: LiveSourceModelAsCode[] }> {
        const { externalConnectionUuid } = await this.findLiveSourceBySlug(
            account,
            projectUuid,
            slug,
            'view',
        );
        const files = await this.liveSourceService.getLiveSourceModelFiles(
            account,
            projectUuid,
            externalConnectionUuid,
        );
        return {
            models: files.map(({ model, exploreName, yaml, stored }) => ({
                model,
                exploreName,
                yaml,
                stored,
            })),
        };
    }

    /**
     * Stores one model file of a live source, checked against its catalog
     * and recorded in its history as code. A file that matches the current
     * one changes nothing.
     */
    async upsertLiveSourceModel(
        account: RegisteredAccount,
        projectUuid: string,
        slug: string,
        model: string,
        yaml: string,
    ): Promise<{
        action: PromotionAction.UPDATE | PromotionAction.NO_CHANGES;
        warnings: string[];
    }> {
        if (typeof yaml !== 'string' || yaml.trim() === '') {
            throw new ParameterError(
                `Live source '${slug}' model '${model}' has no YAML`,
            );
        }
        const { externalConnectionUuid } = await this.findLiveSourceBySlug(
            account,
            projectUuid,
            slug,
            'manage',
        );
        return this.liveSourceService.upsertLiveSourceModelAsCode(
            account,
            projectUuid,
            externalConnectionUuid,
            model,
            yaml,
        );
    }
}
