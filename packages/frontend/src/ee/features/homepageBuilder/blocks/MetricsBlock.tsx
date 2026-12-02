import {
    calculateComparisonValue,
    applyCustomFormat,
    ComparisonFormatTypes,
    CustomFormatType,
    formatItemValue,
    getDefaultDateRangeFromInterval,
    MetricTotalComparisonType,
    TimeFrames,
    type HomepageMetricRef,
} from '@lightdash/common';
import {
    ActionIcon,
    Anchor,
    Box,
    Button,
    Card,
    ColorSwatch,
    Group,
    Loader,
    Skeleton,
    SegmentedControl,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { IconChartDots, IconHash, IconPlus, IconX } from '@tabler/icons-react';
import { useMemo, useState, type FC } from 'react';
import { Link } from 'react-router';
import MantineIcon from '../../../../components/common/MantineIcon';
import MantineModal from '../../../../components/common/MantineModal';
import {
    useMetric,
    useMetricsCatalog,
} from '../../../../features/metricsCatalog/hooks/useMetricsCatalog';
import {
    useRunMetricSeries,
    useRunMetricTotal,
} from '../../../../features/metricsCatalog/hooks/useRunMetricExplorerQuery';
import { useInfiniteScroll } from '../../../../hooks/useInfiniteScroll';
import { BlockHeader } from './BlockShell';
import classes from './blockStyles.module.css';
import MetricSparkline from './MetricSparkline';
import { isFavorableChange } from './metricTrend';
import { PageGrid, PageGridItem } from './PageGrid';
import { type BlockComponentProps, type BuildComponentProps } from './types';

const KPI_TIME_FRAME = TimeFrames.MONTH;

const MAX_METRICS = 4;

const MetricKpiCard: FC<{
    metricRef: HomepageMetricRef;
    projectUuid: string;
}> = ({ metricRef, projectUuid }) => {
    const dateRange = useMemo(
        () => getDefaultDateRangeFromInterval(KPI_TIME_FRAME),
        [],
    );
    const totalQuery = useRunMetricTotal({
        projectUuid,
        exploreName: metricRef.tableName,
        metricName: metricRef.metricName,
        timeFrame: KPI_TIME_FRAME,
        granularity: KPI_TIME_FRAME,
        comparisonType: MetricTotalComparisonType.PREVIOUS_PERIOD,
        dateRange,
        options: { retry: false },
    });

    const { data: metric } = useMetric({
        projectUuid,
        tableName: metricRef.tableName,
        metricName: metricRef.metricName,
    });
    const timeDimension = metric?.timeDimension ?? null;
    const granularity = timeDimension?.interval ?? TimeFrames.WEEK;
    const seriesDateRange = useMemo(
        () =>
            timeDimension
                ? getDefaultDateRangeFromInterval(granularity)
                : undefined,
        [timeDimension, granularity],
    );
    const seriesQuery = useRunMetricSeries({
        projectUuid,
        exploreName: metricRef.tableName,
        metricName: metricRef.metricName,
        granularity,
        dateRange: seriesDateRange,
        options: { enabled: !!timeDimension, retry: false },
    });

    const change = useMemo(() => {
        const value = totalQuery.data?.value;
        const compareValue = totalQuery.data?.comparisonValue;
        if (value && compareValue) {
            return calculateComparisonValue(
                Number(value),
                Number(compareValue),
                ComparisonFormatTypes.PERCENTAGE,
            );
        }
        return undefined;
    }, [totalQuery.data]);

    if (totalQuery.isInitialLoading) {
        return <Skeleton h={120} radius="md" />;
    }

    return (
        <Anchor
            component={Link}
            to={`/projects/${projectUuid}/metrics/peek/${metricRef.tableName}/${metricRef.metricName}`}
            underline="never"
            c="inherit"
        >
            <Box
                className={`${classes.hoverCard} ${classes.clickable} ${classes.kpiCard} ${classes.cardUnit1}`}
                p={12}
            >
                <div className={classes.kpiLabel}>
                    {totalQuery.data?.metric.label ?? metricRef.label}
                </div>
                {totalQuery.isError ? (
                    <Text size="sm" c="dimmed">
                        Couldn’t load this metric
                    </Text>
                ) : (
                    <>
                        <div className={classes.kpiValue}>
                            {totalQuery.data
                                ? formatItemValue(
                                      totalQuery.data.metric,
                                      totalQuery.data.value,
                                  )
                                : '-'}
                        </div>
                        {timeDimension &&
                            (seriesQuery.isInitialLoading ? (
                                <Skeleton h={30} my={3} radius="sm" />
                            ) : seriesQuery.data &&
                              seriesQuery.data.points.length > 0 ? (
                                <Box my={3}>
                                    <MetricSparkline
                                        points={seriesQuery.data.points}
                                        change={change}
                                        flipColors={metricRef.flipColors}
                                    />
                                </Box>
                            ) : null)}
                        <Group
                            gap={6}
                            wrap="nowrap"
                            className={classes.kpiFoot}
                        >
                            {change !== undefined && (
                                <span
                                    className={`${classes.kpiDelta} ${
                                        isFavorableChange(
                                            change,
                                            metricRef.flipColors,
                                        )
                                            ? classes.kpiDeltaUp
                                            : classes.kpiDeltaDown
                                    }`}
                                >
                                    {change >= 0 ? '↑' : '↓'}{' '}
                                    {applyCustomFormat(change, {
                                        round: 2,
                                        type: CustomFormatType.PERCENT,
                                    })}
                                </span>
                            )}
                            <Text size="xs" c="dimmed" truncate miw={0}>
                                {change === undefined
                                    ? 'Latest month with data'
                                    : 'vs prior month with data'}
                            </Text>
                        </Group>
                    </>
                )}
            </Box>
        </Anchor>
    );
};

const MetricsPickerModal: FC<{
    opened: boolean;
    onClose: () => void;
    projectUuid: string;
    selected: HomepageMetricRef[];
    atLimit: boolean;
    onAdd: (metricRef: HomepageMetricRef) => void;
}> = ({ opened, onClose, projectUuid, selected, atLimit, onAdd }) => {
    const [search, setSearch] = useState('');
    const [debouncedSearch] = useDebouncedValue(search, 300);
    const { data, fetchNextPage, hasNextPage, isFetching } = useMetricsCatalog({
        projectUuid: opened ? projectUuid : undefined,
        search: debouncedSearch.length >= 2 ? debouncedSearch : undefined,
        // Match the metrics catalog ordering so the most-used metrics surface first
        sortBy: 'chartUsage',
        sortDirection: 'desc',
        pageSize: 25,
    });
    const results = useMemo(
        () =>
            (data?.pages ?? [])
                .flatMap((page) => page.data)
                .filter(
                    (metric) =>
                        !selected.some(
                            (ref) =>
                                ref.tableName === metric.tableName &&
                                ref.metricName === metric.name,
                        ),
                ),
        [data, selected],
    );

    const { containerRef: scrollRef, onScroll } = useInfiniteScroll({
        fetchNextPage,
        isFetching,
        hasMore: hasNextPage ?? false,
    });

    return (
        <MantineModal
            opened={opened}
            onClose={onClose}
            title="Choose metrics"
            size="lg"
        >
            <Stack gap="sm">
                <TextInput
                    placeholder="Search metrics…"
                    value={search}
                    onChange={(e) => setSearch(e.currentTarget.value)}
                    rightSection={isFetching ? <Loader size="xs" /> : null}
                    disabled={atLimit}
                />
                {atLimit && (
                    <Text size="xs" c="dimmed">
                        You can show up to {MAX_METRICS} metrics. Remove one to
                        add another.
                    </Text>
                )}
                <Stack
                    gap={4}
                    mah={360}
                    className={classes.pickerScrollList}
                    ref={scrollRef}
                    onScroll={onScroll}
                >
                    {!atLimit &&
                        results.map((metric) => (
                            <Group
                                key={metric.catalogSearchUuid}
                                gap="sm"
                                wrap="nowrap"
                                p="xs"
                                className={classes.pickerRow}
                                onClick={() =>
                                    onAdd({
                                        tableName: metric.tableName,
                                        metricName: metric.name,
                                        label: metric.label ?? metric.name,
                                    })
                                }
                            >
                                <MantineIcon icon={IconHash} color="dimmed" />
                                <Box flex={1} miw={0}>
                                    <Text size="sm" fw={500} truncate>
                                        {metric.label ?? metric.name}
                                    </Text>
                                    <Text size="xs" c="dimmed">
                                        {metric.tableLabel ?? metric.tableName}
                                    </Text>
                                </Box>
                                <MantineIcon icon={IconPlus} color="dimmed" />
                            </Group>
                        ))}
                    {!atLimit && results.length === 0 && !isFetching && (
                        <Text size="sm" c="dimmed" p="sm">
                            No matching metrics.
                        </Text>
                    )}
                    {!atLimit && isFetching && (
                        <Group justify="center" p="xs">
                            <Loader size="xs" />
                        </Group>
                    )}
                </Stack>
            </Stack>
        </MantineModal>
    );
};

export const MetricsBlockView: FC<BlockComponentProps> = ({
    block,
    projectUuid,
    itemSpan,
}) => {
    if (block.type !== 'metrics' || block.config.items.length === 0) {
        return null;
    }
    return (
        <Stack gap={0}>
            <BlockHeader icon={IconChartDots} title={block.config.title} />
            <PageGrid itemSpan={itemSpan ?? null} elastic floor="unit">
                {block.config.items.map((metricRef) => (
                    <PageGridItem
                        key={`${metricRef.tableName}-${metricRef.metricName}`}
                    >
                        <MetricKpiCard
                            metricRef={metricRef}
                            projectUuid={projectUuid}
                        />
                    </PageGridItem>
                ))}
            </PageGrid>
        </Stack>
    );
};

export const MetricsBlockBuild: FC<BuildComponentProps> = ({
    block,
    projectUuid,
    onChange,
    itemSpan,
}) => {
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    if (block.type !== 'metrics') return null;

    const atLimit = block.config.items.length >= MAX_METRICS;

    return (
        <Stack gap={0}>
            <BlockHeader
                icon={IconChartDots}
                title={block.config.title}
                onTitleChange={(title) =>
                    onChange({ ...block, config: { ...block.config, title } })
                }
            />
            {block.config.items.length === 0 ? (
                <div className={classes.metricsEmpty}>
                    {[0, 1, 2].map((i) => (
                        <div key={i} className={classes.metricsGhost}>
                            <span />
                            <span />
                        </div>
                    ))}
                    <Button
                        className={classes.metricsEmptyCta}
                        variant="default"
                        size="xs"
                        leftSection={<MantineIcon icon={IconHash} />}
                        onClick={() => setIsPickerOpen(true)}
                    >
                        Choose metrics
                    </Button>
                </div>
            ) : (
                <PageGrid itemSpan={itemSpan ?? null}>
                    {block.config.items.map((metricRef) => (
                        <PageGridItem
                            key={`${metricRef.tableName}-${metricRef.metricName}`}
                        >
                            <Card p="sm" h="100%">
                                <Group
                                    gap="xs"
                                    wrap="nowrap"
                                    align="flex-start"
                                    justify="space-between"
                                >
                                    <Box flex={1} miw={0}>
                                        <Text size="sm" fw={500} truncate>
                                            {metricRef.label}
                                        </Text>
                                        <Text size="xs" c="dimmed" truncate>
                                            {metricRef.tableName}
                                        </Text>
                                        <Stack mt={6} gap={4}>
                                            <Text size="xs" c="dimmed">
                                                Show negative change as:
                                            </Text>
                                            <SegmentedControl
                                                size="xs"
                                                fullWidth
                                                aria-label={`Show negative change for ${metricRef.label} as`}
                                                value={
                                                    metricRef.flipColors
                                                        ? 'green'
                                                        : 'red'
                                                }
                                                data={[
                                                    {
                                                        value: 'red',
                                                        label: (
                                                            <Group
                                                                gap={4}
                                                                wrap="nowrap"
                                                            >
                                                                <ColorSwatch
                                                                    size={8}
                                                                    color="var(--mantine-color-red-7)"
                                                                    withShadow={
                                                                        false
                                                                    }
                                                                />
                                                                Red
                                                            </Group>
                                                        ),
                                                    },
                                                    {
                                                        value: 'green',
                                                        label: (
                                                            <Group
                                                                gap={4}
                                                                wrap="nowrap"
                                                            >
                                                                <ColorSwatch
                                                                    size={8}
                                                                    color="var(--mantine-color-teal-7)"
                                                                    withShadow={
                                                                        false
                                                                    }
                                                                />
                                                                Green
                                                            </Group>
                                                        ),
                                                    },
                                                ]}
                                                onChange={(value) => {
                                                    // A green decrease is the Big value
                                                    // "Flip positive color" behaviour.
                                                    const flipColors =
                                                        value === 'green';
                                                    onChange({
                                                        ...block,
                                                        config: {
                                                            ...block.config,
                                                            items: block.config.items.map(
                                                                (item) =>
                                                                    item.metricName ===
                                                                        metricRef.metricName &&
                                                                    item.tableName ===
                                                                        metricRef.tableName
                                                                        ? {
                                                                              ...item,
                                                                              flipColors,
                                                                          }
                                                                        : item,
                                                            ),
                                                        },
                                                    });
                                                }}
                                            />
                                        </Stack>
                                    </Box>
                                    <ActionIcon
                                        size="sm"
                                        aria-label={`Remove metric ${metricRef.label}`}
                                        onClick={() =>
                                            onChange({
                                                ...block,
                                                config: {
                                                    ...block.config,
                                                    items: block.config.items.filter(
                                                        (item) =>
                                                            item.metricName !==
                                                                metricRef.metricName ||
                                                            item.tableName !==
                                                                metricRef.tableName,
                                                    ),
                                                },
                                            })
                                        }
                                    >
                                        <MantineIcon icon={IconX} />
                                    </ActionIcon>
                                </Group>
                            </Card>
                        </PageGridItem>
                    ))}
                </PageGrid>
            )}
            {block.config.items.length > 0 && (
                <Button
                    mt="xs"
                    variant="subtle"
                    color="gray"
                    size="xs"
                    w="fit-content"
                    disabled={atLimit}
                    leftSection={<MantineIcon icon={IconPlus} />}
                    onClick={() => setIsPickerOpen(true)}
                >
                    {atLimit
                        ? `Metric limit reached (${MAX_METRICS})`
                        : 'Add metric'}
                </Button>
            )}
            <MetricsPickerModal
                opened={isPickerOpen}
                onClose={() => setIsPickerOpen(false)}
                projectUuid={projectUuid}
                selected={block.config.items}
                atLimit={atLimit}
                onAdd={(metricRef) => {
                    if (block.config.items.length >= MAX_METRICS) return;
                    onChange({
                        ...block,
                        config: {
                            ...block.config,
                            items: [...block.config.items, metricRef],
                        },
                    });
                }}
            />
        </Stack>
    );
};
