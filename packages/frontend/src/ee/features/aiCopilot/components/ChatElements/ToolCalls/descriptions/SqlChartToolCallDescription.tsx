import { SQL_CHART_KINDS, type SqlChartKind } from '@lightdash/common';
import { Group, Stack, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { type FC } from 'react';
import { BarChartIcon } from '../../../../../../../components/common/ContentIcons';
import MantineIcon from '../../../../../../../components/common/MantineIcon';
import { useCanViewAiAgentSql } from '../../../../../../../features/composerCharts/hooks/useCanViewAiAgentSql';
import { AiSqlModal } from '../../AiSqlModal';
import {
    SqlApprovalActions,
    SqlExpandButton,
    type SqlApprovalReview,
    type SqlApprovalTarget,
} from '../SqlApprovalActions';
import { ToolCallChip } from '../ToolCallChip';
import { ToolCallSqlBlock } from '../ToolCallSqlBlock';
import { useSqlAutoApprove } from '../useSqlAutoApprove';

export type SqlChartToolArgs = {
    name?: string;
    spaceSlug?: string;
    chartKind?: SqlChartKind;
    sql?: string;
};

type Props = {
    action: 'create' | 'edit';
    slug: string;
    chart: SqlChartToolArgs;
    /** Set while the SQL chart waits for the user to approve its SQL. */
    approval: SqlApprovalTarget | null;
    /** Replaces the SQL chart title. */
    title?: string;
};

const CHART_KIND_LABELS: Record<SqlChartKind, string> = {
    vertical_bar: 'Bar chart',
    line: 'Line chart',
    pie: 'Pie chart',
    big_number: 'Big number',
    table: 'Table',
};

const isSqlChartKind = (value: string): value is SqlChartKind =>
    (SQL_CHART_KINDS as readonly string[]).includes(value);

export const SqlChartToolCallDescription: FC<Props> = ({
    action,
    slug,
    chart,
    approval,
    title: titleOverride,
}) => {
    const canViewSql = useCanViewAiAgentSql();
    // Whoever approves the SQL has to see it.
    const showSql = (canViewSql || approval !== null) && !!chart.sql;
    const verb = action === 'create' ? 'Save' : 'Update';
    const autoApprove = useSqlAutoApprove(
        approval ? approval.threadUuid : null,
    );
    const [reviewOpened, { open: openReview, close: closeReview }] =
        useDisclosure(false);
    const chartName = chart.name ?? slug;
    const chartKindLabel = chart.chartKind
        ? isSqlChartKind(chart.chartKind)
            ? CHART_KIND_LABELS[chart.chartKind]
            : chart.chartKind
        : null;
    const reviewSubtitle = [
        chartName,
        chart.spaceSlug ? `in ${chart.spaceSlug}` : null,
        chartKindLabel,
    ]
        .filter(Boolean)
        .join(' · ');
    const title =
        titleOverride ??
        (approval
            ? `${verb} SQL chart`
            : `${action === 'create' ? 'Created' : 'Edited'} SQL chart`);
    const review: SqlApprovalReview | null =
        showSql && chart.sql
            ? {
                  opened: reviewOpened,
                  onClose: closeReview,
                  sql: chart.sql,
                  title,
                  icon: BarChartIcon,
                  subtitle: reviewSubtitle,
              }
            : null;

    return (
        <Stack gap={6} w="100%">
            <Group gap={6} wrap="nowrap" align="flex-start">
                <Group gap={6} wrap="wrap" align="center" flex={1}>
                    <MantineIcon icon={BarChartIcon} size={13} stroke={1.6} />
                    <Text size="xs" c="dimmed">
                        {title}
                    </Text>
                    <ToolCallChip>{chartName}</ToolCallChip>
                    {chart.spaceSlug ? (
                        <>
                            <Text size="xs" c="dimmed">
                                in
                            </Text>
                            <ToolCallChip>{chart.spaceSlug}</ToolCallChip>
                        </>
                    ) : null}
                    {chartKindLabel ? (
                        <ToolCallChip>{chartKindLabel}</ToolCallChip>
                    ) : null}
                </Group>
                {review && !(approval && autoApprove) ? (
                    <SqlExpandButton onClick={openReview} />
                ) : null}
            </Group>
            {showSql && chart.sql ? <ToolCallSqlBlock sql={chart.sql} /> : null}
            {approval ? (
                <SqlApprovalActions {...approval} review={review} />
            ) : review ? (
                <AiSqlModal {...review} copyPlacement="inline" />
            ) : null}
        </Stack>
    );
};
