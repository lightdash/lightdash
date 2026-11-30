import { Ability, AbilityBuilder, subject } from '@casl/ability';
import { describe, expect, it } from 'vitest';
import { ServiceAccountScope } from '../ee/serviceAccounts/types';
import { OrganizationMemberRole } from '../types/organizationMemberProfile';
import { ProjectMemberRole } from '../types/projectMemberRole';
import { ProjectType } from '../types/projects';
import {
    getDeployRefusalMessage,
    type DeployRefusalActor,
} from './deployRefusal';
import { defineUserAbility, type ProjectAbilityProfile } from './index';
import { getUserAbilityBuilder } from './index';
import { applyServiceAccountAbilities } from './serviceAccountAbility';
import { type MemberAbility } from './types';

const organizationUuid = 'org-1';
const userUuid = 'user-1';
const project = {
    projectUuid: 'project-1',
    organizationUuid,
    name: 'Sales',
    type: ProjectType.DEFAULT,
    upstreamProjectUuid: undefined,
    createdByUserUuid: 'someone-else',
};
const ownPreview = {
    ...project,
    type: ProjectType.PREVIEW,
    createdByUserUuid: userUuid,
};
const askForDeveloper =
    'Ask a project admin to give you the Developer role on this project in Project settings → Project access.';

const canDeploy = (ability: MemberAbility, target: typeof project) =>
    ability.can(
        'manage',
        subject('DeployProject', {
            projectUuid: target.projectUuid,
            organizationUuid: target.organizationUuid,
            upstreamProjectUuid: target.upstreamProjectUuid,
            type: target.type,
            createdByUserUuid: target.createdByUserUuid,
        }),
    );

const member = (
    role: OrganizationMemberRole,
    projectProfiles: ProjectAbilityProfile[] = [],
): DeployRefusalActor => ({
    ability: defineUserAbility(
        { role, organizationUuid, userUuid, roleUuid: undefined },
        projectProfiles,
    ),
    userUuid,
    organizationRole: role,
    isServiceAccount: false,
});

const customRoleMember = (
    scopes: string[],
    slot: 'organization' | 'project',
): DeployRefusalActor => {
    const { builder } = getUserAbilityBuilder({
        user: {
            role: OrganizationMemberRole.MEMBER,
            organizationUuid,
            userUuid,
            roleUuid: slot === 'organization' ? 'custom-role' : undefined,
        },
        projectProfiles:
            slot === 'project'
                ? [
                      {
                          projectUuid: project.projectUuid,
                          role: ProjectMemberRole.VIEWER,
                          userUuid,
                          roleUuid: 'custom-role',
                          projectType: project.type,
                          projectCreatedByUserUuid: project.createdByUserUuid,
                      },
                  ]
                : [],
        permissionsConfig: { pat: { enabled: false, allowedOrgRoles: [] } },
        customRoleScopes: { 'custom-role': scopes },
        customRolesEnabled: true,
        isEnterprise: true,
    });
    return {
        ability: builder.build(),
        userUuid,
        organizationRole: slot === 'organization' ? null : OrganizationMemberRole.MEMBER,
        isServiceAccount: false,
    };
};

const serviceAccount = (scopes: ServiceAccountScope[]): DeployRefusalActor => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    applyServiceAccountAbilities({
        organizationUuid,
        userUuid,
        builder,
        scopes,
    });
    return {
        ability: builder.build(),
        userUuid,
        organizationRole: null,
        isServiceAccount: true,
    };
};

describe('getDeployRefusalMessage', () => {
    it('explains an organization developer with no project role', () => {
        const actor = member(OrganizationMemberRole.DEVELOPER);
        expect(canDeploy(actor.ability, project)).toBe(false);
        expect(getDeployRefusalMessage(actor, project)).toBe(
            `You can't deploy to "Sales". Your organization Developer role only deploys to preview projects you created. ${askForDeveloper}`,
        );
    });

    it("explains an organization developer on someone else's preview", () => {
        const actor = member(OrganizationMemberRole.DEVELOPER);
        const othersPreview = { ...project, type: ProjectType.PREVIEW };
        expect(canDeploy(actor.ability, othersPreview)).toBe(false);
        expect(getDeployRefusalMessage(actor, othersPreview)).toBe(
            `You can't deploy to "Sales". Your organization Developer role only deploys to preview projects you created. ${askForDeveloper}`,
        );
    });

    it('names the permission when no role deploys', () => {
        const actor = member(OrganizationMemberRole.EDITOR);
        expect(canDeploy(actor.ability, project)).toBe(false);
        expect(getDeployRefusalMessage(actor, project)).toBe(
            `You can't deploy to "Sales". You don't have the manage:DeployProject permission on this project. ${askForDeveloper}`,
        );
    });

    it('names the permission for a project editor', () => {
        const actor = member(OrganizationMemberRole.MEMBER, [
            {
                projectUuid: project.projectUuid,
                role: ProjectMemberRole.EDITOR,
                userUuid,
                roleUuid: undefined,
            },
        ]);
        expect(getDeployRefusalMessage(actor, project)).toBe(
            `You can't deploy to "Sales". You don't have the manage:DeployProject permission on this project. ${askForDeveloper}`,
        );
    });

    it('names the permission for a custom project role without the scope', () => {
        const actor = customRoleMember(
            ['view:Project', 'view:Dashboard'],
            'project',
        );
        expect(canDeploy(actor.ability, project)).toBe(false);
        expect(getDeployRefusalMessage(actor, project)).toBe(
            `You can't deploy to "Sales". You don't have the manage:DeployProject permission on this project. ${askForDeveloper}`,
        );
    });

    it('does not name a system role for a custom role limited to own previews', () => {
        const actor = customRoleMember(
            ['view:Project', 'manage:DeployProject@self'],
            'organization',
        );
        expect(canDeploy(actor.ability, project)).toBe(false);
        expect(canDeploy(actor.ability, ownPreview)).toBe(true);
        expect(getDeployRefusalMessage(actor, project)).toBe(
            `You can't deploy to "Sales". Your role only deploys to preview projects you created. ${askForDeveloper}`,
        );
    });

    it('stays generic for a service account', () => {
        const actor = serviceAccount([ServiceAccountScope.ORG_EDIT]);
        expect(canDeploy(actor.ability, project)).toBe(false);
        expect(getDeployRefusalMessage(actor, project)).toBe(
            `This service account can't deploy to "Sales". It doesn't have the manage:DeployProject permission on this project.`,
        );
    });

    it('hides the project name from someone who cannot view the project', () => {
        const actor = member(OrganizationMemberRole.MEMBER);
        expect(getDeployRefusalMessage(actor, project)).toBe(
            `You can't deploy to this project. You don't have the manage:DeployProject permission on this project. ${askForDeveloper}`,
        );
    });

    it('leaves the allowed cases allowed', () => {
        expect(
            canDeploy(
                member(OrganizationMemberRole.DEVELOPER).ability,
                ownPreview,
            ),
        ).toBe(true);
        expect(
            canDeploy(member(OrganizationMemberRole.ADMIN).ability, project),
        ).toBe(true);
        expect(
            canDeploy(
                member(OrganizationMemberRole.MEMBER, [
                    {
                        projectUuid: project.projectUuid,
                        role: ProjectMemberRole.DEVELOPER,
                        userUuid,
                        roleUuid: undefined,
                    },
                ]).ability,
                project,
            ),
        ).toBe(true);
        expect(
            canDeploy(
                serviceAccount([ServiceAccountScope.ORG_ADMIN]).ability,
                project,
            ),
        ).toBe(true);
    });
});
