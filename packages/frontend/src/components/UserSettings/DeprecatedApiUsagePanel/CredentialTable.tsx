import { type DeprecatedApiUsageCredential } from '@lightdash/common';
import { Group, Text } from '@mantine/core';
import { useEffect, useMemo, type FC } from 'react';
import { useInfiniteScroll } from '../../../hooks/useInfiniteScroll';
import {
    ContentTable,
    useContentTable,
    type ContentTableColumnDef,
} from '../../common/ContentTable';
import { type DeprecatedApiUsageTableProps } from './types';
import {
    CallCount,
    ClientCell,
    CredentialIdentity,
    LastSeen,
    OwnerCell,
} from './UsageCells';
import { fromTableSorting, TABLE_MAX_HEIGHT, toTableSorting } from './utils';

type Row = DeprecatedApiUsageCredential;

const RIGHT_ALIGNED = { ta: 'right' };

const CredentialTable: FC<DeprecatedApiUsageTableProps> = ({
    rows,
    totalResults,
    hasNextPage,
    fetchNextPage,
    listKey,
    now,
    isLoading,
    isFetching,
    sort,
    onSortChange,
    selectedId,
    onSelect,
    topToolbar,
    emptyState,
}) => {
    const { containerRef, onScroll, scrollToTop } = useInfiniteScroll({
        fetchNextPage,
        isFetching,
        hasMore: hasNextPage,
    });

    useEffect(() => {
        scrollToTop();
    }, [listKey, scrollToTop]);

    const columns = useMemo<ContentTableColumnDef<Row>[]>(
        () => [
            {
                id: 'credential',
                header: 'Credential',
                enableSorting: false,
                size: 230,
                Cell: ({ row: { original } }) => (
                    <CredentialIdentity credential={original} />
                ),
            },
            {
                id: 'owner',
                header: 'Owner',
                enableSorting: false,
                size: 160,
                Cell: ({ row: { original } }) => (
                    <OwnerCell credential={original} />
                ),
            },
            {
                id: 'client',
                header: 'Client',
                enableSorting: false,
                size: 150,
                Cell: ({ row: { original } }) => (
                    <ClientCell client={original.lastClient} />
                ),
            },
            {
                id: 'endpoints',
                header: 'Endpoints',
                enableSorting: false,
                size: 104,
                mantineTableHeadCellProps: RIGHT_ALIGNED,
                mantineTableBodyCellProps: RIGHT_ALIGNED,
                Cell: ({ row: { original } }) => (
                    <Text fz="sm">
                        {original.endpointCount.toLocaleString()}
                    </Text>
                ),
            },
            {
                id: 'calls',
                accessorFn: (row) => row.callCount,
                header: 'Calls',
                size: 96,
                mantineTableHeadCellProps: RIGHT_ALIGNED,
                mantineTableBodyCellProps: RIGHT_ALIGNED,
                Cell: ({ row: { original } }) => (
                    <CallCount
                        current={original.callCount}
                        previous={original.previousPeriodCallCount}
                    />
                ),
            },
            {
                id: 'lastSeen',
                accessorFn: (row) => row.lastSeenAt,
                header: 'Last called',
                size: 140,
                mantineTableHeadCellProps: RIGHT_ALIGNED,
                mantineTableBodyCellProps: RIGHT_ALIGNED,
                Cell: ({ row: { original } }) => (
                    <LastSeen date={original.lastSeenAt} now={now} />
                ),
            },
        ],
        [now],
    );

    const table = useContentTable({
        columns,
        data: rows,
        getRowId: (row) => row.credentialId,
        enableColumnResizing: false,
        enablePagination: false,
        enableMultiSort: false,
        manualSorting: true,
        onSortingChange: (updater) =>
            onSortChange(
                fromTableSorting(
                    typeof updater === 'function'
                        ? updater(toTableSorting(sort))
                        : updater,
                ),
            ),
        state: {
            sorting: toTableSorting(sort),
            isLoading,
            showProgressBars: isFetching,
        },
        emptyState: { entityName: 'credentials', ...emptyState },
        mantineTableContainerProps: {
            ref: containerRef,
            mah: TABLE_MAX_HEIGHT,
            onScroll,
        },
        mantineTableProps: { highlightOnHover: true },
        mantineTableBodyRowProps: ({ row: { original } }) => ({
            onClick: () => onSelect(original),
            'data-selected': original.credentialId === selectedId || undefined,
        }),
        renderTopToolbar: () => topToolbar,
        renderBottomToolbar: () =>
            rows.length > 0 ? (
                <Group justify="center" px="md" py="sm">
                    <Text fz="xs" c="dimmed">
                        {hasNextPage
                            ? `Scroll for more credentials (${rows.length.toLocaleString()} of ${totalResults.toLocaleString()} loaded)`
                            : `All ${totalResults.toLocaleString()} credentials loaded`}
                    </Text>
                </Group>
            ) : null,
    });

    return <ContentTable table={table} />;
};

export default CredentialTable;
