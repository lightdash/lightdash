import {
    ApiConnectorType,
    FeatureFlag,
    FeatureFlags,
    getLiveSourceFeatureFlag,
    LightdashUser,
    LIVE_SOURCE_FEATURE_FLAGS,
    PREVIEW_ENABLED_FEATURE_FLAGS,
} from '@lightdash/common';
import { Knex } from 'knex';
import { LightdashConfig } from '../../config/parseConfig';
import {
    FeatureFlagOverridesTableName,
    FeatureFlagsTableName,
} from '../../database/entities/featureFlags';
import Logger from '../../logging/logger';
import { record } from './flagCheckAggregator';

const UUID_REGEX =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Matches the feature_flag_overrides_org_idx partial unique index.
const ORG_OVERRIDE_CONFLICT_TARGET =
    '(flag_id, organization_uuid) WHERE organization_uuid IS NOT NULL AND user_uuid IS NULL';

// Live source integrations are turned on per organization, so a query run
// for anyone in it, or by the scheduler, agrees with what admins see.
const ORGANIZATION_ONLY_FLAGS: ReadonlySet<string> = new Set([
    FeatureFlags.FastDuckdbReferences,
    FeatureFlags.MobileAppAccess,
    ...LIVE_SOURCE_FEATURE_FLAGS,
]);

const NO_DISABLED_LIVE_INTEGRATIONS: ReadonlySet<ApiConnectorType> = new Set();

/** The live source integrations that declare a feature flag, with it. */
const getFlaggedLiveIntegrations = () =>
    Object.values(ApiConnectorType).flatMap((connector) => {
        const featureFlagId = getLiveSourceFeatureFlag(connector);
        return featureFlagId ? [{ connector, featureFlagId }] : [];
    });

/** Where an organization is known up front, or found only when needed. */
export type OrganizationUuidSource = string | (() => Promise<string>);

/** See `FeatureFlagModel.getDisabledLiveIntegrations`; needs only `get`. */
export const getDisabledLiveIntegrations = async (
    featureFlagModel: Pick<FeatureFlagModel, 'get'>,
    organization: OrganizationUuidSource,
): Promise<ReadonlySet<ApiConnectorType>> => {
    const flagged = getFlaggedLiveIntegrations();
    if (flagged.length === 0) return NO_DISABLED_LIVE_INTEGRATIONS;
    const organizationUuid =
        typeof organization === 'string' ? organization : await organization();
    const flags = await Promise.all(
        flagged.map(({ featureFlagId }) =>
            featureFlagModel.get({ user: { organizationUuid }, featureFlagId }),
        ),
    );
    return new Set(
        flagged
            .filter((_, index) => !flags[index].enabled)
            .map(({ connector }) => connector),
    );
};

export type FeatureFlagLogicArgs = {
    user?: Pick<LightdashUser, 'organizationUuid'> &
        Partial<Pick<LightdashUser, 'userUuid'>>;
    featureFlagId: string;
};

export type EnsureOrganizationOverrideOutcome =
    | 'enabled'
    | 'already_enabled'
    | 'kept_disabled';

export type FeatureFlagQueryOptions = {
    trx?: Knex;
    /** Set false for admin listings so they don't inflate flag-usage telemetry. */
    recordCheck?: boolean;
};

export class FeatureFlagModel {
    protected readonly database: Knex;

    protected readonly lightdashConfig: LightdashConfig;

    protected featureFlagHandlers: Record<
        string,
        (
            args: FeatureFlagLogicArgs,
            options?: FeatureFlagQueryOptions,
        ) => Promise<FeatureFlag>
    >;

    constructor(args: { database: Knex; lightdashConfig: LightdashConfig }) {
        this.database = args.database;
        this.lightdashConfig = args.lightdashConfig;
        // Initialize the handlers for feature flag logic
        this.featureFlagHandlers = {
            [FeatureFlags.EnableTimezoneSupport]:
                this.getEnableTimezoneSupportEnabled.bind(this),
            [FeatureFlags.MobileAppAccess]:
                this.getMobileAppAccessEnabled.bind(this),
            [FeatureFlags.AiThreadImages]:
                this.getAiThreadImagesEnabled.bind(this),
            // A live source integration is on until a flag says otherwise.
            ...Object.fromEntries(
                [...LIVE_SOURCE_FEATURE_FLAGS].map((flagId) => [
                    flagId,
                    (
                        flagArgs: FeatureFlagLogicArgs,
                        flagOptions?: FeatureFlagQueryOptions,
                    ) => this.getWithEnvFallback(flagArgs, true, flagOptions),
                ]),
            ),
        };
    }

    private static withFlagScope(
        args: FeatureFlagLogicArgs,
    ): FeatureFlagLogicArgs {
        if (!ORGANIZATION_ONLY_FLAGS.has(args.featureFlagId) || !args.user)
            return args;
        return {
            ...args,
            user: { organizationUuid: args.user.organizationUuid },
        };
    }

    public async get(
        requestedArgs: FeatureFlagLogicArgs,
        options: FeatureFlagQueryOptions = {},
    ): Promise<FeatureFlag> {
        const args = FeatureFlagModel.withFlagScope(requestedArgs);
        const result = await this.resolve(args, options);

        if (options.recordCheck !== false) {
            try {
                record(
                    args.featureFlagId,
                    args.user?.organizationUuid ?? null,
                    result.enabled,
                );
            } catch {
                return result;
            }
        }

        return result;
    }

    /**
     * The live source integrations the organization has turned off by their
     * feature flags. Integrations without a flag are always on, so while none
     * declares one this resolves empty without reading the organization or
     * the database.
     */
    public async getDisabledLiveIntegrations(
        organization: OrganizationUuidSource,
    ): Promise<ReadonlySet<ApiConnectorType>> {
        return getDisabledLiveIntegrations(this, organization);
    }

    private async resolve(
        args: FeatureFlagLogicArgs,
        options: FeatureFlagQueryOptions,
    ): Promise<FeatureFlag> {
        // 1a. Env var enable-allowlist (self-hosted escape hatch) still wins
        // over the disable-allowlist when a flag is in both.
        const envEnabled = this.lightdashConfig.enabledFeatureFlags.has(
            args.featureFlagId,
        );

        // 1b. Env var disable-allowlist is an absolute kill switch: not even a
        // stored override may resurrect the flag.
        if (
            !envEnabled &&
            this.lightdashConfig.disabledFeatureFlags.has(args.featureFlagId)
        ) {
            return { id: args.featureFlagId, enabled: false };
        }

        // 2. Instance-wide enablement: the enable-allowlist and, in preview
        // environments, the curated default set.
        const forcedOn =
            envEnabled ||
            (this.lightdashConfig.previewFeatureFlags.enabled &&
                PREVIEW_ENABLED_FEATURE_FLAGS.has(args.featureFlagId));
        if (forcedOn) {
            // Preview environments let a stored override win over the forced
            // value so QA can toggle flags without a redeploy.
            if (this.lightdashConfig.previewFeatureFlags.enabled) {
                const override = await this.tryGetOverrideFromDatabase(
                    args,
                    options,
                );
                if (override) {
                    return override;
                }
            }
            return { id: args.featureFlagId, enabled: true };
        }

        // 3. Check per-flag config handlers
        const handler = this.featureFlagHandlers[args.featureFlagId];
        if (handler) {
            return handler(args, options);
        }

        // 4. Check database (user override > org override > flag default)
        const dbResult = await this.tryGetFromDatabase(args, options);
        return dbResult ?? { id: args.featureFlagId, enabled: false };
    }

    // On by default. Disable it instance-wide with
    // LIGHTDASH_ENABLE_TIMEZONE_SUPPORT=false (or LIGHTDASH_DISABLE_FEATURE_FLAGS),
    // or per organization/user with a `feature_flag_overrides` row.
    private async getEnableTimezoneSupportEnabled(
        args: FeatureFlagLogicArgs,
        options: FeatureFlagQueryOptions = {},
    ): Promise<FeatureFlag> {
        if (this.lightdashConfig.query.enableTimezoneSupport !== undefined) {
            return {
                id: args.featureFlagId,
                enabled: this.lightdashConfig.query.enableTimezoneSupport,
            };
        }
        return this.getWithEnvFallback(args, true, options);
    }

    private async getMobileAppAccessEnabled(
        args: FeatureFlagLogicArgs,
        options: FeatureFlagQueryOptions = {},
    ): Promise<FeatureFlag> {
        return this.getWithEnvFallback(args, true, options);
    }

    // Images need a durable uploads bucket (UPLOADS_S3_BUCKET). Without one
    // the flag is off; with one it follows the stored flag, off by default.
    private async getAiThreadImagesEnabled(
        args: FeatureFlagLogicArgs,
        options: FeatureFlagQueryOptions = {},
    ): Promise<FeatureFlag> {
        if (this.lightdashConfig.uploads.s3 === null) {
            return { id: args.featureFlagId, enabled: false };
        }
        return this.getWithEnvFallback(args, false, options);
    }

    // DB value (user override → org override → flag default) wins. Falls
    // back to the supplied default when the flag has no DB row and no
    // override applies.
    protected async getWithEnvFallback(
        args: FeatureFlagLogicArgs,
        fallback: boolean,
        options: FeatureFlagQueryOptions = {},
    ): Promise<FeatureFlag> {
        const dbResult = await this.tryGetFromDatabase(args, options);
        return dbResult ?? { id: args.featureFlagId, enabled: fallback };
    }

    private static organizationOverrideQuery(
        trx: Knex,
        featureFlagId: string,
        organizationUuid: string,
    ) {
        return trx(FeatureFlagOverridesTableName)
            .where('flag_id', featureFlagId)
            .where('organization_uuid', organizationUuid)
            .whereNull('user_uuid');
    }

    // `default_enabled: null` means "no opinion", so a flag row created purely
    // to hang an override off never disables the flag once the override is gone.
    private static ensureFlagRow(trx: Knex, featureFlagId: string) {
        return trx(FeatureFlagsTableName)
            .insert({ flag_id: featureFlagId, default_enabled: null })
            .onConflict('flag_id')
            .ignore();
    }

    // Insert-only enablement: an existing override row (including an explicit
    // enabled=false) is never modified.
    public async ensureOrganizationOverrideEnabled(
        featureFlagId: string,
        organizationUuid: string,
    ): Promise<EnsureOrganizationOverrideOutcome> {
        const getOrganizationOverride = () =>
            FeatureFlagModel.organizationOverrideQuery(
                this.database,
                featureFlagId,
                organizationUuid,
            ).first();

        const existing = await getOrganizationOverride();
        if (existing) {
            return existing.enabled ? 'already_enabled' : 'kept_disabled';
        }

        await FeatureFlagModel.ensureFlagRow(this.database, featureFlagId);

        const inserted = await this.database(FeatureFlagOverridesTableName)
            .insert({
                flag_id: featureFlagId,
                organization_uuid: organizationUuid,
                enabled: true,
            })
            .onConflict(this.database.raw(ORG_OVERRIDE_CONFLICT_TARGET))
            .ignore()
            .returning('feature_flag_override_id');
        if (inserted.length > 0) {
            return 'enabled';
        }
        const concurrent = await getOrganizationOverride();
        return concurrent?.enabled === false
            ? 'kept_disabled'
            : 'already_enabled';
    }

    protected async tryGetFromDatabase(
        args: FeatureFlagLogicArgs,
        { trx = this.database }: FeatureFlagQueryOptions = {},
    ): Promise<FeatureFlag | null> {
        try {
            return await FeatureFlagModel.getFromDatabase(args, trx);
        } catch (e) {
            Logger.warn(
                `Failed to check feature flag ${args.featureFlagId} from database, falling through: ${e}`,
            );
            return null;
        }
    }

    // One statement: the flag row with the user's and the organization's
    // override beside it. Priority: user override > org override > flag default.
    private static async getFromDatabase(
        args: FeatureFlagLogicArgs,
        trx: Knex,
    ): Promise<FeatureFlag | null> {
        // Skip the user override unless the userUuid is a real UUID.
        // Anonymous (embed/JWT) accounts use a non-UUID externalId for
        // `user.userUuid`; passing it to a `uuid` column raises a Postgres
        // type error and would lose the flag row and the org override too.
        const userUuid =
            args.user?.userUuid && UUID_REGEX.test(args.user.userUuid)
                ? args.user.userUuid
                : undefined;
        const organizationUuid = args.user?.organizationUuid;

        const flag = await trx(FeatureFlagsTableName)
            .where('flag_id', args.featureFlagId)
            .first<
                | {
                      default_enabled: boolean | null;
                      user_enabled: boolean | null;
                      organization_enabled: boolean | null;
                  }
                | undefined
            >(
                'default_enabled',
                userUuid
                    ? trx.raw(
                          `(SELECT enabled FROM ?? WHERE flag_id = ??.flag_id AND user_uuid = ? LIMIT 1) AS user_enabled`,
                          [
                              FeatureFlagOverridesTableName,
                              FeatureFlagsTableName,
                              userUuid,
                          ],
                      )
                    : trx.raw('NULL::boolean AS user_enabled'),
                organizationUuid
                    ? trx.raw(
                          `(SELECT enabled FROM ?? WHERE flag_id = ??.flag_id AND organization_uuid = ? AND user_uuid IS NULL LIMIT 1) AS organization_enabled`,
                          [
                              FeatureFlagOverridesTableName,
                              FeatureFlagsTableName,
                              organizationUuid,
                          ],
                      )
                    : trx.raw('NULL::boolean AS organization_enabled'),
            );

        if (!flag) {
            return null;
        }

        const enabled =
            flag.user_enabled ??
            flag.organization_enabled ??
            flag.default_enabled;

        return enabled === null ? null : { id: args.featureFlagId, enabled };
    }

    protected async tryGetOverrideFromDatabase(
        args: FeatureFlagLogicArgs,
        { trx = this.database }: FeatureFlagQueryOptions = {},
    ): Promise<FeatureFlag | null> {
        try {
            return await FeatureFlagModel.getOverrideFromDatabase(args, trx);
        } catch (e) {
            Logger.warn(
                `Failed to check feature flag override ${args.featureFlagId} from database, falling through: ${e}`,
            );
            return null;
        }
    }

    // User override > org override. Returns null when neither exists.
    private static async getOverrideFromDatabase(
        args: FeatureFlagLogicArgs,
        trx: Knex,
    ): Promise<FeatureFlag | null> {
        // Skip the user-override lookup unless the userUuid is a real UUID.
        // Anonymous (embed/JWT) accounts use a non-UUID externalId for
        // `user.userUuid`; passing it to a `uuid` column raises a Postgres
        // type error and would prevent the org-override lookup below.
        if (args.user?.userUuid && UUID_REGEX.test(args.user.userUuid)) {
            const userOverride = await trx(FeatureFlagOverridesTableName)
                .where('flag_id', args.featureFlagId)
                .where('user_uuid', args.user.userUuid)
                .first();
            if (userOverride) {
                return {
                    id: args.featureFlagId,
                    enabled: userOverride.enabled,
                };
            }
        }

        if (args.user?.organizationUuid) {
            const orgOverride = await trx(FeatureFlagOverridesTableName)
                .where('flag_id', args.featureFlagId)
                .where('organization_uuid', args.user.organizationUuid)
                .whereNull('user_uuid')
                .first();
            if (orgOverride) {
                return {
                    id: args.featureFlagId,
                    enabled: orgOverride.enabled,
                };
            }
        }

        return null;
    }

    // Upserts the organization-level override, creating the parent flag row
    // when it doesn't exist yet.
    public async upsertOrganizationOverride(
        featureFlagId: string,
        organizationUuid: string,
        enabled: boolean,
    ): Promise<void> {
        await this.database.transaction(async (trx) => {
            await FeatureFlagModel.ensureFlagRow(trx, featureFlagId);

            await trx(FeatureFlagOverridesTableName)
                .insert({
                    flag_id: featureFlagId,
                    organization_uuid: organizationUuid,
                    enabled,
                })
                .onConflict(trx.raw(ORG_OVERRIDE_CONFLICT_TARGET))
                .merge({ enabled, updated_at: new Date() });
        });
    }

    public async deleteOrganizationOverride(
        featureFlagId: string,
        organizationUuid: string,
    ): Promise<void> {
        await FeatureFlagModel.organizationOverrideQuery(
            this.database,
            featureFlagId,
            organizationUuid,
        ).delete();
    }
}
