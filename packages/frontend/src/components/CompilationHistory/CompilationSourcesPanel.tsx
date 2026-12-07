import {
    type CompilationHistoryReport,
    type CompiledSourceReport,
    type CompiledSourceStatus,
} from '@lightdash/common';
import { Box, Group, ScrollArea, Stack, Table, Text } from '@mantine/core';
import {
    IconAlertCircleFilled,
    IconCircleCheckFilled,
    IconCircleDashed,
    type Icon,
} from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../common/MantineIcon';
import {
    getKeptExploreLine,
    getKeptExploreOwner,
    getKeptForJoinSentence,
    getMoreKeptExploresCount,
    getReportSources,
    getSkippedReason,
    getSourceExploresLabel,
    getSourceResultLabel,
    getWarningCountLabel,
    NOT_READ_REASON,
    WARNING_EXPLORES_SHOWN,
} from './compilationSources';
import classes from './CompilationSourcesPanel.module.css';

const STATUS_ICONS: Record<
    CompiledSourceStatus,
    { icon: Icon; color: string }
> = {
    compiled: { icon: IconCircleCheckFilled, color: 'green.6' },
    skipped: { icon: IconAlertCircleFilled, color: 'yellow.6' },
    not_read: { icon: IconCircleDashed, color: 'ldGray.5' },
};

const KeptExploreLines: FC<{
    report: CompilationHistoryReport;
    showTimedKeptWarnings: boolean;
}> = ({ report, showTimedKeptWarnings }) => {
    const moreCount = getMoreKeptExploresCount(report);
    return (
        <ScrollArea.Autosize mah={160} type="auto">
            <Stack gap={0}>
                {(report.keptExplores ?? []).map((explore) => (
                    <Text key={explore.name} fz="xs" c="dimmed">
                        {(showTimedKeptWarnings
                            ? explore.warning
                            : undefined) ?? getKeptExploreLine(explore)}
                    </Text>
                ))}
                {moreCount > 0 && (
                    <Text fz="xs" c="dimmed">
                        {`and ${moreCount} more`}
                    </Text>
                )}
            </Stack>
        </ScrollArea.Autosize>
    );
};

const SourceReason: FC<{
    report: CompilationHistoryReport;
    source: CompiledSourceReport;
    keptExploreOwner: string | undefined;
    showTimedKeptWarnings: boolean;
}> = ({ report, source, keptExploreOwner, showTimedKeptWarnings }) => {
    if (source.status === 'not_read') {
        return (
            <Text fz="xs" c="dimmed">
                {NOT_READ_REASON}
            </Text>
        );
    }
    if (source.status === 'skipped') {
        const reason = getSkippedReason(report, source.sourceName);
        return reason ? (
            <ScrollArea.Autosize mah={160} type="auto" offsetScrollbars="y">
                <Text
                    fz="xs"
                    c="dimmed"
                    className={classes.reason}
                    data-testid="compilation-source-reason"
                >
                    {reason}
                </Text>
            </ScrollArea.Autosize>
        ) : null;
    }
    if (source.keptExploreCount === 0) return null;
    if (keptExploreOwner === source.sourceUuid && report.keptExplores?.length) {
        return (
            <KeptExploreLines
                report={report}
                showTimedKeptWarnings={showTimedKeptWarnings}
            />
        );
    }
    return (
        <Text fz="xs" c="dimmed">
            {getKeptForJoinSentence(source.keptExploreCount)}
        </Text>
    );
};

const ExploreWarnings: FC<{ report: CompilationHistoryReport }> = ({
    report,
}) => {
    const count = report.warningExploreCount ?? 0;
    if (count === 0) return null;
    const shown = (report.exploresWithWarnings ?? []).slice(
        0,
        WARNING_EXPLORES_SHOWN,
    );
    const moreCount = count - shown.length;
    return (
        <Stack gap={2} data-testid="compilation-explore-warnings">
            <Text fz="xs" fw={600}>
                {getWarningCountLabel(count)}
            </Text>
            {shown.map((explore) => (
                <Text key={explore.name} fz="xs" c="dimmed" lineClamp={2}>
                    {`${explore.name}: ${explore.warnings
                        .map((warning) => warning.message)
                        .join(' ')}`}
                </Text>
            ))}
            {moreCount > 0 && (
                <Text fz="xs" c="dimmed">
                    {`and ${moreCount} more`}
                </Text>
            )}
        </Stack>
    );
};

type CompilationSourcesPanelProps = {
    id: string;
    report: CompilationHistoryReport;
    showTimedKeptWarnings?: boolean;
};

export const CompilationSourcesPanel: FC<CompilationSourcesPanelProps> = ({
    id,
    report,
    showTimedKeptWarnings = false,
}) => {
    const sources = getReportSources(report) ?? [];
    const keptExploreOwner = getKeptExploreOwner(sources);
    const showKeptList =
        keptExploreOwner === undefined &&
        (report.keptExplores?.length ?? 0) > 0;

    return (
        <Stack id={id} gap="sm" data-testid="compilation-sources-panel">
            <Table layout="fixed" fz="xs" verticalSpacing={6}>
                <Table.Thead>
                    <Table.Tr>
                        <Table.Th w="20%">Source</Table.Th>
                        <Table.Th w="12%">Result</Table.Th>
                        <Table.Th w="18%">Explores</Table.Th>
                        <Table.Th>Why</Table.Th>
                    </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                    {sources.map((source) => (
                        <Table.Tr key={source.sourceUuid}>
                            <Table.Td>
                                <Group gap={6} wrap="nowrap">
                                    <MantineIcon
                                        icon={STATUS_ICONS[source.status].icon}
                                        color={
                                            STATUS_ICONS[source.status].color
                                        }
                                    />
                                    <Text fz="xs" truncate>
                                        {source.sourceName}
                                    </Text>
                                </Group>
                            </Table.Td>
                            <Table.Td>{getSourceResultLabel(source)}</Table.Td>
                            <Table.Td>
                                {getSourceExploresLabel(source)}
                            </Table.Td>
                            <Table.Td>
                                <SourceReason
                                    report={report}
                                    source={source}
                                    keptExploreOwner={keptExploreOwner}
                                    showTimedKeptWarnings={
                                        showTimedKeptWarnings
                                    }
                                />
                            </Table.Td>
                        </Table.Tr>
                    ))}
                </Table.Tbody>
            </Table>
            {showKeptList && (
                <Box data-testid="compilation-kept-explores">
                    <Text fz="xs" fw={600}>
                        Kept because they join a skipped source
                    </Text>
                    <KeptExploreLines
                        report={report}
                        showTimedKeptWarnings={showTimedKeptWarnings}
                    />
                </Box>
            )}
            <ExploreWarnings report={report} />
        </Stack>
    );
};
