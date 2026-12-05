import { type CompilationHistoryReport } from '@lightdash/common';
import { Group, Stack, Text, Tooltip } from '@mantine/core';
import { type FC } from 'react';
import { CompilationSourceBadge } from './CompilationSourceBadge';

type CompilationSourceCellProps = {
    source: string;
    report: CompilationHistoryReport;
};

const SELECTION_LABELS = {
    named: 'The deploy names this source with --source.',
    inferred: 'The deploy names no source, so the server chooses this one.',
} as const;

export const CompilationSourceCell: FC<CompilationSourceCellProps> = ({
    source,
    report,
}) => {
    const deploySourceName = report.deploy?.sourceName;
    if (!deploySourceName) {
        return <CompilationSourceBadge source={source} />;
    }

    const selection = report.deploy?.selection;
    const tooltipLines = [
        ...(selection ? [SELECTION_LABELS[selection]] : []),
        ...(report.cliVersion ? [`CLI version ${report.cliVersion}`] : []),
    ];

    return (
        <Group gap="xs" wrap="nowrap">
            <CompilationSourceBadge source={source} />
            <Tooltip
                disabled={tooltipLines.length === 0}
                multiline
                maw={280}
                label={
                    <Stack gap={0}>
                        {tooltipLines.map((line) => (
                            <Text key={line} fz="xs">
                                {line}
                            </Text>
                        ))}
                    </Stack>
                }
            >
                <Text span fz="xs" c="dimmed" truncate>
                    {`to ${deploySourceName}`}
                </Text>
            </Tooltip>
        </Group>
    );
};
