import { Button, Text } from '@mantine/core';
import { IconLogout } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { useSignOutAllOrganizationMembersMutation } from '../../../hooks/useOrganizationSignOut';
import MantineIcon from '../../common/MantineIcon';
import MantineModal from '../../common/MantineModal';

export const SignOutAllUsersButton: FC = () => {
    const [opened, setOpened] = useState(false);
    const { mutate: signOutAll, isLoading } =
        useSignOutAllOrganizationMembersMutation();

    return (
        <>
            <Button
                size="xs"
                variant="default"
                leftSection={<MantineIcon icon={IconLogout} />}
                onClick={() => setOpened(true)}
            >
                Sign out all users
            </Button>
            <MantineModal
                opened={opened}
                onClose={() => setOpened(false)}
                title="Sign out all users?"
                icon={IconLogout}
                confirmLabel="Sign out all users"
                onConfirm={() => signOutAll()}
                confirmLoading={isLoading}
                size="md"
            >
                <Text fz="sm">
                    Everyone in your organization is signed out of every browser
                    and device, including you. Personal access tokens keep
                    working.
                </Text>
            </MantineModal>
        </>
    );
};
