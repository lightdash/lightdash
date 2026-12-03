import { type SchedulerAndTargets } from '@lightdash/common';
import {
    ActionIcon,
    Group,
    Loader,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { IconPlus, IconSearch, IconX } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../../../components/common/MantineIcon';
import {
    FREQUENCY_LABEL,
    mapCronExpressionToFrequency,
} from '../../../../../components/CronInput/cronInputUtils';
import { useInfiniteScroll } from '../../../../../hooks/useInfiniteScroll';
import classes from './SchedulerDeliveryModal.module.css';
type Props = {
    schedulers: SchedulerAndTargets[];
    selectedUuid?: string;
    onSelect: (uuid: string) => void;
    noun: string;
    searchQuery?: string;
    onSearchQueryChange?: (value: string | undefined) => void;
    isFetching?: boolean;
    isFetchingNextPage?: boolean;
    hasMore?: boolean;
    fetchNextPage?: () => unknown;
    onCreate: () => void;
};
const noNextPage = () => undefined;
export const SchedulerListSidebar: FC<Props> = ({
    schedulers,
    selectedUuid,
    onSelect,
    noun,
    searchQuery,
    onSearchQueryChange,
    isFetching,
    isFetchingNextPage = false,
    hasMore = false,
    fetchNextPage = noNextPage,
    onCreate,
}) => {
    const { containerRef: scrollRef, onScroll } = useInfiniteScroll({
        fetchNextPage,
        isFetching: isFetchingNextPage,
        hasMore: hasMore,
    });

    return (
        <div className={classes.listSidebar}>
            {onSearchQueryChange && (
                <TextInput
                    size="xs"
                    placeholder="Search..."
                    leftSection={<MantineIcon icon={IconSearch} />}
                    rightSection={
                        isFetching ? (
                            <Loader size={12} />
                        ) : (
                            searchQuery && (
                                <ActionIcon
                                    onClick={() =>
                                        onSearchQueryChange(undefined)
                                    }
                                    variant="transparent"
                                    size="xs"
                                    color="ldGray.5"
                                >
                                    <MantineIcon icon={IconX} />
                                </ActionIcon>
                            )
                        )
                    }
                    value={searchQuery ?? ''}
                    onChange={(e) =>
                        onSearchQueryChange(e.currentTarget.value || undefined)
                    }
                />
            )}
            <div
                ref={scrollRef}
                className={classes.listItems}
                onScroll={onScroll}
            >
                {schedulers.map((scheduler) => (
                    <button
                        key={scheduler.schedulerUuid}
                        type="button"
                        className={
                            scheduler.schedulerUuid === selectedUuid
                                ? `${classes.listItem} ${classes.listItemActive}`
                                : classes.listItem
                        }
                        onClick={() => onSelect(scheduler.schedulerUuid)}
                    >
                        <span
                            className={`${classes.statusDot} ${
                                scheduler.enabled
                                    ? classes.statusDotActive
                                    : classes.statusDotPaused
                            }`}
                        />
                        <Stack gap={0} miw={0}>
                            <span className={classes.listItemName}>
                                {scheduler.name}
                            </span>
                            <span className={classes.listItemMeta}>
                                {
                                    FREQUENCY_LABEL[
                                        mapCronExpressionToFrequency(
                                            scheduler.cron,
                                        )
                                    ]
                                }
                                {!scheduler.enabled && ' · Paused'}
                            </span>
                        </Stack>
                    </button>
                ))}
                {schedulers.length === 0 && searchQuery && (
                    <Text size="sm" c="dimmed" ta="center" mt="md">
                        No results
                    </Text>
                )}
                {isFetchingNextPage && (
                    <Group justify="center" py="xs">
                        <Loader size="xs" />
                    </Group>
                )}
            </div>
            <button
                type="button"
                className={classes.newDeliveryButton}
                onClick={onCreate}
            >
                <MantineIcon
                    icon={IconPlus}
                    size="sm"
                    display="inline"
                    className={classes.inlineIcon}
                />
                New {noun}
            </button>
        </div>
    );
};
