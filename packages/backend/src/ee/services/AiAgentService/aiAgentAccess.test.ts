import { Ability } from '@casl/ability';
import {
    type AiAgent,
    type PossibleAbilities,
    type SessionUser,
} from '@lightdash/common';
import { type CaslAuditWrapper } from '../../../logging/caslAuditWrapper';
import { canAccessAiAgent, canAccessAiAgentThread } from './aiAgentAccess';

const agent = {
    uuid: 'agent-uuid',
    name: 'Agent',
    organizationUuid: 'organization-uuid',
    projectUuid: 'project-uuid',
    adminOnly: true,
    groupAccess: [],
    userAccess: [],
} as unknown as AiAgent;

const dependencies = {
    auditedAbility: new Ability<PossibleAbilities>([
        { action: 'view', subject: 'AiAgent' },
    ]) as unknown as CaslAuditWrapper<Ability>,
    groupsModel: { findUserInGroups: vi.fn().mockResolvedValue([]) },
};

const actor = (embedManagedAiAgentUuid?: string) =>
    ({ userUuid: 'actor-uuid', embedManagedAiAgentUuid }) as SessionUser;

describe('agent access of an embed actor', () => {
    it.each([
        ['the agent its token names', 'agent-uuid', true],
        ['another agent', 'other-agent-uuid', false],
        ['no agent', undefined, false],
    ])('for an actor that managed %s', async (_name, managed, expected) => {
        await expect(
            canAccessAiAgent(actor(managed), agent, dependencies),
        ).resolves.toBe(expected);
        await expect(
            canAccessAiAgentThread(
                actor(managed),
                agent,
                'other-user-uuid',
                dependencies,
            ),
        ).resolves.toBe(expected);
    });
});

it('uses only access-eligible memberships for a group-restricted agent', async () => {
    const restricted = { ...agent, adminOnly: false, groupAccess: ['group'] };
    const { findUserInGroups } = dependencies.groupsModel;
    // The access lookup omits a service account even when the member list shows it.
    await expect(
        canAccessAiAgent(actor(), restricted, dependencies),
    ).resolves.toBe(false);
    expect(findUserInGroups).toHaveBeenCalledWith({
        userUuid: 'actor-uuid',
        organizationUuid: agent.organizationUuid,
        groupUuids: ['group'],
    });

    findUserInGroups.mockResolvedValueOnce([
        { groupUuid: 'group', userUuid: 'human' },
    ]);
    await expect(
        canAccessAiAgent(
            { ...actor(), userUuid: 'human' },
            restricted,
            dependencies,
        ),
    ).resolves.toBe(true);
});
