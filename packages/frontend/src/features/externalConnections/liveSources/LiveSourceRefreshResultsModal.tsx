import {
    type LiveSourceAffectedModel,
    type LiveSourceCatalogChangeImpact,
    type LiveSourceCatalogColumnChange,
    type LiveSourceTouchedField,
} from '@lightdash/common';
import { Badge, Box, Flex, Group, NavLink, Stack, Text } from '@mantine/core';
import { parseDiffFromFile } from '@pierre/diffs';
import { IconFileDiff } from '@tabler/icons-react';
import { useMemo, useState, type FC } from 'react';
import MantineModal from '../../../components/common/MantineModal';
import { ChangeDiff } from '../../semanticStudio/ChangeDiff';
import classes from './LiveSourceRefreshResultsModal.module.css';
import { ContentList } from './LiveSourceSwitchOffModal';

// Only the file list and the diff scroll, so the dialog itself never does.
const BODY_MAX_HEIGHT = 'calc(80vh - 140px)';
const VIEWER_HEIGHT = 'calc(80vh - 140px - 32px)';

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

/** A file in the sidebar: a catalog table, or a model that a change touches. */
type ChangedFile =
    | { kind: 'catalog'; key: string; change: LiveSourceCatalogChangeImpact }
    | { kind: 'model'; key: string; model: LiveSourceAffectedModel };

const contentsOf = (file: ChangedFile) =>
    file.kind === 'catalog' ? file.change : file.model;

/** Lines added and removed, as a file list shows them. */
const countLines = (file: ChangedFile) => {
    const { contentBefore, contentAfter } = contentsOf(file);
    if (contentBefore === contentAfter) return { added: 0, removed: 0 };
    const { hunks } = parseDiffFromFile(
        { name: `${file.key}.yml`, contents: contentBefore ?? '' },
        { name: `${file.key}.yml`, contents: contentAfter ?? '' },
    );
    return {
        added: hunks.reduce((sum, hunk) => sum + hunk.additionLines, 0),
        removed: hunks.reduce((sum, hunk) => sum + hunk.deletionLines, 0),
    };
};

const FileLink: FC<{
    file: ChangedFile;
    isActive: boolean;
    onSelect: () => void;
}> = ({ file, isActive, onSelect }) => {
    const { added, removed } = useMemo(() => countLines(file), [file]);
    const name = file.kind === 'catalog' ? file.change.table : file.model.model;
    return (
        <NavLink
            active={isActive}
            onClick={onSelect}
            label={
                <Group gap="xs" wrap="nowrap">
                    <Text size="xs" truncate="end" flex={1} miw={0}>
                        {name}.yml
                    </Text>
                    <Group gap={4} wrap="nowrap" ff="monospace">
                        {added > 0 ? (
                            <Text size="xs" c="green">
                                +{added}
                            </Text>
                        ) : null}
                        {removed > 0 ? (
                            <Text size="xs" c="red">
                                −{removed}
                            </Text>
                        ) : null}
                        {file.kind === 'model' && file.model.saved ? (
                            <Text size="xs" c="dimmed">
                                saved
                            </Text>
                        ) : null}
                    </Group>
                </Group>
            }
        />
    );
};

const FileSection: FC<{ title: string }> = ({ title }) => (
    <Text size="xs" c="dimmed" fw={600} px="xs" pt="xs" pb={4}>
        {title}
    </Text>
);

/** A catalog table's diff, then the fields that read a changed column and the charts using them. */
const CatalogFile: FC<{
    projectUuid: string;
    change: LiveSourceCatalogChangeImpact;
}> = ({ projectUuid, change }) => {
    const affected = change.models.flatMap((model) =>
        model.fields.map((field) => ({ model, field })),
    );
    const columnKeys = new Set(change.columns.map(({ key }) => key));
    // Touched fields go under their column; the rest read no changed column
    const others = affected.filter(
        ({ field }) => field.column === null || !columnKeys.has(field.column),
    );
    const affectingColumns = change.columns.filter((column) =>
        affected.some(({ field }) => field.column === column.key),
    );
    return (
        <Stack gap="md">
            <ChangeDiff
                modelName={change.table}
                change={change}
                variant="full"
            />
            <Stack gap={6} px="xs">
                <Text size="xs" c="dimmed" fw={600}>
                    What it affects
                </Text>
                {affectingColumns.length === 0 && others.length === 0 ? (
                    <Text fz="xs" c="dimmed">
                        No model or saved chart reads these columns.
                    </Text>
                ) : null}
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
        </Stack>
    );
};

/** A model's YAML diff; saved YAML has none, so its fields missing upstream show instead. */
const ModelFile: FC<{
    projectUuid: string;
    model: LiveSourceAffectedModel;
}> = ({ projectUuid, model }) =>
    model.saved ? (
        <Stack gap={6} px="xs">
            <Text fz="xs" c="dimmed">
                Refresh never edits saved YAML. Queries using fields missing
                upstream refuse until you edit or reset the file.
            </Text>
            {model.fields.map((field) => (
                <TouchedField
                    key={field.fieldId}
                    projectUuid={projectUuid}
                    affected={{ model, field }}
                />
            ))}
        </Stack>
    ) : (
        <ChangeDiff modelName={model.model} change={model} variant="full" />
    );

/**
 * What a Refresh found changed in the catalog, laid out like a code
 * review: the catalog tables and the models they affect in a file list,
 * and the selected file's diff beside it. A catalog table also lists the
 * fields that read a changed column and the saved charts using them.
 */
export const LiveSourceRefreshResultsModal: FC<{
    projectUuid: string;
    changes: LiveSourceCatalogChangeImpact[];
    onClose: () => void;
}> = ({ projectUuid, changes, onClose }) => {
    const catalogFiles = useMemo(
        () =>
            changes.map((change): ChangedFile => ({
                kind: 'catalog',
                key: `catalog/${change.table}`,
                change,
            })),
        [changes],
    );
    const modelFiles = useMemo(
        () =>
            changes.flatMap(({ models }) =>
                models
                    .filter(
                        (model) =>
                            model.saved ||
                            model.contentBefore !== model.contentAfter,
                    )
                    .map((model): ChangedFile => ({
                        kind: 'model',
                        key: `models/${model.model}`,
                        model,
                    })),
            ),
        [changes],
    );
    const files = [...catalogFiles, ...modelFiles];
    const [selectedKey, setSelectedKey] = useState(files[0]?.key);
    const selected = files.find(({ key }) => key === selectedKey) ?? files[0];

    return (
        <MantineModal
            opened
            onClose={onClose}
            title="What changed in the catalog"
            icon={IconFileDiff}
            size="90%"
            bodyScrollAreaMaxHeight={BODY_MAX_HEIGHT}
            cancelLabel={false}
        >
            <Flex gap="md" align="stretch" w="100%" h={VIEWER_HEIGHT}>
                <Box w={260} miw={260} h="100%" className={classes.fileList}>
                    <FileSection title="Catalog" />
                    {catalogFiles.map((file) => (
                        <FileLink
                            key={file.key}
                            file={file}
                            isActive={file.key === selected?.key}
                            onSelect={() => setSelectedKey(file.key)}
                        />
                    ))}
                    {modelFiles.length > 0 ? (
                        <>
                            <FileSection title="Models" />
                            {modelFiles.map((file) => (
                                <FileLink
                                    key={file.key}
                                    file={file}
                                    isActive={file.key === selected?.key}
                                    onSelect={() => setSelectedKey(file.key)}
                                />
                            ))}
                        </>
                    ) : null}
                </Box>
                {selected ? (
                    <Box flex={1} miw={0} h="100%" className={classes.fileView}>
                        <Group gap="xs" px="xs" pb="xs" wrap="nowrap">
                            <Text size="xs" ff="monospace" truncate="end">
                                {selected.key}.yml
                            </Text>
                            {selected.kind === 'catalog' ? (
                                <Badge
                                    size="xs"
                                    variant="light"
                                    color={
                                        TABLE_KINDS[selected.change.kind].color
                                    }
                                >
                                    {TABLE_KINDS[selected.change.kind].label}
                                </Badge>
                            ) : null}
                        </Group>
                        {selected.kind === 'catalog' ? (
                            <CatalogFile
                                key={selected.key}
                                projectUuid={projectUuid}
                                change={selected.change}
                            />
                        ) : (
                            <ModelFile
                                key={selected.key}
                                projectUuid={projectUuid}
                                model={selected.model}
                            />
                        )}
                    </Box>
                ) : null}
            </Flex>
        </MantineModal>
    );
};
