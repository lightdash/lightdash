import { Button, Text } from '@mantine/core';
import { IconLogout } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { useSignOutAllOrganizationMembersMutation } from '../../../hooks/useOrganizationSignOut';
import MantineModal from '../../common/MantineModal';

export const SignOutAllUsersButton: FC = () => {
    const [opened, setOpened] = useState(false);
    const { mutate: signOutAll, isLoading } =
        useSignOutAllOrganizationMembersMutation();

    return (
        <>
            <Button
                variant="outline"
                color="red"
                onClick={() => setOpened(true)}
            >
                Sign out all users
            </Button>
            <MantineModal
                opened={opened}
                onClose={() => (!isLoading ? setOpened(false) : undefined)}
                role="alertdialog"
                title="Sign out all users?"
                icon={IconLogout}
                cancelDisabled={isLoading}
                actions={
                    <Button
                        color="red"
                        onClick={() => signOutAll()}
                        loading={isLoading}
                    >
                        Sign out all users
                    </Button>
                }
                size="md"
            >
                <Text fz="sm">
                    Everyone in your organization, including you, is signed out
                    of all browser sessions and has to sign in again. Personal
                    access tokens keep working.
                </Text>
            </MantineModal>
        </>
    );
};
