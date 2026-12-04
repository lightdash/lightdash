import { DbtProjectType, JobStatusType } from '@lightdash/common';
import { Menu } from '@mantine/core';
import { IconHistory, IconRefresh } from '@tabler/icons-react';
import { type FC } from 'react';
import { Link } from 'react-router';
import MantineIcon from '../../components/common/MantineIcon';
import { useModelSourceCompileState } from '../../hooks/useModelSourceCompileState';
import { useProject } from '../../hooks/useProject';
import { useRefreshServer } from '../../hooks/useRefreshServer';
import { useAbilityContext } from '../../providers/Ability/useAbilityContext';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';

/** Menu items to recompile from the repository and see past compiles; nothing on a project deployed from the CLI. */
export const StudioRefreshItems: FC<{ projectUuid: string }> = ({
    projectUuid,
}) => {
    const { data: project } = useProject(projectUuid);
    const compileState = useModelSourceCompileState(projectUuid);
    const ability = useAbilityContext();
    const { mutate: refresh, isLoading } = useRefreshServer();
    const { activeJob } = useActiveJob();
    if (
        !project ||
        (project.dbtConnection.type === DbtProjectType.NONE &&
            compileState !== 'model_sources') ||
        project.dbtConnection.type === DbtProjectType.MANIFEST ||
        ability.cannot('manage', 'Job') ||
        ability.cannot('manage', 'CompileProject')
    )
        return null;
    const isRefreshing =
        isLoading ||
        activeJob?.jobStatus === JobStatusType.STARTED ||
        activeJob?.jobStatus === JobStatusType.RUNNING;
    const refreshesModels =
        compileState === 'model_sources' ||
        (project.dbtConnection.type === DbtProjectType.GITHUB &&
            project.dbtConnection.semanticLayer === 'lightdash');
    const label = refreshesModels ? 'Refresh models' : 'Refresh dbt';
    return (
        <>
            <Menu.Divider />
            <Menu.Item
                fz="xs"
                leftSection={<MantineIcon icon={IconRefresh} size={14} />}
                disabled={isRefreshing}
                onClick={() => refresh({ syncContent: false })}
            >
                {isRefreshing ? 'Refreshing' : label}
            </Menu.Item>
            <Menu.Item
                fz="xs"
                component={Link}
                to={`/generalSettings/projectManagement/${projectUuid}/compilationHistory`}
                leftSection={<MantineIcon icon={IconHistory} size={14} />}
            >
                Compilation history
            </Menu.Item>
        </>
    );
};
