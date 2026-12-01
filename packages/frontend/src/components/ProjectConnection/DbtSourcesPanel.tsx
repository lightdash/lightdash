import {
    DbtProjectType,
    DefaultSupportedDbtVersion,
    validateProjectDbtSourceName,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type DbtProjectConfig,
    type Project,
    type ProjectDbtSourceSummary,
    type WarehouseLocation,
} from '@lightdash/common';
import {
    ActionIcon,
    Button,
    Card,
    Group,
    Loader,
    Menu,
    Stack,
    Text,
    TextInput,
    Title,
    Tooltip,
} from '@mantine/core';
import { useForm as useMantineForm } from '@mantine/form';
import {
    IconAlertTriangle,
    IconCheck,
    IconChevronDown,
    IconDots,
    IconInfoCircle,
    IconPencil,
    IconPlus,
    IconTrash,
    IconX,
} from '@tabler/icons-react';
import { useState, type FC, type ReactNode } from 'react';
import { useDbtSourceBindings } from '../../hooks/useDbtSourceBindings';
import { useMixedWarehouseConnectionsEnabled } from '../../hooks/useExploreWarehouseConnection';
import {
    useCreateProjectDbtSourceMutation,
    useDeleteProjectDbtSourceMutation,
    useProjectDbtSource,
    useProjectDbtSources,
    useUpdateProjectDbtSourceMutation,
} from '../../hooks/useProjectDbtSources';
import MantineIcon from '../common/MantineIcon';
import MantineModal from '../common/MantineModal';
import { dbtDefaults } from './DbtForms/defaultValues';
import { dbtFormValidators } from './DbtForms/validators';
import DbtSettingsForm from './DbtSettingsForm';
import {
    DbtSourceConnectionSelect,
    DbtSourceReboundNote,
    PrimaryDbtSourceConnection,
    type ReboundDbtSource,
} from './DbtSourceConnection';
import classes from './DbtSourcesPanel.module.css';
import { FormProvider, useForm, type Form } from './formContext';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import { ProjectFormProvider } from './ProjectFormProvider';
import { SourceCompileBadge, SourceCompileDetail } from './SourceCompileStatus';
import { useProjectCompileStatus } from './useProjectCompileStatus';

/**
 * The git-backed identity of a source as a single line — `repo · branch ·
 * subfolder`. Falls back to the connection type for non-git sources (also
 * the fallback when the stored connection couldn't be decrypted, since the
 * identity fields are then unavailable too — that case surfaces via the
 * warning icon instead, not this line).
 */
const sourceIdentity = (source: ProjectDbtSourceSummary): string => {
    const location = [
        source.warehouseLocation.database,
        source.warehouseLocation.schema,
    ]
        .filter(Boolean)
        .join('.');
    if (source.repository) {
        return [
            source.repository,
            source.branch,
            source.projectSubPath && source.projectSubPath !== '/'
                ? source.projectSubPath
                : null,
            location || null,
        ]
            .filter(Boolean)
            .join(' · ');
    }
    return source.type ?? 'no connection';
};

/** An empty string means inherit, which the API expresses as null. */
type WarehouseLocationFormValues = {
    database: string;
    schema: string;
};

const toFormLocation = (
    location: WarehouseLocation | undefined,
): WarehouseLocationFormValues => ({
    database: location?.database ?? '',
    schema: location?.schema ?? '',
});

const toApiLocation = (
    values: WarehouseLocationFormValues | undefined,
): WarehouseLocation => ({
    database: values?.database.trim() || null,
    schema: values?.schema.trim() || null,
});

const DbtSourceRow: FC<{
    source: ProjectDbtSourceSummary;
    onEdit?: (source: ProjectDbtSourceSummary) => void;
    onRemove?: (source: ProjectDbtSourceSummary) => void;
    connection?: ReactNode;
    settingsToggle?: ReactNode;
    name?: ReactNode;
    status?: ReactNode;
    statusDetail?: ReactNode;
}> = ({
    source,
    onEdit,
    onRemove,
    connection,
    settingsToggle,
    name,
    status,
    statusDetail,
}) => (
    <div className={classes.row}>
        <img className={classes.mark} src={DbtLogo} alt="" />
        <div className={classes.info}>
            <Group gap={6} wrap="nowrap">
                {name ?? (
                    <Text fw={600} size="sm" truncate>
                        {source.name}
                    </Text>
                )}
                {source.hasCredentialError && (
                    <Tooltip
                        w={260}
                        label="Connection could not be loaded — remove and add it again"
                    >
                        <MantineIcon
                            icon={IconAlertTriangle}
                            color="red"
                            aria-label={`${source.name} connection could not be loaded`}
                        />
                    </Tooltip>
                )}
                {status}
            </Group>
            <Text className={classes.meta} c="dimmed" truncate>
                {sourceIdentity(source)}
            </Text>
            {statusDetail}
        </div>
        {connection}
        {settingsToggle}
        {(onEdit || onRemove) && (
            <Menu position="bottom-end">
                <Menu.Target>
                    <ActionIcon aria-label={`Actions for ${source.name}`}>
                        <MantineIcon icon={IconDots} />
                    </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                    {onEdit && (
                        <Menu.Item
                            leftSection={<MantineIcon icon={IconPencil} />}
                            onClick={() => onEdit(source)}
                        >
                            Edit
                        </Menu.Item>
                    )}
                    {onRemove && (
                        <Menu.Item
                            color="red"
                            leftSection={<MantineIcon icon={IconTrash} />}
                            onClick={() => onRemove(source)}
                        >
                            Remove
                        </Menu.Item>
                    )}
                </Menu.Dropdown>
            </Menu>
        )}
    </div>
);

/**
 * The shared body for the add/edit modals: a name field plus the full dbt
 * connection form, wrapped in the providers `DbtSettingsForm` reads from.
 */
const DbtSourceFields: FC<{
    form: Form;
    intro: string;
    projectUuid: string;
    dbtSourceWarehouseConnectionUuid?: string | null;
}> = ({ form, intro, projectUuid, dbtSourceWarehouseConnectionUuid }) => (
    <FormProvider form={form}>
        <ProjectFormProvider
            isDbtSource
            projectUuid={projectUuid}
            dbtSourceWarehouseConnectionUuid={dbtSourceWarehouseConnectionUuid}
        >
            <Stack gap="md">
                <Text size="sm" c="dimmed">
                    {intro}
                </Text>
                <TextInput
                    label="Name"
                    placeholder="e.g. marketing_dbt"
                    required
                    {...form.getInputProps('name')}
                />
                <DbtSettingsForm disabled={false} />
            </Stack>
        </ProjectFormProvider>
    </FormProvider>
);

const AddDbtSourceModal: FC<{
    projectUuid: string;
    opened: boolean;
    onClose: () => void;
}> = ({ projectUuid, opened, onClose }) => {
    const form = useForm({
        initialValues: {
            name: '',
            dbt: { ...dbtDefaults.formValues[DbtProjectType.GITHUB] },
            warehouseLocation: toFormLocation(undefined),
            // Sources share the project's warehouse; the schema input is hidden
            // for sources so this is only here to satisfy the form shape.
            warehouse: {
                type: WarehouseTypes.POSTGRES,
            } as CreateWarehouseCredentials,
            dbtVersion: DefaultSupportedDbtVersion,
        },
        validate: {
            name: (value) => validateProjectDbtSourceName(value.trim()),
            dbt: dbtFormValidators,
        },
        validateInputOnBlur: true,
    });

    const handleClose = () => {
        form.reset();
        onClose();
    };
    const createMutation = useCreateProjectDbtSourceMutation(projectUuid, {
        onSuccess: handleClose,
    });

    const handleSubmit = () => {
        const { hasErrors } = form.validate();
        if (hasErrors) return;
        createMutation.mutate(
            {
                name: form.values.name.trim(),
                dbtConnection: form.values.dbt,
                warehouseLocation: toApiLocation(form.values.warehouseLocation),
            },
            { onSuccess: handleClose },
        );
    };

    return (
        <MantineModal
            opened={opened}
            onClose={handleClose}
            title="Add a dbt source"
            size="lg"
            confirmLabel="Add source"
            onConfirm={handleSubmit}
            confirmLoading={createMutation.isLoading}
            cancelDisabled={createMutation.isLoading}
        >
            <DbtSourceFields
                form={form}
                projectUuid={projectUuid}
                intro="Connect another git-backed dbt project. Its models are merged with the primary source on every deploy and preview, using the project's warehouse and dbt version."
            />
        </MantineModal>
    );
};

const EditDbtSourceModalInner: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    connection: DbtProjectConfig | null;
    onClose: () => void;
}> = ({ projectUuid, source, connection, onClose }) => {
    const updateMutation = useUpdateProjectDbtSourceMutation(projectUuid, {
        onSuccess: onClose,
    });
    const mixedWarehouseConnectionsEnabled =
        useMixedWarehouseConnectionsEnabled();
    const { data: bindings } = useDbtSourceBindings(
        projectUuid,
        mixedWarehouseConnectionsEnabled,
    );
    const dbtSourceWarehouseConnectionUuid =
        bindings?.sources.find(
            (binding) =>
                binding.projectDbtSourceUuid === source.projectDbtSourceUuid,
        )?.warehouseConnectionUuid ?? null;
    const form = useForm({
        initialValues: {
            name: source.name,
            dbt: connection ?? {
                ...dbtDefaults.formValues[DbtProjectType.GITHUB],
            },
            warehouseLocation: toFormLocation(source.warehouseLocation),
            warehouse: {
                type: WarehouseTypes.POSTGRES,
            } as CreateWarehouseCredentials,
            dbtVersion: DefaultSupportedDbtVersion,
        },
        validate: {
            name: (value) =>
                value.trim() === source.name
                    ? null
                    : validateProjectDbtSourceName(value.trim()),
            dbt: dbtFormValidators,
        },
        validateInputOnBlur: true,
    });

    const handleSubmit = () => {
        const { hasErrors } = form.validate();
        if (hasErrors) return;
        const name = form.values.name.trim();
        updateMutation.mutate(
            {
                projectDbtSourceUuid: source.projectDbtSourceUuid,
                data: {
                    ...(name === source.name ? {} : { name }),
                    dbtConnection: form.values.dbt,
                    warehouseLocation: toApiLocation(
                        form.values.warehouseLocation,
                    ),
                },
            },
            { onSuccess: onClose },
        );
    };

    return (
        <MantineModal
            opened
            onClose={onClose}
            title="Edit dbt source"
            size="lg"
            confirmLabel="Save changes"
            onConfirm={handleSubmit}
            confirmLoading={updateMutation.isLoading}
            cancelDisabled={updateMutation.isLoading}
        >
            <DbtSourceFields
                form={form}
                projectUuid={projectUuid}
                dbtSourceWarehouseConnectionUuid={
                    dbtSourceWarehouseConnectionUuid
                }
                intro="Update this source's connection. Leave the access token blank to keep the saved one."
            />
        </MantineModal>
    );
};

const EditDbtSourceModal: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary | null;
    onClose: () => void;
}> = ({ projectUuid, source, onClose }) => {
    const { data, isInitialLoading } = useProjectDbtSource(
        projectUuid,
        source?.projectDbtSourceUuid,
    );

    if (!source) {
        return null;
    }

    if (isInitialLoading || !data) {
        return (
            <MantineModal
                opened
                onClose={onClose}
                title="Edit dbt source"
                size="lg"
                cancelLabel={false}
            >
                <Group justify="center" py="xl">
                    <Loader size="sm" />
                </Group>
            </MantineModal>
        );
    }

    return (
        <EditDbtSourceModalInner
            key={source.projectDbtSourceUuid}
            projectUuid={projectUuid}
            source={source}
            connection={data.dbtConnection}
            onClose={onClose}
        />
    );
};

const InlineSourceName: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
}> = ({ projectUuid, source }) => {
    const [isEditing, setIsEditing] = useState(false);
    const updateMutation = useUpdateProjectDbtSourceMutation(projectUuid, {
        onSuccess: () => setIsEditing(false),
    });
    const form = useMantineForm({
        initialValues: { name: source.name },
        validate: {
            name: (value) => validateProjectDbtSourceName(value.trim()),
        },
    });

    const startEditing = () => {
        form.setValues({ name: source.name });
        form.clearErrors();
        setIsEditing(true);
    };
    const save = () => {
        const { hasErrors } = form.validate();
        if (hasErrors) return;
        const name = form.values.name.trim();
        if (name === source.name) {
            setIsEditing(false);
            return;
        }
        updateMutation.mutate({
            projectDbtSourceUuid: source.projectDbtSourceUuid,
            data: { name },
        });
    };

    if (!isEditing) {
        return (
            <Group gap={2} wrap="nowrap" className={classes.name}>
                <Text fw={600} size="sm" truncate>
                    {source.name}
                </Text>
                <ActionIcon
                    size="sm"
                    variant="subtle"
                    color="gray"
                    className={classes.renameButton}
                    aria-label={`Rename ${source.name}`}
                    onClick={startEditing}
                >
                    <MantineIcon icon={IconPencil} />
                </ActionIcon>
            </Group>
        );
    }

    return (
        <TextInput
            size="xs"
            w={260}
            autoFocus
            aria-label="Source name"
            maxLength={64}
            description="Renaming this source changes qualified explore names on the next compile."
            disabled={updateMutation.isLoading}
            {...form.getInputProps('name')}
            onKeyDown={(event) => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    save();
                }
                if (event.key === 'Escape') {
                    event.preventDefault();
                    setIsEditing(false);
                }
            }}
            rightSectionWidth={56}
            rightSection={
                <Group gap={0} wrap="nowrap">
                    <ActionIcon
                        size="sm"
                        variant="subtle"
                        aria-label="Save name"
                        loading={updateMutation.isLoading}
                        onClick={save}
                    >
                        <MantineIcon icon={IconCheck} />
                    </ActionIcon>
                    <ActionIcon
                        size="sm"
                        variant="subtle"
                        color="gray"
                        aria-label="Cancel rename"
                        onClick={() => setIsEditing(false)}
                    >
                        <MantineIcon icon={IconX} />
                    </ActionIcon>
                </Group>
            }
        />
    );
};

const DbtSourcesPanel: FC<{
    project: Pick<Project, 'projectUuid' | 'connectionRoute'>;
    primaryEditor?: ReactNode;
    primaryEditorForcedOpen?: boolean;
    primaryConnectionFallback?: ReactNode;
}> = ({
    project,
    primaryEditor,
    primaryEditorForcedOpen = false,
    primaryConnectionFallback,
}) => {
    const { projectUuid } = project;
    const compileStatus = useProjectCompileStatus(projectUuid);
    const statusProps = {
        status: <SourceCompileBadge status={compileStatus} />,
        statusDetail: (
            <SourceCompileDetail
                status={compileStatus}
                projectUuid={projectUuid}
            />
        ),
    };
    const [isPrimaryEditorOpen, setIsPrimaryEditorOpen] = useState(false);
    const showsPrimaryEditor =
        primaryEditor !== undefined &&
        (isPrimaryEditorOpen || primaryEditorForcedOpen);
    const { data: bindings } = useDbtSourceBindings(
        projectUuid,
        project.connectionRoute === 'multi',
    );
    const [rebound, setRebound] = useState<ReboundDbtSource | null>(null);
    const {
        data: sources,
        isInitialLoading,
        isError,
    } = useProjectDbtSources(projectUuid);
    const deleteMutation = useDeleteProjectDbtSourceMutation(projectUuid);
    const [sourceToRemove, setSourceToRemove] =
        useState<ProjectDbtSourceSummary | null>(null);
    const [sourceToEdit, setSourceToEdit] =
        useState<ProjectDbtSourceSummary | null>(null);
    const [isAddOpen, setIsAddOpen] = useState(false);

    const primarySource = sources?.find((source) => source.isPrimary);
    const additionalSources = (sources ?? []).filter(
        (source) => !source.isPrimary,
    );

    return (
        <Card shadow="xs" padding="lg" radius="md" className={classes.panel}>
            <Stack gap="md">
                <Group justify="space-between" wrap="nowrap">
                    <Group gap={6}>
                        <Title order={5}>Sources</Title>
                        <Tooltip
                            w={300}
                            position="right"
                            label="Merge models from other git-backed dbt projects. Lightdash combines them with the primary source on every compile. If a model or metric name exists in more than one source, each one is renamed to <source>__<name>."
                        >
                            <ActionIcon size="sm" aria-label="About sources">
                                <MantineIcon icon={IconInfoCircle} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                    <Button
                        variant="default"
                        size="xs"
                        leftSection={<MantineIcon icon={IconPlus} />}
                        onClick={() => setIsAddOpen(true)}
                    >
                        Add source
                    </Button>
                </Group>

                {isInitialLoading && (
                    <Group justify="center" py="md">
                        <Loader size="sm" />
                    </Group>
                )}

                {isError && (
                    <Text size="sm" c="red">
                        Failed to load dbt sources.
                    </Text>
                )}

                {primaryEditor !== undefined &&
                    !isInitialLoading &&
                    (isError || !primarySource) &&
                    primaryEditor}

                {!isInitialLoading &&
                    !isError &&
                    (primarySource || additionalSources.length > 0) && (
                        <div className={classes.rows}>
                            {primarySource && (
                                <>
                                    <DbtSourceRow
                                        source={primarySource}
                                        {...statusProps}
                                        name={
                                            <InlineSourceName
                                                key={primarySource.name}
                                                projectUuid={projectUuid}
                                                source={primarySource}
                                            />
                                        }
                                        connection={
                                            bindings ? (
                                                <PrimaryDbtSourceConnection
                                                    bindings={bindings}
                                                />
                                            ) : (
                                                primaryConnectionFallback
                                            )
                                        }
                                        settingsToggle={
                                            primaryEditor !== undefined && (
                                                <Button
                                                    variant="subtle"
                                                    color="gray"
                                                    size="xs"
                                                    aria-expanded={
                                                        showsPrimaryEditor
                                                    }
                                                    disabled={
                                                        primaryEditorForcedOpen
                                                    }
                                                    rightSection={
                                                        <MantineIcon
                                                            icon={
                                                                IconChevronDown
                                                            }
                                                            className={
                                                                showsPrimaryEditor
                                                                    ? classes.chevronOpen
                                                                    : undefined
                                                            }
                                                        />
                                                    }
                                                    onClick={() =>
                                                        setIsPrimaryEditorOpen(
                                                            (open) => !open,
                                                        )
                                                    }
                                                >
                                                    Settings
                                                </Button>
                                            )
                                        }
                                    />
                                    {showsPrimaryEditor && (
                                        <div className={classes.editor}>
                                            {primaryEditor}
                                        </div>
                                    )}
                                </>
                            )}
                            {additionalSources.map((source) => (
                                <DbtSourceRow
                                    key={source.projectDbtSourceUuid}
                                    source={source}
                                    {...statusProps}
                                    name={
                                        <InlineSourceName
                                            key={source.name}
                                            projectUuid={projectUuid}
                                            source={source}
                                        />
                                    }
                                    onEdit={setSourceToEdit}
                                    onRemove={setSourceToRemove}
                                    connection={
                                        bindings && (
                                            <DbtSourceConnectionSelect
                                                projectUuid={projectUuid}
                                                source={source}
                                                bindings={bindings}
                                                onRebound={setRebound}
                                            />
                                        )
                                    }
                                />
                            ))}
                        </div>
                    )}

                {rebound && (
                    <DbtSourceReboundNote
                        rebound={rebound}
                        onDismiss={() => setRebound(null)}
                    />
                )}
            </Stack>

            <AddDbtSourceModal
                projectUuid={projectUuid}
                opened={isAddOpen}
                onClose={() => setIsAddOpen(false)}
            />

            <EditDbtSourceModal
                projectUuid={projectUuid}
                source={sourceToEdit}
                onClose={() => setSourceToEdit(null)}
            />

            <MantineModal
                opened={sourceToRemove !== null}
                onClose={() =>
                    !deleteMutation.isLoading && setSourceToRemove(null)
                }
                title="Remove dbt source"
                variant="delete"
                confirmLabel="Remove"
                confirmLoading={deleteMutation.isLoading}
                cancelDisabled={deleteMutation.isLoading}
                onConfirm={() => {
                    if (!sourceToRemove) return;
                    deleteMutation.mutate(sourceToRemove.projectDbtSourceUuid, {
                        onSuccess: () => setSourceToRemove(null),
                    });
                }}
            >
                <Text>
                    Remove{' '}
                    <Text span fw={600}>
                        {sourceToRemove?.name}
                    </Text>
                    ? Its models will drop from this project on the next
                    compile.
                </Text>
            </MantineModal>
        </Card>
    );
};

export default DbtSourcesPanel;
