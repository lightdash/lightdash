import { type ProjectCompileLog } from '@lightdash/common';
import { Box, Group, Text } from '@mantine/core';
import { format } from 'date-fns';
import { type FC } from 'react';
import { useCompilationRows } from './compilationRowsContext';
import { CompilationRowToggle } from './CompilationRowToggle';
import { getSourcesPanelId, hasReportSources } from './compilationSources';

const TOGGLE_WIDTH = 22;

export const CompilationTimestampCell: FC<{ log: ProjectCompileLog }> = ({
    log,
}) => {
    const { openedLogIds, toggleLog, hasRowsWithSources } =
        useCompilationRows();
    const timestamp = (
        <Text c="dimmed" size="xs">
            {format(log.createdAt, 'yyyy/MM/dd hh:mm a')}
        </Text>
    );
    if (!hasRowsWithSources) return timestamp;

    return (
        <Group gap="xs" wrap="nowrap">
            {hasReportSources(log.report) ? (
                <CompilationRowToggle
                    opened={openedLogIds.has(log.projectCompileLogId)}
                    controlsId={getSourcesPanelId(log)}
                    onToggle={() => toggleLog(log.projectCompileLogId)}
                />
            ) : (
                <Box w={TOGGLE_WIDTH} />
            )}
            {timestamp}
        </Group>
    );
};
