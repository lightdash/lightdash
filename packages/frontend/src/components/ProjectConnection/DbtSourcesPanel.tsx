import {
    DbtProjectTypeLabels,
    DbtProjectType,
    DefaultSupportedDbtVersion,
    validateProjectDbtSourceName,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type DbtProjectConfig,
    type Project,
    type ProjectDbtSourceSummary,
    type WarehouseLocation,
    type DbtSourceBindings,
} from '@lightdash/common';
import {
    ActionIcon,
    Anchor,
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
import { useEffect, useRef, useState, type FC, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import {
    useBindDbtSource,
    useDbtSourceBindings,
} from '../../hooks/useDbtSourceBindings';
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
import LightdashLogo from '../../svgs/logo-icon.svg';
import MantineIcon from '../common/MantineIcon';
import MantineModal from '../common/MantineModal';
import {
    getWarehouseConnectionPath,
    NEW_CONNECTION_ID,
    PROJECT_CONNECTION_ID,
    SOURCE_SEARCH_PARAM,
} from '../Settings/warehouseSettingsPath';
import { ConnectionChip } from './ConnectionChip';
import { ConnectionFormSkeleton } from './ConnectionFormSkeleton';
import { ConnectionPills } from './ConnectionPills';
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
import { gitWebLinks } from './gitWebLinks';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import { ProjectFormProvider } from './ProjectFormProvider';
import {
    DetailsList,
    SettingsList,
    SettingsListSkeleton,
    type SettingsListRow,
} from './SettingsList';
import { CompileSummary } from './SourceCompileStatus';
import { useProjectCompileStatus } from './useProjectCompileStatus';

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
    intro?: string;
    projectUuid: string;
    dbtSourceWarehouseConnectionUuid?: string | null;
    nameAfterRepository?: boolean;
}> = ({
    form,
    intro,
    projectUuid,
    dbtSourceWarehouseConnectionUuid,
    nameAfterRepository = false,
}) => (
    <FormProvider form={form}>
        <ProjectFormProvider
            isDbtSource
            progressive
            revealAfterSignIn
            projectUuid={projectUuid}
            dbtSourceWarehouseConnectionUuid={dbtSourceWarehouseConnectionUuid}
        >
            <Stack gap="md">
                {intro ? (
                    <Text size="sm" c="dimmed">
                        {intro}
                    </Text>
                ) : null}
                {nameAfterRepository ? null : (
                    <TextInput
                        label="Name"
                        placeholder="e.g. marketing_dbt"
                        required
                        {...form.getInputProps('name')}
                    />
                )}
                <DbtSettingsForm disabled={false} />
                {nameAfterRepository &&
                (hasRepository(form) || !!form.errors.name) ? (
                    <TextInput
                        label="Name"
                        description="Lightdash fills this in from the repository. Tables from this source keep this name as a prefix when names clash."
                        placeholder="e.g. finance_dbt"
                        required
                        {...form.getInputProps('name')}
                    />
                ) : null}
            </Stack>
        </ProjectFormProvider>
    </FormProvider>
);

const hasRepository = (form: Form) => {
    const repository: unknown = Reflect.get(form.values.dbt, 'repository');
    return typeof repository === 'string' && repository.trim() !== '';
};

const nameFromRepository = (repository: string | undefined): string =>
    (repository?.split('/').pop() ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');

const AddDbtSourceInline: FC<{
    projectUuid: string;
    bindings: DbtSourceBindings | undefined;
    onDone: () => void;
    onAdded: () => void;
    warehouseTypeOf?: (
        warehouseConnectionUuid: string,
    ) => WarehouseTypes | undefined;
}> = ({ projectUuid, bindings, onDone, onAdded, warehouseTypeOf }) => {
    const form = useForm({
        initialValues: {
            name: '',
            dbt: { ...dbtDefaults.formValues[DbtProjectType.GITHUB] },
            warehouseLocation: toFormLocation(undefined),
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
    const filledName = useRef('');
    const repository =
        'repository' in form.values.dbt
            ? (form.values.dbt.repository as string | undefined)
            : undefined;
    useEffect(() => {
        const suggestion = nameFromRepository(repository);
        if (!suggestion) return;
        const current = form.values.name;
        if (current === '' || current === filledName.current) {
            filledName.current = suggestion;
            form.setFieldValue('name', suggestion);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [repository]);

    const projectConnection = bindings?.connections.find(
        (connection) => connection.isOriginal,
    );
    const [connectionUuid, setConnectionUuid] = useState<string | null>(null);
    const bindMutation = useBindDbtSource(projectUuid);
    const handleCreated = async (source: ProjectDbtSourceSummary) => {
        const chosen = bindings?.connections.find(
            (connection) =>
                connection.warehouseConnectionUuid === connectionUuid,
        );
        if (chosen && !chosen.isOriginal) {
            await bindMutation.mutateAsync({
                projectDbtSourceUuid: source.projectDbtSourceUuid,
                warehouseConnectionUuid: chosen.warehouseConnectionUuid,
            });
        }
        onAdded();
        onDone();
    };
    const createMutation = useCreateProjectDbtSourceMutation(projectUuid, {
        onSuccess: (source) => void handleCreated(source),
    });

    const repositoryChosen = hasRepository(form);
    const handleSubmit = () => {
        const { hasErrors } = form.validate();
        if (hasErrors) return;
        createMutation.mutate({
            name: form.values.name.trim(),
            dbtConnection: form.values.dbt,
            warehouseLocation: toApiLocation(form.values.warehouseLocation),
        });
    };

    return (
        <Stack gap="md">
            <DbtSourceFields
                form={form}
                projectUuid={projectUuid}
                nameAfterRepository
            />
            {bindings && repositoryChosen ? (
                <Stack gap={6}>
                    <Text size="sm" fw={500}>
                        Compiles against
                    </Text>
                    <ConnectionPills
                        label="Compiles against"
                        connections={bindings.connections.map((connection) => ({
                            ...connection,
                            warehouseType: warehouseTypeOf?.(
                                connection.warehouseConnectionUuid,
                            ),
                        }))}
                        value={
                            connectionUuid ??
                            projectConnection?.warehouseConnectionUuid ??
                            null
                        }
                        onChange={setConnectionUuid}
                        addTo={getWarehouseConnectionPath(
                            projectUuid,
                            NEW_CONNECTION_ID,
                        )}
                    />
                </Stack>
            ) : null}
            {bindMutation.error ? (
                <Text size="sm" c="red">
                    {bindMutation.error.error.message}
                </Text>
            ) : null}
            <Group justify="flex-end" gap="sm" className={classes.footer}>
                <Button
                    variant={repositoryChosen ? 'default' : 'subtle'}
                    color={repositoryChosen ? undefined : 'gray'}
                    onClick={onDone}
                    disabled={createMutation.isLoading}
                >
                    Cancel
                </Button>
                {repositoryChosen ? (
                    <Button
                        onClick={handleSubmit}
                        loading={
                            createMutation.isLoading || bindMutation.isLoading
                        }
                    >
                        Add and compile
                    </Button>
                ) : null}
            </Group>
        </Stack>
    );
};

const EditDbtSourceInlineForm: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    connection: DbtProjectConfig | null;
    onClose: () => void;
    onSaved: () => void;
    saveDisabled: boolean;
}> = ({ projectUuid, source, connection, onClose, onSaved, saveDisabled }) => {
    const updateMutation = useUpdateProjectDbtSourceMutation(projectUuid, {
        onSuccess: () => {
            onSaved();
            onClose();
        },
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
        updateMutation.mutate({
            projectDbtSourceUuid: source.projectDbtSourceUuid,
            data: {
                ...(name === source.name ? {} : { name }),
                dbtConnection: form.values.dbt,
                warehouseLocation: toApiLocation(form.values.warehouseLocation),
            },
        });
    };

    return (
        <Stack gap="md">
            <DbtSourceFields
                form={form}
                projectUuid={projectUuid}
                dbtSourceWarehouseConnectionUuid={
                    dbtSourceWarehouseConnectionUuid
                }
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
                    disabled={saveDisabled}
                >
                    Save and compile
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
    onSaved: () => void;
    saveDisabled: boolean;
}> = ({
    projectUuid,
    source,
    connectionSelect,
    onClose,
    onSaved,
    saveDisabled,
}) => {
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
                    onSaved={onSaved}
                    saveDisabled={saveDisabled}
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

const ExternalLink: FC<{ href?: string; children: string }> = ({
    href,
    children,
}) =>
    href ? (
        <Anchor href={href} target="_blank" rel="noreferrer" inherit>
            {children}
        </Anchor>
    ) : (
        children
    );

const SourceDetails: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    primaryConnection?: DbtProjectConfig;
    isLightdashYaml: boolean;
}> = ({ projectUuid, source, primaryConnection, isLightdashYaml }) => {
    const { data } = useProjectDbtSource(
        projectUuid,
        source.isPrimary ? undefined : source.projectDbtSourceUuid,
    );
    const links = gitWebLinks(
        source.isPrimary ? primaryConnection : data?.dbtConnection,
    );
    const folder = source.repository
        ? source.projectSubPath || '/'
        : source.projectSubPath;
    return (
        <DetailsList
            items={[
                {
                    label: 'Format',
                    value: isLightdashYaml ? 'Lightdash YAML' : null,
                },
                {
                    label: 'Type',
                    value: source.type
                        ? DbtProjectTypeLabels[source.type]
                        : null,
                },
                {
                    label: 'Repository',
                    value: source.repository ? (
                        <ExternalLink href={links?.repository}>
                            {source.repository}
                        </ExternalLink>
                    ) : null,
                },
                {
                    label: 'Branch',
                    value: source.branch ? (
                        <ExternalLink href={links?.branch}>
                            {source.branch}
                        </ExternalLink>
                    ) : null,
                },
                {
                    label: 'Project folder',
                    value: folder ? (
                        <ExternalLink href={links?.folder}>
                            {folder}
                        </ExternalLink>
                    ) : null,
                },
                { label: 'Database', value: source.warehouseLocation.database },
                { label: 'Schema', value: source.warehouseLocation.schema },
            ].filter((item) => !!item.value)}
        />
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
    primarySavedAt?: number;
    primaryConnection?: DbtProjectConfig;
    primaryIsLightdashYaml?: boolean;
    addDisabledReason?: string;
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
    primarySavedAt,
    primaryConnection,
    primaryIsLightdashYaml = false,
    addDisabledReason,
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
    const [editingSources, setEditingSources] = useState<Set<string>>(
        () => new Set(),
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
    const [isAdding, setIsAdding] = useState(false);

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
    const toggle = (source: ProjectDbtSourceSummary) => {
        const closing = openSources.has(source.projectDbtSourceUuid);
        setOpenSources((open) => {
            const next = new Set(open);
            if (closing) {
                next.delete(source.projectDbtSourceUuid);
            } else {
                next.add(source.projectDbtSourceUuid);
            }
            return next;
        });
        if (closing) setEditing(source.projectDbtSourceUuid, false);
    };
    const isEditing = (source: ProjectDbtSourceSummary) =>
        editingSources.has(source.projectDbtSourceUuid) ||
        (source.isPrimary && primaryEditorForcedOpen);
    const setEditing = (sourceUuid: string, editing: boolean) =>
        setEditingSources((current) => {
            const next = new Set(current);
            if (editing) {
                next.add(sourceUuid);
            } else {
                next.delete(sourceUuid);
            }
            return next;
        });
    const stopEditing = (source: ProjectDbtSourceSummary) =>
        setEditing(source.projectDbtSourceUuid, false);

    const primarySourceUuid = primarySource?.projectDbtSourceUuid;
    useEffect(() => {
        if (primarySavedAt && primarySourceUuid) {
            setEditing(primarySourceUuid, false);
        }
    }, [primarySavedAt, primarySourceUuid]);

    const rowFor = (source: ProjectDbtSourceSummary): SettingsListRow => ({
        key: source.projectDbtSourceUuid,
        label: source.name,
        icon: (
            <img
                src={
                    source.isPrimary && primaryIsLightdashYaml
                        ? LightdashLogo
                        : DbtLogo
                }
                alt=""
            />
        ),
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
        relation: isLoadingBindings ? (
            <Skeleton h={12} w="70%" radius="sm" aria-label="Loading" />
        ) : (
            relationFor(source)
        ),
        isOpen: isOpen(source),
        onToggle: () => toggle(source),
        toggleDisabled: source.isPrimary && primaryEditorForcedOpen,
        details: (
            <SourceDetails
                projectUuid={projectUuid}
                source={source}
                primaryConnection={primaryConnection}
                isLightdashYaml={source.isPrimary && primaryIsLightdashYaml}
            />
        ),
        isEditing: isEditing(source),
        onEdit: disabled
            ? undefined
            : () => setEditing(source.projectDbtSourceUuid, true),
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
                        stopEditing(source);
                    }}
                />
            ) : undefined
        ) : (
            <EditDbtSourceInline
                projectUuid={projectUuid}
                source={source}
                onClose={() => stopEditing(source)}
                onSaved={() => compile({ syncContent: false })}
                saveDisabled={disabled || compileStatus.kind === 'running'}
                connectionSelect={
                    bindings ? (
                        <Stack gap={6}>
                            <Text size="sm" fw={500}>
                                Compiles against
                            </Text>
                            <DbtSourceConnectionSelect
                                projectUuid={projectUuid}
                                source={source}
                                bindings={bindings}
                                onRebound={setRebound}
                                warehouseTypeOf={warehouseTypeOf}
                                addConnectionTo={getWarehouseConnectionPath(
                                    projectUuid,
                                    NEW_CONNECTION_ID,
                                )}
                            />
                        </Stack>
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
                        onAdd={() => setIsAdding(true)}
                        addDisabled={!!addDisabledReason}
                        addDisabledReason={addDisabledReason}
                        newRow={
                            isAdding
                                ? {
                                      label: 'New source',
                                      icon: <img src={DbtLogo} alt="" />,
                                      editor: (
                                          <AddDbtSourceInline
                                              projectUuid={projectUuid}
                                              bindings={bindings}
                                              warehouseTypeOf={warehouseTypeOf}
                                              onDone={() => setIsAdding(false)}
                                              onAdded={() =>
                                                  compile({
                                                      syncContent: false,
                                                  })
                                              }
                                          />
                                      ),
                                  }
                                : undefined
                        }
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
                        onSuccess: () => {
                            setSourceToRemove(null);
                            compile({ syncContent: false });
                        },
                    });
                }}
            >
                <Text>
                    Remove{' '}
                    <Text span fw={600}>
                        {sourceToRemove?.name}
                    </Text>
                    ? Lightdash compiles the project straight after, and its
                    models leave this project.
                </Text>
            </MantineModal>
        </Card>
    );
};

export default DbtSourcesPanel;
