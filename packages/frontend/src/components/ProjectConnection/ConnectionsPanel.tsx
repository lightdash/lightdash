import { subject } from '@casl/ability';
import {
    assertUnreachable,
    FeatureFlags,
    omitEmptySecrets,
    ProjectType,
    supportsConnectionDatabaseListing,
    supportsMultipleConnections,
    validateWarehouseConnectionName,
    WAREHOUSE_CONNECTION_NAME_MAX_LENGTH,
    type WarehouseTypes,
    type CreateWarehouseCredentials,
    type Project,
    type WarehouseConnection,
} from '@lightdash/common';
import {
    ActionIcon,
    Box,
    Button,
    Card,
    Group,
    Menu,
    Skeleton,
    Stack,
    Text,
    TextInput,
    Title,
} from '@mantine/core';
import { useForm as useMantineForm } from '@mantine/form';
import { IconDatabase, IconDots, IconTrash } from '@tabler/icons-react';
import {
    useEffect,
    useRef,
    useState,
    type FC,
    type KeyboardEvent,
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
import DocumentationHelpButton from '../DocumentationHelpButton';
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
import { useForm } from './formContext';
import { isNativeDbtConnection } from './isNativeDbtConnection';
import {
    getWarehouseIcon,
    getWarehouseLabel,
} from './ProjectConnectFlow/utils';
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
    const { data, isInitialLoading } = useWarehouseConnection(
        projectUuid,
        connection.warehouseConnectionUuid,
    );
    if (isInitialLoading) return <ConnectionFormSkeleton fields={2} />;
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

const AddConnectionModal: FC<{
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
        <MantineModal
            opened
            onClose={onClose}
            title="Add a connection"
            size="lg"
            confirmLabel="Add connection"
            onConfirm={handleSubmit}
            confirmLoading={createMutation.isLoading}
            cancelDisabled={createMutation.isLoading}
        >
            <ConnectionFields
                form={form}
                nameRef={nameRef}
                projectUuid={projectUuid}
                warehouseType={warehouseType}
                primaryRequiresUserCredentials={primaryRequiresUserCredentials}
                showName
                allowMixedWarehouseTypes={mixedTypesEnabled}
                intro={
                    mixedTypesEnabled
                        ? 'Add another warehouse connection. It is tested before it is saved.'
                        : "Add another connection of the project's warehouse type. It is tested before it is saved."
                }
            />
        </MantineModal>
    );
};

const EditConnectionInlineForm: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    credentials: CreateWarehouseCredentials;
    onClose: () => void;
}> = ({ projectUuid, connection, credentials, onClose }) => {
    const savedProject = {
        warehouseConnection: credentials,
    } as Project;
    const updateMutation = useUpdateWarehouseConnection(projectUuid, {
        onSuccess: onClose,
    });
    const form = useForm({
        initialValues: {
            name: connection.name,
            warehouse: credentials,
            ...unusedDbtFormValues,
        },
        validate: {
            warehouse: warehouseValueValidators[connection.warehouseType],
        },
        validateInputOnBlur: true,
    });

    const handleSubmit = () => {
        if (form.validate().hasErrors) return;
        updateMutation.mutate({
            warehouseConnectionUuid: connection.warehouseConnectionUuid,
            data: {
                warehouseConnection: omitEmptySecrets(form.values.warehouse),
            },
        });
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
                showName={false}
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

const EditConnectionInline: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    onClose: () => void;
}> = ({ projectUuid, connection, onClose }) => {
    const { data, isInitialLoading } = useWarehouseConnection(
        projectUuid,
        connection.warehouseConnectionUuid,
    );

    if (isInitialLoading || !data?.warehouseConnection) {
        return <ConnectionFormSkeleton />;
    }

    return (
        <EditConnectionInlineForm
            key={connection.warehouseConnectionUuid}
            projectUuid={projectUuid}
            connection={connection}
            credentials={data.warehouseConnection as CreateWarehouseCredentials}
            onClose={onClose}
        />
    );
};

const RenameConnectionModal: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    onClose: () => void;
}> = ({ projectUuid, connection, onClose }) => {
    const nameRef = useRef<HTMLInputElement>(null);
    const form = useMantineForm({
        initialValues: { name: connection.name },
        validate: { name: validateWarehouseConnectionName },
    });
    const renameMutation = useRenameWarehouseConnection(projectUuid, {
        onSuccess: onClose,
        onNameConflict: (message) => {
            form.setFieldError('name', message);
            nameRef.current?.focus();
        },
    });

    const handleSubmit = () => {
        if (form.validate().hasErrors) return;
        renameMutation.mutate({
            warehouseConnectionUuid: connection.warehouseConnectionUuid,
            name: form.values.name.trim(),
        });
    };

    return (
        <MantineModal
            opened
            onClose={onClose}
            title="Rename connection"
            confirmLabel="Save changes"
            onConfirm={handleSubmit}
            confirmLoading={renameMutation.isLoading}
            cancelDisabled={renameMutation.isLoading}
        >
            <TextInput
                ref={nameRef}
                label="Name"
                required
                maxLength={WAREHOUSE_CONNECTION_NAME_MAX_LENGTH}
                {...form.getInputProps('name')}
            />
        </MantineModal>
    );
};

const ListingSettingsModal: FC<{
    projectUuid: string;
    connection: WarehouseConnection;
    onClose: () => void;
}> = ({ projectUuid, connection, onClose }) => {
    const form = useMantineForm<WarehouseDatabaseListingValues>({
        initialValues: {
            listAllDatabases: connection.listAllDatabases,
            additionalDatabases: connection.additionalDatabases,
        },
    });
    const updateMutation = useUpdateWarehouseConnection(projectUuid, {
        onSuccess: onClose,
    });

    const handleSubmit = () => {
        updateMutation.mutate({
            warehouseConnectionUuid: connection.warehouseConnectionUuid,
            data: {
                listAllDatabases: form.values.listAllDatabases,
                additionalDatabases: form.values.additionalDatabases,
            },
        });
    };

    return (
        <MantineModal
            opened
            onClose={onClose}
            title={`SQL runner databases for ${connection.name}`}
            confirmLabel="Save changes"
            onConfirm={handleSubmit}
            confirmLoading={updateMutation.isLoading}
            cancelDisabled={updateMutation.isLoading}
        >
            <WarehouseDatabaseListingFields
                form={form}
                warehouseType={connection.warehouseType}
                disabled={updateMutation.isLoading}
            />
        </MantineModal>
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
                    ? A connection that content still uses cannot be removed.
                </Text>
                {deleteMutation.error && (
                    <Text size="sm" c="red">
                        {deleteMutation.error.error.message}
                    </Text>
                )}
            </Stack>
        </MantineModal>
    );
};

type ConnectionAction = {
    kind: 'rename' | 'listing' | 'remove';
    connection: WarehouseConnection;
};

const ConnectionActionModal: FC<{
    projectUuid: string;
    action: ConnectionAction;
    onClose: () => void;
}> = ({ projectUuid, action, onClose }) => {
    switch (action.kind) {
        case 'rename':
            return (
                <RenameConnectionModal
                    projectUuid={projectUuid}
                    connection={action.connection}
                    onClose={onClose}
                />
            );
        case 'listing':
            return (
                <ListingSettingsModal
                    projectUuid={projectUuid}
                    connection={action.connection}
                    onClose={onClose}
                />
            );
        case 'remove':
            return (
                <RemoveConnectionModal
                    projectUuid={projectUuid}
                    connection={action.connection}
                    onClose={onClose}
                />
            );
        default:
            return assertUnreachable(action.kind, 'Unknown connection action');
    }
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

const ConnectionMenu: FC<{
    connection: WarehouseConnection;
    onAction: (action: ConnectionAction) => void;
}> = ({ connection, onAction }) => (
    <Menu position="bottom-end">
        <Menu.Target>
            <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={`Actions for ${connection.name}`}
            >
                <MantineIcon icon={IconDots} />
            </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
            <Menu.Item onClick={() => onAction({ kind: 'rename', connection })}>
                Rename
            </Menu.Item>
            {supportsConnectionDatabaseListing(connection.warehouseType) && (
                <Menu.Item
                    leftSection={<MantineIcon icon={IconDatabase} />}
                    onClick={() => onAction({ kind: 'listing', connection })}
                >
                    SQL runner databases
                </Menu.Item>
            )}
            {!connection.isOriginal && (
                <Menu.Item
                    color="red"
                    leftSection={<MantineIcon icon={IconTrash} />}
                    onClick={() => onAction({ kind: 'remove', connection })}
                >
                    Remove
                </Menu.Item>
            )}
        </Menu.Dropdown>
    </Menu>
);

const warehouseIcon = (warehouseType: WarehouseTypes | undefined) =>
    warehouseType ? getWarehouseIcon(warehouseType, 22) : null;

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

    const { data, error, isInitialLoading, isEnabled, isFlagLoading } =
        useWarehouseConnections(projectUuid, managesConnections);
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
    const { data: bindings } = useDbtSourceBindings(
        projectUuid,
        managesConnections && isMultiRoute,
    );
    const { data: sources, isInitialLoading: isLoadingSources } =
        useProjectDbtSources(isPreview ? undefined : projectUuid);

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
    const [action, setAction] = useState<ConnectionAction | null>(null);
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

    const primaryEditorBlock = (key: string) =>
        primaryEditor === undefined ? undefined : (
            <Stack gap="md">
                {primaryEditor}
                {primaryTestResults}
                <Group justify="space-between" wrap="nowrap" gap="md">
                    <Box>{primaryHint}</Box>
                    <Group gap="sm" wrap="nowrap">
                        <Button
                            variant="default"
                            loading={primaryTesting}
                            disabled={disabled || primaryTesting}
                            onClick={onPrimaryTest}
                        >
                            Test connection
                        </Button>
                        <Button
                            variant="default"
                            disabled={primarySaving}
                            onClick={() => {
                                onPrimaryCancel?.();
                                setEditing(key, false);
                            }}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            loading={primarySaving}
                            disabled={disabled}
                        >
                            Save
                        </Button>
                    </Group>
                </Group>
            </Stack>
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
            relation: isLoadingSources ? (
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
            ) : usage ? (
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
                primaryEditorBlock(key)
            ) : (
                <EditConnectionInline
                    projectUuid={projectUuid}
                    connection={connection}
                    onClose={() => setEditing(key, false)}
                />
            ),
            menu: (
                <ConnectionMenu connection={connection} onAction={setAction} />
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
    const opensAddModal = !!listing;
    useEffect(() => {
        if (!wantsNewConnection || !canOpenAddFromLink) return;
        if (opensAddModal) setIsAddOpen(true);
        else setIsEnableOpen(true);
        setSearchParams(
            (params) => {
                params.delete(CONNECTION_SEARCH_PARAM);
                return params;
            },
            { replace: true },
        );
    }, [
        wantsNewConnection,
        canOpenAddFromLink,
        opensAddModal,
        setSearchParams,
    ]);

    return (
        <Card shadow="xs" padding="lg" radius="md">
            <Stack gap="md">
                <Group gap={2}>
                    <Title order={5}>Connections</Title>
                    <DocumentationHelpButton
                        href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project#warehouse-connection"
                        pos="relative"
                        top="2px"
                    />
                </Group>

                {isListPending ? (
                    <SettingsListSkeleton relationHeader="Used by" rows={2} />
                ) : (
                    <SettingsList
                        relationHeader="Used by"
                        rows={
                            listing
                                ? listing.connections.map(connectionRow)
                                : [singleRow()]
                        }
                        {...addProps}
                    />
                )}

                {error && !hidesConnectionsPanel(error) && (
                    <Text size="sm" c="red">
                        Failed to load connections.
                    </Text>
                )}
            </Stack>

            {isAddOpen && listing && originalWarehouseType && (
                <AddConnectionModal
                    projectUuid={projectUuid}
                    warehouseType={originalWarehouseType}
                    primaryRequiresUserCredentials={
                        primaryRequiresUserCredentials
                    }
                    onClose={() => setIsAddOpen(false)}
                />
            )}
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
            {action && (
                <ConnectionActionModal
                    projectUuid={projectUuid}
                    action={action}
                    onClose={() => setAction(null)}
                />
            )}
        </Card>
    );
};

export default ConnectionsPanel;
