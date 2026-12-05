import {
    type LiveSourceAffectedModel,
    type LiveSourceCatalogChangeImpact,
    type LiveSourceCatalogColumnChange,
    type LiveSourceTouchedField,
} from '@lightdash/common';
import { Anchor, Badge, Box, Group, Paper, Stack, Text } from '@mantine/core';
import { useState, type FC } from 'react';
import MantineModal from '../../../components/common/MantineModal';
import { ChangeDiff } from '../../semanticStudio/ChangeDiff';
import { ContentList } from './LiveSourceSwitchOffModal';

const TABLE_KINDS: Record<
    LiveSourceCatalogChangeImpact['kind'],
    { label: string; color: string }
> = {
    added: { label: 'New table', color: 'green' },
    removed: { label: 'Removed table', color: 'red' },
    changed: { label: 'Changed', color: 'yellow' },
};

const COLUMN_MARKS: Record<
    LiveSourceCatalogColumnChange['kind'],
    { mark: string; color: string }
> = {
    added: { mark: '+', color: 'green' },
    removed: { mark: '−', color: 'red' },
    changed: { mark: '~', color: 'yellow' },
};

const FIELD_KIND_LABELS: Record<LiveSourceTouchedField['kind'], string> = {
    removed: 'removed',
    changed: 'defined differently',
    missing_upstream: 'missing upstream',
};

const isUsed = ({ usage }: LiveSourceTouchedField) =>
    usage !== null &&
    usage.charts.length +
        usage.hiddenChartCount +
        usage.dashboards.length +
        usage.hiddenDashboardCount >
        0;

type AffectedField = {
    model: LiveSourceAffectedModel;
    field: LiveSourceTouchedField;
};

/** A field a change touches, in its model, with the saved content that reads it. */
const TouchedField: FC<{
    projectUuid: string;
    affected: AffectedField;
}> = ({ projectUuid, affected: { model, field } }) => (
    <Box>
        <Text fz="sm">
            <Text span inherit ff="monospace">
                {model.model}.yml
            </Text>{' '}
            {field.label}{' '}
            <Text span inherit c="dimmed">
                {FIELD_KIND_LABELS[field.kind]}
                {model.saved ? ' in saved YAML' : ''}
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

/** One column new, gone or different upstream, with the fields that read it. */
const ColumnChange: FC<{
    projectUuid: string;
    column: LiveSourceCatalogColumnChange;
    affected: AffectedField[];
}> = ({ projectUuid, column, affected }) => {
    const { mark, color } = COLUMN_MARKS[column.kind];
    return (
        <Box>
            <Group gap={6} wrap="nowrap" align="baseline">
                <Text fz="sm" ff="monospace" c={color} w={12}>
                    {mark}
                </Text>
                <Text fz="sm" ff="monospace" truncate>
                    {column.key}
                </Text>
                {column.label !== column.key ? (
                    <Text fz="xs" c="dimmed" truncate>
                        {column.label}
                    </Text>
                ) : null}
            </Group>
            {column.details.length > 0 ? (
                <Text fz="xs" c="dimmed" pl={18}>
                    {column.details.join(', ')}
                </Text>
            ) : null}
            {affected.length > 0 ? (
                <Stack gap={4} mt={4} pl={18}>
                    {affected.map((each) => (
                        <TouchedField
                            key={`${each.model.model}:${each.field.fieldId}`}
                            projectUuid={projectUuid}
                            affected={each}
                        />
                    ))}
                </Stack>
            ) : null}
        </Box>
    );
};

/** A generated model's YAML before and after, opened on request. */
const ModelYaml: FC<{ model: LiveSourceAffectedModel }> = ({ model }) => {
    const [isOpen, setIsOpen] = useState(false);
    return (
        <Box>
            <Anchor
                component="button"
                type="button"
                fz="xs"
                onClick={() => setIsOpen((open) => !open)}
            >
                {isOpen ? 'Hide' : 'View'} {model.model}.yml
            </Anchor>
            {isOpen ? (
                <Box mt={4}>
                    <ChangeDiff
                        modelName={model.model}
                        change={model}
                        variant="full"
                    />
                </Box>
            ) : null}
        </Box>
    );
};

/** One table changed upstream: its catalog diff, then what each changed column affects. */
const TableChange: FC<{
    projectUuid: string;
    change: LiveSourceCatalogChangeImpact;
}> = ({ projectUuid, change }) => {
    const status = TABLE_KINDS[change.kind];
    const affected = change.models.flatMap((model) =>
        model.fields.map((field) => ({ model, field })),
    );
    const columnKeys = new Set(change.columns.map(({ key }) => key));
    // Touched fields go under their column; the rest read no changed column
    const others = affected.filter(
        ({ field }) => field.column === null || !columnKeys.has(field.column),
    );
    // The diff shows every column; only those that affect a field are listed again
    const affectingColumns = change.columns.filter((column) =>
        affected.some(({ field }) => field.column === column.key),
    );
    const yamlModels = change.models.filter(
        (model) => !model.saved && model.contentBefore !== model.contentAfter,
    );
    return (
        <Paper withBorder p="sm">
            <Stack gap="xs">
                <Group gap="xs" wrap="nowrap">
                    <Text fz="sm" fw={500} truncate>
                        {change.label}
                    </Text>
                    {change.label !== change.table ? (
                        <Text fz="xs" ff="monospace" c="dimmed">
                            {change.table}
                        </Text>
                    ) : null}
                    <Badge size="xs" variant="light" color={status.color}>
                        {status.label}
                    </Badge>
                </Group>
                <ChangeDiff
                    modelName={change.table}
                    change={change}
                    variant="full"
                />
                {affectingColumns.length > 0 || others.length > 0 ? (
                    <Stack gap={6}>
                        <Text fz="xs" fw={500} c="dimmed">
                            What it affects
                        </Text>
                        {affectingColumns.map((column) => (
                            <ColumnChange
                                key={column.key}
                                projectUuid={projectUuid}
                                column={column}
                                affected={affected.filter(
                                    ({ field }) => field.column === column.key,
                                )}
                            />
                        ))}
                        {others.map((each) => (
                            <TouchedField
                                key={`${each.model.model}:${each.field.fieldId}`}
                                projectUuid={projectUuid}
                                affected={each}
                            />
                        ))}
                    </Stack>
                ) : (
                    <Text fz="xs" c="dimmed">
                        No saved model or chart reads these columns.
                    </Text>
                )}
                {change.models.some(
                    ({ saved, fields }) => saved && fields.length > 0,
                ) ? (
                    <Text fz="xs" c="dimmed">
                        Refresh never edits saved YAML. Queries using fields
                        missing upstream refuse until you edit or reset the
                        file.
                    </Text>
                ) : null}
                {yamlModels.map((model) => (
                    <ModelYaml key={model.model} model={model} />
                ))}
            </Stack>
        </Paper>
    );
};

/**
 * What a Refresh found changed in the catalog: each table's diff, then
 * the fields that read a changed column and the saved charts and
 * dashboards those fields are used by. A generated model's YAML diff
 * opens on request.
 */
export const LiveSourceRefreshResultsModal: FC<{
    projectUuid: string;
    changes: LiveSourceCatalogChangeImpact[];
    onClose: () => void;
}> = ({ projectUuid, changes, onClose }) => (
    <MantineModal
        opened
        onClose={onClose}
        title="What changed in the catalog"
        size="xl"
        cancelLabel="Close"
    >
        <Stack gap="md">
            {changes.map((change) => (
                <TableChange
                    key={change.table}
                    projectUuid={projectUuid}
                    change={change}
                />
            ))}
        </Stack>
    </MantineModal>
);
