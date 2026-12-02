import { subject } from '@casl/ability';
import {
    FeatureFlags,
    omitEmptySecrets,
    ProjectType,
    SnowflakeAuthenticationType,
    supportsConnectionDatabaseListing,
    supportsMultipleConnections,
    validateWarehouseConnectionName,
    WAREHOUSE_CONNECTION_NAME_MAX_LENGTH,
    WarehouseTypes,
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
    Tooltip,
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
import { EnableMultipleConnectionsModal } from './EnableMultipleConnections';
import {
    ErrorAlert,
    InlineLoadFailed,
    ListLoadFailed,
    ColumnLoadFailed,
} from './FailureStates';
import { useForm } from './formContext';
import { isNativeDbtConnection } from './isNativeDbtConnection';
import { getWarehouseLabel } from './ProjectConnectFlow/utils';
import {
    DetailsList,
    SettingsList,
    SettingsListSkeleton,
    type SettingsListRow,
} from './SettingsList';
import { UsedByLinks } from './UsedByLinks';
import WarehouseDatabaseListingFields, {
    type WarehouseDatabaseListingValues,
} from './WarehouseDatabaseListingFields';
import { warehouseDefaultValues } from './WarehouseForms/defaultValues';
import { warehouseValueValidators } from './WarehouseForms/validators';
import { WarehouseLogo } from './WarehouseLogo';

const PROJECT_CONNECTION_KEY = 'project-connection';

const firstText = (credentials: object, keys: string[]) =>
    keys
        .map((key) => Reflect.get(credentials, key))
        .find(
            (value): value is string =>
                typeof value === 'string' && value.trim() !== '',
        );

const connectionIdentity = (
    credentials: Project['warehouseConnection'],
): string | null => {
    if (!credentials) return null;
    const identity = [
        firstText(credentials, [
            'host',
            'serverHostName',
            'account',
            'project',
            'region',
        ]),
        firstText(credentials, ['dbname', 'database', 'dataset']),
    ]
        .filter(Boolean)
        .join(' · ');
    return identity || null;
};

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
    if (isInitialLoading) return <ConnectionFormSkeleton fields={2} />;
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
}> = ({
    projectUuid,
    warehouseType,
    primaryRequiresUserCredentials,
    onClose,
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
            <Group justify="flex-end" gap="sm">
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
            </Group>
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

const testsOnSave = (credentials: CreateWarehouseCredentials) =>
    !(
        credentials.type === WarehouseTypes.SNOWFLAKE &&
        credentials.authenticationType === SnowflakeAuthenticationType.NONE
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

const removeBlockedReason = (usedBy: ProjectDbtSourceSummary[]) => {
    if (usedBy.length === 0) return null;
    const names = usedBy.map((source) => source.name);
    const list =
        names.length === 1
            ? names[0]
            : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return `Used by ${list}. Point ${names.length === 1 ? 'it' : 'them'} at another connection on Model sources, then remove this one.`;
};

const RemoveConnectionButton: FC<{
    onRemove: () => void;
    blockedReason: string | null;
    disabled: boolean;
}> = ({ onRemove, blockedReason, disabled }) => (
    <Tooltip w={280} multiline disabled={!blockedReason} label={blockedReason}>
        <span>
            <Button
                variant="subtle"
                color="red"
                leftSection={<MantineIcon icon={IconTrash} />}
                onClick={onRemove}
                disabled={disabled || !!blockedReason}
            >
                Remove connection
            </Button>
        </span>
    </Tooltip>
);

const EditConnectionInlineForm: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    credentials: CreateWarehouseCredentials;
    usedBy: ProjectDbtSourceSummary[];
    onClose: () => void;
    onRemove: () => void;
}> = ({ projectUuid, connection, credentials, usedBy, onClose, onRemove }) => {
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
            <Group justify="space-between" gap="sm">
                <RemoveConnectionButton
                    onRemove={onRemove}
                    blockedReason={removeBlockedReason(usedBy)}
                    disabled={isSaving}
                />
                <Group gap="sm">
                    <Button
                        variant="default"
                        onClick={onClose}
                        disabled={isSaving}
                    >
                        Cancel
                    </Button>
                    <Button onClick={handleSubmit} loading={isSaving}>
                        {testsOnSave(form.values.warehouse)
                            ? 'Test and save'
                            : 'Save changes'}
                    </Button>
                </Group>
            </Group>
        </Stack>
    );
};

const EditConnectionInline: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    usedBy: ProjectDbtSourceSummary[];
    onClose: () => void;
    onRemove: () => void;
}> = ({ projectUuid, connection, usedBy, onClose, onRemove }) => {
    const { data, error, isInitialLoading, isError, isFetching, refetch } =
        useWarehouseConnection(projectUuid, connection.warehouseConnectionUuid);

    if (isError) {
        return (
            <InlineLoadFailed
                what="this connection"
                message={error?.error?.message}
                retrying={isFetching}
                onRetry={() => void refetch()}
            >
                <Button variant="default" size="xs" onClick={onClose}>
                    Cancel
                </Button>
            </InlineLoadFailed>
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
            usedBy={usedBy}
            onClose={onClose}
            onRemove={onRemove}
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
    editor: ReactNode;
    hint?: ReactNode;
    testResults?: ReactNode;
    saving: boolean;
    testing: boolean;
    disabled: boolean;
    onTest?: () => void;
    onCancel: () => void;
}> = ({
    projectUuid,
    connection,
    editor,
    hint,
    testResults,
    saving,
    testing,
    disabled,
    onTest,
    onCancel,
}) => {
    const [name, setName] = useState(connection?.name ?? '');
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
    const updateMutation = useUpdateWarehouseConnection(projectUuid, {
        onSuccess: () => listingForm.resetDirty(),
    });
    const supportsListing =
        !!connection &&
        supportsConnectionDatabaseListing(connection.warehouseType);

    const saveConnectionSettings = (event: MouseEvent<HTMLButtonElement>) => {
        if (!connection) return;
        const trimmed = name.trim();
        if (trimmed !== connection.name) {
            const error = validateWarehouseConnectionName(trimmed);
            if (error) {
                event.preventDefault();
                setNameError(error);
                return;
            }
            renameMutation.mutate({
                warehouseConnectionUuid: connection.warehouseConnectionUuid,
                name: trimmed,
            });
        }
        if (supportsListing && listingForm.isDirty()) {
            updateMutation.mutate({
                warehouseConnectionUuid: connection.warehouseConnectionUuid,
                data: listingForm.values,
            });
        }
    };

    return (
        <Stack gap="md">
            {connection ? (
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
            {testResults}
            {hint}
            {renameMutation.error &&
            renameMutation.error.error.message !== nameError ? (
                <ErrorAlert
                    title="Couldn't rename the connection"
                    message={renameMutation.error.error.message}
                />
            ) : null}
            {updateMutation.error ? (
                <ErrorAlert
                    title="Couldn't save the SQL runner settings"
                    message={updateMutation.error.error.message}
                />
            ) : null}
            <Group justify="space-between" gap="sm">
                <span />
                <Group gap="sm" wrap="nowrap">
                    <Button
                        variant="default"
                        loading={testing}
                        disabled={disabled || testing}
                        onClick={onTest}
                    >
                        Test connection
                    </Button>
                    <Button
                        variant="default"
                        disabled={saving}
                        onClick={() => {
                            setName(connection?.name ?? '');
                            setNameError(null);
                            listingForm.reset();
                            onCancel();
                        }}
                    >
                        Cancel
                    </Button>
                    <Button
                        type="submit"
                        loading={
                            saving ||
                            renameMutation.isLoading ||
                            updateMutation.isLoading
                        }
                        disabled={disabled}
                        onClick={saveConnectionSettings}
                    >
                        Save
                    </Button>
                </Group>
            </Group>
        </Stack>
    );
};

type Props = {
    savedProject: Project;
    primaryEditor?: ReactNode;
    primaryEditorForcedOpen?: boolean;
    primaryHint?: ReactNode;
    primaryTestResults?: ReactNode;
    primarySaving?: boolean;
    primaryTesting?: boolean;
    onPrimaryTest?: () => void;
    onPrimaryCancel?: () => void;
    primarySavedAt?: number;
    disabled?: boolean;
};

const ConnectionsPanel: FC<Props> = ({
    savedProject,
    primaryEditor,
    primaryEditorForcedOpen = false,
    primaryHint,
    primaryTestResults,
    primarySaving = false,
    primaryTesting = false,
    onPrimaryTest,
    onPrimaryCancel,
    primarySavedAt,
    disabled = false,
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
    const [openRows, setOpenRows] = useState<Set<string>>(() => {
        if (!linkedConnection || wantsNewConnection) return new Set();
        return new Set([
            linkedConnection === PROJECT_CONNECTION_ID
                ? PROJECT_CONNECTION_KEY
                : linkedConnection,
        ]);
    });
    const [connectionToRemove, setConnectionToRemove] =
        useState<WarehouseConnection | null>(null);
    const [isAddOpen, setIsAddOpen] = useState(false);
    const [isEnableOpen, setIsEnableOpen] = useState(false);
    const enableWarehouseType = isSingleMode
        ? enableFlow?.warehouseType
        : undefined;
    if (isEnableOpen && !enableWarehouseType) setIsEnableOpen(false);

    const isOpen = (key: string, isPrimary: boolean) =>
        openRows.has(key) || (isPrimary && primaryEditorForcedOpen);
    const [editingRows, setEditingRows] = useState<Set<string>>(
        () => new Set(),
    );
    const isEditing = (key: string, isPrimary: boolean) =>
        editingRows.has(key) || (isPrimary && primaryEditorForcedOpen);
    const setEditing = (key: string, editing: boolean) =>
        setEditingRows((current) => {
            const next = new Set(current);
            if (editing) next.add(key);
            else next.delete(key);
            return next;
        });
    const toggle = (key: string) => {
        const closing = openRows.has(key);
        setOpenRows((open) => {
            const next = new Set(open);
            if (closing) next.delete(key);
            else next.add(key);
            return next;
        });
        if (closing) setEditing(key, false);
    };
    useEffect(() => {
        if (primarySavedAt) setEditing(PROJECT_CONNECTION_KEY, false);
    }, [primarySavedAt]);
    const editProps = (key: string, isPrimary: boolean) => ({
        isEditing: isEditing(key, isPrimary),
        onEdit:
            disabled || !managesConnections
                ? undefined
                : () => setEditing(key, true),
    });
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
        key: string,
        connection?: WarehouseConnection,
    ) =>
        primaryEditor === undefined ? undefined : (
            <ProjectConnectionEditor
                key={connection?.name}
                projectUuid={projectUuid}
                connection={connection}
                editor={primaryEditor}
                hint={primaryHint}
                testResults={primaryTestResults}
                saving={primarySaving}
                testing={primaryTesting}
                disabled={disabled}
                onTest={onPrimaryTest}
                onCancel={() => {
                    onPrimaryCancel?.();
                    setEditing(key, false);
                }}
            />
        );

    const usage =
        bindings && sources
            ? sourcesByConnection(bindings, sources)
            : undefined;
    const relation = (text: string) => (
        <Text size="sm" truncate>
            {text}
        </Text>
    );
    const relationPending = (
        <Skeleton h={12} w="70%" radius="sm" aria-label="Loading" />
    );

    const singleRow = (): SettingsListRow => {
        const warehouseType = savedProject.warehouseConnection?.type;
        const label =
            (warehouseType && getWarehouseLabel(warehouseType)) ||
            'Warehouse connection';
        return {
            key: PROJECT_CONNECTION_KEY,
            label,
            icon: warehouseIcon(warehouseType),
            name: (
                <Text fw={600} size="sm" truncate>
                    {label}
                </Text>
            ),
            sub: connectionIdentity(savedProject.warehouseConnection),
            relation:
                listMissing || sourcesMissing ? null : isLoadingSources ? (
                    relationPending
                ) : (
                    <UsedByLinks
                        projectUuid={projectUuid}
                        primaryIsLightdashYaml={isNativeDbtConnection(
                            savedProject.dbtConnection,
                        )}
                        sources={sources ?? []}
                        emptyLabel="—"
                    />
                ),
            isOpen: isOpen(PROJECT_CONNECTION_KEY, true),
            onToggle: () => toggle(PROJECT_CONNECTION_KEY),
            toggleDisabled: primaryEditorForcedOpen,
            editor: primaryEditorBlock(PROJECT_CONNECTION_KEY),
            details: projectDetails,
            ...editProps(PROJECT_CONNECTION_KEY, true),
        };
    };

    const connectionRow = (
        connection: WarehouseConnection,
    ): SettingsListRow => {
        const key = connection.isOriginal
            ? PROJECT_CONNECTION_KEY
            : connection.warehouseConnectionUuid;
        const usedBy = usage?.get(connection.warehouseConnectionUuid);
        return {
            key,
            label: connection.name,
            icon: warehouseIcon(connection.warehouseType),
            name: (
                <Text fw={600} size="sm" truncate>
                    {connection.name}
                </Text>
            ),
            relation: usedBy ? (
                <UsedByLinks
                    projectUuid={projectUuid}
                    primaryIsLightdashYaml={isNativeDbtConnection(
                        savedProject.dbtConnection,
                    )}
                    sources={usedBy}
                    emptyLabel="SQL runner only"
                />
            ) : usageMissing ? null : usage ? (
                relation('—')
            ) : (
                relationPending
            ),
            isOpen: isOpen(key, connection.isOriginal),
            onToggle: () => toggle(key),
            toggleDisabled: connection.isOriginal && primaryEditorForcedOpen,
            details: connection.isOriginal ? (
                projectDetails
            ) : (
                <SavedConnectionDetails
                    projectUuid={projectUuid}
                    connection={connection}
                />
            ),
            ...editProps(key, connection.isOriginal),
            editor: connection.isOriginal ? (
                primaryEditorBlock(key, connection)
            ) : (
                <EditConnectionInline
                    projectUuid={projectUuid}
                    connection={connection}
                    usedBy={usedBy ?? []}
                    onClose={() => setEditing(key, false)}
                    onRemove={() => setConnectionToRemove(connection)}
                />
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
                    <SettingsListSkeleton relationHeader="Used by" rows={2} />
                ) : (
                    <SettingsList
                        relationHeader="Used by"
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
                        rows={
                            listing
                                ? listing.connections.map(connectionRow)
                                : [singleRow()]
                        }
                        {...(listFailed ? {} : addProps)}
                        newRow={
                            isAddOpen && listing && originalWarehouseType
                                ? {
                                      label: 'New connection',
                                      icon: warehouseIcon(
                                          originalWarehouseType,
                                      ),
                                      editor: (
                                          <AddConnectionInline
                                              projectUuid={projectUuid}
                                              warehouseType={
                                                  originalWarehouseType
                                              }
                                              primaryRequiresUserCredentials={
                                                  primaryRequiresUserCredentials
                                              }
                                              onClose={() =>
                                                  setIsAddOpen(false)
                                              }
                                          />
                                      ),
                                  }
                                : undefined
                        }
                    />
                )}
            </Stack>

            {isEnableOpen && enableWarehouseType && (
                <EnableMultipleConnectionsModal
                    projectUuid={projectUuid}
                    warehouseType={enableWarehouseType}
                    primaryRequiresUserCredentials={
                        primaryRequiresUserCredentials
                    }
                    onClose={() => setIsEnableOpen(false)}
                />
            )}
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
