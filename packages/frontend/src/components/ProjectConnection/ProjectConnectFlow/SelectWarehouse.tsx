import { subject } from '@casl/ability';
import { ProjectType } from '@lightdash/common';
import { Alert, Stack, Text, SimpleGrid } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { type FC } from 'react';
import { useOrganization } from '../../../hooks/organization/useOrganization';
import useApp from '../../../providers/App/useApp';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import MantineIcon from '../../common/MantineIcon';
import { ProjectCreationCard } from '../../common/Settings/SettingsCard';
import { useIsWarehouseTypeOffered } from '../useIsWarehouseTypeOffered';
import OnboardingButton from './common/OnboardingButton';
import { OnboardingConnectTitle } from './common/OnboardingTitle';
import OnboardingWrapper from './common/OnboardingWrapper';
import InviteExpertFooter from './InviteExpertFooter';
import { OtherWarehouse, type SelectedWarehouse } from './types';
import { getWarehouseIcon, WarehouseTypeLabels } from './utils';

interface SelectWarehouseProps {
    isCreatingFirstProject: boolean;
    onSelect: (warehouse: SelectedWarehouse) => void;
}

const SelectWarehouse: FC<SelectWarehouseProps> = ({
    isCreatingFirstProject,
    onSelect,
}) => {
    const { user } = useApp();
    const { data: organization } = useOrganization();
    const { track } = useTracking();
    const { isWarehouseTypeOffered } = useIsWarehouseTypeOffered();

    const canCreateProject = user.data?.ability?.can(
        'create',
        subject('Project', {
            organizationUuid: organization?.organizationUuid,
            type: ProjectType.DEFAULT,
        }),
    );

    const canInviteUsers = user.data?.ability?.can(
        'manage',
        subject('OrganizationMemberProfile', {
            organizationUuid: organization?.organizationUuid,
        }),
    );

    return (
        <OnboardingWrapper>
            <ProjectCreationCard>
                <Stack>
                    <OnboardingConnectTitle
                        isCreatingFirstProject={isCreatingFirstProject}
                    />

                    {canCreateProject === false && (
                        <Alert
                            icon={<MantineIcon icon={IconAlertTriangle} />}
                            color="yellow"
                            ta="left"
                        >
                            You don't have permission to create new projects.
                            Contact your Lightdash administrator to request
                            project creation access or to have a project
                            assigned to you.
                        </Alert>
                    )}

                    <Text c="dimmed">Select your warehouse:</Text>

                    <SimpleGrid cols={2} spacing="sm">
                        {WarehouseTypeLabels.filter(
                            (item) =>
                                item.key === OtherWarehouse.Other ||
                                isWarehouseTypeOffered(item.key),
                        ).map((item) => (
                            <OnboardingButton
                                key={item.key}
                                leftIcon={getWarehouseIcon(item.key)}
                                onClick={
                                    canCreateProject === false
                                        ? undefined
                                        : () => {
                                              track({
                                                  name: EventName.ONBOARDING_WAREHOUSE_SELECTED,
                                                  properties: {
                                                      organizationId:
                                                          organization?.organizationUuid ??
                                                          null,
                                                      warehouse: item.key,
                                                      tier:
                                                          item.key ===
                                                          OtherWarehouse.Other
                                                              ? 'other'
                                                              : 'all',
                                                      onboardingFlow: 'legacy',
                                                  },
                                              });
                                              onSelect(item.key);
                                          }
                                }
                                data-unavailable={
                                    canCreateProject === false || undefined
                                }
                            >
                                {item.label}
                            </OnboardingButton>
                        ))}
                    </SimpleGrid>
                </Stack>
            </ProjectCreationCard>

            {canInviteUsers && <InviteExpertFooter />}
        </OnboardingWrapper>
    );
};

export default SelectWarehouse;
