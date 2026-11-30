import { Ability, AbilityBuilder, subject } from '@casl/ability';
import { isAccount, type Account } from '../types/auth';
import {
    OrganizationMemberRoleLabels,
    type OrganizationMemberRole,
} from '../types/organizationMemberProfile';
import {
    ProjectMemberRole,
    ProjectMemberRoleLabels,
} from '../types/projectMemberRole';
import { ProjectType } from '../types/projects';
import { type SessionUser } from '../types/user';
import { applyOrganizationMemberStaticAbilities } from './organizationMemberAbility';
import { projectMemberAbilities } from './projectMemberAbility';
import { type MemberAbility } from './types';

type DeployRefusalProject = {
    projectUuid: string;
    organizationUuid: string;
    name: string;
    type: ProjectType;
    upstreamProjectUuid?: string;
    createdByUserUuid: string | null;
};

export type DeployRefusalActor = {
    ability: MemberAbility;
    userUuid: string;
    organizationRole: OrganizationMemberRole | null;
    isServiceAccount: boolean;
};

export const getDeployRefusalActor = (
    accountOrUser: Account | SessionUser,
): DeployRefusalActor => {
    if (!isAccount(accountOrUser)) {
        return {
            ability: accountOrUser.ability,
            userUuid: accountOrUser.userUuid,
            // A custom organization role replaces the system role's grants.
            organizationRole: accountOrUser.roleUuid
                ? null
                : (accountOrUser.role ?? null),
            isServiceAccount: accountOrUser.serviceAccount !== undefined,
        };
    }
    const { user } = accountOrUser;
    if (user.type === 'anonymous') {
        return {
            ability: user.ability,
            userUuid: user.id,
            organizationRole: null,
            isServiceAccount: false,
        };
    }
    return {
        ability: user.ability,
        userUuid: user.userUuid,
        organizationRole: user.roleUuid ? null : (user.role ?? null),
        isServiceAccount: accountOrUser.isServiceAccount(),
    };
};

const DEPLOY_SCOPE = 'manage:DeployProject';

// The same project, as if it were a preview this actor had created.
const asOwnPreview = (project: DeployRefusalProject, userUuid: string) =>
    subject('DeployProject', {
        projectUuid: project.projectUuid,
        organizationUuid: project.organizationUuid,
        upstreamProjectUuid: project.upstreamProjectUuid,
        type: ProjectType.PREVIEW,
        createdByUserUuid: userUuid,
    });

const organizationRoleDeploysOwnPreviews = (
    role: OrganizationMemberRole,
    project: DeployRefusalProject,
    userUuid: string,
): boolean => {
    const builder = new AbilityBuilder<MemberAbility>(Ability);
    applyOrganizationMemberStaticAbilities[role](
        { organizationUuid: project.organizationUuid, userUuid },
        builder,
    );
    return builder.build().can('manage', asOwnPreview(project, userUuid));
};

// Lowest system project role that deploys to this project.
const findProjectRoleThatDeploys = (
    project: DeployRefusalProject,
    userUuid: string,
): ProjectMemberRole | null =>
    Object.values(ProjectMemberRole).find((role) => {
        const builder = new AbilityBuilder<MemberAbility>(Ability);
        projectMemberAbilities[role](
            { role, projectUuid: project.projectUuid, userUuid },
            builder,
        );
        return builder.build().can(
            'manage',
            subject('DeployProject', {
                projectUuid: project.projectUuid,
                organizationUuid: project.organizationUuid,
                upstreamProjectUuid: project.upstreamProjectUuid,
                type: project.type,
                createdByUserUuid: project.createdByUserUuid,
            }),
        );
    }) ?? null;

/** Explains a refused deploy: what the actor is missing and how to get it. */
export const getDeployRefusalMessage = (
    actor: DeployRefusalActor,
    project: DeployRefusalProject,
): string => {
    const canViewProject = actor.ability.can(
        'view',
        subject('Project', {
            projectUuid: project.projectUuid,
            organizationUuid: project.organizationUuid,
            upstreamProjectUuid: project.upstreamProjectUuid,
            type: project.type,
            createdByUserUuid: project.createdByUserUuid,
        }),
    );
    const target = canViewProject ? `"${project.name}"` : 'this project';
    const deploysOwnPreviews = actor.ability.can(
        'manage',
        asOwnPreview(project, actor.userUuid),
    );

    if (actor.isServiceAccount) {
        return [
            `This service account can't deploy to ${target}.`,
            deploysOwnPreviews
                ? 'It only deploys to preview projects it created.'
                : `It doesn't have the ${DEPLOY_SCOPE} permission on this project.`,
        ].join(' ');
    }

    const sentences = [`You can't deploy to ${target}.`];
    if (!deploysOwnPreviews) {
        sentences.push(
            `You don't have the ${DEPLOY_SCOPE} permission on this project.`,
        );
    } else if (
        actor.organizationRole &&
        organizationRoleDeploysOwnPreviews(
            actor.organizationRole,
            project,
            actor.userUuid,
        )
    ) {
        sentences.push(
            `Your organization ${OrganizationMemberRoleLabels[actor.organizationRole]} role only deploys to preview projects you created.`,
        );
    } else {
        sentences.push(
            'Your role only deploys to preview projects you created.',
        );
    }

    const projectRole = findProjectRoleThatDeploys(project, actor.userUuid);
    if (projectRole) {
        sentences.push(
            `Ask a project admin to give you the ${ProjectMemberRoleLabels[projectRole]} role on this project in Project settings → Project access.`,
        );
    }
    return sentences.join(' ');
};
