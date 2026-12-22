/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call */
// This rule is failing in CI but passes locally
import { Ability, AbilityBuilder, subject } from '@casl/ability';
import {
    Account,
    AccountOrganization,
    AccountWithoutHelpers,
    AnonymousAccount,
    ApiKeyAccount,
    applyEmbeddedAbility,
    applyEmbedScopeAbilities,
    assertRegisteredAccount,
    buildAccountHelpers,
    CreateEmbedJwt,
    EmbedContent,
    FilterInteractivityValues,
    ForbiddenError,
    getEmbedWriteSpaceUuids,
    isDashboardContent,
    isEmbedReadOnlyAiAgentToken,
    isJwtUser,
    MemberAbility,
    normalizeEmbedJwt,
    OauthAccount,
    OAuthAgentConnectionGrant,
    Organization,
    OssEmbed,
    RegisteredAccount,
    ServiceAcctAccount,
    SessionAccount,
    SessionUser,
    UserAccessControls,
} from '@lightdash/common';
import { createHash } from 'node:crypto';
import {
    AccessLimitPolicy,
    limitAbility,
} from '../operationAccess/accessLimit';

/**
 * Prefixed so it can't collide with a real user ID; capped below Postgres' varchar(255).
 * Without an explicit externalId, a token hash keeps the ID stable without exposing JWT claims.
 */
const getExternalId = (
    decodedToken: CreateEmbedJwt,
    embedToken: string,
    organization: Pick<Organization, 'organizationUuid' | 'name'>,
): string => {
    const baseId =
        decodedToken.user?.externalId ||
        `${organization.organizationUuid}_${createHash('sha256')
            .update('embed-account-id:v1\0')
            .update(organization.organizationUuid)
            .update('\0')
            .update(embedToken)
            .digest('hex')}`;
    return `external::${baseId}`.slice(0, 254);
};

const createAccount = <T extends Account>(
    account: AccountWithoutHelpers<T>,
): T => {
    if (!account.user?.ability || !account.user?.abilityRules) {
        throw new ForbiddenError(
            'User ability and abilityRules are required for permissions',
        );
    }

    return {
        ...account,
        ...buildAccountHelpers(account),
    } as T;
};

/**
 * Shared helper function to extract organization data and user data from SessionUser
 */
const extractOrganizationFromUser = (
    sessionUser: SessionUser,
): [AccountOrganization, SessionUser] => {
    const {
        organizationCreatedAt,
        organizationName,
        organizationUuid,
        ...user
    } = sessionUser;
    return [
        {
            organizationUuid,
            name: organizationName,
            createdAt: organizationCreatedAt,
        },
        user,
    ];
};

export const fromJwt = ({
    decodedToken: token,
    embed,
    source,
    userAttributes,
    content,
    embedWriteUser,
    embedWriteContext,
}: {
    decodedToken: CreateEmbedJwt;
    embed: OssEmbed;
    source: string;
    userAttributes: UserAccessControls;
    content: EmbedContent;
    embedWriteUser?: SessionUser;
    embedWriteContext?: AnonymousAccount['embedWriteContext'];
}): AnonymousAccount => {
    const decodedToken = normalizeEmbedJwt(token);
    if (
        isDashboardContent(decodedToken.content) &&
        decodedToken.writeActions?.permissionsMode === 'roles' &&
        !embedWriteUser
    ) {
        throw new ForbiddenError(
            'Role-based dashboard permissions require a resolved write actor',
        );
    }
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    const externalId = getExternalId(decodedToken, source, embed.organization);
    applyEmbedScopeAbilities({
        embedUser: decodedToken,
        embed,
        embedWriteUserAbility: embedWriteUser?.ability,
        builder,
    });

    applyEmbeddedAbility(decodedToken, content, embed, externalId, builder);
    const abilities = builder.build();
    let filtering = isDashboardContent(decodedToken.content)
        ? decodedToken.content.dashboardFiltersInteractivity
        : undefined;
    let parameters = isDashboardContent(decodedToken.content)
        ? decodedToken.content.parameterInteractivity
        : undefined;
    if (
        isDashboardContent(decodedToken.content) &&
        decodedToken.writeActions?.permissionsMode === 'roles'
    ) {
        const target = {
            organizationUuid: embed.organization.organizationUuid,
            projectUuid: embed.projectUuid,
        };
        filtering = {
            ...filtering,
            enabled: abilities.can(
                'view',
                subject('EmbedDashboardFilters', { ...target }),
            )
                ? FilterInteractivityValues.all
                : false,
            canAddFilters: abilities.can(
                'view',
                subject('EmbedDashboardFilterAddition', { ...target }),
            ),
        };
        parameters = {
            ...parameters,
            enabled: abilities.can(
                'view',
                subject('EmbedDashboardParameters', { ...target }),
            ),
        };
    }

    return createAccount({
        authentication: {
            type: 'jwt',
            data: decodedToken,
            source,
        },
        organization: embed.organization,
        embed,
        access: {
            content,
            filtering,
            parameters,
            controls: userAttributes,
        },
        embedWriteUser,
        embedWriteContext,
        // Create the fields we're able to set from the JWT
        user: {
            id: externalId,
            type: 'anonymous',
            ability: abilities,
            abilityRules: abilities.rules,
            email: decodedToken.user?.email,
            isActive: true,
        },
    });
};

export const fromServiceAccount = (
    sessionUser: SessionUser,
    source: string,
): ServiceAcctAccount => {
    if (!sessionUser.serviceAccount) {
        throw new ForbiddenError(
            'SessionUser is missing serviceAccount context; the service-account auth middleware must run first.',
        );
    }
    const [organization, user] = extractOrganizationFromUser(sessionUser);

    return createAccount({
        authentication: {
            type: 'service-account',
            source,
            serviceAccountUuid: sessionUser.serviceAccount.uuid,
            serviceAccountDescription:
                sessionUser.serviceAccount.description ?? '',
        },
        organization,
        user: {
            ...user,
            type: 'registered',
            id: user.userUuid,
        },
    });
};

export const fromApiKey = (
    sessionUser: SessionUser,
    source: string,
): ApiKeyAccount => {
    const { personalAccessToken, ...session } = sessionUser;
    const [organization, user] = extractOrganizationFromUser(session);

    return createAccount({
        authentication: {
            type: 'pat',
            source,
            reference: personalAccessToken?.reference,
            description: personalAccessToken?.description,
            cliOAuthPatCompat: personalAccessToken?.cliOAuthPatCompat === true,
        },
        organization,
        user: {
            ...user,
            type: 'registered',
            id: user.userUuid,
        },
    });
};

export const toSessionUser = (account: RegisteredAccount): SessionUser => ({
    ...account.user,
    organizationUuid: account.organization.organizationUuid,
    organizationName: account.organization.name,
    organizationCreatedAt: account.organization.createdAt,
    requestContext: account.requestContext,
    serviceAccount:
        account.authentication.type === 'service-account'
            ? {
                  uuid: account.authentication.serviceAccountUuid,
                  description: account.authentication.serviceAccountDescription,
              }
            : undefined,
    personalAccessToken:
        account.authentication.type === 'pat'
            ? { cliOAuthPatCompat: account.authentication.cliOAuthPatCompat }
            : undefined,
});

export type AccountWriteContext = {
    user: SessionUser;
    embedWriteActions?: {
        /** Token order; the first is the default save target. */
        writeSpaceUuids: string[];
    };
};

export const getAccountWriteContext = (
    account: Account,
): AccountWriteContext => {
    if (!isJwtUser(account)) {
        assertRegisteredAccount(account);
        return { user: toSessionUser(account) };
    }

    if (account.authentication.data.content?.type === 'apiAccess') {
        throw new ForbiddenError(
            'API access embeds cannot perform write actions',
        );
    }

    const { embedWriteUser } = account;
    const writeSpaceUuids = getEmbedWriteSpaceUuids(
        account.authentication.data.writeActions,
    );

    if (!embedWriteUser || writeSpaceUuids.length === 0) {
        throw new ForbiddenError('Embed token does not allow write actions');
    }

    return {
        user: embedWriteUser,
        embedWriteActions: {
            writeSpaceUuids,
        },
    };
};

/** Spaces whose charts the embed write actor's own permissions authorize: the write spaces plus any source spaces. */
export const getEmbedActorChartSpaceUuids = (account: Account): string[] => {
    if (!isJwtUser(account) || !account.embedWriteUser) return [];
    const { writeActions, content } = account.authentication.data;
    const writeSpaceUuids = getEmbedWriteSpaceUuids(writeActions);
    // apiAccess tokens may omit the write space.
    if (
        writeSpaceUuids.length === 0 &&
        !isEmbedReadOnlyAiAgentToken(account.authentication.data)
    ) {
        return [];
    }
    const sourceSpaceUuids =
        content?.type === 'dashboard' || content?.type === 'aiAgent'
            ? (writeActions?.sourceSpaceUuids ?? [])
            : [];
    return [...new Set([...writeSpaceUuids, ...sourceSpaceUuids])];
};

/** Tokens that opt in with sourceSpaceUuids may only list content from the actor chart spaces. */
export const getEmbedContentListingSpaceUuids = (
    account: Account,
): string[] | undefined => {
    if (
        !isJwtUser(account) ||
        account.authentication.data.content?.type !== 'dashboard' ||
        account.authentication.data.writeActions?.sourceSpaceUuids === undefined
    ) {
        return undefined;
    }
    return getEmbedActorChartSpaceUuids(account);
};

export const getAccountApiAccessContext = (
    account: Account,
): Pick<AccountWriteContext, 'user'> => {
    if (!isJwtUser(account)) {
        assertRegisteredAccount(account);
        return { user: toSessionUser(account) };
    }

    if (
        account.authentication.data.content.type !== 'apiAccess' &&
        account.authentication.data.writeActions?.serviceAccountUserUuid ===
            undefined
    ) {
        throw new ForbiddenError('Embed token does not allow API access');
    }

    if (!account.embedWriteUser) {
        throw new ForbiddenError('Embed token does not allow API access');
    }

    return { user: account.embedWriteUser };
};

export const fromSession = (
    sessionUser: SessionUser,
    source: string = '',
): SessionAccount => {
    const [organization, user] = extractOrganizationFromUser(sessionUser);

    return createAccount({
        authentication: {
            type: 'session',
            source,
        },
        organization,
        user: {
            ...user,
            type: 'registered',
            id: user.userUuid,
        },
    });
};

export const fromOauth = (
    sessionUser: SessionUser,
    token: {
        accessToken: string;
        accessTokenExpiresAt?: Date;
        refreshToken?: string;
        refreshTokenExpiresAt?: Date;
        scope?: string[];
        client: { id: string };
    },
    limitPolicy: AccessLimitPolicy | null = null,
    agentConnectionGrant: OAuthAgentConnectionGrant | null = null,
): OauthAccount => {
    const [organization, user] = extractOrganizationFromUser(sessionUser);
    const ability =
        limitPolicy === null
            ? user.ability
            : limitAbility(user.ability, {
                  ...limitPolicy,
                  credential: 'oauth',
                  clientId: token.client.id,
                  scopes: token.scope ?? [],
                  user: {
                      userUuid: sessionUser.userUuid,
                      organizationUuid: sessionUser.organizationUuid ?? null,
                  },
              });
    return createAccount({
        authentication: {
            type: 'oauth',
            source: token.accessToken,
            token: token.accessToken,
            clientId: token.client.id,
            scopes: token.scope || [],
            agentConnectionGrant,
        },
        organization,
        user: {
            ...user,
            ability,
            abilityRules:
                limitPolicy === null ? user.abilityRules : ability.rules,
            type: 'registered',
            id: user.userUuid,
        },
    });
};
