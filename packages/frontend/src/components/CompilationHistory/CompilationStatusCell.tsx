import {
    type CompilationHistoryReport,
    type CompileJobSkippedSource,
} from '@lightdash/common';
import { ScrollArea, Stack, Text, Tooltip } from '@mantine/core';
import {
    IconAlertCircleFilled,
    IconAlertTriangleFilled,
    IconCircleCheckFilled,
} from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../common/MantineIcon';
import { getWarningCountLabel } from './compilationSources';
import classes from './CompilationStatusCell.module.css';

type CompilationStatusCellProps = {
    report: CompilationHistoryReport;
    showWarningExploreNames?: boolean;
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

const getOtherWarnings = (
    report: CompilationHistoryReport,
    skippedSources: CompileJobSkippedSource[],
) => {
    const skippedMessages = new Set(
        skippedSources.map((skipped) => skipped.message),
    );
    return (report.connectionWarnings ?? []).filter(
        (warning) => !skippedMessages.has(warning),
    );
};

const withUniqueKeys = (lines: string[]) => {
    const seen = new Map<string, number>();
    return lines.map((line) => {
        const occurrence = seen.get(line) ?? 0;
        seen.set(line, occurrence + 1);
        return { key: `${line}-${occurrence}`, line };
    });
};

const Lines: FC<{ lines: string[] }> = ({ lines }) => (
    <Stack gap={0}>
        {withUniqueKeys(lines).map(({ key, line }) => (
            <Text key={key} fz="xs">
                {line}
            </Text>
        ))}
    </Stack>
);

const StatusDetails: FC<{
    errorLines: string[];
    skippedSources: CompileJobSkippedSource[];
    otherWarnings: string[];
    warningExploreCount: number;
    warningExploreNames: string[];
}> = ({
    errorLines,
    skippedSources,
    otherWarnings,
    warningExploreCount,
    warningExploreNames,
}) => (
    <ScrollArea.Autosize mah={320} type="auto" offsetScrollbars="y">
        <Stack
            gap="xs"
            className={classes.details}
            data-testid="compilation-status-details"
        >
            {errorLines.length > 0 && <Lines lines={errorLines} />}
            {skippedSources.length > 0 && (
                <Text fz="xs" fw={600}>
                    {getSkippedCountLabel(skippedSources)}
                </Text>
            )}
            {withUniqueKeys(
                skippedSources.map((skipped) => skipped.message),
            ).map(({ key, line }) => (
                <Lines key={key} lines={line.split('\n')} />
            ))}
            {otherWarnings.length > 0 && <Lines lines={otherWarnings} />}
            {warningExploreCount > 0 && (
                <Text fz="xs" fw={600}>
                    {getWarningCountLabel(warningExploreCount)}
                </Text>
            )}
            {warningExploreNames.length > 0 && (
                <Lines lines={warningExploreNames} />
            )}
        </Stack>
    </ScrollArea.Autosize>
);

export const CompilationStatusCell: FC<CompilationStatusCellProps> = ({
    report,
    showWarningExploreNames = false,
}) => {
    const skippedSources = report.skippedSources ?? [];
    const otherWarnings = getOtherWarnings(report, skippedSources);
    const hasErrors = report.errorExploresCount > 0;
    const warningExploreCount = report.warningExploreCount ?? 0;
    const hasWarnings =
        skippedSources.length > 0 ||
        otherWarnings.length > 0 ||
        warningExploreCount > 0;
    const errorLines = hasErrors ? getExploreErrorLines(report) : [];

    const { color, icon, status } = hasErrors
        ? { color: 'red.6', icon: IconAlertTriangleFilled, status: 'error' }
        : hasWarnings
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

    if (!hasErrors && !hasWarnings) {
        return (
            <Tooltip label="Compilation successful">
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
                <StatusDetails
                    errorLines={errorLines}
                    skippedSources={skippedSources}
                    otherWarnings={otherWarnings}
                    warningExploreCount={warningExploreCount}
                    warningExploreNames={
                        showWarningExploreNames &&
                        report.strategy === 'individual_sources'
                            ? (report.exploresWithWarnings ?? []).map(
                                  ({ name }) => name,
                              )
                            : []
                    }
                />
            }
            multiline
            interactive
            w={360}
        >
            <MantineIcon
                icon={icon}
                color={color}
                data-testid="compilation-status"
                data-status={status}
            />
        </Tooltip>
    );
};
