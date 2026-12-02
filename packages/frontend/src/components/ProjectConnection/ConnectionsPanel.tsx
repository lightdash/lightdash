import { subject } from '@casl/ability';
import {
    FeatureFlags,
    omitEmptySecrets,
    ProjectType,
    supportsConnectionDatabaseListing,
    supportsMultipleConnections,
    validateWarehouseConnectionName,
    WAREHOUSE_CONNECTION_NAME_MAX_LENGTH,
    type WarehouseTypes,
    type ApiError,
    type CreateWarehouseCredentials,
    type ProjectDbtSourceSummary,
    type Project,
    type WarehouseConnection,
} from '@lightdash/common';
import {
    Box,
    Button,
    Group,
    Skeleton,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import {
    useForm as useMantineForm,
    type UseFormReturnType,
} from '@mantine/form';
import { IconTrash } from '@tabler/icons-react';
import {
    useEffect,
    useRef,
    useState,
    type FC,
    type KeyboardEvent,
    type MouseEvent,
    type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router';
import { useDbtSourceBindings } from '../../hooks/useDbtSourceBindings';
import { useProjectDbtSources } from '../../hooks/useProjectDbtSources';
import { useServerFeatureFlag } from '../../hooks/useServerOrClientFeatureFlag';
import {
    hidesConnectionsPanel,
    useCreateWarehouseConnection,
    useDeleteWarehouseConnection,
    useRenameSingleWarehouseConnection,
    useRenameWarehouseConnection,
    useUpdateWarehouseConnection,
    useWarehouseConnection,
    useWarehouseConnections,
    type ProjectWarehouseConnectionsMode,
} from '../../hooks/useWarehouseConnections';
import { useEnableMultipleConnections } from '../../hooks/useWarehouseConnectionSwitch';
import useApp from '../../providers/App/useApp';
import MantineIcon from '../common/MantineIcon';
import MantineModal from '../common/MantineModal';
import {
    CONNECTION_SEARCH_PARAM,
    NEW_CONNECTION_ID,
    PROJECT_CONNECTION_ID,
} from '../Settings/warehouseSettingsPath';
import { ConnectionFields } from './ConnectionFields';
import { unusedDbtFormValues } from './connectionFormDefaults';
import { ConnectionFormSkeleton } from './ConnectionFormSkeleton';
import { sourcesByConnection } from './connectionUsage';
import { EnableMultipleConnectionsInline } from './EnableMultipleConnections';
import {
    ErrorAlert,
    InlineLoadFailed,
    ListLoadFailed,
    ColumnLoadFailed,
} from './FailureStates';
import { useForm } from './formContext';
import { isNativeDbtConnection } from './isNativeDbtConnection';
import { PanelFooter } from './PanelFooter';
import { getWarehouseLabel } from './ProjectConnectFlow/utils';
import { RailSection } from './RailSection';
import {
    DetailsList,
    SettingsList,
    SettingsListSkeleton,
    type SettingsListRow,
} from './SettingsList';
import { testsOnSave } from './testsOnSave';
import { UsedByLinks } from './UsedByLinks';
import { useListSelection } from './useListSelection';
import WarehouseDatabaseListingFields, {
    type WarehouseDatabaseListingValues,
} from './WarehouseDatabaseListingFields';
import { warehouseDefaultValues } from './WarehouseForms/defaultValues';
import { warehouseValueValidators } from './WarehouseForms/validators';
import { WarehouseLogo } from './WarehouseLogo';

const PROJECT_CONNECTION_KEY = 'project-connection';
const NEW_DRAFT_KEY = '__new__';

const DETAIL_FIELDS: [string, string][] = [
    ['account', 'Account'],
    ['host', 'Host'],
    ['serverHostName', 'Server host'],
    ['project', 'Project'],
    ['region', 'Region'],
    ['port', 'Port'],
    ['dbname', 'Database'],
    ['database', 'Database'],
    ['catalog', 'Catalog'],
    ['dataset', 'Dataset'],
    ['warehouse', 'Warehouse'],
    ['role', 'Role'],
    ['user', 'User'],
];

const credentialDetails = (credentials: object | null | undefined) => {
    if (!credentials) return [];
    const seen = new Set<string>();
    return DETAIL_FIELDS.flatMap(([key, label]) => {
        const value = Reflect.get(credentials, key);
        const text =
            typeof value === 'number'
                ? String(value)
                : typeof value === 'string'
                  ? value.trim()
                  : '';
        if (!text || seen.has(label)) return [];
        seen.add(label);
        return [{ label, value: text }];
    });
};

const databaseListingDetail = (connection: WarehouseConnection) => {
    if (connection.listAllDatabases) {
        return [{ label: 'SQL runner', value: 'All databases' }];
    }
    return connection.additionalDatabases.length > 0
        ? [
              {
                  label: 'SQL runner',
                  value: connection.additionalDatabases.join(', '),
              },
          ]
        : [];
};

const SavedConnectionDetails: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
}> = ({ projectUuid, connection }) => {
    const { data, error, isInitialLoading, isError, isFetching, refetch } =
        useWarehouseConnection(projectUuid, connection.warehouseConnectionUuid);
    if (isInitialLoading) {
        return (
            <Stack gap={10} aria-label="Loading connection details">
                <Skeleton h={12} w={180} radius="sm" />
                <Skeleton h={12} w={220} radius="sm" />
                <Skeleton h={12} w={160} radius="sm" />
            </Stack>
        );
    }
    if (isError) {
        return (
            <InlineLoadFailed
                what="this connection"
                message={error?.error?.message}
                retrying={isFetching}
                onRetry={() => void refetch()}
            />
        );
    }
    return (
        <DetailsList
            items={[
                {
                    label: 'Type',
                    value: getWarehouseLabel(connection.warehouseType),
                },
                ...credentialDetails(data?.warehouseConnection),
                ...databaseListingDetail(connection),
            ]}
        />
    );
};

const keepEnterInEditor = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
        event.preventDefault();
    }
};

const AddConnectionInline: FC<{
    projectUuid: string;
    warehouseType: WarehouseTypes;
    primaryRequiresUserCredentials: boolean;
    onClose: () => void;
    onNameChange?: (name: string) => void;
}> = ({
    projectUuid,
    warehouseType,
    primaryRequiresUserCredentials,
    onClose,
    onNameChange,
}) => {
    const mixedWarehouseFlag = useServerFeatureFlag(
        FeatureFlags.MixedWarehouseConnections,
    );
    const mixedTypesEnabled = mixedWarehouseFlag.data?.enabled === true;
    const form = useForm({
        initialValues: {
            name: '',
            warehouse: {
                ...warehouseDefaultValues[warehouseType],
            } as CreateWarehouseCredentials,
            ...unusedDbtFormValues,
        },
        validate: (values) => {
            const errors: Record<string, string> = {};
            const nameError = validateWarehouseConnectionName(
                values.name ?? '',
            );
            if (nameError) errors.name = nameError;
            Object.entries(
                warehouseValueValidators[values.warehouse.type],
            ).forEach(([field, validator]) => {
                const error = validator(
                    Reflect.get(values.warehouse, field),
                    values,
                );
                if (error) errors[`warehouse.${field}`] = error;
            });
            return errors;
        },
        validateInputOnBlur: true,
        onValuesChange: (values) => onNameChange?.(values.name ?? ''),
    });
    const nameRef = useRef<HTMLInputElement>(null);
    useEffect(() => {
        nameRef.current?.focus();
    }, []);
    const createMutation = useCreateWarehouseConnection(projectUuid, {
        onSuccess: onClose,
        onNameConflict: (message) => {
            form.setFieldError('name', message);
            nameRef.current?.focus();
        },
    });

    const handleSubmit = () => {
        if (form.validate().hasErrors) return;
        createMutation.mutate({
            name: form.values.name.trim(),
            warehouseConnection: form.values.warehouse,
        });
    };

    return (
        <Stack gap="md" onKeyDown={keepEnterInEditor}>
            <ConnectionFields
                form={form}
                nameRef={nameRef}
                projectUuid={projectUuid}
                warehouseType={warehouseType}
                primaryRequiresUserCredentials={primaryRequiresUserCredentials}
                showName
                allowMixedWarehouseTypes={mixedTypesEnabled}
            />
            {createMutation.error &&
            createMutation.error.error.message !== form.errors.name ? (
                <ErrorAlert
                    {...saveErrorProps(
                        createMutation.error,
                        warehouseType,
                        "Couldn't add the connection",
                    )}
                />
            ) : null}
            <PanelFooter justify="flex-end">
                <Button
                    variant="default"
                    onClick={onClose}
                    disabled={createMutation.isLoading}
                >
                    Cancel
                </Button>
                <Button
                    onClick={handleSubmit}
                    loading={createMutation.isLoading}
                >
                    {testsOnSave(form.values.warehouse)
                        ? 'Test and add'
                        : 'Add connection'}
                </Button>
            </PanelFooter>
        </Stack>
    );
};

const SqlRunnerListingFields: FC<{
    form: UseFormReturnType<WarehouseDatabaseListingValues>;
    warehouseType: WarehouseTypes;
    disabled: boolean;
}> = ({ form, warehouseType, disabled }) => (
    <Stack gap="xs">
        <Text size="sm" fw={600}>
            SQL runner
        </Text>
        <WarehouseDatabaseListingFields
            form={form}
            warehouseType={warehouseType}
            disabled={disabled}
        />
    </Stack>
);

const saveErrorProps = (
    error: ApiError,
    warehouseType: WarehouseTypes,
    title: string,
) =>
    error.error.name === 'WarehouseConnectionError'
        ? {
              title: `Couldn't connect to ${getWarehouseLabel(warehouseType) ?? 'the warehouse'}`,
              output: error.error.message,
          }
        : { title, message: error.error.message };

const joinNames = (names: string[]) =>
    names.length === 1
        ? names[0]
        : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const RailRemoveConnection: FC<{
    usedBy: ProjectDbtSourceSummary[];
    onRemove: () => void;
}> = ({ usedBy, onRemove }) => (
    <Stack gap={4} align="flex-start">
        <Button
            variant="subtle"
            color="red"
            size="compact-sm"
            leftSection={<MantineIcon icon={IconTrash} />}
            onClick={onRemove}
            disabled={usedBy.length > 0}
        >
            Remove connection
        </Button>
        {usedBy.length > 0 ? (
            <Text size="xs" c="dimmed">
                Point {joinNames(usedBy.map((source) => source.name))} at
                another connection to remove this one.
            </Text>
        ) : null}
    </Stack>
);

const EditConnectionInlineForm: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    credentials: CreateWarehouseCredentials;
    onClose: () => void;
    onNameChange?: (name: string) => void;
}> = ({ projectUuid, connection, credentials, onClose, onNameChange }) => {
    const savedProject = {
        warehouseConnection: credentials,
    } as Project;
    const nameRef = useRef<HTMLInputElement>(null);
    const form = useForm({
        initialValues: {
            name: connection.name,
            warehouse: credentials,
            ...unusedDbtFormValues,
        },
        validate: {
            name: (value: string) =>
                value.trim() === connection.name
                    ? null
                    : validateWarehouseConnectionName(value),
            warehouse: warehouseValueValidators[connection.warehouseType],
        },
        validateInputOnBlur: true,
        onValuesChange: (values) => onNameChange?.(values.name ?? ''),
    });
    const listingForm = useMantineForm<WarehouseDatabaseListingValues>({
        initialValues: {
            listAllDatabases: connection.listAllDatabases,
            additionalDatabases: connection.additionalDatabases,
        },
    });
    const updateMutation = useUpdateWarehouseConnection(projectUuid, {
        onSuccess: () => {},
    });
    const renameMutation = useRenameWarehouseConnection(projectUuid, {
        onSuccess: () => {},
        onNameConflict: (message) => {
            form.setFieldError('name', message);
            nameRef.current?.focus();
        },
        quietSuccess: true,
    });
    const supportsListing = supportsConnectionDatabaseListing(
        connection.warehouseType,
    );
    const isSaving = updateMutation.isLoading || renameMutation.isLoading;
    const [nameSaved, setNameSaved] = useState(false);

    const handleSubmit = async () => {
        if (form.validate().hasErrors) return;
        const name = form.values.name.trim();
        setNameSaved(false);
        renameMutation.reset();
        updateMutation.reset();
        try {
            if (name !== connection.name) {
                await renameMutation.mutateAsync({
                    warehouseConnectionUuid: connection.warehouseConnectionUuid,
                    name,
                });
                setNameSaved(true);
            }
            await updateMutation.mutateAsync({
                warehouseConnectionUuid: connection.warehouseConnectionUuid,
                data: {
                    warehouseConnection: omitEmptySecrets(
                        form.values.warehouse,
                    ),
                    ...(supportsListing ? listingForm.values : {}),
                },
            });
            onClose();
        } catch {
            return;
        }
    };

    return (
        <Stack gap="md" onKeyDown={keepEnterInEditor}>
            <ConnectionFields
                form={form}
                projectUuid={projectUuid}
                warehouseType={connection.warehouseType}
                allowMixedWarehouseTypes={false}
                savedProject={savedProject}
                warehouseConnectionUuid={connection.warehouseConnectionUuid}
                nameRef={nameRef}
                showName
            />
            {supportsListing ? (
                <SqlRunnerListingFields
                    form={listingForm}
                    warehouseType={connection.warehouseType}
                    disabled={isSaving}
                />
            ) : null}
            {renameMutation.error &&
            renameMutation.error.error.message !== form.errors.name ? (
                <ErrorAlert
                    title="Couldn't save the connection"
                    message={renameMutation.error.error.message}
                />
            ) : null}
            {updateMutation.error ? (
                <ErrorAlert
                    {...saveErrorProps(
                        updateMutation.error,
                        connection.warehouseType,
                        "Couldn't save the connection",
                    )}
                >
                    {nameSaved ? (
                        <Text size="sm">
                            The new name is saved. The other changes are not.
                        </Text>
                    ) : null}
                </ErrorAlert>
            ) : null}
            <PanelFooter justify="flex-end">
                <Group gap="sm">
                    <Button
                        variant="default"
                        onClick={onClose}
                        disabled={
                            isSaving ||
                            !(form.isDirty() || listingForm.isDirty())
                        }
                    >
                        Discard changes
                    </Button>
                    <Button onClick={handleSubmit} loading={isSaving}>
                        {testsOnSave(form.values.warehouse)
                            ? 'Test and save'
                            : 'Save changes'}
                    </Button>
                </Group>
            </PanelFooter>
        </Stack>
    );
};

const EditConnectionInline: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    onClose: () => void;
    onNameChange?: (name: string) => void;
}> = ({ projectUuid, connection, onClose, onNameChange }) => {
    const { data, error, isInitialLoading, isError, isFetching, refetch } =
        useWarehouseConnection(projectUuid, connection.warehouseConnectionUuid);

    if (isError) {
        return (
            <InlineLoadFailed
                what="this connection"
                message={error?.error?.message}
                retrying={isFetching}
                onRetry={() => void refetch()}
            />
        );
    }
    if (isInitialLoading || !data?.warehouseConnection) {
        return <ConnectionFormSkeleton />;
    }

    return (
        <EditConnectionInlineForm
            key={connection.warehouseConnectionUuid}
            projectUuid={projectUuid}
            connection={connection}
            credentials={data.warehouseConnection as CreateWarehouseCredentials}
            onNameChange={onNameChange}
            onClose={onClose}
        />
    );
};

const RemoveConnectionModal: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    onClose: () => void;
}> = ({ projectUuid, connection, onClose }) => {
    const deleteMutation = useDeleteWarehouseConnection(projectUuid, {
        onSuccess: onClose,
    });

    return (
        <MantineModal
            opened
            onClose={onClose}
            title="Remove connection"
            variant="delete"
            confirmLabel="Remove"
            confirmLoading={deleteMutation.isLoading}
            cancelDisabled={deleteMutation.isLoading}
            onConfirm={() =>
                deleteMutation.mutate(connection.warehouseConnectionUuid)
            }
        >
            <Stack gap="md">
                <Text>
                    Remove{' '}
                    <Text span fw={600}>
                        {connection.name}
                    </Text>
                    ?
                    {deleteMutation.error
                        ? null
                        : ' A connection that content still uses cannot be removed.'}
                </Text>
                {deleteMutation.error ? (
                    <ErrorAlert
                        title="Couldn't remove the connection"
                        message={deleteMutation.error.error.message}
                    />
                ) : null}
            </Stack>
        </MantineModal>
    );
};

const useCanAddConnection = (
    data: ProjectWarehouseConnectionsMode | undefined,
): boolean => {
    const mixedWarehouseFlag = useServerFeatureFlag(
        FeatureFlags.MixedWarehouseConnections,
    );
    if (data?.mode !== 'multiple') return false;
    const original = data.connections.find(
        (connection) => connection.isOriginal,
    );
    return (
        data.capabilities.canAddConnection &&
        supportsMultipleConnections(
            original?.warehouseType ?? null,
            mixedWarehouseFlag.data?.enabled === true,
        )
    );
};

const warehouseIcon = (warehouseType: WarehouseTypes | undefined) =>
    warehouseType ? <WarehouseLogo type={warehouseType} size={22} /> : null;

const ProjectConnectionEditor: FC<{
    projectUuid: string;
    connection?: WarehouseConnection;
    singleConnectionName?: string;
    editor: ReactNode;
    hint?: ReactNode;
    testBand?: ReactNode;
    saveLabel: string;
    saving: boolean;
    disabled: boolean;
    onCancel: () => void;
    pageDirty: boolean;
    onNameChange?: (name: string) => void;
}> = ({
    projectUuid,
    connection,
    singleConnectionName,
    editor,
    hint,
    testBand,
    saveLabel,
    saving,
    disabled,
    onCancel,
    pageDirty,
    onNameChange,
}) => {
    const savedName = connection?.name ?? singleConnectionName ?? '';
    const showsName = !!connection || singleConnectionName !== undefined;
    const [name, setName] = useState(savedName);
    const [nameError, setNameError] = useState<string | null>(null);
    const listingForm = useMantineForm<WarehouseDatabaseListingValues>({
        initialValues: {
            listAllDatabases: connection?.listAllDatabases ?? false,
            additionalDatabases: connection?.additionalDatabases ?? [],
        },
    });
    const renameMutation = useRenameWarehouseConnection(projectUuid, {
        onSuccess: () => {},
        onNameConflict: setNameError,
    });
    const singleRenameMutation =
        useRenameSingleWarehouseConnection(projectUuid);
    const renameError = renameMutation.error ?? singleRenameMutation.error;
    const updateMutation = useUpdateWarehouseConnection(projectUuid, {
        onSuccess: () => listingForm.resetDirty(),
    });
    const supportsListing =
        !!connection &&
        supportsConnectionDatabaseListing(connection.warehouseType);

    const saveConnectionSettings = (event: MouseEvent<HTMLButtonElement>) => {
        if (!showsName) return;
        const trimmed = name.trim();
        if (trimmed !== savedName) {
            const error = validateWarehouseConnectionName(trimmed);
            if (error) {
                event.preventDefault();
                setNameError(error);
                return;
            }
            if (connection) {
                renameMutation.mutate({
                    warehouseConnectionUuid: connection.warehouseConnectionUuid,
                    name: trimmed,
                });
            } else {
                singleRenameMutation.mutate(trimmed);
            }
        }
        if (connection && supportsListing && listingForm.isDirty()) {
            updateMutation.mutate({
                warehouseConnectionUuid: connection.warehouseConnectionUuid,
                data: listingForm.values,
            });
        }
    };

    return (
        <Stack gap="md">
            {showsName ? (
                <TextInput
                    label="Name"
                    description="Shown wherever this connection is picked."
                    required
                    maxLength={WAREHOUSE_CONNECTION_NAME_MAX_LENGTH}
                    value={name}
                    error={nameError}
                    onChange={(event) => {
                        setName(event.currentTarget.value);
                        setNameError(null);
                        onNameChange?.(event.currentTarget.value);
                    }}
                />
            ) : null}
            {editor}
            {supportsListing && connection ? (
                <SqlRunnerListingFields
                    form={listingForm}
                    warehouseType={connection.warehouseType}
                    disabled={saving}
                />
            ) : null}
            {hint}
            {renameError && renameError.error.message !== nameError ? (
                <ErrorAlert
                    title="Couldn't rename the connection"
                    message={renameError.error.message}
                />
            ) : null}
            {updateMutation.error ? (
                <ErrorAlert
                    title="Couldn't save the SQL runner settings"
                    message={updateMutation.error.error.message}
                />
            ) : null}
            <PanelFooter justify="flex-end" status={testBand}>
                <Group gap="sm" wrap="nowrap">
                    <Button
                        variant="default"
                        disabled={
                            saving ||
                            !(
                                pageDirty ||
                                name !== savedName ||
                                listingForm.isDirty()
                            )
                        }
                        onClick={() => {
                            setName(savedName);
                            setNameError(null);
                            listingForm.reset();
                            onCancel();
                        }}
                    >
                        Discard changes
                    </Button>
                    <Button
                        type="submit"
                        loading={
                            saving ||
                            renameMutation.isLoading ||
                            singleRenameMutation.isLoading ||
                            updateMutation.isLoading
                        }
                        disabled={disabled}
                        onClick={saveConnectionSettings}
                    >
                        {saveLabel}
                    </Button>
                </Group>
            </PanelFooter>
        </Stack>
    );
};

type Props = {
    savedProject: Project;
    primaryEditor?: ReactNode;
    primaryEditorForcedOpen?: boolean;
    primaryHint?: ReactNode;
    primaryTestBand?: ReactNode;
    primarySaveLabel?: string;
    primarySaving?: boolean;
    onPrimaryCancel?: () => void;
    primaryDirty?: boolean;
    primarySavedAt?: number;
    disabled?: boolean;
    readOnly?: boolean;
};

const ConnectionsPanel: FC<Props> = ({
    savedProject,
    primaryEditor,
    primaryEditorForcedOpen = false,
    primaryHint,
    primaryTestBand,
    primarySaveLabel = 'Save',
    primarySaving = false,
    onPrimaryCancel,
    primaryDirty = false,
    disabled = false,
    readOnly = false,
}) => {
    const { projectUuid } = savedProject;
    const { user } = useApp();
    const isPreview = savedProject.type === ProjectType.PREVIEW;
    const canManageProject =
        user.data?.ability.can(
            'manage',
            subject('Project', {
                organizationUuid: savedProject.organizationUuid,
                projectUuid,
            }),
        ) === true;
    const managesConnections = canManageProject && !isPreview;
    const isMultiRoute = savedProject.connectionRoute === 'multi';
    const primaryRequiresUserCredentials =
        savedProject.warehouseConnection?.requireUserCredentials === true;

    const {
        data,
        error,
        isInitialLoading,
        isEnabled,
        isFlagLoading,
        isFetching: isFetchingConnections,
        refetch: refetchConnections,
    } = useWarehouseConnections(projectUuid, managesConnections);
    const listFailed = !!error && !hidesConnectionsPanel(error);
    const listMissing = listFailed && data === undefined;
    const isListPending =
        isMultiRoute &&
        !isPreview &&
        (user.data === undefined ||
            isFlagLoading ||
            (isEnabled && isInitialLoading));
    const isHidden = !isEnabled || hidesConnectionsPanel(error);
    const listing = !isHidden && data?.mode === 'multiple' ? data : undefined;
    const isSingleMode = !isHidden && error === null && data?.mode === 'single';
    const enableFlow = useEnableMultipleConnections(projectUuid, isSingleMode);
    const canAddConnection = useCanAddConnection(listing);
    const {
        data: bindings,
        error: bindingsError,
        isError: isBindingsError,
        isFetching: isFetchingBindings,
        refetch: refetchBindings,
    } = useDbtSourceBindings(projectUuid, managesConnections && isMultiRoute);
    const {
        data: sources,
        error: sourcesError,
        isInitialLoading: isLoadingSources,
        isError: isSourcesError,
        isFetching: isFetchingSources,
        refetch: refetchSources,
    } = useProjectDbtSources(isPreview ? undefined : projectUuid);
    const usageFailed = isBindingsError || isSourcesError;
    const usageMissing =
        (isBindingsError && bindings === undefined) ||
        (isSourcesError && sources === undefined);
    const sourcesMissing = isSourcesError && sources === undefined;
    const retryUsage = () => {
        if (isBindingsError) void refetchBindings();
        if (isSourcesError) void refetchSources();
    };

    const [searchParams, setSearchParams] = useSearchParams();
    const linkedConnection = searchParams.get(CONNECTION_SEARCH_PARAM);
    const wantsNewConnection = linkedConnection === NEW_CONNECTION_ID;
    const linkedRowKey =
        !linkedConnection || wantsNewConnection
            ? undefined
            : linkedConnection === PROJECT_CONNECTION_ID
              ? PROJECT_CONNECTION_KEY
              : linkedConnection;
    const [connectionToRemove, setConnectionToRemove] =
        useState<WarehouseConnection | null>(null);
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [isEnableOpen, setIsEnableOpen] = useState(false);
    const enableWarehouseType = isSingleMode
        ? enableFlow?.warehouseType
        : undefined;
    if (isEnableOpen && !enableWarehouseType) setIsEnableOpen(false);

    const [formVersions, setFormVersions] = useState<Record<string, number>>(
        {},
    );
    const [draftNames, setDraftNames] = useState<Record<string, string>>({});
    const setDraftName = (key: string, name: string) =>
        setDraftNames((drafts) =>
            drafts[key] === name ? drafts : { ...drafts, [key]: name },
        );
    const clearDraftName = (key: string) =>
        setDraftNames((drafts) => {
            if (!(key in drafts)) return drafts;
            const next = { ...drafts };
            delete next[key];
            return next;
        });
    const shownName = (key: string, saved: string) =>
        draftNames[key]?.trim() || saved;
    const resetForm = (key: string) => {
        clearDraftName(key);
        setFormVersions((versions) => ({
            ...versions,
            [key]: (versions[key] ?? 0) + 1,
        }));
    };
    const canEdit = !readOnly && managesConnections;
    const projectDetails = (
        <DetailsList
            items={[
                ...(savedProject.warehouseConnection
                    ? [
                          {
                              label: 'Type',
                              value: getWarehouseLabel(
                                  savedProject.warehouseConnection.type,
                              ),
                          },
                      ]
                    : []),
                ...credentialDetails(savedProject.warehouseConnection),
            ]}
        />
    );

    const primaryEditorBlock = (
        connection?: WarehouseConnection,
        singleConnectionName?: string,
    ) =>
        primaryEditor === undefined ? undefined : (
            <ProjectConnectionEditor
                key={connection?.name ?? singleConnectionName}
                projectUuid={projectUuid}
                connection={connection}
                singleConnectionName={singleConnectionName}
                editor={primaryEditor}
                hint={primaryHint}
                testBand={primaryTestBand}
                saveLabel={primarySaveLabel}
                saving={primarySaving}
                disabled={disabled}
                onCancel={() => {
                    onPrimaryCancel?.();
                    clearDraftName(PROJECT_CONNECTION_KEY);
                }}
                onNameChange={(name) =>
                    setDraftName(PROJECT_CONNECTION_KEY, name)
                }
                pageDirty={primaryDirty}
            />
        );

    const usage =
        bindings && sources
            ? sourcesByConnection(bindings, sources)
            : undefined;
    const usedByRail = (
        usedBy: ProjectDbtSourceSummary[] | undefined,
        emptyLabel: string,
    ) =>
        usedBy === undefined ? null : (
            <RailSection title="Used by">
                <UsedByLinks
                    projectUuid={projectUuid}
                    primaryIsLightdashYaml={isNativeDbtConnection(
                        savedProject.dbtConnection,
                    )}
                    sources={usedBy}
                    emptyLabel={emptyLabel}
                />
            </RailSection>
        );
    const singleRow = (): SettingsListRow => {
        const warehouseType = savedProject.warehouseConnection?.type;
        const savedLabel =
            (!isMultiRoute && savedProject.warehouseConnectionName) ||
            (warehouseType && getWarehouseLabel(warehouseType)) ||
            'Warehouse connection';
        const usedBy =
            listMissing || sourcesMissing || isLoadingSources
                ? undefined
                : (sources ?? []);
        const editor = primaryEditorBlock(
            undefined,
            isMultiRoute ? undefined : savedLabel,
        );
        const extras = usedByRail(usedBy, 'No sources');
        const editable = canEdit && !!editor;
        return {
            key: PROJECT_CONNECTION_KEY,
            label: isMultiRoute
                ? savedLabel
                : shownName(PROJECT_CONNECTION_KEY, savedLabel),
            icon: warehouseIcon(warehouseType),
            formExtras: editable ? extras : undefined,
            detail: editable ? (
                editor
            ) : (
                <Stack gap="md">
                    {projectDetails}
                    {extras}
                </Stack>
            ),
        };
    };

    const connectionRow = (
        connection: WarehouseConnection,
    ): SettingsListRow => {
        const key = connection.isOriginal
            ? PROJECT_CONNECTION_KEY
            : connection.warehouseConnectionUuid;
        const usedBy = usageMissing
            ? undefined
            : usage?.get(connection.warehouseConnectionUuid);
        const editor = connection.isOriginal ? (
            primaryEditorBlock(connection)
        ) : (
            <EditConnectionInline
                key={`${key}-${formVersions[key] ?? 0}`}
                projectUuid={projectUuid}
                connection={connection}
                onClose={() => resetForm(key)}
                onNameChange={(name) => setDraftName(key, name)}
            />
        );
        const details = connection.isOriginal ? (
            projectDetails
        ) : (
            <SavedConnectionDetails
                projectUuid={projectUuid}
                connection={connection}
            />
        );
        return {
            key,
            label: shownName(key, connection.name),
            icon: warehouseIcon(connection.warehouseType),
            formExtras:
                canEdit && editor ? (
                    <>
                        {usedByRail(usedBy, 'SQL runner only')}
                        {connection.isOriginal ? null : (
                            <RailRemoveConnection
                                usedBy={usedBy ?? []}
                                onRemove={() =>
                                    setConnectionToRemove(connection)
                                }
                            />
                        )}
                    </>
                ) : undefined,
            detail:
                canEdit && editor ? (
                    editor
                ) : (
                    <Stack gap="md">
                        {details}
                        {usedByRail(usedBy, 'SQL runner only')}
                    </Stack>
                ),
        };
    };

    const originalWarehouseType = listing?.connections.find(
        (connection) => connection.isOriginal,
    )?.warehouseType;
    const addProps = listing
        ? {
              addLabel: 'Add connection',
              onAdd: () => setIsAddOpen(true),
              addDisabled: !canAddConnection || !originalWarehouseType,
              addDisabledReason: listing.capabilities.reason,
          }
        : isSingleMode && enableFlow
          ? {
                addLabel: 'Add connection',
                onAdd: () => setIsEnableOpen(true),
                addDisabled: !enableFlow.canEnable,
                addDisabledReason: enableFlow.reason,
            }
          : {};

    const rows = listing
        ? listing.connections.map(connectionRow)
        : [singleRow()];
    const [selectedKey, select] = useListSelection(
        rows.map((row) => row.key),
        linkedRowKey,
    );
    useEffect(() => {
        if (primaryEditorForcedOpen) select(PROJECT_CONNECTION_KEY);
    }, [primaryEditorForcedOpen, select]);

    const canOpenAddFromLink = !!addProps.onAdd && !addProps.addDisabled;
    const opensAddRow = !!listing;
    useEffect(() => {
        if (!wantsNewConnection || !canOpenAddFromLink) return;
        if (opensAddRow) setIsAddOpen(true);
        else setIsEnableOpen(true);
        setSearchParams(
            (params) => {
                params.delete(CONNECTION_SEARCH_PARAM);
                return params;
            },
            { replace: true },
        );
    }, [wantsNewConnection, canOpenAddFromLink, opensAddRow, setSearchParams]);

    return (
        <Box>
            <Stack gap="md">
                {isListPending ? (
                    <SettingsListSkeleton rows={2} />
                ) : (
                    <SettingsList
                        label="Warehouse connections"
                        rows={rows}
                        selectedKey={selectedKey}
                        onSelect={(key) => {
                            setIsAddOpen(false);
                            setIsEnableOpen(false);
                            clearDraftName(NEW_DRAFT_KEY);
                            select(key);
                        }}
                        scrollOnMount={!!linkedRowKey}
                        failed={
                            listMissing ? (
                                <ListLoadFailed
                                    what="the connection list"
                                    message={error?.error?.message}
                                    retrying={isFetchingConnections}
                                    onRetry={() => void refetchConnections()}
                                />
                            ) : listFailed ? (
                                <ColumnLoadFailed
                                    verb="refresh"
                                    what="the connection list"
                                    message={error?.error?.message}
                                    retrying={isFetchingConnections}
                                    onRetry={() => void refetchConnections()}
                                />
                            ) : usageFailed ? (
                                <ColumnLoadFailed
                                    verb={usageMissing ? 'load' : 'refresh'}
                                    what="which sources use each connection"
                                    message={
                                        (bindingsError ?? sourcesError)?.error
                                            ?.message
                                    }
                                    retrying={
                                        isFetchingBindings || isFetchingSources
                                    }
                                    onRetry={retryUsage}
                                />
                            ) : undefined
                        }
                        {...(listFailed ? {} : addProps)}
                        newRow={
                            isAddOpen && listing && originalWarehouseType
                                ? {
                                      label: 'New connection',
                                      draftLabel:
                                          draftNames[NEW_DRAFT_KEY]?.trim(),
                                      editor: (
                                          <AddConnectionInline
                                              onNameChange={(name) =>
                                                  setDraftName(
                                                      NEW_DRAFT_KEY,
                                                      name,
                                                  )
                                              }
                                              projectUuid={projectUuid}
                                              warehouseType={
                                                  originalWarehouseType
                                              }
                                              primaryRequiresUserCredentials={
                                                  primaryRequiresUserCredentials
                                              }
                                              onClose={() => {
                                                  setIsAddOpen(false);
                                                  clearDraftName(NEW_DRAFT_KEY);
                                              }}
                                          />
                                      ),
                                  }
                                : isEnableOpen && enableWarehouseType
                                  ? {
                                        label: 'New connection',
                                        draftLabel:
                                            draftNames[NEW_DRAFT_KEY]?.trim(),
                                        editor: (
                                            <EnableMultipleConnectionsInline
                                                onNameChange={(name) =>
                                                    setDraftName(
                                                        NEW_DRAFT_KEY,
                                                        name,
                                                    )
                                                }
                                                projectUuid={projectUuid}
                                                warehouseType={
                                                    enableWarehouseType
                                                }
                                                savedConnectionName={
                                                    savedProject.warehouseConnectionName
                                                }
                                                primaryRequiresUserCredentials={
                                                    primaryRequiresUserCredentials
                                                }
                                                onClose={() => {
                                                    setIsEnableOpen(false);
                                                    clearDraftName(
                                                        NEW_DRAFT_KEY,
                                                    );
                                                }}
                                            />
                                        ),
                                    }
                                  : undefined
                        }
                    />
                )}
            </Stack>

            {connectionToRemove && (
                <RemoveConnectionModal
                    projectUuid={projectUuid}
                    connection={connectionToRemove}
                    onClose={() => setConnectionToRemove(null)}
                />
            )}
        </Box>
    );
};

export default ConnectionsPanel;
