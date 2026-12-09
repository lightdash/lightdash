import { Ability } from '@casl/ability';
import {
    assertUnreachable,
    CaslSubjectNames,
    ForbiddenError,
    MemberAbility,
    PossibleAbilities,
} from '@lightdash/common';
import { type Request } from 'express';
import Logger from '../../logging/logger';
import {
    clientIdForOAuthRecord,
    OAuthRecordUser,
    scopesForOAuthRecord,
} from '../oauthScopes/mode';
import {
    CLASSIFIED_OPERATIONS,
    classifyOperationAccess,
    type OperationAccess,
} from './classification';

export type Enforcement = 'log' | 'enforce';

export type AccessLimitPolicy = {
    mode: Enforcement;
    getRequest: () => { method: string | null; routeTemplate: string | null };
};

/** What an access limit allows, by credential. */
export type AccessLimitGrant =
    | { credential: 'oauth'; clientId: string; scopes: string[] }
    | { credential: 'capture' };

export type AccessLimit = AccessLimitGrant & {
    mode: Enforcement;
    record: (
        action: string,
        subjectType: string,
        toolName: string | null,
    ) => void;
};

export const ACCESS_LIMIT_REFUSAL =
    'The current credential does not allow this operation';

const limits = new WeakMap<MemberAbility, AccessLimit>();

export const getAccessLimit = (ability: MemberAbility): AccessLimit | null =>
    limits.get(ability) ?? null;

export const limitAllows = (
    limit: AccessLimitGrant,
    access: OperationAccess | null,
): boolean => {
    if (access === null) return false;
    switch (limit.credential) {
        case 'oauth':
            return limit.scopes.some(
                (scope) =>
                    scope === 'write' ||
                    scope === 'mcp:write' ||
                    (access === 'read' &&
                        (scope === 'read' || scope === 'mcp:read')),
            );
        case 'capture':
            return access === 'read';
        default:
            return assertUnreachable(limit, 'Unknown access limit');
    }
};

/** Refuses a capture session in either enforcement mode; captures never need these operations. */
export const refuseCapture = (
    ability: MemberAbility,
    action: string,
    subjectType: string,
): void => {
    const limit = getAccessLimit(ability);
    if (limit?.credential !== 'capture') return;
    limit.record(action, subjectType, null);
    throw new ForbiddenError(ACCESS_LIMIT_REFUSAL);
};

export const getAccessLimitRequest = (req: Request) => {
    const route = req.route as { path: unknown } | undefined;
    return {
        method: req.method,
        routeTemplate:
            typeof route?.path === 'string'
                ? `${req.baseUrl}${route.path}`
                : null,
    };
};

const buildLimitedRules = (
    base: MemberAbility,
    grant: AccessLimitGrant,
): MemberAbility['rules'] =>
    base.rules.flatMap((rule) => {
        const actions = Array.isArray(rule.action)
            ? rule.action
            : [rule.action];
        const subjects = Array.isArray(rule.subject)
            ? rule.subject
            : [rule.subject];
        return Object.entries(CLASSIFIED_OPERATIONS).flatMap(
            ([subjectType, classifiedActions]) => {
                if (
                    !subjects.includes('all') &&
                    !subjects.includes(subjectType as CaslSubjectNames)
                )
                    return [];
                return classifiedActions
                    .filter(
                        (action) =>
                            (actions.includes('manage') ||
                                actions.includes(action)) &&
                            (rule.inverted ||
                                limitAllows(
                                    grant,
                                    classifyOperationAccess(
                                        action,
                                        subjectType,
                                    ),
                                )),
                    )
                    .map((action) => ({
                        ...rule,
                        action,
                        subject: subjectType as CaslSubjectNames,
                    }));
            },
        );
    });

class AccessLimitedAbility extends Ability<PossibleAbilities> {
    constructor(
        private readonly base: MemberAbility,
        private readonly limited: MemberAbility,
        private readonly limit: AccessLimit,
    ) {
        super(limit.mode === 'log' ? base.rules : limited.rules, {
            anyAction:
                limit.mode === 'log'
                    ? 'manage'
                    : '__limited_wildcard_disabled__',
        });
    }

    relevantRuleFor(...args: Parameters<MemberAbility['relevantRuleFor']>) {
        const baseRule = this.base.relevantRuleFor(...args);
        const limitedRule = this.limited.relevantRuleFor(...args);
        if (
            baseRule &&
            !baseRule.inverted &&
            (!limitedRule || limitedRule.inverted)
        ) {
            this.limit.record(
                args[0],
                String(this.base.detectSubjectType(args[1])),
                null,
            );
        }
        return this.limit.mode === 'log' ? baseRule : limitedRule;
    }
}

const copyGrant = (grant: AccessLimitGrant): AccessLimitGrant => {
    switch (grant.credential) {
        case 'oauth':
            return {
                credential: 'oauth',
                clientId: grant.clientId,
                scopes: [...grant.scopes],
            };
        case 'capture':
            return { credential: 'capture' };
        default:
            return assertUnreachable(grant, 'Unknown access limit');
    }
};

export const limitAbility = (
    base: MemberAbility,
    {
        mode,
        user,
        getRequest,
        ...requested
    }: AccessLimitPolicy &
        AccessLimitGrant & {
            user?: OAuthRecordUser;
        },
): MemberAbility => {
    const grant = copyGrant(requested as AccessLimitGrant);
    const recorded = new Set<string>();
    const limit: AccessLimit = {
        ...grant,
        mode,
        record: (action, subjectType, toolName) => {
            const key = JSON.stringify([action, subjectType, toolName]);
            if (recorded.has(key)) return;
            recorded.add(key);
            const { method, routeTemplate } = getRequest();
            Logger.warn('access_refusal', {
                credential: grant.credential,
                mode,
                ...(grant.credential === 'oauth' && {
                    clientId: clientIdForOAuthRecord(grant.clientId),
                    scopes: scopesForOAuthRecord(grant.scopes),
                }),
                userUuid: user?.userUuid ?? null,
                organizationUuid: user?.organizationUuid ?? null,
                method,
                routeTemplate: toolName === null ? routeTemplate : null,
                toolName,
                action,
                subjectType,
            });
        },
    };
    const limited = new Ability<PossibleAbilities>(
        buildLimitedRules(base, grant),
        { anyAction: '__limited_wildcard_disabled__' },
    );
    const ability = new AccessLimitedAbility(base, limited, limit);
    limits.set(ability, limit);
    return ability;
};
