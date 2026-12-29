import { subject, type Ability } from '@casl/ability';
import type { OrganizationProject } from '@lightdash/common';
import type { CaslAuditWrapper } from '../../logging/caslAuditWrapper';

/**
 * The organization's projects this person may see listed. A managed
 * analytics project needs more than view:Project.
 */
export const filterVisibleOrganizationProjects = <
    T extends Pick<
        OrganizationProject,
        'projectUuid' | 'name' | 'provisioningSource'
    >,
>({
    projects,
    ability,
    organizationUuid,
    isAnalyticsProjectEnabled,
}: {
    projects: T[];
    ability: Pick<CaslAuditWrapper<Ability>, 'can' | 'canBulk'>;
    organizationUuid: string;
    isAnalyticsProjectEnabled: () => boolean;
}): T[] => {
    const accessResults = ability.canBulk(
        'view',
        projects.map((project) =>
            subject('Project', {
                organizationUuid,
                projectUuid: project.projectUuid,
                metadata: {
                    projectUuid: project.projectUuid,
                    projectName: project.name,
                },
            }),
        ),
    );

    const analyticsEnabled =
        projects.some(
            (project) => project.provisioningSource === 'analytics',
        ) && isAnalyticsProjectEnabled();

    return projects.filter(
        (project, index) =>
            accessResults[index] &&
            (project.provisioningSource !== 'analytics' ||
                (analyticsEnabled &&
                    (ability.can(
                        'manage',
                        subject('Organization', { organizationUuid }),
                    ) ||
                        ability.can(
                            'view',
                            subject('SystemAnalytics', {
                                organizationUuid,
                                projectUuid: project.projectUuid,
                            }),
                        )))),
    );
};
