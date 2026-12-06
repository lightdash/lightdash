import { subject } from '@casl/ability';
import {
    ApiConnectorType,
    CONTENT_AS_CODE_VERSIONS,
    ContentAsCodeType,
    EMPTY_LIVE_SOURCE_ACCESS_RULE,
    ForbiddenError,
    getExplorePrefixError,
    getLegacyLiveSourceName,
    isLiveSourceAccessRuleEmpty,
    isValidLiveSourceCacheTtlSeconds,
    LIVE_INTEGRATION_CATALOG,
    LIVE_SOURCE_AI_HINT_MAX_LENGTH,
    LIVE_SOURCE_CACHE_TTL_MAX_SECONDS,
    LIVE_SOURCE_CACHE_TTL_MIN_SECONDS,
    NotFoundError,
    ParameterError,
    PromotionAction,
    type ExternalConnectionApiSource,
    type ExternalConnectionAuthType,
    type LiveSourceAccessRule,
    type LiveSourceAsCode,
    type LiveSourceListItem,
    type LiveSourceModelAsCode,
    type LiveSourceRateLimitSettings,
    type RegisteredAccount,
} from '@lightdash/common';
import { isEqual } from 'es-toolkit/compat';
import { type LightdashConfig } from '../../../config/parseConfig';
import { type UserAttributesModel } from '../../../models/UserAttributesModel';
import { BaseService } from '../../../services/BaseService';
import { paginateAsCode } from '../../../services/CoderService/pagination';
import { getLiveLimits } from '../../../services/QuerySourceService/live/integration';
import { getLiveIntegration } from '../../../services/QuerySourceService/live/registry';
import { LiveSourceService } from '../LiveSourceService/LiveSourceService';
import { assertValidRateLimitSettings } from '../LiveSourceService/rateLimitSettings';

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

/** A live source's admin settings as one flat record, "not set" as null. */
type AdminSettings = {
    aiHint: string | null;
    tags: string[] | null;
    cacheTtlSeconds: number | null;
    rateLimits: LiveSourceRateLimitSettings | null;
    accessRule: LiveSourceAccessRule | null;
};

/** A live source's admin settings, with "not set" always as null. */
const getAdminSettings = (
    connection: Pick<
        LiveSourceListItem,
        'aiHint' | 'tags' | 'cacheTtlSeconds' | 'adminRateLimits' | 'accessRule'
    >,
): AdminSettings => ({
    aiHint: connection.aiHint || null,
    tags: connection.tags?.length ? connection.tags : null,
    cacheTtlSeconds: connection.cacheTtlSeconds ?? null,
    rateLimits: connection.adminRateLimits ?? null,
    accessRule:
        connection.accessRule &&
        !isLiveSourceAccessRuleEmpty(connection.accessRule)
            ? connection.accessRule
            : null,
});

const toAdminSettingsAsCode = ({
    aiHint,
    tags,
    cacheTtlSeconds,
    rateLimits,
    accessRule,
}: AdminSettings): Pick<
    LiveSourceAsCode,
    'aiHint' | 'tags' | 'cache' | 'rateLimits' | 'access'
> => ({
    aiHint,
    tags,
    cache: { ttlSeconds: cacheTtlSeconds },
    rateLimits,
    access: accessRule,
});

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
    ...toAdminSettingsAsCode(getAdminSettings(connection)),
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

const isStringArray = (value: unknown): value is string[] =>
    Array.isArray(value) && value.every((item) => typeof item === 'string');

const isConditions = (value: unknown): value is Record<string, string[]> =>
    isPlainObject(value) && Object.values(value).every(isStringArray);

const isNullableNumber = (value: unknown): value is number | null =>
    value === null || typeof value === 'number';

/**
 * The admin settings a document sets, checked for shape; the service checks
 * their values. A field left out is not in the result, so it stays as is.
 */
const parseAdminSettings = (
    liveSource: LiveSourceAsCode,
): Partial<AdminSettings> => {
    const {
        slug,
        aiHint,
        tags,
        cache,
        rateLimits,
        access: accessRule,
    } = liveSource;
    const invalid = (field: string, shape: string) =>
        new ParameterError(
            `Live source '${slug}' has an invalid ${field}: it must be ${shape} or null`,
        );
    if (aiHint !== undefined && aiHint !== null && typeof aiHint !== 'string') {
        throw invalid('aiHint', 'a string');
    }
    if (tags !== undefined && tags !== null && !isStringArray(tags)) {
        throw invalid('tags', 'a list of strings');
    }
    if (
        cache !== undefined &&
        cache !== null &&
        !(
            isPlainObject(cache) &&
            (cache.ttlSeconds === undefined ||
                isNullableNumber(cache.ttlSeconds))
        )
    ) {
        throw invalid('cache', 'an object with ttlSeconds as a number');
    }
    // A null section resets every cache setting
    const cacheTtlSeconds = cache === null ? null : cache?.ttlSeconds;
    if (
        rateLimits !== undefined &&
        rateLimits !== null &&
        !(
            isPlainObject(rateLimits) &&
            isPlainObject(rateLimits.buckets) &&
            Object.values(rateLimits.buckets).every(
                (limit) => typeof limit === 'number',
            ) &&
            isNullableNumber(rateLimits.callsPerSecond ?? null) &&
            isNullableNumber(rateLimits.concurrentCalls ?? null)
        )
    ) {
        throw invalid(
            'rateLimits',
            'an object of buckets, callsPerSecond and concurrentCalls',
        );
    }
    if (
        accessRule !== undefined &&
        accessRule !== null &&
        !(
            isPlainObject(accessRule) &&
            isConditions(accessRule.required ?? {}) &&
            isConditions(accessRule.any ?? {})
        )
    ) {
        throw invalid(
            'access',
            'an object of required and any attribute conditions',
        );
    }
    return {
        ...(aiHint !== undefined ? { aiHint: aiHint?.trim() || null } : {}),
        ...(tags !== undefined ? { tags: tags?.length ? tags : null } : {}),
        ...(cacheTtlSeconds !== undefined ? { cacheTtlSeconds } : {}),
        ...(rateLimits !== undefined
            ? {
                  rateLimits: rateLimits && {
                      buckets: rateLimits.buckets,
                      callsPerSecond: rateLimits.callsPerSecond ?? null,
                      concurrentCalls: rateLimits.concurrentCalls ?? null,
                  },
              }
            : {}),
        ...(accessRule !== undefined
            ? {
                  accessRule:
                      accessRule &&
                      !isLiveSourceAccessRuleEmpty({
                          required: accessRule.required ?? {},
                          any: accessRule.any ?? {},
                      })
                          ? {
                                required: accessRule.required ?? {},
                                any: accessRule.any ?? {},
                            }
                          : null,
              }
            : {}),
    };
};

/** The admin settings a document changes on a live source. */
const getChangedAdminSettings = (
    connection: Parameters<typeof getAdminSettings>[0],
    wanted: Partial<AdminSettings>,
): Partial<AdminSettings> => {
    const current = getAdminSettings(connection);
    return Object.fromEntries(
        Object.entries(wanted).filter(
            ([key, value]) =>
                !isEqual(current[key as keyof AdminSettings], value),
        ),
    );
};

const NO_RATE_LIMITS: LiveSourceRateLimitSettings = {
    buckets: {},
    callsPerSecond: null,
    concurrentCalls: null,
};

type Dependencies = {
    liveSourceService: LiveSourceService;
    lightdashConfig: LightdashConfig;
    userAttributesModel: Pick<UserAttributesModel, 'find'>;
};

/** Live sources as code: download and upload of their settings and model files. */
export class LiveSourceCoderService extends BaseService {
    private readonly liveSourceService: LiveSourceService;

    private readonly lightdashConfig: LightdashConfig;

    private readonly userAttributesModel: Dependencies['userAttributesModel'];

    constructor({
        liveSourceService,
        lightdashConfig,
        userAttributesModel,
    }: Dependencies) {
        super({ serviceName: 'LiveSourceCoderService' });
        this.liveSourceService = liveSourceService;
        this.lightdashConfig = lightdashConfig;
        this.userAttributesModel = userAttributesModel;
    }

    /**
     * Checks a document's admin settings as the app's settings would, before
     * anything is saved, so a refused upload leaves the source as it was.
     */
    private async assertValidAdminSettings(
        organizationUuid: string,
        apiSource: ExternalConnectionApiSource,
        {
            aiHint,
            tags,
            cacheTtlSeconds,
            rateLimits,
            accessRule,
        }: Partial<AdminSettings>,
    ): Promise<void> {
        if ((aiHint?.length ?? 0) > LIVE_SOURCE_AI_HINT_MAX_LENGTH) {
            throw new ParameterError(
                `The AI hint can be at most ${LIVE_SOURCE_AI_HINT_MAX_LENGTH} characters`,
            );
        }
        if (tags !== undefined) LiveSourceService.parseLiveSourceTags(tags);
        if (
            cacheTtlSeconds !== undefined &&
            cacheTtlSeconds !== null &&
            !isValidLiveSourceCacheTtlSeconds(cacheTtlSeconds)
        ) {
            throw new ParameterError(
                `The freshness window must be a whole number of seconds from ${LIVE_SOURCE_CACHE_TTL_MIN_SECONDS} to ${LIVE_SOURCE_CACHE_TTL_MAX_SECONDS}`,
            );
        }
        if (rateLimits) {
            const integration = getLiveIntegration(apiSource.connector);
            const { concurrentCalls, callsPerSecond, buckets, note, cardNote } =
                getLiveLimits(integration, apiSource);
            assertValidRateLimitSettings({
                integrationLabel: integration.label,
                declared: {
                    concurrentCalls,
                    callsPerSecond,
                    buckets,
                    note,
                    cardNote,
                },
                settings: rateLimits,
            });
        }
        if (accessRule) {
            const attributeNames = new Set(
                (await this.userAttributesModel.find({ organizationUuid })).map(
                    ({ name }) => name,
                ),
            );
            const unknown = [
                ...Object.keys(accessRule.required),
                ...Object.keys(accessRule.any),
            ].find((name) => !attributeNames.has(name));
            if (unknown !== undefined) {
                throw new ParameterError(
                    `"${unknown}" is not a user attribute in this organization`,
                );
            }
        }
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
        const adminSettings = parseAdminSettings(liveSource);
        await this.assertValidAdminSettings(
            organizationUuid,
            apiSource,
            adminSettings,
        );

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
            const created =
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
            await this.applyAdminSettings(
                account,
                projectUuid,
                created.externalConnectionUuid,
                getChangedAdminSettings(created, adminSettings),
            );
            return { action: PromotionAction.CREATE };
        }

        if (existing.apiSource.connector !== apiSource.connector) {
            throw new ParameterError(
                `Live source '${slug}' is a ${existing.apiSource.connector} source, not ${apiSource.connector}`,
            );
        }
        const changedSettings = getChangedAdminSettings(
            existing,
            adminSettings,
        );
        const isSourceUnchanged =
            existing.name === name && isEqual(existing.apiSource, apiSource);
        if (
            isSourceUnchanged &&
            Object.keys(changedSettings).length === 0 &&
            !force
        ) {
            return { action: PromotionAction.NO_CHANGES };
        }
        if (!isSourceUnchanged || force) {
            await this.liveSourceService.update(
                account,
                projectUuid,
                existing.externalConnectionUuid,
                { name, apiSource },
            );
        }
        await this.applyAdminSettings(
            account,
            projectUuid,
            existing.externalConnectionUuid,
            changedSettings,
        );
        return { action: PromotionAction.UPDATE };
    }

    /**
     * Saves the admin settings a document changed, each through the same
     * call, and so the same checks, as the app's settings.
     */
    private async applyAdminSettings(
        account: RegisteredAccount,
        projectUuid: string,
        connectionUuid: string,
        {
            aiHint,
            tags,
            cacheTtlSeconds,
            rateLimits,
            accessRule,
        }: Partial<AdminSettings>,
    ): Promise<void> {
        if (aiHint !== undefined || tags !== undefined) {
            await this.liveSourceService.update(
                account,
                projectUuid,
                connectionUuid,
                {
                    ...(aiHint !== undefined ? { aiHint } : {}),
                    ...(tags !== undefined ? { tags } : {}),
                },
            );
        }
        if (cacheTtlSeconds !== undefined) {
            await this.liveSourceService.updateLiveSourceCache(
                account,
                projectUuid,
                connectionUuid,
                { ttlSeconds: cacheTtlSeconds },
            );
        }
        if (rateLimits !== undefined) {
            await this.liveSourceService.updateLiveSourceRateLimits(
                account,
                projectUuid,
                connectionUuid,
                rateLimits ?? NO_RATE_LIMITS,
            );
        }
        if (accessRule !== undefined) {
            await this.liveSourceService.updateLiveSourceAccess(
                account,
                projectUuid,
                connectionUuid,
                accessRule ?? EMPTY_LIVE_SOURCE_ACCESS_RULE,
            );
        }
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
            models: files.map(
                ({ model, exploreName, yaml, stored, version }) => ({
                    model,
                    exploreName,
                    yaml,
                    stored,
                    version,
                }),
            ),
        };
    }

    /**
     * Stores one model file of a live source, checked against its catalog
     * and recorded in its history as code. A file that matches the current
     * one changes nothing. Refused when the model changed since `baseVersion`.
     */
    async upsertLiveSourceModel(
        account: RegisteredAccount,
        projectUuid: string,
        slug: string,
        model: string,
        yaml: string,
        baseVersion?: number,
    ): Promise<{
        action: PromotionAction.UPDATE | PromotionAction.NO_CHANGES;
        warnings: string[];
        version: number;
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
            baseVersion,
        );
    }
}
