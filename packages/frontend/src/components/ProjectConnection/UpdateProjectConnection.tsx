import { subject } from '@casl/ability';
import {
    DbtProjectType,
    ProjectType,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type Project,
} from '@lightdash/common';
import {
    Alert,
    Anchor,
    Button,
    Card,
    Skeleton,
    Stack,
    Text,
} from '@mantine/core';
import { IconExclamationCircle } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import {
    useProject,
    useTestWarehouseConnectionMutation,
    useUpdateMutation,
    useUpdateWarehouseCredentialsMutation,
} from '../../hooks/useProject';
import { useAbilityContext } from '../../providers/Ability/useAbilityContext';
import useApp from '../../providers/App/useApp';
import useTracking from '../../providers/Tracking/useTracking';
import { EventName } from '../../types/Events';
import MantineIcon from '../common/MantineIcon';
import {
    compileAffectingChanges,
    describeChanges,
} from './compileAffectingChanges';
import { ConnectionTestBand } from './ConnectionTestBand';
import { dbtDefaults } from './DbtForms/defaultValues';
import { dbtFormValidators } from './DbtForms/validators';
import { CompileNowNote } from './DbtSourceConnection';
import { FormContainer } from './FormContainer';
import { FormProvider, useForm } from './formContext';
import { getWarehouseLabel } from './ProjectConnectFlow/utils';
import { ProjectForm, type ProjectFormSection } from './ProjectForm';
import { ProjectFormProvider } from './ProjectFormProvider';
import ProjectStatusCallout from './ProjectStatusCallout';
import { SettingsListSkeleton } from './SettingsList';
import { testsOnSave } from './testsOnSave';
import { type ProjectConnectionForm } from './types';
import classes from './UpdateProjectConnection.module.css';
import { useOnProjectError } from './useOnProjectError';
import { warehouseDefaultValues } from './WarehouseForms/defaultValues';
import { warehouseValueValidators } from './WarehouseForms/validators';

type UpdateSection = Exclude<ProjectFormSection, 'all'>;

const UpdateProjectConnection: FC<{
    projectUuid: string;
    project: Project;
    section: UpdateSection;
}> = ({ projectUuid, project, section }) => {
    const { user, health } = useApp();
    const ability = useAbilityContext();
    const {
        isLoading: isSaving,
        mutateAsync,
        isError,
        error,
    } = useUpdateMutation(projectUuid, { quietJob: true });
    const onProjectError = useOnProjectError();
    const warehouseType: WarehouseTypes =
        project.warehouseConnection?.type || WarehouseTypes.SNOWFLAKE;

    const isReadOnly =
        project.type === ProjectType.PREVIEW ||
        ability.cannot(
            'update',
            subject('Project', {
                organizationUuid: user.data?.organizationUuid,
                projectUuid,
            }),
        );
    const isDisabled = isReadOnly || isSaving;

    const form = useForm({
        initialValues: {
            name: project.name,
            dbt: {
                ...dbtDefaults.formValues[project.dbtConnection!.type],
                ...project.dbtConnection,
            },
            warehouse: {
                ...warehouseDefaultValues[warehouseType],
                ...project.warehouseConnection,
            } as CreateWarehouseCredentials,
            dbtVersion: project.dbtVersion,
        },
        validate: {
            warehouse: warehouseValueValidators[warehouseType],
            dbt: dbtFormValidators,
        },
        validateInputOnBlur: true,
    });

    const {
        mutateAsync: updateWarehouseCredentials,
        isLoading: isSavingCredentials,
    } = useUpdateWarehouseCredentialsMutation(projectUuid, {
        quietSuccess: true,
    });

    const { track } = useTracking();

    const {
        mutateAsync: runConnectionTest,
        isLoading: isTestingConnection,
        data: connectionTestResults,
        error: connectionTestError,
        reset: resetConnectionTest,
    } = useTestWarehouseConnectionMutation(projectUuid, { quietErrors: true });
    const [testStartedAt, setTestStartedAt] = useState<number | null>(null);

    const [changedOnSave, setChangedOnSave] = useState<string[] | null>(null);
    const [primarySavedAt, setPrimarySavedAt] = useState<number>();
    const pendingCompileChanges =
        section === 'warehouse'
            ? compileAffectingChanges(
                  project.warehouseConnection,
                  form.values.warehouse,
              )
            : [];

    const testsWarehouseOnSave =
        section === 'warehouse' && testsOnSave(form.values.warehouse);
    const warehouseSaveLabel = testsWarehouseOnSave ? 'Test and save' : 'Save';
    const saveLabel =
        project.dbtConnection?.type === DbtProjectType.NONE
            ? 'Save and test'
            : 'Save and compile';
    const showsFooter =
        section === 'semanticLayer' && project.type === ProjectType.PREVIEW;

    const handleSubmit = async ({
        dbt: dbtConnection,
        warehouse: warehouseConnection,
        dbtVersion,
    }: ProjectConnectionForm) => {
        // The warehouse page saves credentials on their own, without a compile.
        if (section === 'warehouse') {
            if (testsOnSave(warehouseConnection)) {
                resetConnectionTest();
                setTestStartedAt(Date.now());
                const results = await runConnectionTest(
                    warehouseConnection,
                ).catch(() => undefined);
                if (!results?.ok) return;
            }
            const changes = compileAffectingChanges(
                project.warehouseConnection,
                warehouseConnection,
            );
            await updateWarehouseCredentials(warehouseConnection);
            setChangedOnSave(changes.length > 0 ? changes : null);
            setPrimarySavedAt(Date.now());
            return;
        }
        if (user.data) {
            track({
                name: EventName.UPDATE_PROJECT_BUTTON_CLICKED,
            });
            await mutateAsync({
                name: project.name,
                dbtConnection,
                warehouseConnection: warehouseConnection,
                dbtVersion,
            });
            form.resetDirty();
            setPrimarySavedAt(Date.now());
        }
    };

    const handleError = (errors: typeof form.errors) => {
        onProjectError(errors);
    };

    return (
        <FormProvider form={form}>
            {project?.type === ProjectType.PREVIEW && (
                <Alert
                    color="orange"
                    icon={<MantineIcon icon={IconExclamationCircle} />}
                    title="Developer previews are temporary Lightdash projects where settings cannot be changed."
                >
                    Read docs{' '}
                    <Anchor
                        inherit
                        href="https://docs.lightdash.com/guides/cli/how-to-use-lightdash-preview"
                        target="_blank"
                        rel="noreferrer"
                    >
                        here
                    </Anchor>{' '}
                    to know more.
                </Alert>
            )}
            <form onSubmit={form.onSubmit(handleSubmit, handleError)}>
                <FormContainer>
                    <ProjectFormProvider savedProject={project}>
                        <ProjectForm
                            showGeneralSettings={false}
                            section={section}
                            isProjectUpdate
                            disabled={isDisabled}
                            readOnly={isReadOnly}
                            defaultType={health.data?.defaultProject?.type}
                            primarySaveLabel={
                                section === 'warehouse'
                                    ? warehouseSaveLabel
                                    : saveLabel
                            }
                            primarySaving={
                                section === 'warehouse'
                                    ? isSavingCredentials || isTestingConnection
                                    : isSaving
                            }
                            primarySavedAt={primarySavedAt}
                            primaryDirty={form.isDirty()}
                            onPrimaryCancel={() => {
                                form.reset();
                                resetConnectionTest();
                            }}
                            primaryHint={
                                pendingCompileChanges.length > 0 ? (
                                    <Text size="xs" c="dimmed">
                                        You changed{' '}
                                        {describeChanges(pendingCompileChanges)}
                                        . After you save, compile to update the
                                        semantic layer.
                                    </Text>
                                ) : undefined
                            }
                            primaryTestBand={
                                <ConnectionTestBand
                                    warehouseLabel={
                                        getWarehouseLabel(
                                            form.values.warehouse.type,
                                        ) ?? 'the warehouse'
                                    }
                                    testing={isTestingConnection}
                                    results={connectionTestResults}
                                    errorMessage={
                                        connectionTestError?.error?.message ??
                                        null
                                    }
                                    startedAt={testStartedAt}
                                />
                            }
                        />
                    </ProjectFormProvider>

                    {section === 'warehouse' && changedOnSave && (
                        <CompileNowNote
                            onDismiss={() => setChangedOnSave(null)}
                        >
                            Saved. You changed {describeChanges(changedOnSave)},
                            so the semantic layer is out of date until you
                            compile.
                        </CompileNowNote>
                    )}

                    {section === 'semanticLayer' && isError && (
                        <ProjectStatusCallout
                            isSuccess={false}
                            isError
                            isLoading={false}
                            error={error}
                        />
                    )}

                    {showsFooter && (
                        <Card
                            className={classes.stickyFooter}
                            shadow="sm"
                            radius="sm"
                        >
                            <Button
                                type="submit"
                                loading={isSaving}
                                disabled={isDisabled}
                            >
                                {saveLabel}
                            </Button>
                        </Card>
                    )}
                </FormContainer>
            </form>
        </FormProvider>
    );
};

const UpdateProjectConnectionWrapper: FC<{
    projectUuid: string;
    section: UpdateSection;
}> = ({ projectUuid, section }) => {
    const { data } = useProject(projectUuid);

    if (!data) {
        return (
            <Card shadow="xs" padding="lg" radius="md">
                <Stack gap="md">
                    <Skeleton h={16} w={110} radius="sm" />
                    <SettingsListSkeleton
                        rows={section === 'warehouse' ? 1 : 2}
                    />
                </Stack>
            </Card>
        );
    }

    return (
        <UpdateProjectConnection
            key={`${projectUuid}-${section}`}
            projectUuid={projectUuid}
            project={data}
            section={section}
        />
    );
};

export default UpdateProjectConnectionWrapper;
