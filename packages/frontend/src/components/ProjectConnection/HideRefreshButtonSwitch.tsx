import {
    DbtProjectType,
    WarehouseTypes,
    type CreateWarehouseCredentials,
} from '@lightdash/common';
import { Switch } from '@mantine/core';
import { type FC } from 'react';
import useToaster from '../../hooks/toaster/useToaster';
import { useProject, useUpdateMutation } from '../../hooks/useProject';
import { warehouseDefaultValues } from './WarehouseForms/defaultValues';

export const HideRefreshButtonSwitch: FC<{
    projectUuid: string;
    disabled: boolean;
}> = ({ projectUuid, disabled }) => {
    const { data: project } = useProject(projectUuid);
    const { showToastSuccess } = useToaster();
    const { mutate, isLoading, variables } = useUpdateMutation(projectUuid, {
        quietJob: true,
    });
    const dbtConnection = project?.dbtConnection;
    if (
        !project ||
        !dbtConnection ||
        dbtConnection.type !== DbtProjectType.NONE
    )
        return null;
    const pending =
        isLoading && variables?.dbtConnection.type === DbtProjectType.NONE
            ? variables.dbtConnection.hideRefreshButton
            : undefined;
    const warehouseType =
        project.warehouseConnection?.type || WarehouseTypes.SNOWFLAKE;

    return (
        <Switch
            label="Hide refresh button in the app"
            description="Hides the refresh button on the explore page."
            checked={pending ?? dbtConnection.hideRefreshButton ?? false}
            disabled={disabled || isLoading}
            onChange={(event) =>
                mutate(
                    {
                        name: project.name,
                        dbtConnection: {
                            ...dbtConnection,
                            hideRefreshButton: event.currentTarget.checked,
                        },
                        warehouseConnection: {
                            ...warehouseDefaultValues[warehouseType],
                            ...project.warehouseConnection,
                        } as CreateWarehouseCredentials,
                        dbtVersion: project.dbtVersion,
                    },
                    {
                        onSuccess: () =>
                            showToastSuccess({ title: 'Setting saved' }),
                    },
                )
            }
        />
    );
};
