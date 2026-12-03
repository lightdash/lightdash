import {
    ContentType,
    type SpaceSummary,
    type SummaryContent,
} from '@lightdash/common';
import {
    Box,
    Button,
    Divider,
    Group,
    Loader,
    Skeleton,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconCheck, IconLock, IconSearch } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { DashboardIcon } from '../../../../components/common/ContentIcons';
import MantineIcon from '../../../../components/common/MantineIcon';
import MantineModal from '../../../../components/common/MantineModal';
import SpaceSelector from '../../../../components/common/SpaceSelector/SpaceSelector';
import { useInfiniteContent } from '../../../../hooks/useContent';
import { useSpaceSummaries } from '../../../../hooks/useSpaces';
import classes from './blockStyles.module.css';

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
    const { data, isFetching, hasNextPage, fetchNextPage, isFetchingNextPage } =
        useInfiniteContent(
            {
                projectUuids: [projectUuid],
                spaceUuids: spaceUuid ? [spaceUuid] : undefined,
                contentTypes: [ContentType.DASHBOARD],
                search: search.length > 0 ? search : undefined,
                pageSize: PAGE_SIZE,
            },
            { keepPreviousData: true },
        );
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
                <Group
                    key={dashboard.uuid}
                    gap="sm"
                    wrap="nowrap"
                    className={classes.pickerRow}
                    onClick={() => onPick(dashboard.uuid)}
                >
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
    const { data: spaces, isInitialLoading } = useSpaceSummaries(
        projectUuid,
        true,
    );
    const selectedSpace = spaces?.find(
        (space) => space.uuid === selectedSpaceUuid,
    );

    return (
        <Stack gap="sm">
            <TextInput
                placeholder="Search all dashboards…"
                leftSection={<MantineIcon icon={IconSearch} />}
                rightSection={isInitialLoading ? <Loader size="xs" /> : null}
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
                    <Group align="stretch" gap="md" wrap="nowrap" h="100%">
                        <Box w={320} className={classes.pickerScrollList}>
                            <SpaceSelector
                                projectUuid={projectUuid}
                                spaces={spaces}
                                selectedSpaceUuid={selectedSpaceUuid}
                                onSelectSpace={setSelectedSpaceUuid}
                                itemType={undefined}
                                isRootSelectionEnabled={false}
                            />
                        </Box>
                        <Divider orientation="vertical" />
                        <Stack
                            gap="xs"
                            flex={1}
                            miw={0}
                            className={classes.pickerScrollList}
                        >
                            {selectedSpace ? (
                                <>
                                    <DashboardAccessNote
                                        space={selectedSpace}
                                    />
                                    <DashboardList
                                        key={selectedSpace.uuid}
                                        projectUuid={projectUuid}
                                        spaceUuid={selectedSpace.uuid}
                                        search=""
                                        currentDashboardUuid={
                                            currentDashboardUuid
                                        }
                                        onPick={onPick}
                                    />
                                </>
                            ) : (
                                <Text size="sm" c="dimmed" p="sm">
                                    Pick a space on the left to see its
                                    dashboards.
                                </Text>
                            )}
                        </Stack>
                    </Group>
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
