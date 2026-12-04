import {
    type LiveSourceModelFileChange,
    type LiveSourceTouchedField,
} from '@lightdash/common';
import { Badge, Box, Group, Paper, Stack, Text } from '@mantine/core';
import { type FC } from 'react';
import MantineModal from '../../../components/common/MantineModal';
import { ChangeDiff } from '../../semanticStudio/ChangeDiff';
import { ContentList } from './LiveSourceSwitchOffModal';

const FIELD_KIND_LABELS: Record<LiveSourceTouchedField['kind'], string> = {
    removed: 'removed',
    changed: 'defined differently',
    missing_upstream: 'missing upstream',
};

/** How a Refresh changed one file, in a word. */
const describeFile = ({
    contentBefore,
    contentAfter,
}: LiveSourceModelFileChange): { label: string; color: string } => {
    if (contentBefore === null) return { label: 'New', color: 'green' };
    if (contentAfter === null) return { label: 'Deleted', color: 'red' };
    if (contentBefore === contentAfter) {
        return { label: 'Saved YAML kept', color: 'gray' };
    }
    return { label: 'Changed', color: 'yellow' };
};

const isUsed = ({ usage }: LiveSourceTouchedField) =>
    usage !== null &&
    usage.charts.length +
        usage.hiddenChartCount +
        usage.dashboards.length +
        usage.hiddenDashboardCount >
        0;

/** A field the Refresh removed or redefined, with the saved content that reads it. */
const TouchedField: FC<{
    projectUuid: string;
    field: LiveSourceTouchedField;
}> = ({ projectUuid, field }) => (
    <Box>
        <Text fz="sm">
            {field.label}{' '}
            <Text span inherit c="dimmed">
                {FIELD_KIND_LABELS[field.kind]}
                {field.usage === null
                    ? ', saved content not checked'
                    : isUsed(field)
                      ? ''
                      : ', used by no saved chart'}
            </Text>
        </Text>
        {field.usage && isUsed(field) ? (
            <Stack gap={4} mt={4} pl="sm">
                <ContentList
                    title="Charts using it"
                    items={field.usage.charts}
                    hiddenCount={field.usage.hiddenChartCount}
                    toUrl={(uuid) => `/projects/${projectUuid}/saved/${uuid}`}
                />
                <ContentList
                    title="Dashboards with those charts"
                    items={field.usage.dashboards}
                    hiddenCount={field.usage.hiddenDashboardCount}
                    toUrl={(uuid) =>
                        `/projects/${projectUuid}/dashboards/${uuid}`
                    }
                />
            </Stack>
        ) : null}
    </Box>
);

/** One explore's file: what changed in its YAML, and the fields saved charts may lose. */
const FileChange: FC<{
    projectUuid: string;
    change: LiveSourceModelFileChange;
}> = ({ projectUuid, change }) => {
    const status = describeFile(change);
    return (
        <Paper withBorder p="sm">
            <Stack gap="xs">
                <Group gap="xs" wrap="nowrap">
                    <Text fz="sm" ff="monospace" fw={500} truncate>
                        {change.model}.yml
                    </Text>
                    <Badge size="xs" variant="light" color={status.color}>
                        {status.label}
                    </Badge>
                </Group>
                {change.fields.length > 0 ? (
                    <Stack gap={6}>
                        {change.fields.map((field) => (
                            <TouchedField
                                key={field.fieldId}
                                projectUuid={projectUuid}
                                field={field}
                            />
                        ))}
                    </Stack>
                ) : null}
                {change.contentBefore === change.contentAfter ? (
                    <Text fz="xs" c="dimmed">
                        Refresh never edits saved YAML. Queries using these
                        fields refuse until you edit or reset the file.
                    </Text>
                ) : (
                    <ChangeDiff
                        modelName={change.model}
                        change={change}
                        variant="full"
                    />
                )}
            </Stack>
        </Paper>
    );
};

/**
 * What a Refresh changed, laid out like a pull request's changed files:
 * one file per explore, new and deleted ones included, with the saved
 * charts each removed or redefined field is used by.
 */
export const LiveSourceRefreshResultsModal: FC<{
    projectUuid: string;
    changes: LiveSourceModelFileChange[];
    onClose: () => void;
}> = ({ projectUuid, changes, onClose }) => (
    <MantineModal
        opened
        onClose={onClose}
        title="What this Refresh changed"
        size="xl"
        cancelLabel="Close"
    >
        <Stack gap="md">
            {changes.map((change) => (
                <FileChange
                    key={change.model}
                    projectUuid={projectUuid}
                    change={change}
                />
            ))}
        </Stack>
    </MantineModal>
);
