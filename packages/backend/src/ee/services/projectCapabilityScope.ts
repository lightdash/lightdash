import { NotFoundError, type SessionUser } from '@lightdash/common';
import type { ProjectModel } from '../../models/ProjectModel/ProjectModel';

export const getProjectCapabilityScope = async (
    projectModel: Pick<ProjectModel, 'getSummary'>,
    user: Pick<SessionUser, 'organizationUuid'>,
    projectUuid: string,
) => {
    if (!user.organizationUuid || !projectUuid) return null;

    const project = await projectModel
        .getSummary(projectUuid)
        .catch((error: unknown) => {
            if (error instanceof NotFoundError) return null;
            throw error;
        });

    if (project?.organizationUuid !== user.organizationUuid) return null;
    return { organizationUuid: project.organizationUuid, projectUuid };
};
