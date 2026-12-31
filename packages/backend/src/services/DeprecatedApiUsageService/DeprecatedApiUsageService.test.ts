import { Ability } from '@casl/ability';
import {
    ForbiddenError,
    ParameterError,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsageSort,
    type PossibleAbilities,
} from '@lightdash/common';
import { fromSession } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { type DeprecatedRouteUsageModel } from '../../models/DeprecatedRouteUsageModel/DeprecatedRouteUsageModel';
import { DeprecatedApiUsageService } from './DeprecatedApiUsageService';

const organizationUuid = defaultSessionUser.organizationUuid!;

const buildAccount = (
    rules: ConstructorParameters<typeof Ability<PossibleAbilities>>[0],
) =>
    fromSession(
        {
            ...defaultSessionUser,
            ability: new Ability<PossibleAbilities>(rules),
        },
        'session-cookie',
    );

const admin = buildAccount([
    {
        subject: 'Organization',
        action: 'manage',
        conditions: { organizationUuid },
    },
]);
const adminElsewhere = buildAccount([
    {
        subject: 'Organization',
        action: 'manage',
        conditions: { organizationUuid: 'another-organization' },
    },
]);
const member = buildAccount([
    {
        subject: 'Organization',
        action: 'view',
        conditions: { organizationUuid },
    },
]);

const NO_FILTERS: DeprecatedApiUsageFilters = {
    search: '',
    removalStatuses: [],
    authTypes: [],
    projects: [],
    requestMethods: [],
};
const BY_CALLS: DeprecatedApiUsageSort = { field: 'calls', desc: true };
const FIRST_PAGE = { page: 1, pageSize: 10 };
const EMPTY_PAGE = {
    data: [],
    pagination: { ...FIRST_PAGE, totalPageCount: 0, totalResults: 0 },
};

const deprecatedRouteUsageModel = {
    findCredentials: vi.fn(async () => EMPTY_PAGE),
    findCredentialCalls: vi.fn(async () => EMPTY_PAGE),
    getCredentialFixes: vi.fn(async () => []),
    getFilterOptions: vi.fn(async () => ({
        removalStatuses: [],
        authTypes: [],
        requestMethods: [],
        projects: [],
    })),
};

const service = new DeprecatedApiUsageService({
    deprecatedRouteUsageModel:
        deprecatedRouteUsageModel as unknown as DeprecatedRouteUsageModel,
});

describe('DeprecatedApiUsageService', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    test('lists the usage of the admin’s own organization', async () => {
        await service.listCredentials(
            admin,
            7,
            NO_FILTERS,
            BY_CALLS,
            FIRST_PAGE,
        );

        expect(deprecatedRouteUsageModel.findCredentials).toHaveBeenCalledWith(
            { organizationUuid, period: 7, now: expect.any(Date) },
            NO_FILTERS,
            BY_CALLS,
            FIRST_PAGE,
        );
    });

    test.each([
        ['a member who is not an admin', member],
        ['an admin of another organization', adminElsewhere],
    ])('refuses %s on every endpoint', async (_name, account) => {
        await expect(
            service.listCredentials(
                account,
                30,
                NO_FILTERS,
                BY_CALLS,
                FIRST_PAGE,
            ),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            service.listCredentialCalls(
                account,
                'credential',
                30,
                NO_FILTERS,
                FIRST_PAGE,
            ),
        ).rejects.toThrow(ForbiddenError);
        await expect(
            service.getCredentialFixes(account, 'credential', 30),
        ).rejects.toThrow(ForbiddenError);
        await expect(service.getFilterOptions(account, 30)).rejects.toThrow(
            ForbiddenError,
        );
        expect(
            deprecatedRouteUsageModel.findCredentials,
        ).not.toHaveBeenCalled();
    });

    test.each([
        { page: 0, pageSize: 10 },
        { page: 1, pageSize: 0 },
        { page: 1, pageSize: 101 },
        { page: 1.5, pageSize: 10 },
    ])('rejects page $page with page size $pageSize', async (paginateArgs) => {
        await expect(
            service.listCredentials(
                admin,
                30,
                NO_FILTERS,
                BY_CALLS,
                paginateArgs,
            ),
        ).rejects.toThrow(ParameterError);
        await expect(
            service.listCredentialCalls(
                admin,
                'credential',
                30,
                NO_FILTERS,
                paginateArgs,
            ),
        ).rejects.toThrow(ParameterError);
    });
});
