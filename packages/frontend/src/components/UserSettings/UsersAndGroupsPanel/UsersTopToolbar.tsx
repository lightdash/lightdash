import {
    ActionIcon,
    Group,
    TextInput,
    Tooltip,
    useMantineTheme,
    type GroupProps,
} from '@mantine/core';
import { IconSearch, IconX } from '@tabler/icons-react';
import { memo, type FC } from 'react';
import MantineIcon from '../../common/MantineIcon';
import { SignOutAllUsersButton } from './SignOutAllUsersButton';

type UsersTopToolbarProps = GroupProps & {
    search: string;
    setSearch: (value: string) => void;
    canSignOutAllUsers?: boolean;
};

export const UsersTopToolbar: FC<UsersTopToolbarProps> = memo(
    ({ search, setSearch, canSignOutAllUsers = false, ...props }) => {
        const theme = useMantineTheme();

        return (
            <Group
                justify="space-between"
                p={`${theme.spacing.sm} ${theme.spacing.md}`}
                wrap="nowrap"
                {...props}
            >
                <Group gap="xs" wrap="nowrap" flex={1} miw={0}>
                    <Tooltip label="Search by name, email, or role">
                        <TextInput
                            data-testid="org-users-search-input"
                            size="xs"
                            type="search"
                            aria-label="Search users by name, email, or role"
                            variant="default"
                            placeholder="Search users by name, email, or role"
                            value={search ?? ''}
                            leftSection={
                                <MantineIcon
                                    size="md"
                                    color="dimmed"
                                    icon={IconSearch}
                                />
                            }
                            onChange={(e) => setSearch(e.target.value)}
                            rightSection={
                                search && (
                                    <ActionIcon
                                        aria-label="Clear search"
                                        onClick={() => setSearch('')}
                                        variant="transparent"
                                        size="xs"
                                        color="ldGray.5"
                                    >
                                        <MantineIcon icon={IconX} />
                                    </ActionIcon>
                                )
                            }
                            miw={{ base: 0, sm: 350 }}
                            w={{ base: '100%', sm: 'auto' }}
                            maw={400}
                        />
                    </Tooltip>
                </Group>
                {canSignOutAllUsers && <SignOutAllUsersButton />}
            </Group>
        );
    },
);

UsersTopToolbar.displayName = 'UsersTopToolbar';
