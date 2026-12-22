import { Stack } from '@mantine/core';
import { type FC } from 'react';
import useApp from '../../../providers/App/useApp';
import {
    SettingRow,
    SettingsSection,
} from '../../common/Settings/SettingLayout';
import { SettingsCard } from '../../common/Settings/SettingsCard';
import { SignOutAllUsersButton } from './SignOutAllUsersButton';
import UsersTable from './UsersTable';

const UsersView: FC = () => {
    const { user } = useApp();
    const canSignOutAllUsers =
        user.data?.ability?.can('manage', 'OrganizationMemberProfile') ?? false;

    return (
        <Stack gap="xl">
            <UsersTable />
            {canSignOutAllUsers && (
                <SettingsSection label="Danger zone" description={null}>
                    <SettingsCard>
                        <SettingRow
                            title="Sign out all users"
                            description="Sign everyone in your organization, including you, out of all browser sessions. Use this if you think accounts in your organization are at risk."
                            control={<SignOutAllUsersButton />}
                        />
                    </SettingsCard>
                </SettingsSection>
            )}
        </Stack>
    );
};

export default UsersView;
