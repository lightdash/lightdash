import { subject } from '@casl/ability';
import {
    ForbiddenError,
    MAX_INVITE_LINK_EXPIRATION_DAYS,
    MAX_SESSION_MAX_LIFETIME_HOURS,
    MIN_SESSION_MAX_LIFETIME_HOURS,
    OrganizationSettings,
    ParameterError,
    POSTGRES_INTEGER_MAX,
    resolveEffectiveOrganizationSettings,
    UpdateOrganizationSettings,
    validateCorsAllowedDomains,
    type RegisteredAccount,
} from '@lightdash/common';
import { LightdashConfig } from '../../config/parseConfig';
import { OrganizationSettingsModel } from '../../models/OrganizationSettingsModel';
import { BaseService } from '../BaseService';
import { invalidateCorsPolicyCache } from './CorsPolicy';
import { getOrganizationSettingsInstanceDefaults } from './getInstanceDefaults';
import { invalidateSessionMaxLifetimeCache } from './SessionLifetimePolicy';

type OrganizationSettingsServiceArguments = {
    lightdashConfig: LightdashConfig;
    organizationSettingsModel: OrganizationSettingsModel;
};

/**
 * Generic per-organization settings (account-linking toggles today, more to
 * come). Stored in `organization_settings`, gated by `manage Organization`.
 * Reads/writes raw overrides but always returns the EFFECTIVE value (override
 * resolved against the instance default via the shared resolver), so callers —
 * including the frontend — never re-implement the fallback.
 */
export class OrganizationSettingsService extends BaseService {
    private readonly lightdashConfig: LightdashConfig;

    private readonly organizationSettingsModel: OrganizationSettingsModel;

    constructor({
        lightdashConfig,
        organizationSettingsModel,
    }: OrganizationSettingsServiceArguments) {
        super({ serviceName: 'OrganizationSettingsService' });
        this.lightdashConfig = lightdashConfig;
        this.organizationSettingsModel = organizationSettingsModel;
    }

    private assertCanManageOrganization(account: RegisteredAccount): string {
        const organizationUuid = account.organization?.organizationUuid;
        if (!organizationUuid) {
            throw new ForbiddenError('User is not part of an organization');
        }
        const ability = this.createAuditedAbility(account);
        if (
            ability.cannot(
                'manage',
                subject('Organization', { organizationUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        return organizationUuid;
    }

    /**
     * Validates the numeric overrides before they're persisted: each must be a
     * positive integer within the Postgres column ceiling, and the two export
     * limits additionally cannot exceed their instance env ceilings. A `null`
     * clears an override (back to inheriting the env default).
     */
    private assertValidPatch(data: UpdateOrganizationSettings): void {
        if (
            data.inviteLinkExpirationDays !== undefined &&
            data.inviteLinkExpirationDays !== null &&
            (typeof data.inviteLinkExpirationDays !== 'number' ||
                !Number.isInteger(data.inviteLinkExpirationDays) ||
                data.inviteLinkExpirationDays < 1 ||
                data.inviteLinkExpirationDays > MAX_INVITE_LINK_EXPIRATION_DAYS)
        ) {
            throw new ParameterError(
                `Invite link expiration must be a whole number between 1 and ${MAX_INVITE_LINK_EXPIRATION_DAYS} days.`,
            );
        }
        if (
            data.sessionMaxLifetimeHours !== undefined &&
            data.sessionMaxLifetimeHours !== null
        ) {
            // Clearing the limit stays possible without a licence.
            if (!this.lightdashConfig.license.licenseKey) {
                throw new ForbiddenError(
                    'Maximum session length is available with an Enterprise licence.',
                );
            }
            if (
                typeof data.sessionMaxLifetimeHours !== 'number' ||
                !Number.isInteger(data.sessionMaxLifetimeHours) ||
                data.sessionMaxLifetimeHours < MIN_SESSION_MAX_LIFETIME_HOURS ||
                data.sessionMaxLifetimeHours > MAX_SESSION_MAX_LIFETIME_HOURS
            ) {
                throw new ParameterError(
                    `Maximum session length must be a whole number between ${MIN_SESSION_MAX_LIFETIME_HOURS} and ${MAX_SESSION_MAX_LIFETIME_HOURS} hours.`,
                );
            }
        }
        const positiveIntegerFields: Array<keyof UpdateOrganizationSettings> = [
            'scheduledDeliveryExpirationSeconds',
            'scheduledDeliveryExpirationSecondsEmail',
            'scheduledDeliveryExpirationSecondsSlack',
            'scheduledDeliveryExpirationSecondsMsTeams',
            'scheduledDeliveryExpirationSecondsGoogleChat',
            'queryLimit',
            'csvCellsLimit',
        ];
        // Bounded by the integer column ceiling — above it the DB insert throws
        // an out-of-range error (a 500) instead of a clean validation failure.
        const isInvalid = (value: unknown) =>
            value !== undefined &&
            value !== null &&
            (typeof value !== 'number' ||
                !Number.isInteger(value) ||
                value <= 0 ||
                value > POSTGRES_INTEGER_MAX);
        if (positiveIntegerFields.some((field) => isInvalid(data[field]))) {
            throw new ParameterError(
                `Scheduled delivery expiry and export limits must be whole numbers between 1 and ${POSTGRES_INTEGER_MAX}.`,
            );
        }
        // The CSV cells limit is capped at LIGHTDASH_CSV_MAX_LIMIT — but
        // never below the instance's own default, so an instance whose env
        // default already exceeds the cap is never forced to lower its limit.
        const csvCellsCap = Math.max(
            this.lightdashConfig.query.csvMaxLimit,
            this.lightdashConfig.query.csvCellsLimit,
        );
        if (
            data.csvCellsLimit !== undefined &&
            data.csvCellsLimit !== null &&
            data.csvCellsLimit > csvCellsCap
        ) {
            throw new ParameterError(
                `CSV cells limit cannot exceed ${csvCellsCap}.`,
            );
        }
        // The query row limit can only be restricted below the instance ceiling
        // (LIGHTDASH_QUERY_MAX_LIMIT).
        const queryLimitCap = this.lightdashConfig.query.maxLimit;
        if (
            data.queryLimit !== undefined &&
            data.queryLimit !== null &&
            data.queryLimit > queryLimitCap
        ) {
            throw new ParameterError(
                `Maximum query rows cannot exceed ${queryLimitCap}.`,
            );
        }
        if (
            data.dataAppCustomDependenciesEnabled !== undefined &&
            typeof data.dataAppCustomDependenciesEnabled !== 'boolean'
        ) {
            throw new ParameterError(
                'Custom data app dependencies must be turned on or off.',
            );
        }
        if (data.corsAllowedDomains !== undefined) {
            const corsError = validateCorsAllowedDomains(
                data.corsAllowedDomains ?? [],
            );
            if (corsError) {
                throw new ParameterError(corsError);
            }
        }
    }

    async getOrganizationSettings(
        account: RegisteredAccount,
    ): Promise<OrganizationSettings> {
        const organizationUuid = this.assertCanManageOrganization(account);
        const raw = await this.organizationSettingsModel.get(organizationUuid);
        return resolveEffectiveOrganizationSettings(
            raw,
            getOrganizationSettingsInstanceDefaults(this.lightdashConfig),
        );
    }

    /** For the Postgres wire endpoint: any org member may connect once an admin enables it. */
    async isSemanticLayerPgwireEnabled(
        organizationUuid: string,
    ): Promise<boolean> {
        const raw = await this.organizationSettingsModel.get(organizationUuid);
        const { semanticLayerPgwireEnabled } =
            resolveEffectiveOrganizationSettings(
                raw,
                getOrganizationSettingsInstanceDefaults(this.lightdashConfig),
            );
        return semanticLayerPgwireEnabled === true;
    }

    async updateOrganizationSettings(
        account: RegisteredAccount,
        data: UpdateOrganizationSettings,
    ): Promise<OrganizationSettings> {
        const organizationUuid = this.assertCanManageOrganization(account);
        this.assertValidPatch(data);
        const raw = await this.organizationSettingsModel.update(
            organizationUuid,
            data,
        );
        if (data.corsAllowedDomains !== undefined) {
            invalidateCorsPolicyCache();
        }
        if (data.sessionMaxLifetimeHours !== undefined) {
            invalidateSessionMaxLifetimeCache(organizationUuid);
        }
        return resolveEffectiveOrganizationSettings(
            raw,
            getOrganizationSettingsInstanceDefaults(this.lightdashConfig),
        );
    }
}
