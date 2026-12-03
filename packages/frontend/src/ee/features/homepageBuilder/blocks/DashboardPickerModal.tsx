import {
    ContentType,
    type SpaceSummary,
    type SummaryContent,
} from '@lightdash/common';
import {
    Box,
    Button,
    Group,
    Skeleton,
    Stack,
    Text,
    TextInput,
    UnstyledButton,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconCheck, IconLock, IconSearch } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { DashboardIcon } from '../../../../components/common/ContentIcons';
import MantineIcon from '../../../../components/common/MantineIcon';
import MantineModal from '../../../../components/common/MantineModal';
import { useInfiniteContent } from '../../../../hooks/useContent';
import classes from './blockStyles.module.css';
import { SpaceBrowser } from './SpaceBrowser';

const PAGE_SIZE = 50;

/**
 * Who will see a dashboard block, said only when it is not everyone: a
 * viewer without access to the dashboard's space gets no block at all.
 */
export const DashboardAccessNote: FC<{
    space: Pick<SpaceSummary, 'name' | 'inheritsFromOrgOrProject'> | undefined;
}> = ({ space }) => {
    if (!space || space.inheritsFromOrgOrProject) return null;
    return (
        <Group gap={6} wrap="nowrap" c="dimmed">
            <MantineIcon icon={IconLock} size={14} />
            <Text size="xs">
                Only people with access to the {space.name} space will see this
                dashboard on the homepage.
            </Text>
        </Group>
    );
};

const byLastUpdated = (a: SummaryContent, b: SummaryContent) =>
    new Date(b.lastUpdatedAt ?? 0).getTime() -
    new Date(a.lastUpdatedAt ?? 0).getTime();

const DashboardList: FC<{
    projectUuid: string;
    spaceUuid: string | null;
    search: string;
    currentDashboardUuid: string | null;
    onPick: (dashboardUuid: string) => void;
}> = ({ projectUuid, spaceUuid, search, currentDashboardUuid, onPick }) => {
    // No previous results kept: a stale row would pick the wrong dashboard
    const {
        data,
        isFetching,
        isError,
        hasNextPage,
        fetchNextPage,
        isFetchingNextPage,
    } = useInfiniteContent({
        projectUuids: [projectUuid],
        spaceUuids: spaceUuid ? [spaceUuid] : undefined,
        contentTypes: [ContentType.DASHBOARD],
        search: search.length > 0 ? search : undefined,
        pageSize: PAGE_SIZE,
    });
    const dashboards = (data?.pages ?? [])
        .flatMap((page) => page.data)
        .sort(byLastUpdated);

    if (isFetching && dashboards.length === 0) {
        return (
            <Stack gap={4} p="xs">
                <Skeleton h={24} />
                <Skeleton h={24} />
                <Skeleton h={24} />
            </Stack>
        );
    }
    if (isError) {
        return (
            <Text size="sm" c="dimmed" p="sm">
                Could not load dashboards. Try again.
            </Text>
        );
    }
    if (dashboards.length === 0) {
        return (
            <Text size="sm" c="dimmed" p="sm">
                {spaceUuid
                    ? 'This space has no dashboards.'
                    : 'No dashboards match your search.'}
            </Text>
        );
    }
    return (
        <Stack gap={2}>
            {dashboards.map((dashboard) => (
                <UnstyledButton
                    key={dashboard.uuid}
                    w="100%"
                    className={classes.pickerRow}
                    onClick={() => onPick(dashboard.uuid)}
                >
                    <Group gap="sm" wrap="nowrap">
                        <MantineIcon icon={DashboardIcon} color="dimmed" />
                        <Text size="sm" fw={500} flex={1} truncate>
                            {dashboard.name}
                        </Text>
                        {/* Across spaces, the space is what tells two apart */}
                        {spaceUuid === null ? (
                            <Text size="xs" c="dimmed" truncate maw={200}>
                                {dashboard.space?.name}
                            </Text>
                        ) : null}
                        {dashboard.uuid === currentDashboardUuid ? (
                            <MantineIcon icon={IconCheck} />
                        ) : null}
                    </Group>
                </UnstyledButton>
            ))}
            {hasNextPage ? (
                <Button
                    variant="subtle"
                    size="xs"
                    w="fit-content"
                    loading={isFetchingNextPage}
                    onClick={() => void fetchNextPage()}
                >
                    Load more
                </Button>
            ) : null}
        </Stack>
    );
};

type Props = {
    opened: boolean;
    onClose: () => void;
    projectUuid: string;
    currentDashboardUuid: string | null;
    /** Opens on the space of the dashboard already picked. */
    initialSpaceUuid: string | null;
    onPick: (dashboardUuid: string) => void;
};

const DashboardPicker: FC<Omit<Props, 'opened' | 'onClose'>> = ({
    projectUuid,
    currentDashboardUuid,
    initialSpaceUuid,
    onPick,
}) => {
    const [selectedSpaceUuid, setSelectedSpaceUuid] =
        useState(initialSpaceUuid);
    const [search, setSearch] = useState('');
    const [debouncedSearch] = useDebouncedValue(search.trim(), 300);

    return (
        <Stack gap="sm">
            <TextInput
                placeholder="Search all dashboards…"
                leftSection={<MantineIcon icon={IconSearch} />}
                value={search}
                onChange={(e) => setSearch(e.currentTarget.value)}
            />
            <Box h="min(60vh, 560px)">
                {debouncedSearch.length > 0 ? (
                    <Box h="100%" className={classes.pickerScrollList}>
                        <DashboardList
                            projectUuid={projectUuid}
                            spaceUuid={null}
                            search={debouncedSearch}
                            currentDashboardUuid={currentDashboardUuid}
                            onPick={onPick}
                        />
                    </Box>
                ) : (
                    <SpaceBrowser
                        projectUuid={projectUuid}
                        selectedSpaceUuid={selectedSpaceUuid}
                        onSelectSpace={setSelectedSpaceUuid}
                        emptyHint="Pick a space on the left to see its dashboards."
                    >
                        {(space) => (
                            <Stack gap="xs">
                                <DashboardAccessNote space={space} />
                                <DashboardList
                                    key={space.uuid}
                                    projectUuid={projectUuid}
                                    spaceUuid={space.uuid}
                                    search=""
                                    currentDashboardUuid={currentDashboardUuid}
                                    onPick={onPick}
                                />
                            </Stack>
                        )}
                    </SpaceBrowser>
                )}
            </Box>
        </Stack>
    );
};

export const DashboardPickerModal: FC<Props> = ({
    opened,
    onClose,
    ...pickerProps
}) => (
    <MantineModal
        opened={opened}
        onClose={onClose}
        title="Pick a dashboard"
        size="xl"
        cancelLabel={false}
    >
        {/* Mounted per open, so search and the open space start fresh */}
        {opened ? <DashboardPicker {...pickerProps} /> : null}
    </MantineModal>
);
