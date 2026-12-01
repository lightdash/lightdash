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
    Menu,
    Skeleton,
    Stack,
    Text,
    TextInput,
    Title,
    Tooltip,
} from '@mantine/core';
import {
    IconAlertTriangle,
    IconDots,
    IconInfoCircle,
    IconTrash,
} from '@tabler/icons-react';
import { useState, type FC, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useDbtSourceBindings } from '../../hooks/useDbtSourceBindings';
import { useMixedWarehouseConnectionsEnabled } from '../../hooks/useExploreWarehouseConnection';
import {
    useCreateProjectDbtSourceMutation,
    useDeleteProjectDbtSourceMutation,
    useProjectDbtSource,
    useProjectDbtSources,
    useUpdateProjectDbtSourceMutation,
} from '../../hooks/useProjectDbtSources';
import { useRefreshServer } from '../../hooks/useRefreshServer';
import { useWarehouseConnections } from '../../hooks/useWarehouseConnections';
import MantineIcon from '../common/MantineIcon';
import MantineModal from '../common/MantineModal';
import {
    getWarehouseConnectionPath,
    PROJECT_CONNECTION_ID,
    SOURCE_SEARCH_PARAM,
} from '../Settings/warehouseSettingsPath';
import { ConnectionChip } from './ConnectionChip';
import { ConnectionFormSkeleton } from './ConnectionFormSkeleton';
import { dbtDefaults } from './DbtForms/defaultValues';
import { dbtFormValidators } from './DbtForms/validators';
import DbtSettingsForm from './DbtSettingsForm';
import {
    DbtSourceConnectionSelect,
    DbtSourceReboundNote,
    type ReboundDbtSource,
} from './DbtSourceConnection';
import classes from './DbtSourcesPanel.module.css';
import { FormProvider, useForm, type Form } from './formContext';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import { ProjectFormProvider } from './ProjectFormProvider';
import {
    SettingsList,
    SettingsListSkeleton,
    type SettingsListRow,
} from './SettingsList';
import { CompileSummary } from './SourceCompileStatus';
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

const EditDbtSourceInlineForm: FC<{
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
        <Stack gap="md">
            <DbtSourceFields
                form={form}
                projectUuid={projectUuid}
                dbtSourceWarehouseConnectionUuid={
                    dbtSourceWarehouseConnectionUuid
                }
                intro="Leave the access token blank to keep the saved one."
            />
            <Group justify="flex-end" gap="sm">
                <Button
                    variant="default"
                    onClick={onClose}
                    disabled={updateMutation.isLoading}
                >
                    Cancel
                </Button>
                <Button
                    onClick={handleSubmit}
                    loading={updateMutation.isLoading}
                >
                    Save changes
                </Button>
            </Group>
        </Stack>
    );
};

const EditDbtSourceInline: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    connectionSelect?: ReactNode;
    onClose: () => void;
}> = ({ projectUuid, source, connectionSelect, onClose }) => {
    const { data, isInitialLoading } = useProjectDbtSource(
        projectUuid,
        source.projectDbtSourceUuid,
    );

    return (
        <Stack gap="md">
            {connectionSelect}
            {isInitialLoading || !data ? (
                <ConnectionFormSkeleton fields={3} />
            ) : (
                <EditDbtSourceInlineForm
                    key={source.projectDbtSourceUuid}
                    projectUuid={projectUuid}
                    source={source}
                    connection={data.dbtConnection}
                    onClose={onClose}
                />
            )}
        </Stack>
    );
};

const PrimarySourceEditor: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    editor: ReactNode;
    saveLabel?: string;
    saving: boolean;
    saveDisabled: boolean;
    onCancel: () => void;
}> = ({
    projectUuid,
    source,
    editor,
    saveLabel,
    saving,
    saveDisabled,
    onCancel,
}) => {
    const [name, setName] = useState(source.name);
    const [nameError, setNameError] = useState<string | null>(null);
    const renameMutation = useUpdateProjectDbtSourceMutation(projectUuid);

    return (
        <Stack gap="md">
            <TextInput
                label="Name"
                required
                maxLength={64}
                description="Renaming this source changes qualified explore names on the next compile."
                value={name}
                error={nameError}
                onChange={(event) => {
                    setName(event.currentTarget.value);
                    setNameError(null);
                }}
            />
            {editor}
            {saveLabel ? (
                <Group justify="flex-end" gap="sm">
                    <Button
                        variant="default"
                        disabled={saving}
                        onClick={() => {
                            setName(source.name);
                            setNameError(null);
                            onCancel();
                        }}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="submit"
                        loading={saving || renameMutation.isLoading}
                        disabled={saveDisabled}
                        onClick={(event) => {
                            const trimmed = name.trim();
                            if (trimmed === source.name) return;
                            const error = validateProjectDbtSourceName(trimmed);
                            if (error) {
                                event.preventDefault();
                                setNameError(error);
                                return;
                            }
                            renameMutation.mutate({
                                projectDbtSourceUuid:
                                    source.projectDbtSourceUuid,
                                data: { name: trimmed },
                            });
                        }}
                    >
                        {saveLabel}
                    </Button>
                </Group>
            ) : null}
        </Stack>
    );
};

const DbtSourcesPanel: FC<{
    project: Pick<Project, 'projectUuid' | 'connectionRoute'>;
    primaryEditor?: ReactNode;
    primaryEditorForcedOpen?: boolean;
    singleConnectionName?: string | null;
    singleConnectionType?: WarehouseTypes;
    primarySaveLabel?: string;
    primarySaving?: boolean;
    onPrimaryCancel?: () => void;
    disabled?: boolean;
}> = ({
    project,
    primaryEditor,
    primaryEditorForcedOpen = false,
    singleConnectionName = null,
    singleConnectionType,
    primarySaveLabel,
    primarySaving = false,
    onPrimaryCancel,
    disabled = false,
}) => {
    const { projectUuid } = project;
    const compileStatus = useProjectCompileStatus(projectUuid);
    const { mutate: compile, isLoading: isStartingCompile } = useRefreshServer({
        quietJob: true,
    });
    const [searchParams] = useSearchParams();
    const linkedSource = searchParams.get(SOURCE_SEARCH_PARAM);
    const [openSources, setOpenSources] = useState<Set<string>>(
        () => new Set(linkedSource ? [linkedSource] : []),
    );
    const { data: bindings, isInitialLoading: isLoadingBindings } =
        useDbtSourceBindings(projectUuid, project.connectionRoute === 'multi');
    const [rebound, setRebound] = useState<ReboundDbtSource | null>(null);
    const {
        data: sources,
        isInitialLoading,
        isError,
    } = useProjectDbtSources(projectUuid);
    const deleteMutation = useDeleteProjectDbtSourceMutation(projectUuid);
    const [sourceToRemove, setSourceToRemove] =
        useState<ProjectDbtSourceSummary | null>(null);
    const [isAddOpen, setIsAddOpen] = useState(false);

    const primarySource = sources?.find((source) => source.isPrimary);
    const additionalSources = (sources ?? []).filter(
        (source) => !source.isPrimary,
    );
    const { data: connectionListing } = useWarehouseConnections(
        projectUuid,
        project.connectionRoute === 'multi',
    );
    const warehouseTypeOf = (warehouseConnectionUuid: string) =>
        connectionListing?.mode === 'multiple'
            ? connectionListing.connections.find(
                  (connection) =>
                      connection.warehouseConnectionUuid ===
                      warehouseConnectionUuid,
              )?.warehouseType
            : undefined;
    const projectConnection = bindings?.connections.find(
        (connection) => connection.isOriginal,
    );
    const connectionFor = (
        source: ProjectDbtSourceSummary,
    ): { id: string; name: string; type?: WarehouseTypes } | null => {
        const boundUuid =
            source.isPrimary || !bindings
                ? undefined
                : bindings.sources.find(
                      (binding) =>
                          binding.projectDbtSourceUuid ===
                          source.projectDbtSourceUuid,
                  )?.warehouseConnectionUuid;
        const bound = boundUuid
            ? bindings?.connections.find(
                  (connection) =>
                      connection.warehouseConnectionUuid === boundUuid,
              )
            : undefined;
        if (bound) {
            return {
                id: bound.warehouseConnectionUuid,
                name: bound.name,
                type: warehouseTypeOf(bound.warehouseConnectionUuid),
            };
        }
        if (projectConnection) {
            return {
                id: PROJECT_CONNECTION_ID,
                name: projectConnection.name,
                type: warehouseTypeOf(
                    projectConnection.warehouseConnectionUuid,
                ),
            };
        }
        return singleConnectionName
            ? {
                  id: PROJECT_CONNECTION_ID,
                  name: singleConnectionName,
                  type: singleConnectionType,
              }
            : null;
    };
    const relationFor = (source: ProjectDbtSourceSummary) => {
        const connection = connectionFor(source);
        return connection ? (
            <ConnectionChip
                name={connection.name}
                warehouseType={connection.type}
                to={getWarehouseConnectionPath(projectUuid, connection.id)}
            />
        ) : (
            <Text size="sm" c="dimmed">
                —
            </Text>
        );
    };
    const isOpen = (source: ProjectDbtSourceSummary) =>
        openSources.has(source.projectDbtSourceUuid) ||
        (source.isPrimary && primaryEditorForcedOpen);
    const toggle = (source: ProjectDbtSourceSummary) =>
        setOpenSources((open) => {
            const next = new Set(open);
            if (next.has(source.projectDbtSourceUuid)) {
                next.delete(source.projectDbtSourceUuid);
            } else {
                next.add(source.projectDbtSourceUuid);
            }
            return next;
        });
    const close = (source: ProjectDbtSourceSummary) =>
        setOpenSources((open) => {
            const next = new Set(open);
            next.delete(source.projectDbtSourceUuid);
            return next;
        });

    const rowFor = (source: ProjectDbtSourceSummary): SettingsListRow => ({
        key: source.projectDbtSourceUuid,
        label: source.name,
        icon: <img src={DbtLogo} alt="" />,
        name: (
            <Group gap={6} wrap="nowrap">
                <Text fw={600} size="sm" truncate>
                    {source.name}
                </Text>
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
            </Group>
        ),
        sub: sourceIdentity(source),
        relation: isLoadingBindings ? (
            <Skeleton h={12} w="70%" radius="sm" aria-label="Loading" />
        ) : (
            relationFor(source)
        ),
        isOpen: isOpen(source),
        onToggle: () => toggle(source),
        toggleDisabled: source.isPrimary && primaryEditorForcedOpen,
        editor: source.isPrimary ? (
            primaryEditor !== undefined ? (
                <PrimarySourceEditor
                    key={source.name}
                    projectUuid={projectUuid}
                    source={source}
                    editor={primaryEditor}
                    saveLabel={primarySaveLabel}
                    saving={primarySaving}
                    saveDisabled={disabled || compileStatus.kind === 'running'}
                    onCancel={() => {
                        onPrimaryCancel?.();
                        close(source);
                    }}
                />
            ) : undefined
        ) : (
            <EditDbtSourceInline
                projectUuid={projectUuid}
                source={source}
                onClose={() => close(source)}
                connectionSelect={
                    bindings ? (
                        <Group gap="sm" align="center">
                            <Text size="sm" fw={500} w={140}>
                                Compiles against
                            </Text>
                            <DbtSourceConnectionSelect
                                projectUuid={projectUuid}
                                source={source}
                                bindings={bindings}
                                onRebound={setRebound}
                            />
                        </Group>
                    ) : undefined
                }
            />
        ),
        menu: source.isPrimary ? undefined : (
            <Menu position="bottom-end">
                <Menu.Target>
                    <ActionIcon
                        variant="subtle"
                        color="gray"
                        aria-label={`Actions for ${source.name}`}
                    >
                        <MantineIcon icon={IconDots} />
                    </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                    <Menu.Item
                        color="red"
                        leftSection={<MantineIcon icon={IconTrash} />}
                        onClick={() => setSourceToRemove(source)}
                    >
                        Remove
                    </Menu.Item>
                </Menu.Dropdown>
            </Menu>
        ),
    });

    const orderedSources = [
        ...(primarySource ? [primarySource] : []),
        ...additionalSources,
    ];

    return (
        <Card shadow="xs" padding="lg" radius="md" className={classes.panel}>
            <Stack gap="md">
                <Group justify="space-between" wrap="nowrap">
                    <Group gap={6}>
                        <Title order={5}>Sources</Title>
                        <Tooltip
                            w={300}
                            position="right"
                            label="Merge models from other git-backed dbt projects. Lightdash combines them on every compile. If a model or metric name exists in more than one source, each one is renamed to <source>__<name>."
                        >
                            <ActionIcon size="sm" aria-label="About sources">
                                <MantineIcon icon={IconInfoCircle} />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                </Group>

                {isInitialLoading && (
                    <SettingsListSkeleton relationHeader="Compiles against" />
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

                {!isInitialLoading && !isError && orderedSources.length > 0 && (
                    <SettingsList
                        relationHeader="Compiles against"
                        rows={orderedSources.map(rowFor)}
                        addLabel="Add source"
                        onAdd={() => setIsAddOpen(true)}
                        summary={
                            <CompileSummary
                                status={compileStatus}
                                projectUuid={projectUuid}
                                isStarting={isStartingCompile}
                                disabled={disabled}
                                onCompile={() =>
                                    compile({ syncContent: false })
                                }
                            />
                        }
                    />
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
