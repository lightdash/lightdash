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
    type ApiError,
    type DbtProjectConfigWithOptionalSecrets,
    isApiError,
    sensitiveDbtCredentialsFieldNames,
} from '@lightdash/common';
import {
    Anchor,
    Box,
    Button,
    Group,
    Stack,
    Text,
    TextInput,
    Tooltip,
} from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { isEqual, omit } from 'es-toolkit/compat';
import {
    useContext,
    useEffect,
    useRef,
    useState,
    type FC,
    type ReactNode,
} from 'react';
import { useSearchParams } from 'react-router';
import useToaster from '../../hooks/toaster/useToaster';
import {
    useBindDbtSource,
    useDbtSourceBindings,
} from '../../hooks/useDbtSourceBindings';
import { useMixedWarehouseConnectionsEnabled } from '../../hooks/useExploreWarehouseConnection';
import { useIndividualDbtSourceCompileEnabled } from '../../hooks/useIndividualDbtSourceCompileEnabled';
import {
    useCreateProjectDbtSourceMutation,
    useDeleteProjectDbtSourceMutation,
    useProjectCliDeployedExplores,
    useProjectDbtSource,
    useProjectDbtSources,
    useUpdateProjectDbtSourceMutation,
} from '../../hooks/useProjectDbtSources';
import { useRefreshServer } from '../../hooks/useRefreshServer';
import { useWarehouseConnections } from '../../hooks/useWarehouseConnections';
import useActiveJob from '../../providers/ActiveJob/useActiveJob';
import useApp from '../../providers/App/useApp';
import LightdashLogo from '../../svgs/logo-icon.svg';
import MantineIcon from '../common/MantineIcon';
import MantineModal from '../common/MantineModal';
import {
    getWarehouseConnectionPath,
    NEW_CONNECTION_ID,
    PROJECT_CONNECTION_ID,
    SOURCE_SEARCH_PARAM,
} from '../Settings/warehouseSettingsPath';
import {
    CLI_DEPLOYED_EXPLORES_LABEL,
    cliDeployedExploresCount,
    cliSourceConnection,
    isCliSource,
} from './cliSource';
import {
    CliDeployedExploresNote,
    CliSourceIcon,
    CliSourceNote,
} from './CliSourceNote';
import { CompileFeedbackContext } from './compileFeedback';
import { CompileSaveButton } from './CompileSaveButton';
import { failedSourcesOf } from './compileStatus';
import { ConnectionChip } from './ConnectionChip';
import { ConnectionFormSkeleton } from './ConnectionFormSkeleton';
import { ConnectionPills } from './ConnectionPills';
import { boundConnectionUuid } from './connectionUsage';
import { dbtDefaults } from './DbtForms/defaultValues';
import { dbtFormValidators } from './DbtForms/validators';
import DbtSettingsForm from './DbtSettingsForm';
import { DbtSourceConnectionSelect } from './DbtSourceConnection';
import classes from './DbtSourcesPanel.module.css';
import {
    ErrorAlert,
    InlineLoadFailed,
    ListLoadFailed,
    ColumnLoadFailed,
    RetryButton,
} from './FailureStates';
import { focusFirstControl } from './focusFirstControl';
import { FormProvider, useForm, type Form } from './formContext';
import { gitWebLinks } from './gitWebLinks';
import { HideRefreshButtonSwitch } from './HideRefreshButtonSwitch';
import { isLightdashYamlSource } from './isLightdashYamlSource';
import { isNativeDbtConnection } from './isNativeDbtConnection';
import { joinNames } from './joinNames';
import { submitOnEnter } from './keepEnterInEditor';
import { asLightdashYamlSource } from './lightdashYamlSource';
import { PanelFooter } from './PanelFooter';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import { ProjectFormProvider } from './ProjectFormProvider';
import { RailSection } from './RailSection';
import { RemoveRowButton } from './RemoveRowButton';
import {
    DetailsList,
    SettingsList,
    SettingsListSkeleton,
    type SettingsListRow,
} from './SettingsList';
import {
    ChosenSourceType,
    SourceTypeChooser,
    type SourceFormat,
} from './SourceTypeChooser';
import { StatusBand } from './StatusBand';
import { useListSelection } from './useListSelection';
import { useProjectCompileStatus } from './useProjectCompileStatus';
import { useRunClock } from './useRunClock';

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
    hideTypePicker?: boolean;
    disabled?: boolean;
    hideFormatPicker?: boolean;
}> = ({
    form,
    intro,
    projectUuid,
    dbtSourceWarehouseConnectionUuid,
    nameAfterRepository = false,
    hideTypePicker = false,
    disabled = false,
    hideFormatPicker = false,
}) => (
    <FormProvider form={form}>
        <ProjectFormProvider
            isDbtSource
            progressive
            revealAfterSignIn
            hideSemanticLayerFormat={hideFormatPicker}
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
                        disabled={disabled}
                        {...form.getInputProps('name')}
                    />
                )}
                <DbtSettingsForm
                    disabled={disabled}
                    typePicker={hideTypePicker ? 'none' : undefined}
                />
                {nameAfterRepository &&
                (hasRepository(form) || !!form.errors.name) ? (
                    <TextInput
                        label="Name"
                        description="Lightdash fills this in from the repository. Tables from this source keep this name as a prefix when names clash."
                        placeholder="e.g. finance_dbt"
                        required
                        disabled={disabled}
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

const readsRepository = (type: DbtProjectType) =>
    'repository' in dbtDefaults.formValues[type];

const isNameTaken = (error: ApiError) =>
    error.error.name === 'AlreadyExistsError';

const REQUIRED_SECRET_FIELDS: Partial<Record<DbtProjectType, string>> = {
    [DbtProjectType.BITBUCKET]: 'personal_access_token',
    [DbtProjectType.GITLAB]: 'personal_access_token',
    [DbtProjectType.AZURE_DEVOPS]: 'personal_access_token',
    [DbtProjectType.DBT_CLOUD_IDE]: 'api_key',
};

const withoutSecrets = (connection: Partial<DbtProjectConfig>) =>
    omit(connection, sensitiveDbtCredentialsFieldNames);

const emptySecretOfChangedConnection = (
    submitted: DbtProjectConfigWithOptionalSecrets,
    saved: Partial<DbtProjectConfig>,
): string | null => {
    const field = REQUIRED_SECRET_FIELDS[submitted.type];
    if (!field || Reflect.get(submitted, field)) return null;
    return isEqual(withoutSecrets(submitted), withoutSecrets(saved))
        ? null
        : field;
};

type BindFailure = {
    sourceUuid: string;
    connectionUuid: string;
    connectionName: string;
    message: string | null;
};

const NEW_DRAFT_KEY = '__new__';
const CLI_DEPLOYED_EXPLORES_KEY = '__cli_deployed_explores__';

const removesLastSourceOf = (sources: ProjectDbtSourceSummary[] | undefined) =>
    (sources?.length ?? 0) <= 1;

const COMPILE_RUNNING_REASON = 'A compile is running. Save once it finishes.';

const SaveButtonWithReason: FC<{
    reason: string | null;
    children: ReactNode;
}> = ({ reason, children }) => (
    <Tooltip w={240} multiline disabled={!reason} label={reason}>
        <span>{children}</span>
    </Tooltip>
);

const nameFromRepository = (repository: string | undefined): string =>
    (repository?.split('/').pop() ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, '_')
        .replace(/^_+|_+$/g, '');

const AddDbtSourceInline: FC<{
    projectUuid: string;
    bindings: DbtSourceBindings | undefined;
    onDone: (createdUuid?: string) => void;
    onAdded: () => void;
    onBindFailed: (failure: BindFailure) => void;
    warehouseTypeOf?: (
        warehouseConnectionUuid: string,
    ) => WarehouseTypes | undefined;
    onNameChange?: (name: string) => void;
}> = ({
    projectUuid,
    bindings,
    onDone,
    onAdded,
    onBindFailed,
    warehouseTypeOf,
    onNameChange,
}) => {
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
        onValuesChange: (values) => onNameChange?.(values.name ?? ''),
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
    const { showToastSuccess } = useToaster();
    const handleCreated = async (source: ProjectDbtSourceSummary) => {
        if (isCliSource(source)) {
            showToastSuccess({ title: 'Source added' });
            onDone(source.projectDbtSourceUuid);
            return;
        }
        const chosen = bindings?.connections.find(
            (connection) =>
                connection.warehouseConnectionUuid === connectionUuid,
        );
        if (chosen && !chosen.isOriginal) {
            try {
                await bindMutation.mutateAsync({
                    projectDbtSourceUuid: source.projectDbtSourceUuid,
                    warehouseConnectionUuid: chosen.warehouseConnectionUuid,
                });
            } catch (error) {
                onBindFailed({
                    sourceUuid: source.projectDbtSourceUuid,
                    connectionUuid: chosen.warehouseConnectionUuid,
                    connectionName: chosen.name,
                    message: isApiError(error) ? error.error.message : null,
                });
                onAdded();
                onDone(source.projectDbtSourceUuid);
                return;
            }
        }
        showToastSuccess({ title: 'Source added' });
        onAdded();
        onDone(source.projectDbtSourceUuid);
    };
    const createMutation = useCreateProjectDbtSourceMutation(projectUuid, {
        onSuccess: (source) => void handleCreated(source),
        quietSuccess: true,
    });
    const createError =
        createMutation.error && !isNameTaken(createMutation.error)
            ? createMutation.error
            : null;
    const nameTakenMessage =
        createMutation.error && isNameTaken(createMutation.error)
            ? createMutation.error.error.message
            : null;
    useEffect(() => {
        if (nameTakenMessage) form.setFieldError('name', nameTakenMessage);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nameTakenMessage]);

    const formatFirst = useIndividualDbtSourceCompileEnabled();
    const { health } = useApp();
    const [chosenType, setChosenType] = useState<DbtProjectType | null>(null);
    const [chosenFormat, setChosenFormat] = useState<SourceFormat | null>(null);
    const fieldsRef = useRef<HTMLDivElement>(null);
    const authorizationMethod: unknown = Reflect.get(
        form.values.dbt,
        'authorization_method',
    );
    useEffect(() => {
        if (chosenType !== null) focusFirstControl(fieldsRef.current);
    }, [chosenType, authorizationMethod]);
    const chooseType = (type: DbtProjectType, format: SourceFormat) => {
        const defaults = { ...dbtDefaults.formValues[type] };
        form.setValues({
            dbt:
                format === 'lightdash'
                    ? asLightdashYamlSource(defaults)
                    : defaults,
        });
        setChosenFormat(format);
        setChosenType(type);
    };
    const cliChosen = chosenType === DbtProjectType.NONE;
    const namedAfterRepository =
        chosenType !== null && readsRepository(chosenType);
    const readyToAdd = namedAfterRepository
        ? hasRepository(form)
        : chosenType !== null;
    const handleSubmit = () => {
        const { hasErrors } = form.validate();
        if (hasErrors) return;
        createMutation.mutate({
            name: form.values.name.trim(),
            dbtConnection: cliChosen ? cliSourceConnection : form.values.dbt,
            warehouseLocation: toApiLocation(form.values.warehouseLocation),
        });
    };

    return (
        <Stack gap="md">
            {chosenType === null ? (
                <SourceTypeChooser
                    onChoose={chooseType}
                    formatFirst={formatFirst}
                    initialFormat={chosenFormat}
                    focusOnMount
                    allPlaces={formatFirst}
                    localDbtAllowed={!!health.data?.localDbtEnabled}
                />
            ) : (
                <>
                    <ChosenSourceType
                        type={chosenType}
                        format={
                            formatFirst
                                ? (chosenFormat ?? undefined)
                                : undefined
                        }
                        onChange={() => {
                            form.setValues({
                                name: '',
                                dbt: {
                                    ...dbtDefaults.formValues[
                                        DbtProjectType.GITHUB
                                    ],
                                },
                            });
                            setChosenType(null);
                        }}
                    />
                    <Box ref={fieldsRef}>
                        {cliChosen ? (
                            <Stack gap="md">
                                <TextInput
                                    label="Name"
                                    placeholder="e.g. marketing_cli"
                                    required
                                    {...form.getInputProps('name')}
                                    onKeyDown={submitOnEnter(() => {
                                        if (!createMutation.isLoading) {
                                            handleSubmit();
                                        }
                                    })}
                                />
                                <CliSourceNote name={form.values.name} />
                            </Stack>
                        ) : (
                            <DbtSourceFields
                                form={form}
                                projectUuid={projectUuid}
                                nameAfterRepository={namedAfterRepository}
                                hideTypePicker
                                hideFormatPicker={formatFirst}
                            />
                        )}
                    </Box>
                </>
            )}
            {bindings && readyToAdd && !cliChosen ? (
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
            {createError ? (
                <ErrorAlert
                    title="Couldn't add the source"
                    message={createError.error.message}
                />
            ) : null}
            {readyToAdd ? (
                <PanelFooter justify="flex-end">
                    <Button
                        variant="default"
                        onClick={() => onDone()}
                        disabled={createMutation.isLoading}
                    >
                        Cancel
                    </Button>
                    <Button
                        onClick={handleSubmit}
                        loading={
                            createMutation.isLoading || bindMutation.isLoading
                        }
                    >
                        {cliChosen ? 'Add' : 'Add and compile'}
                    </Button>
                </PanelFooter>
            ) : null}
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
    saveDisabledReason: string | null;
    onNameChange?: (name: string) => void;
    multiConnection: boolean;
}> = ({
    projectUuid,
    source,
    connection,
    onClose,
    onSaved,
    saveDisabled,
    saveDisabledReason,
    onNameChange,
    multiConnection,
}) => {
    const { failure: compileFailure, compiling } = useContext(
        CompileFeedbackContext,
    );
    const updateMutation = useUpdateProjectDbtSourceMutation(projectUuid, {
        onSuccess: () => {
            onSaved();
            onClose();
        },
    });
    const sourcesInEveryPlace = useIndividualDbtSourceCompileEnabled();
    const mixedWarehouseConnectionsEnabled =
        useMixedWarehouseConnectionsEnabled();
    const { data: bindings } = useDbtSourceBindings(
        projectUuid,
        mixedWarehouseConnectionsEnabled && multiConnection,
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
        onValuesChange: (values) => onNameChange?.(values.name ?? ''),
    });

    const nameTakenMessage =
        updateMutation.error && isNameTaken(updateMutation.error)
            ? updateMutation.error.error.message
            : null;
    useEffect(() => {
        if (nameTakenMessage) form.setFieldError('name', nameTakenMessage);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [nameTakenMessage]);

    const submittedConnection = updateMutation.variables?.data.dbtConnection;
    const refusedSecretField =
        sourcesInEveryPlace &&
        updateMutation.error?.error.name === 'ParameterError' &&
        submittedConnection
            ? emptySecretOfChangedConnection(
                  submittedConnection,
                  form.getInitialValues().dbt,
              )
            : null;
    const refusalMessage = updateMutation.error?.error.message;
    useEffect(() => {
        if (refusedSecretField && refusalMessage) {
            form.setFieldError(`dbt.${refusedSecretField}`, refusalMessage);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [refusedSecretField, refusalMessage]);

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
                disabled={compiling}
            />
            {updateMutation.error &&
            !nameTakenMessage &&
            !refusedSecretField ? (
                <ErrorAlert
                    title="Couldn't save the source"
                    message={updateMutation.error.error.message}
                />
            ) : null}
            <PanelFooter justify="flex-end" status={compileFailure}>
                <Group gap="sm">
                    <Button
                        variant="default"
                        onClick={onClose}
                        disabled={updateMutation.isLoading || !form.isDirty()}
                    >
                        Discard changes
                    </Button>
                    <SaveButtonWithReason reason={saveDisabledReason}>
                        <CompileSaveButton
                            onClick={handleSubmit}
                            loading={updateMutation.isLoading}
                            disabled={saveDisabled}
                        >
                            Save and compile
                        </CompileSaveButton>
                    </SaveButtonWithReason>
                </Group>
            </PanelFooter>
        </Stack>
    );
};

const EditDbtSourceInline: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    onClose: () => void;
    onSaved: () => void;
    saveDisabled: boolean;
    saveDisabledReason: string | null;
    onNameChange?: (name: string) => void;
    multiConnection: boolean;
}> = ({
    projectUuid,
    source,
    onClose,
    onSaved,
    saveDisabled,
    saveDisabledReason,
    onNameChange,
    multiConnection,
}) => {
    const { data, error, isInitialLoading, isError, isFetching, refetch } =
        useProjectDbtSource(projectUuid, source.projectDbtSourceUuid);

    return (
        <Stack gap="md">
            {isError ? (
                <InlineLoadFailed
                    what="this source"
                    message={error?.error?.message}
                    retrying={isFetching}
                    onRetry={() => void refetch()}
                />
            ) : isInitialLoading || !data ? (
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
                    saveDisabledReason={saveDisabledReason}
                    onNameChange={onNameChange}
                    multiConnection={multiConnection}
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
    saveDisabledReason: string | null;
    onCancel: () => void;
    pageDirty: boolean;
    onNameChange?: (name: string) => void;
}> = ({
    projectUuid,
    source,
    editor,
    saveLabel,
    saving,
    saveDisabled,
    saveDisabledReason,
    onCancel,
    pageDirty,
    onNameChange,
}) => {
    const { failure: compileFailure, compiling } = useContext(
        CompileFeedbackContext,
    );
    const [name, setName] = useState(source.name);
    const [nameError, setNameError] = useState<string | null>(null);
    const renameMutation = useUpdateProjectDbtSourceMutation(projectUuid);
    const renameError = renameMutation.error;
    const shownNameError =
        nameError ??
        (renameError && isNameTaken(renameError)
            ? renameError.error.message
            : null);

    return (
        <Stack gap="md">
            <TextInput
                label="Name"
                required
                maxLength={64}
                disabled={compiling}
                value={name}
                error={shownNameError}
                onChange={(event) => {
                    setName(event.currentTarget.value);
                    setNameError(null);
                    renameMutation.reset();
                    onNameChange?.(event.currentTarget.value);
                }}
            />
            <fieldset disabled={compiling} className={classes.lockable}>
                {editor}
            </fieldset>
            {renameError && !isNameTaken(renameError) ? (
                <ErrorAlert
                    title="Couldn't rename the source"
                    message={renameError.error.message}
                />
            ) : null}
            {saveLabel ? (
                <PanelFooter justify="flex-end" status={compileFailure}>
                    <Button
                        variant="default"
                        disabled={
                            saving || !(pageDirty || name !== source.name)
                        }
                        onClick={() => {
                            setName(source.name);
                            setNameError(null);
                            onCancel();
                        }}
                    >
                        Discard changes
                    </Button>
                    <SaveButtonWithReason reason={saveDisabledReason}>
                        <CompileSaveButton
                            type="submit"
                            loading={saving || renameMutation.isLoading}
                            disabled={saveDisabled}
                            onClick={(event) => {
                                const trimmed = name.trim();
                                if (trimmed === source.name) return;
                                const error =
                                    validateProjectDbtSourceName(trimmed);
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
                        </CompileSaveButton>
                    </SaveButtonWithReason>
                </PanelFooter>
            ) : null}
        </Stack>
    );
};

const CliSourceEditor: FC<{
    projectUuid: string;
    source: ProjectDbtSourceSummary;
    onClose: () => void;
    onNameChange?: (name: string) => void;
    saveDisabled: boolean;
    saveDisabledReason: string | null;
}> = ({
    projectUuid,
    source,
    onClose,
    onNameChange,
    saveDisabled,
    saveDisabledReason,
}) => {
    const [name, setName] = useState(source.name);
    const [nameError, setNameError] = useState<string | null>(null);
    const renameMutation = useUpdateProjectDbtSourceMutation(projectUuid, {
        onSuccess: onClose,
    });
    const renameError = renameMutation.error;
    const shownNameError =
        nameError ??
        (renameError && isNameTaken(renameError)
            ? renameError.error.message
            : null);
    const renamed = name.trim() !== source.name;
    const handleSave = () => {
        const trimmed = name.trim();
        const error = validateProjectDbtSourceName(trimmed);
        if (error) {
            setNameError(error);
            return;
        }
        renameMutation.mutate({
            projectDbtSourceUuid: source.projectDbtSourceUuid,
            data: { name: trimmed },
        });
    };

    return (
        <Stack gap="md">
            <TextInput
                label="Name"
                required
                maxLength={64}
                value={name}
                error={shownNameError}
                onChange={(event) => {
                    setName(event.currentTarget.value);
                    setNameError(null);
                    renameMutation.reset();
                    onNameChange?.(event.currentTarget.value);
                }}
                onKeyDown={submitOnEnter(() => {
                    if (saveDisabled || !renamed || renameMutation.isLoading) {
                        return;
                    }
                    handleSave();
                })}
            />
            <CliSourceNote name={source.name} />
            {renameError && !isNameTaken(renameError) ? (
                <ErrorAlert
                    title="Couldn't rename the source"
                    message={renameError.error.message}
                />
            ) : null}
            <PanelFooter justify="flex-end">
                <Button
                    variant="default"
                    disabled={renameMutation.isLoading || !renamed}
                    onClick={onClose}
                >
                    Discard changes
                </Button>
                <SaveButtonWithReason reason={saveDisabledReason}>
                    <Button
                        onClick={handleSave}
                        loading={renameMutation.isLoading}
                        disabled={saveDisabled || !renamed}
                    >
                        Save
                    </Button>
                </SaveButtonWithReason>
            </PanelFooter>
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
    const showsLightdashYaml =
        isLightdashYaml ||
        (!source.isPrimary &&
            isNativeDbtConnection(data?.dbtConnection ?? undefined));
    return (
        <DetailsList
            items={[
                {
                    label: 'Format',
                    value: showsLightdashYaml ? 'Lightdash YAML' : null,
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

const UnreadableCredentials: FC<{
    onRemove?: () => void;
}> = ({ onRemove }) => (
    <ErrorAlert
        title="Couldn't read the git credentials"
        message="This usually follows a change to Lightdash's encryption key. Remove the source, then add it again with the same repository."
        actions={
            onRemove ? (
                <Button
                    variant="subtle"
                    color="red"
                    leftSection={<MantineIcon icon={IconTrash} />}
                    onClick={onRemove}
                >
                    Remove source
                </Button>
            ) : undefined
        }
    />
);

const BindFailedNotice: FC<{
    failure: BindFailure;
    sourceName: string;
    projectConnectionName: string | null;
    retrying: boolean;
    onRetry: () => void;
    onDismiss: () => void;
}> = ({
    failure,
    sourceName,
    projectConnectionName,
    retrying,
    onRetry,
    onDismiss,
}) => (
    <ErrorAlert
        tone="warning"
        title={`Couldn't switch ${sourceName} to ${failure.connectionName}`}
        message={failure.message}
        onClose={onDismiss}
        actions={<RetryButton onRetry={onRetry} retrying={retrying} />}
    >
        <Text size="sm">
            {projectConnectionName
                ? `Lightdash added ${sourceName} on ${projectConnectionName} instead.`
                : `Lightdash added ${sourceName} on the project connection instead.`}
        </Text>
    </ErrorAlert>
);

const NoSources: FC = () => (
    <Stack gap="xs">
        <Text fw={600}>This project has no model sources yet.</Text>
        <Text size="sm" c="dimmed">
            Add a source to compile its models into tables you can explore.
        </Text>
        <Text size="sm" c="dimmed">
            The CLI can also deploy to this project with{' '}
            <Anchor
                href="https://docs.lightdash.com/guides/cli/how-to-use-lightdash-deploy"
                target="_blank"
                rel="noreferrer"
                inherit
            >
                lightdash deploy
            </Anchor>
            .
        </Text>
    </Stack>
);

const RemoveSourceMessage: FC<{
    source: ProjectDbtSourceSummary | null;
    isLastSource: boolean;
    anySourceRemovable: boolean;
}> = ({ source, isLastSource, anySourceRemovable }) => {
    const name = (
        <Text span fw={600}>
            {source?.name}
        </Text>
    );
    if (!anySourceRemovable) {
        return (
            <Text>
                Remove {name}? Lightdash compiles the project straight after,
                and its models leave this project.
            </Text>
        );
    }
    return (
        <Stack gap="xs">
            {source?.isPrimary ? (
                <>
                    <Text>
                        Remove {name}? This removes the source and its explores
                        at once. Charts on those explores stop working.
                    </Text>
                    <Text>
                        To restore them, add the same models in a new source.
                        Give it another name, because {source.name} cannot be
                        used again. An explore gets its old name back when no
                        other source has a model with the same name. When
                        another source has a model with the same name, edit each
                        chart on that model to use one of the two explores.
                    </Text>
                </>
            ) : (
                <Text>
                    Remove {name}? This removes the source and its explores at
                    once. Charts on those explores stop working. To restore
                    them, add the same models with the same explore names.
                </Text>
            )}
            <Text>
                The connection settings for this source are deleted and cannot
                be restored.
            </Text>
            <Text>
                {isLastSource
                    ? 'This is the last source, so the project will have no model sources.'
                    : 'The project keeps its other sources.'}
            </Text>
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
    primaryDirty?: boolean;
    primarySavedAt?: number;
    primaryConnection?: DbtProjectConfig;
    primaryIsLightdashYaml?: boolean;
    addDisabledReason?: string;
    disabled?: boolean;
    readOnly?: boolean;
}> = ({
    project,
    primaryEditor,
    primaryEditorForcedOpen = false,
    singleConnectionName = null,
    singleConnectionType,
    primarySaveLabel,
    primarySaving = false,
    onPrimaryCancel,
    primaryDirty = false,
    primaryConnection,
    primaryIsLightdashYaml = false,
    addDisabledReason,
    disabled = false,
    readOnly = false,
}) => {
    const { projectUuid } = project;
    const compileStatus = useProjectCompileStatus(projectUuid);
    const {
        data: sources,
        error: sourcesError,
        isInitialLoading,
        isError,
        isFetching: isFetchingSources,
        refetch: refetchSources,
    } = useProjectDbtSources(projectUuid);
    const anySourceRemovable = useIndividualDbtSourceCompileEnabled();
    const {
        data: cliDeployedExplores,
        isInitialLoading: isLoadingCliDeployedExplores,
    } = useProjectCliDeployedExplores(projectUuid, anySourceRemovable);
    const cliSourceNames = new Set(
        anySourceRemovable
            ? (sources ?? []).filter(isCliSource).map((source) => source.name)
            : [],
    );
    const {
        mutate: compile,
        isLoading: isStartingCompile,
        error: compileStartError,
    } = useRefreshServer({
        quietJob: true,
        quietErrors: true,
    });
    const { setIsJobsDrawerOpen } = useActiveJob();
    const { justFinished: justCompiled } = useRunClock({
        running: compileStatus.kind === 'running',
        startedAt:
            compileStatus.kind === 'running'
                ? (compileStatus.startedAt?.getTime() ?? null)
                : null,
        succeeded: compileStatus.kind === 'compiled',
    });
    const compileStartMessage = isStartingCompile
        ? null
        : (compileStartError?.error?.message ?? null);
    const failedSources =
        compileStatus.kind === 'compiled'
            ? failedSourcesOf(compileStatus.warnings).filter(
                  (source) => !cliSourceNames.has(source.name),
              )
            : [];
    const failedSourceNames = new Set(
        failedSources.map((source) => source.name),
    );
    const compileFailure =
        compileStartMessage !== null && compileStatus.kind !== 'running' ? (
            <StatusBand
                tone="failed"
                title="Couldn't start the compile"
                detail={compileStartMessage}
            />
        ) : failedSources.length > 0 ? (
            <StatusBand
                tone="warning"
                title={
                    <>
                        Couldn't compile{' '}
                        {joinNames(failedSources.map((source) => source.name))}{' '}
                        ·{' '}
                        <Anchor
                            component="button"
                            type="button"
                            inherit
                            onClick={() => setIsJobsDrawerOpen(true)}
                        >
                            View log
                        </Anchor>
                    </>
                }
                detail={
                    failedSources.length === 1
                        ? `${failedSources[0].reason} The other sources compiled.`
                        : 'The other sources compiled.'
                }
            />
        ) : compileStatus.kind === 'failed' ? (
            <StatusBand
                tone="failed"
                title={
                    <>
                        Couldn't compile ·{' '}
                        <Anchor
                            component="button"
                            type="button"
                            inherit
                            onClick={() => setIsJobsDrawerOpen(true)}
                        >
                            View log
                        </Anchor>
                    </>
                }
            />
        ) : null;
    const compileFeedback = {
        compiling: compileStatus.kind === 'running' || isStartingCompile,
        justCompiled: justCompiled && failedSources.length === 0,
        failure: compileFailure,
    };
    const [searchParams] = useSearchParams();
    const linkedSource = searchParams.get(SOURCE_SEARCH_PARAM);
    const {
        data: bindings,
        isInitialLoading: isLoadingBindings,
        error: bindingsError,
        isError: isBindingsError,
        isFetching: isFetchingBindings,
        refetch: refetchBindings,
    } = useDbtSourceBindings(projectUuid, project.connectionRoute === 'multi');
    const bindingsMissing = isBindingsError && bindings === undefined;
    const [bindFailure, setBindFailure] = useState<BindFailure | null>(null);
    const retryBindMutation = useBindDbtSource(projectUuid);
    const retryBind = () => {
        if (!bindFailure) return;
        retryBindMutation.mutate(
            {
                projectDbtSourceUuid: bindFailure.sourceUuid,
                warehouseConnectionUuid: bindFailure.connectionUuid,
            },
            {
                onSuccess: () => {
                    setBindFailure(null);
                    compile({ syncContent: false });
                },
                onError: (error) =>
                    setBindFailure({
                        ...bindFailure,
                        message: error.error.message,
                    }),
            },
        );
    };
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
    const resetForm = (key: string) => {
        clearDraftName(key);
        setFormVersions((versions) => ({
            ...versions,
            [key]: (versions[key] ?? 0) + 1,
        }));
    };
    const deleteMutation = useDeleteProjectDbtSourceMutation(projectUuid);
    const queryClient = useQueryClient();
    const [sourceToRemove, setSourceToRemove] =
        useState<ProjectDbtSourceSummary | null>(null);
    const [isAdding, setIsAdding] = useState(false);
    const [showFallbackEditor, setShowFallbackEditor] = useState(false);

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
        const boundUuid = bindings
            ? boundConnectionUuid(bindings, source, anySourceRemovable)
            : undefined;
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
    const saveDisabledReason =
        !disabled && compileStatus.kind === 'running'
            ? COMPILE_RUNNING_REASON
            : null;

    const rowFor = (source: ProjectDbtSourceSummary): SettingsListRow => {
        const key = source.projectDbtSourceUuid;
        const cliSource = anySourceRemovable && isCliSource(source);
        const connection =
            bindingsMissing || isLoadingBindings
                ? undefined
                : connectionFor(source);
        const connectionPills =
            bindings &&
            (!source.isPrimary ||
                (anySourceRemovable &&
                    !readOnly &&
                    primaryEditor !== undefined));
        const compilesAgainst = connectionPills ? (
            <RailSection title="Compiles against">
                <DbtSourceConnectionSelect
                    projectUuid={projectUuid}
                    source={source}
                    bindings={bindings}
                    disabled={disabled || compileStatus.kind === 'running'}
                    onRebound={() => compile({ syncContent: false })}
                    warehouseTypeOf={warehouseTypeOf}
                    addConnectionTo={getWarehouseConnectionPath(
                        projectUuid,
                        NEW_CONNECTION_ID,
                    )}
                />
            </RailSection>
        ) : connection ? (
            <RailSection title="Compiles against">
                {relationFor(source)}
            </RailSection>
        ) : null;
        const editor = cliSource ? (
            <CliSourceEditor
                key={`${key}-${source.name}-${formVersions[key] ?? 0}`}
                projectUuid={projectUuid}
                source={source}
                onClose={() => resetForm(key)}
                onNameChange={(name) => setDraftName(key, name)}
                saveDisabled={disabled || compileStatus.kind === 'running'}
                saveDisabledReason={saveDisabledReason}
            />
        ) : source.isPrimary ? (
            primaryEditor !== undefined ? (
                <PrimarySourceEditor
                    key={source.name}
                    projectUuid={projectUuid}
                    source={source}
                    editor={primaryEditor}
                    saveLabel={primarySaveLabel}
                    saving={primarySaving}
                    saveDisabled={disabled || compileStatus.kind === 'running'}
                    saveDisabledReason={saveDisabledReason}
                    onCancel={() => {
                        onPrimaryCancel?.();
                        clearDraftName(key);
                    }}
                    onNameChange={(name) => setDraftName(key, name)}
                    pageDirty={primaryDirty}
                />
            ) : undefined
        ) : (
            <EditDbtSourceInline
                key={`${key}-${formVersions[key] ?? 0}`}
                projectUuid={projectUuid}
                source={source}
                onClose={() => resetForm(key)}
                onNameChange={(name) => setDraftName(key, name)}
                onSaved={() => compile({ syncContent: false })}
                saveDisabled={disabled || compileStatus.kind === 'running'}
                saveDisabledReason={saveDisabledReason}
                multiConnection={project.connectionRoute === 'multi'}
            />
        );
        const details = cliSource ? (
            <CliSourceNote name={source.name} />
        ) : (
            <SourceDetails
                projectUuid={projectUuid}
                source={source}
                primaryConnection={primaryConnection}
                isLightdashYaml={isLightdashYamlSource(
                    source,
                    primaryIsLightdashYaml,
                )}
            />
        );
        const editable = !readOnly && !source.hasCredentialError && !!editor;
        return {
            key,
            label: draftNames[key]?.trim() || source.name,
            icon: cliSource ? (
                <CliSourceIcon size={20} />
            ) : (
                <img
                    src={
                        isLightdashYamlSource(source, primaryIsLightdashYaml)
                            ? LightdashLogo
                            : DbtLogo
                    }
                    alt=""
                />
            ),
            status: source.hasCredentialError ? (
                <Text component="span" size="xs" c="red" fw={600}>
                    Credentials unreadable
                </Text>
            ) : failedSourceNames.has(source.name) ? (
                <Text component="span" size="xs" c="yellow.8" fw={600}>
                    Didn't compile
                </Text>
            ) : undefined,
            formExtras: editable && !cliSource ? compilesAgainst : undefined,
            action:
                editable && (anySourceRemovable || !source.isPrimary) ? (
                    <RemoveRowButton
                        label="Remove source"
                        onClick={() => setSourceToRemove(source)}
                    />
                ) : undefined,
            notice:
                bindFailure?.sourceUuid === key ? (
                    <BindFailedNotice
                        failure={bindFailure}
                        sourceName={source.name}
                        projectConnectionName={projectConnection?.name ?? null}
                        retrying={retryBindMutation.isLoading}
                        onRetry={retryBind}
                        onDismiss={() => setBindFailure(null)}
                    />
                ) : undefined,
            detail: source.hasCredentialError ? (
                <UnreadableCredentials
                    onRemove={
                        disabled ? undefined : () => setSourceToRemove(source)
                    }
                />
            ) : editable ? (
                editor
            ) : (
                <Stack gap="md">
                    {details}
                    {cliSource ? null : compilesAgainst}
                </Stack>
            ),
        };
    };

    const listFailed = isError && !isInitialLoading && sources === undefined;
    const sourcesOnly = anySourceRemovable && !primarySource;

    const orderedSources = [
        ...(primarySource ? [primarySource] : []),
        ...additionalSources,
    ];
    const cliDeployedExploresRow: SettingsListRow | null =
        sourcesOnly && cliDeployedExplores
            ? {
                  key: CLI_DEPLOYED_EXPLORES_KEY,
                  label: CLI_DEPLOYED_EXPLORES_LABEL,
                  icon: <CliSourceIcon size={20} />,
                  summary: cliDeployedExploresCount(
                      cliDeployedExplores.exploreCount,
                  ),
                  detail: (
                      <CliDeployedExploresNote
                          exploreCount={cliDeployedExplores.exploreCount}
                      />
                  ),
              }
            : null;
    const rows = [
        ...(cliDeployedExploresRow ? [cliDeployedExploresRow] : []),
        ...orderedSources.map(rowFor),
    ];
    const [selectedKey, select] = useListSelection(
        rows.map((row) => row.key),
        linkedSource ?? undefined,
    );
    const primarySourceUuid = primarySource?.projectDbtSourceUuid;
    useEffect(() => {
        if (primaryEditorForcedOpen && primarySourceUuid) {
            select(primarySourceUuid);
        }
    }, [primaryEditorForcedOpen, primarySourceUuid, select]);
    const failedSourceUuid = bindFailure?.sourceUuid;
    useEffect(() => {
        if (failedSourceUuid) select(failedSourceUuid);
    }, [failedSourceUuid, select]);

    return (
        <CompileFeedbackContext.Provider value={compileFeedback}>
            <Box className={classes.panel}>
                <Stack gap="md">
                    {(isInitialLoading ||
                        (isLoadingCliDeployedExplores && !listFailed)) && (
                        <SettingsListSkeleton />
                    )}

                    {listFailed && (
                        <SettingsList
                            label="Model sources"
                            rows={[]}
                            selectedKey={undefined}
                            onSelect={() => undefined}
                            failed={
                                <ListLoadFailed
                                    what="sources"
                                    message={sourcesError?.error?.message}
                                    retrying={isFetchingSources}
                                    onRetry={() => void refetchSources()}
                                />
                            }
                        />
                    )}

                    {primaryEditor !== undefined &&
                    !isInitialLoading &&
                    !listFailed &&
                    !primarySource &&
                    !sourcesOnly
                        ? primaryEditor
                        : null}
                    {primaryEditor !== undefined && listFailed ? (
                        showFallbackEditor || primaryEditorForcedOpen ? (
                            primaryEditor
                        ) : (
                            <Group>
                                <Button
                                    variant="default"
                                    size="xs"
                                    onClick={() => setShowFallbackEditor(true)}
                                >
                                    Edit the project source
                                </Button>
                            </Group>
                        )
                    ) : null}

                    {!isInitialLoading &&
                        !isLoadingCliDeployedExplores &&
                        !listFailed &&
                        (orderedSources.length > 0 || sourcesOnly) && (
                            <SettingsList
                                label="Model sources"
                                rows={rows}
                                empty={sourcesOnly ? <NoSources /> : undefined}
                                selectedKey={selectedKey}
                                onSelect={(key) => {
                                    setIsAdding(false);
                                    clearDraftName(NEW_DRAFT_KEY);
                                    select(key);
                                }}
                                scrollOnMount={!!linkedSource}
                                failed={
                                    isError ? (
                                        <ColumnLoadFailed
                                            verb="refresh"
                                            what="sources"
                                            message={
                                                sourcesError?.error?.message
                                            }
                                            retrying={isFetchingSources}
                                            onRetry={() =>
                                                void refetchSources()
                                            }
                                        />
                                    ) : isBindingsError ? (
                                        <ColumnLoadFailed
                                            verb={
                                                bindingsMissing
                                                    ? 'load'
                                                    : 'refresh'
                                            }
                                            what="which connection each source compiles against"
                                            message={
                                                bindingsError?.error?.message
                                            }
                                            retrying={isFetchingBindings}
                                            onRetry={() =>
                                                void refetchBindings()
                                            }
                                        />
                                    ) : undefined
                                }
                                addLabel="Add source"
                                onAdd={() => setIsAdding(true)}
                                addDisabled={!!addDisabledReason}
                                addDisabledReason={addDisabledReason}
                                newRow={
                                    isAdding
                                        ? {
                                              label: 'New source',
                                              draftLabel:
                                                  draftNames[
                                                      NEW_DRAFT_KEY
                                                  ]?.trim(),
                                              editor: (
                                                  <AddDbtSourceInline
                                                      onNameChange={(name) =>
                                                          setDraftName(
                                                              NEW_DRAFT_KEY,
                                                              name,
                                                          )
                                                      }
                                                      projectUuid={projectUuid}
                                                      bindings={bindings}
                                                      warehouseTypeOf={
                                                          warehouseTypeOf
                                                      }
                                                      onDone={(createdUuid) => {
                                                          setIsAdding(false);
                                                          clearDraftName(
                                                              NEW_DRAFT_KEY,
                                                          );
                                                          if (createdUuid) {
                                                              select(
                                                                  createdUuid,
                                                              );
                                                          }
                                                      }}
                                                      onBindFailed={
                                                          setBindFailure
                                                      }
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
                            />
                        )}
                    {sourcesOnly &&
                    primaryEditor !== undefined &&
                    !isInitialLoading &&
                    !listFailed ? (
                        <HideRefreshButtonSwitch
                            projectUuid={projectUuid}
                            disabled={disabled || readOnly}
                        />
                    ) : null}
                </Stack>

                <MantineModal
                    opened={sourceToRemove !== null}
                    onClose={() => {
                        if (deleteMutation.isLoading) return;
                        deleteMutation.reset();
                        setSourceToRemove(null);
                    }}
                    title="Remove source"
                    variant="delete"
                    confirmLabel="Remove"
                    confirmLoading={deleteMutation.isLoading}
                    cancelDisabled={deleteMutation.isLoading}
                    onConfirm={() => {
                        if (!sourceToRemove) return;
                        const leavesCompiledSource =
                            !anySourceRemovable ||
                            (sources ?? []).some(
                                (source) =>
                                    source.projectDbtSourceUuid !==
                                        sourceToRemove.projectDbtSourceUuid &&
                                    !isCliSource(source),
                            );
                        const removesFirstSource = sourceToRemove.isPrimary;
                        deleteMutation.mutate(
                            sourceToRemove.projectDbtSourceUuid,
                            {
                                onSuccess: () => {
                                    setSourceToRemove(null);
                                    if (removesFirstSource) {
                                        void queryClient.invalidateQueries([
                                            'project',
                                            projectUuid,
                                        ]);
                                    }
                                    if (leavesCompiledSource) {
                                        compile({ syncContent: false });
                                    }
                                },
                            },
                        );
                    }}
                >
                    <RemoveSourceMessage
                        source={sourceToRemove}
                        isLastSource={removesLastSourceOf(sources)}
                        anySourceRemovable={anySourceRemovable}
                    />
                    {deleteMutation.error ? (
                        <Box mt="sm">
                            <ErrorAlert
                                title="Couldn't remove the source"
                                message={deleteMutation.error.error.message}
                            />
                        </Box>
                    ) : null}
                </MantineModal>
            </Box>
        </CompileFeedbackContext.Provider>
    );
};

export default DbtSourcesPanel;
