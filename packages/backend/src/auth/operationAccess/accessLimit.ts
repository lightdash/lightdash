import { Ability } from '@casl/ability';
import {
    CaslSubjectNames,
    MemberAbility,
    PossibleAbilities,
} from '@lightdash/common';
import Logger from '../../logging/logger';
import {
    clientIdForOAuthRecord,
    OAuthRecordUser,
    scopesForOAuthRecord,
} from '../oauthScopes/mode';
import { CLASSIFIED_OPERATIONS, oauthScopeAllows } from './classification';

export type Enforcement = 'log' | 'enforce';

export type AccessLimitPolicy = {
    mode: Enforcement;
    getRequest: () => { method: string | null; routeTemplate: string | null };
};

export type AccessLimit = {
    credential: 'oauth';
    mode: Enforcement;
    clientId: string;
    scopes: string[];
    record: (
        action: string,
        subjectType: string,
        toolName: string | null,
    ) => void;
};

const limits = new WeakMap<MemberAbility, AccessLimit>();

export const getAccessLimit = (ability: MemberAbility): AccessLimit | null =>
    limits.get(ability) ?? null;

const buildLimitedRules = (
    base: MemberAbility,
    scopes: string[],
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
                                oauthScopeAllows(scopes, action, subjectType)),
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

export const limitAbility = (
    base: MemberAbility,
    {
        credential,
        mode,
        scopes,
        clientId,
        user,
        getRequest,
    }: AccessLimitPolicy &
        Pick<AccessLimit, 'credential' | 'scopes' | 'clientId'> & {
            user?: OAuthRecordUser;
        },
): MemberAbility => {
    const recorded = new Set<string>();
    const limit: AccessLimit = {
        credential,
        mode,
        clientId,
        scopes: [...scopes],
        record: (action, subjectType, toolName) => {
            const key = JSON.stringify([action, subjectType, toolName]);
            if (recorded.has(key)) return;
            recorded.add(key);
            const { method, routeTemplate } = getRequest();
            Logger.warn('access_refusal', {
                credential,
                mode,
                clientId: clientIdForOAuthRecord(clientId),
                scopes: scopesForOAuthRecord(limit.scopes),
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
        buildLimitedRules(base, scopes),
        { anyAction: '__limited_wildcard_disabled__' },
    );
    const ability = new AccessLimitedAbility(base, limited, limit);
    limits.set(ability, limit);
    return ability;
};
