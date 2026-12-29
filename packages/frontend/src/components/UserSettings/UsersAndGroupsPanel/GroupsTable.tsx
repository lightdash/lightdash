import {
    isGroupWithMembers,
    type GroupSort,
    type GroupWithMembers,
} from '@lightdash/common';
import {
    Badge,
    Box,
    Group,
    Stack,
    Text,
    Tooltip,
    useMantineTheme,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconTextCaption, IconUserCode, IconUsers } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type FC } from 'react';
import { useInfiniteScroll } from '../../../hooks/useInfiniteScroll';
import { useInfiniteOrganizationGroups } from '../../../hooks/useOrganizationGroups';
import useApp from '../../../providers/App/useApp';
import {
    ContentTable,
    useContentTable,
    type ContentTableColumnDef,
    type ContentTableSortingState,
    type ContentTableVirtualizer,
} from '../../common/ContentTable';
import MantineIcon from '../../common/MantineIcon';
import { getServiceAccountLabel } from '../UserAttributesPanel/assigneeOptions';
import { formatGroupMemberCounts } from './groupMemberCounts';
import GroupsActionMenu from './GroupsActionMenu';
import { GroupsTopToolbar } from './GroupsTopToolbar';
import tableClasses from './UsersAndGroupsTable.module.css';

const fetchSize = 50;
const GROUP_MEMBERS_PER_PAGE = 2000;

interface GroupsTableProps {
    onEditGroup: (group: GroupWithMembers) => void;
}

const GroupsTable: FC<GroupsTableProps> = ({ onEditGroup }) => {
    const theme = useMantineTheme();
    const { user: activeUser } = useApp();
    const rowVirtualizerInstanceRef =
        useRef<ContentTableVirtualizer<HTMLDivElement, HTMLTableRowElement>>(
            null,
        );

    const [search, setSearch] = useState('');
    const [sorting, setSorting] = useState<ContentTableSortingState>([]);

    // Debounce search to avoid too many API calls
    const debouncedSearch = useMemo(() => {
        return { search };
    }, [search]);

    const [debouncedSearchValue] = useDebouncedValue(debouncedSearch, 300);

    const sort = useMemo<GroupSort | undefined>(
        () =>
            sorting[0]?.id === 'name'
                ? {
                      sortBy: 'name',
                      sortDirection: sorting[0].desc ? 'desc' : 'asc',
                  }
                : undefined,
        [sorting],
    );

    // Use infinite query for pagination
    const { data, fetchNextPage, hasNextPage, isError, isFetching, isLoading } =
        useInfiniteOrganizationGroups({
            searchInput: debouncedSearchValue.search,
            includeMembers: GROUP_MEMBERS_PER_PAGE,
            pageSize: fetchSize,
            sort,
        });

    const flatData = useMemo<GroupWithMembers[]>(
        () =>
            data?.pages
                .flatMap((page) => page.data)
                .filter(isGroupWithMembers) ?? [],
        [data],
    );

    const totalDBRowCount = data?.pages?.[0]?.pagination?.totalResults ?? 0;
    const totalFetched = flatData.length;

    const {
        containerRef: tableContainerRef,
        onScroll,
        scrollToTop,
    } = useInfiniteScroll({
        fetchNextPage,
        isFetching,
        hasMore: totalFetched < totalDBRowCount,
        threshold: 400,
    });

    // Scroll to top when search or sorting changes
    useEffect(() => {
        scrollToTop();
    }, [debouncedSearchValue, sort, scrollToTop]);

    const canManageGroups =
        activeUser.data?.ability?.can('manage', 'Group') ?? false;

    const columns: ContentTableColumnDef<GroupWithMembers>[] = useMemo(
        () => [
            {
                accessorKey: 'name',
                header: 'Group',
                enableSorting: true,
                size: 260,
                Header: ({ column }) => (
                    <Group gap="two">
                        <MantineIcon icon={IconTextCaption} color="dimmed" />
                        {column.columnDef.header}
                    </Group>
                ),
                Cell: ({ row }) => {
                    const group = row.original;
                    return (
                        <Stack gap="xxs">
                            <Text fw={600} fz="sm">
                                {group.name}
                            </Text>
                            {group.members.length > 0 && (
                                <Text fz="xs" c="dimmed">
                                    {formatGroupMemberCounts(group.members)}
                                </Text>
                            )}
                        </Stack>
                    );
                },
            },
            {
                accessorKey: 'members',
                header: 'Members',
                enableSorting: false,
                size: 400,
                Header: ({ column }) => (
                    <Group gap="two">
                        <MantineIcon icon={IconUsers} color="dimmed" />
                        {column.columnDef.header}
                    </Group>
                ),
                Cell: ({ row }) => {
                    const group = row.original;
                    return group?.members.length > 0 ? (
                        <Group
                            gap="xxs"
                            maw={400}
                            mah={55}
                            className={tableClasses.members}
                        >
                            {group.members.map((member) => {
                                const badge = (
                                    <Badge
                                        key={member.userUuid}
                                        variant="filled"
                                        color="ldGray.2"
                                        radius="xs"
                                        px="xxs"
                                        leftSection={
                                            member.isInternal && (
                                                <MantineIcon
                                                    icon={IconUserCode}
                                                    aria-hidden={false}
                                                    role="img"
                                                    aria-label="Service account"
                                                    size={14}
                                                    color="dimmed"
                                                />
                                            )
                                        }
                                    >
                                        <Text fz="xs" fw={400}>
                                            {member.isInternal
                                                ? getServiceAccountLabel(
                                                      member.firstName,
                                                  )
                                                : member.email}
                                        </Text>
                                    </Badge>
                                );
                                return member.isInternal ? (
                                    <Tooltip
                                        key={member.userUuid}
                                        label="Service account. Gets this group's user attributes. Its access doesn't change."
                                    >
                                        {badge}
                                    </Tooltip>
                                ) : (
                                    badge
                                );
                            })}
                        </Group>
                    ) : (
                        <Text fz="sm" c="dimmed" fs="italic">
                            No members
                        </Text>
                    );
                },
            },
            {
                id: 'actions',
                header: '',
                enableSorting: false,
                size: 50,
                Cell: ({ row }) => {
                    const group = row.original;
                    const disabled = !canManageGroups || flatData.length < 1;

                    return (
                        <Box
                            component="div"
                            onClick={(e: React.MouseEvent<HTMLDivElement>) => {
                                e.stopPropagation();
                                e.preventDefault();
                            }}
                        >
                            <GroupsActionMenu
                                group={group}
                                disabled={disabled}
                                onEdit={onEditGroup}
                            />
                        </Box>
                    );
                },
            },
        ],
        [canManageGroups, flatData.length, onEditGroup],
    );

    const table = useContentTable({
        columns,
        data: flatData,
        enableColumnResizing: false,
        enablePagination: false,
        enableSorting: true,
        manualSorting: true,
        onSortingChange: setSorting,
        enableRowVirtualization: true,
        enableTopToolbar: true,
        mantineTableContainerProps: {
            ref: tableContainerRef,
            mah: 'calc(100dvh - 420px)',
            onScroll,
        },
        mantineTableProps: {
            highlightOnHover: true,
            withColumnBorders: Boolean(flatData.length),
        },
        mantineTableHeadCellProps: { px: 'xl' },
        mantineTableBodyCellProps: { py: 'md', px: 'xl' },
        renderTopToolbar: () => (
            <GroupsTopToolbar search={search} setSearch={setSearch} />
        ),
        renderBottomToolbar: () => (
            <Box
                p={`${theme.spacing.sm} ${theme.spacing.xl} ${theme.spacing.md} ${theme.spacing.xl}`}
                fz="xs"
                fw={500}
                className={tableClasses.bottomToolbar}
            >
                {isFetching ? (
                    <Text fz="xs">Loading more...</Text>
                ) : (
                    <Group gap="two">
                        <Text fz="xs">
                            {hasNextPage
                                ? 'Scroll for more groups'
                                : 'All groups loaded'}
                        </Text>
                        <Text fz="xs" fw={400} c="dimmed">
                            {hasNextPage
                                ? `(${totalFetched} of ${totalDBRowCount} loaded)`
                                : `(${totalFetched})`}
                        </Text>
                    </Group>
                )}
            </Box>
        ),
        rowVirtualizerInstanceRef,
        rowVirtualizerProps: { estimateSize: () => 64, overscan: 10 },
        state: {
            sorting,
            isLoading,
            showAlertBanner: isError,
            showProgressBars: isFetching,
            density: 'md',
        },
    });

    return <ContentTable table={table} />;
};

export default GroupsTable;
