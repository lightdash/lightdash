import {
    type CompilationHistoryReport,
    type CompileJobSkippedSource,
} from '@lightdash/common';
import { Group, Stack, Text, Tooltip } from '@mantine/core';
import {
    IconAlertCircleFilled,
    IconAlertTriangleFilled,
    IconCircleCheckFilled,
} from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../common/MantineIcon';

type CompilationStatusCellProps = {
    report: CompilationHistoryReport;
};

const countLabel = (count: number, singular: string, plural: string) =>
    `${count} ${count === 1 ? singular : plural}`;

const getSkippedCountLabel = (skippedSources: CompileJobSkippedSource[]) => {
    const sourceCount = skippedSources.filter(
        (skipped) => skipped.kind === 'source',
    ).length;
    const connectionCount = skippedSources.length - sourceCount;
    const parts = [
        ...(sourceCount > 0
            ? [countLabel(sourceCount, 'source', 'sources')]
            : []),
        ...(connectionCount > 0
            ? [countLabel(connectionCount, 'connection', 'connections')]
            : []),
    ];
    return `${parts.join(' and ')} skipped`;
};

const getExploreErrorLines = (report: CompilationHistoryReport) =>
    report.exploresWithErrors.map(
        (explore) =>
            `${explore.name} (${explore.errors
                .map((e) => e.message)
                .join(', ')})`,
    );

const SkippedSourcesTooltip: FC<{
    errorLines: string[];
    skippedSources: CompileJobSkippedSource[];
}> = ({ errorLines, skippedSources }) => (
    <Stack gap="xs">
        {errorLines.length > 0 && (
            <Stack gap={0}>
                {errorLines.map((line) => (
                    <Text key={line} fz="xs">
                        {line}
                    </Text>
                ))}
            </Stack>
        )}
        <Text fz="xs" fw={600}>
            Skipped at this refresh
        </Text>
        {skippedSources.map((skipped) => (
            <Text key={`${skipped.kind}-${skipped.name}`} fz="xs">
                {skipped.message}
            </Text>
        ))}
    </Stack>
);

export const CompilationStatusCell: FC<CompilationStatusCellProps> = ({
    report,
}) => {
    const skippedSources = report.skippedSources ?? [];
    const hasErrors = report.errorExploresCount > 0;
    const hasSkippedSources = skippedSources.length > 0;
    const errorLines = hasErrors ? getExploreErrorLines(report) : [];

    const { color, icon, status } = hasErrors
        ? { color: 'red.6', icon: IconAlertTriangleFilled, status: 'error' }
        : hasSkippedSources
          ? {
                color: 'yellow.6',
                icon: IconAlertCircleFilled,
                status: 'warning',
            }
          : {
                color: 'green.6',
                icon: IconCircleCheckFilled,
                status: 'success',
            };

    if (!hasSkippedSources) {
        return (
            <Tooltip
                label={
                    hasErrors ? errorLines.join('\n') : 'Compilation successful'
                }
            >
                <MantineIcon
                    icon={icon}
                    color={color}
                    data-testid="compilation-status"
                    data-status={status}
                />
            </Tooltip>
        );
    }

    return (
        <Tooltip
            label={
                <SkippedSourcesTooltip
                    errorLines={errorLines}
                    skippedSources={skippedSources}
                />
            }
            multiline
            w={360}
        >
            <Group
                gap="xs"
                wrap="nowrap"
                data-testid="compilation-status"
                data-status={status}
            >
                <MantineIcon icon={icon} color={color} />
                <Text fz="xs" c="yellow.7">
                    {getSkippedCountLabel(skippedSources)}
                </Text>
            </Group>
        </Tooltip>
    );
};
