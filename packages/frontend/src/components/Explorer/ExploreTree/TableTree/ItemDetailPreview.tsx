import {
    friendlyName,
    isDateFilterRule,
    isWithValueFilter,
    type CompiledMetric,
    type Dimension,
    type Metric,
} from '@lightdash/common';
import {
    Anchor,
    Badge,
    Box,
    Button,
    Code,
    Divider,
    Group,
    Popover,
    Stack,
    Text,
    Title,
} from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import ReactMarkdownPreview from '@uiw/react-markdown-preview';
import { Fragment, useState, type FC, type PropsWithChildren } from 'react';
import rehypeExternalLinks from 'rehype-external-links';
import useCanViewEmbedCompiledSql from '../../../../ee/providers/Embed/useCanViewEmbedCompiledSql';
import {
    explorerActions,
    useExplorerDispatch,
} from '../../../../features/explorer/store';
import {
    markdownSanitizeRehypePlugins,
    markdownUrlTransform,
    rehypeRemoveHeaderLinks,
} from '../../../../utils/markdownUtils';
import { CopyActionIcon } from '../../../common/CopyActionIcon';
import FieldIcon from '../../../common/Filters/FieldIcon';
import { filterOperatorLabel } from '../../../common/Filters/FilterInputs/constants';
import MantineIcon from '../../../common/MantineIcon';
import classes from './ItemDetailPreview.module.css';
import { ITEM_DETAIL_PREVIEW_TRANSITION_PROPS } from './itemDetailPreviewTransition';
import { type MetricGrainDetail } from './metricGrainDetail';

export const MetricTypeBadge: FC<{ type: string }> = ({ type }) => (
    <Badge className={classes.metricTypeBadge} color="indigo" p={2}>
        {friendlyName(type)}
    </Badge>
);

/**
 * Renders markdown for an item's description, with additional constraints
 * to avoid markdown styling from completely throwing its surroundings out
 * of whack.
 */
export const ItemDetailMarkdown: FC<{ source: string }> = ({ source }) => {
    return (
        <ReactMarkdownPreview
            urlTransform={markdownUrlTransform}
            className={classes.markdown}
            skipHtml
            components={{
                h1: ({ children }) => <Title order={2}>{children}</Title>,
                h2: ({ children }) => <Title order={3}>{children}</Title>,
                h3: ({ children }) => <Title order={4}>{children}</Title>,
                table: ({ children }) => (
                    <table className={classes.markdownTable}>{children}</table>
                ),
                th: ({ children }) => (
                    <th className={classes.markdownCell}>{children}</th>
                ),
                td: ({ children }) => (
                    <td className={classes.markdownCell}>{children}</td>
                ),
            }}
            rehypePlugins={[
                ...markdownSanitizeRehypePlugins,
                [rehypeExternalLinks, { target: '_blank' }],
            ]}
            rehypeRewrite={rehypeRemoveHeaderLinks}
            source={source}
            disallowedElements={['img']}
        />
    );
};

const SourceFieldRow: FC<{ label: string; field: Dimension | Metric }> = ({
    label,
    field,
}) => (
    <>
        <Divider color="ldGray.2" />
        <Stack gap={4}>
            <Text fz="xs" fw={500} c="dimmed">
                {label}
            </Text>
            <Group gap="xs" wrap="nowrap">
                <FieldIcon item={field} size="sm" />
                <Text fz="xs" c="dimmed">
                    {field.tableLabel}
                </Text>
                <Text fz="xs" fw={500} c="ldDark.7">
                    {field.label || field.name}
                </Text>
            </Group>
        </Stack>
    </>
);

const MetricGrainSection: FC<{ grain: MetricGrainDetail }> = ({ grain }) => (
    <>
        <Divider color="ldGray.2" />
        <Stack gap="xs">
            <Group gap="xs" justify="space-between" wrap="nowrap">
                <Text fz="xs" fw={500} c="dimmed">
                    How it's calculated
                </Text>
                <Badge variant="light" color="gray" size="sm" radius="sm">
                    {grain.badge}
                </Badge>
            </Group>
            <Text fz="sm" c="dimmed">
                {grain.summary}
            </Text>
            <Stack gap={4}>
                {grain.rows.map((row) => (
                    <Group
                        key={row.label}
                        gap="xs"
                        wrap="nowrap"
                        align="flex-start"
                    >
                        <Text fz="xs" c="dimmed" w={96} flex="none">
                            {row.label}
                        </Text>
                        <Group gap="xs">
                            {row.value && (
                                <Text fz="xs" fw={500} c="ldDark.7">
                                    {row.value}
                                </Text>
                            )}
                            {row.fields.map((field) => (
                                <Group key={field.label} gap={6} wrap="nowrap">
                                    {field.dimension && (
                                        <FieldIcon
                                            item={field.dimension}
                                            size="sm"
                                        />
                                    )}
                                    <Text fz="xs" fw={500} c="ldDark.7">
                                        {field.label}
                                    </Text>
                                </Group>
                            ))}
                        </Group>
                    </Group>
                ))}
            </Stack>
        </Stack>
    </>
);

/**
 * Renders a truncated version of an item's description, with an option
 * to read the full description if necessary.
 */
export const ItemDetailPreview: FC<{
    description?: string;
    sourceLabel?: string;
    onViewDescription: () => void;
    metricInfo?: {
        type: string;
        sql: string;
        compiledSql: string;
        name: string;
        filters?: CompiledMetric['filters'];
        baseDimension?: Dimension;
        baseMetric?: Metric;
        grain?: MetricGrainDetail | null;
    };
}> = ({ description, sourceLabel, onViewDescription, metricInfo }) => {
    /**
     * This value is pretty arbitrary - it's an amount of characters that will exceed
     * a single line, and for which the 'Read more' option should make sense, and not
     * be an annoyance.
     *
     * It's better to err on the side of caution, and show the 'Read more' option even
     * if unnecessarily so.
     */
    const isTruncated =
        (description && description.length > 180) ||
        (description && description.split('\n').length > 2);

    const [showCompiled, setShowCompiled] = useState(false);
    const sql =
        (showCompiled ? metricInfo?.compiledSql : metricInfo?.sql) ?? '';
    const canViewSql = useCanViewEmbedCompiledSql();
    const hasFilters = !!metricInfo?.filters && metricInfo.filters.length > 0;

    return (
        <Stack gap="sm">
            {sourceLabel && (
                <Text fz="xs" c="dimmed">
                    Source table: {sourceLabel}
                </Text>
            )}
            {metricInfo && (
                <>
                    <Group gap="xs" justify="space-between">
                        <Text fz="sm" fw={600} className={classes.metricName}>
                            {metricInfo.name}
                        </Text>
                        <Badge
                            variant="light"
                            color="indigo"
                            size="sm"
                            radius="sm"
                            flex="none"
                        >
                            {friendlyName(metricInfo.type)}
                        </Badge>
                    </Group>
                    {metricInfo.baseDimension && (
                        <SourceFieldRow
                            label="Source field"
                            field={metricInfo.baseDimension}
                        />
                    )}
                    {metricInfo.baseMetric && (
                        <SourceFieldRow
                            label="Source metric"
                            field={metricInfo.baseMetric}
                        />
                    )}
                </>
            )}
            {description && (
                <Box
                    mah={120}
                    className={classes.description}
                    data-truncated={isTruncated || undefined}
                >
                    <Stack gap="xs">
                        {metricInfo && (
                            <>
                                <Divider color="ldGray.2" />
                                <Text fz="xs" fw={500} c="dimmed">
                                    Description
                                </Text>
                            </>
                        )}

                        <ItemDetailMarkdown source={description} />
                    </Stack>
                </Box>
            )}
            {isTruncated && (
                <Box ta="right">
                    <Button
                        variant="subtle"
                        size="compact-sm"
                        rightSection={
                            <MantineIcon icon={IconArrowRight} size="sm" />
                        }
                        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                            e.preventDefault();
                            onViewDescription();
                        }}
                    >
                        Read full description
                    </Button>
                </Box>
            )}
            {metricInfo?.grain && (
                <MetricGrainSection grain={metricInfo.grain} />
            )}
            {metricInfo && (canViewSql || hasFilters) && (
                <>
                    <Divider color="ldGray.2" />
                    <Stack gap="xs">
                        {canViewSql && (
                            <>
                                <Group
                                    gap="xs"
                                    align="center"
                                    justify="space-between"
                                    wrap="nowrap"
                                >
                                    <Text fz="xs" fw={500} c="dimmed">
                                        SQL
                                    </Text>
                                    <Group gap={4} wrap="nowrap">
                                        <Anchor
                                            component="button"
                                            fz="xs"
                                            c="dimmed"
                                            onClick={() =>
                                                setShowCompiled(!showCompiled)
                                            }
                                        >
                                            {showCompiled
                                                ? 'Show original'
                                                : 'Show compiled'}
                                        </Anchor>
                                        <CopyActionIcon
                                            value={sql}
                                            copyLabel="Copy SQL"
                                            size="sm"
                                            color="gray"
                                        />
                                    </Group>
                                </Group>
                                <Code block className={classes.sql}>
                                    {sql}
                                </Code>
                            </>
                        )}
                        {metricInfo.filters &&
                            metricInfo.filters.length > 0 && (
                                <>
                                    {canViewSql && <Divider color="ldGray.2" />}
                                    <Text fz="xs" fw={500} c="dimmed">
                                        Filters
                                    </Text>
                                    {metricInfo.filters.map((filter) => {
                                        const operationLabel =
                                            filterOperatorLabel[
                                                filter.operator
                                            ];

                                        return (
                                            <Group key={filter.id} gap={4}>
                                                <Code fz="xs" fw={500}>
                                                    {filter.target.fieldRef}
                                                </Code>
                                                <Text fz="xs" fw={500}>
                                                    {operationLabel}
                                                </Text>
                                                {}
                                                <Code fz="xs">
                                                    {isWithValueFilter(
                                                        filter.operator,
                                                    )
                                                        ? filter.values
                                                              ?.map(
                                                                  (value) =>
                                                                      value,
                                                              )
                                                              .join(', ')
                                                        : ''}
                                                    {isDateFilterRule(
                                                        filter,
                                                    ) && (
                                                        <Fragment>
                                                            {' '}
                                                            {filter.settings
                                                                ?.completed
                                                                ? 'completed'
                                                                : ''}
                                                            {
                                                                filter.settings
                                                                    ?.unitOfTime
                                                            }
                                                        </Fragment>
                                                    )}
                                                </Code>
                                            </Group>
                                        );
                                    })}
                                </>
                            )}
                    </Stack>
                </>
            )}
        </Stack>
    );
};

/**
 * Helper for using ItemDetailPreview with tables or models.
 */
export const TableItemDetailPreview = ({
    showPreview,
    closePreview,
    label,
    description,
    /** Position offset for the preview popover */
    offset = 20,
    tableMetadata,
    children,
}: PropsWithChildren<{
    showPreview: boolean;
    closePreview: () => void;
    description?: string;
    label: string;
    offset?: number;
    tableMetadata?: {
        name: string;
        dbtPackageName?: string;
        ymlPath?: string;
        sqlPath?: string;
    };
}>) => {
    const dispatch = useExplorerDispatch();

    const onOpenDescriptionView = () => {
        closePreview();
        dispatch(
            explorerActions.openItemDetail({
                itemType: 'table',
                label,
                description,
                tableMetadata,
            }),
        );
    };

    return (
        <Popover
            opened={showPreview}
            keepMounted={false}
            disabled={!description}
            position="right"
            withArrow
            offset={offset}
            transitionProps={ITEM_DETAIL_PREVIEW_TRANSITION_PROPS}
        >
            <Popover.Target>{children}</Popover.Target>
            <Popover.Dropdown
                /**
                 * Takes up space to the right, so it's OK to go fairly wide in the interest
                 * of readability.
                 */
                maw={340}
                p="sm"
                className={classes.previewDropdown}
                /**
                 * If we don't stop propagation, users may unintentionally toggle dimensions/metrics
                 * while interacting with the hovercard.
                 */
                onClick={(event) => event.stopPropagation()}
            >
                <ItemDetailPreview
                    onViewDescription={onOpenDescriptionView}
                    description={description}
                />
            </Popover.Dropdown>
        </Popover>
    );
};
