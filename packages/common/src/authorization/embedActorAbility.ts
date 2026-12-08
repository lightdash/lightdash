import { Ability } from '@casl/ability';
import { castArray } from 'es-toolkit/compat';
import { ScopeGroup } from '../types/scopes';
import { parseScope } from './parseScopes';
import { getScopes } from './scopes';
import {
    type AbilityAction,
    type CaslSubjectNames,
    type MemberAbility,
    type PossibleAbilities,
} from './types';

type AbilityHolder = {
    ability: MemberAbility;
    abilityRules: MemberAbility['rules'];
};

type EmbedActorOperation = readonly [AbilityAction, CaslSubjectNames];

/** `read` is for tokens that never write, such as API access tokens. */
export type EmbedActorAccess = 'read' | 'write';

// `applyEmbedScopeAbilities` reads these from the actor, so the allow-list must keep them.
const EMBED_SCOPE_OPERATIONS: EmbedActorOperation[] = getScopes({
    isEnterprise: true,
})
    .filter((scope) => scope.group === ScopeGroup.EMBED)
    .map((scope) => {
        const [action, resource] = parseScope(scope.name);
        return [action, resource];
    });

const EMBED_ACTOR_READ_OPERATIONS: EmbedActorOperation[] = [
    ...EMBED_SCOPE_OPERATIONS,
    ['view', 'Project'],
    ['view', 'Space'],
    ['view', 'Dashboard'],
    ['view', 'SavedChart'],
    ['view', 'Document'],
    ['view', 'Explore'],
    ['view', 'UnderlyingData'],
    ['view', 'SemanticViewer'],
    ['view', 'MetricsTree'],
    ['view', 'SpotlightTableConfig'],
    ['view', 'Tags'],
    ['view', 'PinnedItems'],
    ['view', 'JobStatus'],
];

/** Allow-list per access level; a permission not listed here is dropped from the actor. */
const EMBED_ACTOR_OPERATIONS: Record<EmbedActorAccess, EmbedActorOperation[]> =
    {
        read: EMBED_ACTOR_READ_OPERATIONS,
        write: [
            ...EMBED_ACTOR_READ_OPERATIONS,
            ['manage', 'Explore'],
            ['manage', 'ExportCsv'],
            ['create', 'SavedChart'],
            ['update', 'SavedChart'],
            ['create', 'Dashboard'],
            ['update', 'Dashboard'],
            ['view', 'AiAgent'],
            ['view', 'AiAgentDocument'],
            ['view', 'AiAgentSkill'],
            ['view', 'AiAgentThread'],
            ['create', 'AiAgentThread'],
            ['manage', 'CustomFields'],
            ['manage', 'CustomSqlTableCalculations'],
            ['manage', 'MergeQuery'],
            ['manage', 'ComposerChart'],
            ['manage', 'VerifiedContent'],
            ['manage', 'ContentVerification'],
            ['create', 'Document'],
            ['update', 'Document'],
            ['view', 'DataApp'],
        ],
    };

const limitRules = (
    rules: MemberAbility['rules'],
    operations: EmbedActorOperation[],
): MemberAbility['rules'] =>
    rules.flatMap((rule) => {
        const actions = castArray(rule.action);
        const subjects = castArray(rule.subject);
        return operations
            .filter(
                ([action, resource]) =>
                    (actions.includes('manage') || actions.includes(action)) &&
                    (subjects.includes('all') || subjects.includes(resource)),
            )
            .map(([action, resource]) => ({
                ...rule,
                action,
                subject: resource,
            }));
    });

/** Narrows an embed actor's role to the operations an embed needs; conditions are kept and nothing is added. */
export const limitEmbedActorAbility = (
    ability: MemberAbility,
    access: EmbedActorAccess,
): MemberAbility =>
    new Ability<PossibleAbilities>(
        limitRules(ability.rules, EMBED_ACTOR_OPERATIONS[access]),
    );

/** Narrows an actor and marks it, so a reload of its role is narrowed again. */
export const limitEmbedActor = <T extends AbilityHolder>(
    actor: T,
    access: EmbedActorAccess,
): T & { embedActorAccess: EmbedActorAccess } => {
    const ability = limitEmbedActorAbility(actor.ability, access);
    return {
        ...actor,
        ability,
        abilityRules: ability.rules,
        embedActorAccess: access,
    };
};
