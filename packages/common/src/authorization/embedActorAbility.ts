import { Ability } from '@casl/ability';
import { ScopeGroup } from '../types/scopes';
import { parseScope } from './parseScopes';
import { getScopes } from './scopes';
import {
    type AbilityAction,
    type CaslSubjectNames,
    type MemberAbility,
    type PossibleAbilities,
} from './types';

type EmbedActorOperation = readonly [AbilityAction, CaslSubjectNames];

/** `read` is for tokens that never write, such as API access tokens. */
export type EmbedActorAccess = 'read' | 'write';

// `applyEmbedScopeAbilities` reads these from the actor, so the ceiling must keep them.
const EMBED_SCOPE_OPERATIONS: EmbedActorOperation[] = getScopes({
    isEnterprise: true,
})
    .filter((scope) => scope.group === ScopeGroup.EMBED)
    .map((scope) => {
        const [action, resource] = parseScope(scope.name);
        return [action, resource];
    });

/** What the actor of a token that only reads may do. */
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

/**
 * Everything an embed token's actor may do. Anything a role grants beyond these
 * lists is dropped when the actor is resolved, so a new permission stays out of
 * reach of embed tokens until it is added here.
 */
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
        ],
    };

const toArray = <T>(value: T | T[]): T[] =>
    Array.isArray(value) ? value : [value];

const limitRules = (
    rules: MemberAbility['rules'],
    operations: EmbedActorOperation[],
): MemberAbility['rules'] =>
    rules.flatMap((rule) => {
        const actions = toArray(rule.action);
        const subjects = toArray(rule.subject);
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
