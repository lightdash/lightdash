import { subject } from '@casl/ability';
import {
    DEPRECATED_API_USAGE_MAX_PAGE_SIZE,
    ForbiddenError,
    ParameterError,
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageCredentialCall,
    type DeprecatedApiUsageCredentialFix,
    type DeprecatedApiUsageFilterOptions,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsagePeriod,
    type DeprecatedApiUsageSort,
    type KnexPaginateArgs,
    type KnexPaginatedData,
    type RegisteredAccount,
} from '@lightdash/common';
import {
    type DeprecatedApiUsageWindow,
    type DeprecatedRouteUsageModel,
} from '../../models/DeprecatedRouteUsageModel/DeprecatedRouteUsageModel';
import { BaseService } from '../BaseService';

type DeprecatedApiUsageServiceArguments = {
    deprecatedRouteUsageModel: DeprecatedRouteUsageModel;
};

export class DeprecatedApiUsageService extends BaseService {
    private readonly deprecatedRouteUsageModel: DeprecatedRouteUsageModel;

    constructor(args: DeprecatedApiUsageServiceArguments) {
        super();
        this.deprecatedRouteUsageModel = args.deprecatedRouteUsageModel;
    }

    /** Only organization admins see the usage. */
    private getWindow(
        account: RegisteredAccount,
        period: DeprecatedApiUsagePeriod,
    ): DeprecatedApiUsageWindow {
        const organizationUuid = account.organization?.organizationUuid;
        if (
            !organizationUuid ||
            this.createAuditedAbility(account).cannot(
                'manage',
                subject('Organization', { organizationUuid }),
            )
        ) {
            throw new ForbiddenError();
        }
        return { organizationUuid, period, now: new Date() };
    }

    private static assertPage({ page, pageSize }: KnexPaginateArgs): void {
        if (!Number.isInteger(page) || page < 1) {
            throw new ParameterError('page must be a whole number above 0');
        }
        if (
            !Number.isInteger(pageSize) ||
            pageSize < 1 ||
            pageSize > DEPRECATED_API_USAGE_MAX_PAGE_SIZE
        ) {
            throw new ParameterError(
                `pageSize must be a whole number from 1 to ${DEPRECATED_API_USAGE_MAX_PAGE_SIZE}`,
            );
        }
    }

    async listCredentials(
        account: RegisteredAccount,
        period: DeprecatedApiUsagePeriod,
        filters: DeprecatedApiUsageFilters,
        sort: DeprecatedApiUsageSort,
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<DeprecatedApiUsageCredential[]>> {
        DeprecatedApiUsageService.assertPage(paginateArgs);
        const window = this.getWindow(account, period);
        return this.deprecatedRouteUsageModel.findCredentials(
            window,
            filters,
            sort,
            paginateArgs,
        );
    }

    async listCredentialCalls(
        account: RegisteredAccount,
        credentialId: string,
        period: DeprecatedApiUsagePeriod,
        filters: DeprecatedApiUsageFilters,
        paginateArgs: KnexPaginateArgs,
    ): Promise<KnexPaginatedData<DeprecatedApiUsageCredentialCall[]>> {
        DeprecatedApiUsageService.assertPage(paginateArgs);
        const window = this.getWindow(account, period);
        return this.deprecatedRouteUsageModel.findCredentialCalls(
            window,
            credentialId,
            filters,
            paginateArgs,
        );
    }

    async getCredentialFixes(
        account: RegisteredAccount,
        credentialId: string,
        period: DeprecatedApiUsagePeriod,
    ): Promise<DeprecatedApiUsageCredentialFix[]> {
        const window = this.getWindow(account, period);
        return this.deprecatedRouteUsageModel.getCredentialFixes(
            window,
            credentialId,
        );
    }

    async getFilterOptions(
        account: RegisteredAccount,
        period: DeprecatedApiUsagePeriod,
    ): Promise<DeprecatedApiUsageFilterOptions> {
        const window = this.getWindow(account, period);
        return this.deprecatedRouteUsageModel.getFilterOptions(window);
    }
}
