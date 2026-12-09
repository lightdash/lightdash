import {
    useAiOrganizationAdminSettings,
    useUpdateAiOrganizationSettings,
} from '../../../hooks/useAiOrganizationSettings';
import { ProjectAccessSettingsCard } from './ProjectAccessSettingsCard';

export const McpProjectAccessSettingsCard = () => {
    const { data: settings } = useAiOrganizationAdminSettings();
    const { mutate: updateSettings, isLoading: isUpdatingSettings } =
        useUpdateAiOrganizationSettings();

    return (
        <ProjectAccessSettingsCard
            policy={settings?.mcpProjectAccess}
            settings={settings}
            disabled={isUpdatingSettings || settings?.mcpEnabled === false}
            ariaLabel="MCP project access"
            description="Choose which projects MCP clients can access. Users keep their normal project access in the app. With only selected projects, new projects stay unavailable to MCP clients until added here."
            emptySelectionWarning="MCP clients cannot access any projects until you select at least one project."
            onChange={(mcpProjectAccess) =>
                updateSettings({ mcpProjectAccess })
            }
        />
    );
};
