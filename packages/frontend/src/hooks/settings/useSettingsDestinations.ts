import { subject } from '@casl/ability';
import useApp from '../../providers/App/useApp';
import { useActiveProjectUuid } from '../useActiveProject';
import { useProject } from '../useProject';
import { useProjectSettingsAccess } from './useProjectSettingsAccess';

type SettingsDestinations = {
    /** Null when the person has no settings to manage for this project. */
    projectSettingsUrl: string | null;
    /** Null when the person cannot manage the organization. */
    organizationSettingsUrl: string | null;
};

/** Where the navigation's Settings entry can take this person. */
export const useSettingsDestinations = (): SettingsDestinations => {
    const {
        user: { data: user },
    } = useApp();
    const { activeProjectUuid } = useActiveProjectUuid();
    const { data: project } = useProject(activeProjectUuid);
    const { projectSettingsAccess } = useProjectSettingsAccess(project);

    if (!user || !activeProjectUuid) {
        return { projectSettingsUrl: null, organizationSettingsUrl: null };
    }

    const canManageOrganization = user.ability.can(
        'update',
        subject('Organization', {
            organizationUuid: user.organizationUuid,
        }),
    );
    const projectSettingsUrl =
        projectSettingsAccess.type === 'none'
            ? null
            : project?.provisioningSource === 'analytics' &&
                projectSettingsAccess.type === 'full'
              ? '/generalSettings/lightdashAnalytics'
              : `/generalSettings/projectManagement/${activeProjectUuid}/${projectSettingsAccess.defaultPage}`;

    return {
        projectSettingsUrl,
        organizationSettingsUrl: canManageOrganization
            ? '/generalSettings/organization'
            : null,
    };
};
