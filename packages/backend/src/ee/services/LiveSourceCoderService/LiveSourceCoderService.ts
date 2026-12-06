import { subject } from '@casl/ability';
import {
    ApiConnectorType,
    CONTENT_AS_CODE_VERSIONS,
    ContentAsCodeType,
    ForbiddenError,
    getExplorePrefixError,
    getLegacyLiveSourceName,
    LIVE_INTEGRATION_CATALOG,
    NotFoundError,
    ParameterError,
    PromotionAction,
    type ExternalConnectionApiSource,
    type ExternalConnectionAuthType,
    type LiveSourceAsCode,
    type LiveSourceListItem,
    type LiveSourceModelAsCode,
    type RegisteredAccount,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { type LightdashConfig } from '../../../config/parseConfig';
import { BaseService } from '../../../services/BaseService';
import { paginateAsCode } from '../../../services/CoderService/pagination';
import { type LiveSourceService } from '../LiveSourceService/LiveSourceService';

const LIVE_SOURCE_AS_CODE_VERSION = CONTENT_AS_CODE_VERSIONS.live_source;

const getExplorePrefix = ({
    liveSourceName,
    apiSource,
    externalConnectionUuid,
}: LiveSourceListItem): string =>
    liveSourceName ??
    getLegacyLiveSourceName(apiSource.connector, externalConnectionUuid);

const getLiveSourceSettings = ({
    connector,
    ...settings
}: ExternalConnectionApiSource): Record<string, unknown> => settings;

const toLiveSourceAsCode = (
    connection: LiveSourceListItem,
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

type Dependencies = {
    liveSourceService: LiveSourceService;
    lightdashConfig: LightdashConfig;
};

/** Live sources as code: download and upload of their settings and model files. */
export class LiveSourceCoderService extends BaseService {
    private readonly liveSourceService: LiveSourceService;

    private readonly lightdashConfig: LightdashConfig;

    constructor({ liveSourceService, lightdashConfig }: Dependencies) {
        super({ serviceName: 'LiveSourceCoderService' });
        this.liveSourceService = liveSourceService;
        this.lightdashConfig = lightdashConfig;
    }

    /** Live sources need `manage:LiveSource`, not the data app connection permission. */
    private async assertCanUseLiveSourcesAsCode(
        account: RegisteredAccount,
        projectUuid: string,
        action: 'view' | 'manage',
    ): Promise<string> {
        const organizationUuid =
            await this.liveSourceService.getProjectOrganizationUuid(
                projectUuid,
            );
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
    ): Promise<LiveSourceListItem[]> {
        return this.liveSourceService.listProjectLiveSources(
            projectUuid,
            organizationUuid,
        );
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
        await this.liveSourceService.update(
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
    ): Promise<LiveSourceListItem> {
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
