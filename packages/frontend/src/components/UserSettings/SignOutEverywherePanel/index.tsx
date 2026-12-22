import { Button, Group } from '@mantine/core';
import { IconLogout } from '@tabler/icons-react';
import { type FC } from 'react';
import { useSignOutEverywhereMutation } from '../../../hooks/user/useSignOutEverywhereMutation';
import MantineIcon from '../../common/MantineIcon';

export const SignOutEverywherePanel: FC = () => {
    const { mutate: signOutEverywhere, isLoading } =
        useSignOutEverywhereMutation();

    return (
        <Group justify="flex-end">
            <Button
                variant="outline"
                leftSection={<MantineIcon icon={IconLogout} />}
                loading={isLoading}
                onClick={() => signOutEverywhere()}
            >
                Sign out everywhere
            </Button>
        </Group>
    );
};
