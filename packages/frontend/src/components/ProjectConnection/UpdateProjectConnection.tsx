import { subject } from '@casl/ability';
import {
    DbtProjectType,
    ProjectType,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type Project,
} from '@lightdash/common';
import { Alert, Anchor, Box, Button, Flex, Card, Text } from '@mantine/core';
import { IconExclamationCircle, IconExternalLink } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import {
    useProject,
    useTestWarehouseConnectionMutation,
    useUpdateMutation,
    useUpdateWarehouseCredentialsMutation,
} from '../../hooks/useProject';
import { useProjectCompileLogs } from '../../hooks/useProjectCompileLogs';
import { useAbilityContext } from '../../providers/Ability/useAbilityContext';
import useApp from '../../providers/App/useApp';
import useTracking from '../../providers/Tracking/useTracking';
import { EventName } from '../../types/Events';
import MantineIcon from '../common/MantineIcon';
import {
    compileAffectingChanges,
    describeChanges,
} from './compileAffectingChanges';
import ConnectionTestResults from './ConnectionTestResults';
import { dbtDefaults } from './DbtForms/defaultValues';
import { dbtFormValidators } from './DbtForms/validators';
import { CompileNowNote } from './DbtSourceConnection';
import { FormContainer } from './FormContainer';
import { FormProvider, useForm } from './formContext';
import { ProjectForm, type ProjectFormSection } from './ProjectForm';
import { ProjectFormProvider } from './ProjectFormProvider';
import ProjectStatusCallout from './ProjectStatusCallout';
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
        isIdle,
        isSuccess,
        isError,
        error,
    } = useUpdateMutation(projectUuid);
    const onProjectError = useOnProjectError();
    const { data: compiledLogs } = useProjectCompileLogs({
        projectUuid,
        paginateArgs: { page: 1, pageSize: 1 },
        sortBy: 'created_at',
        sortDirection: 'desc',
    });
    const latestCompilationLog = compiledLogs?.pages[0]?.data[0];
    const warehouseType: WarehouseTypes =
        project.warehouseConnection?.type || WarehouseTypes.SNOWFLAKE;

    const isDisabled =
        project.type === ProjectType.PREVIEW ||
        isSaving ||
        ability.cannot(
            'update',
            subject('Project', {
                organizationUuid: user.data?.organizationUuid,
                projectUuid,
            }),
        );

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
    } = useUpdateWarehouseCredentialsMutation(projectUuid);

    const { track } = useTracking();

    const {
        mutate: runConnectionTest,
        isLoading: isTestingConnection,
        data: connectionTestResults,
        reset: resetConnectionTest,
    } = useTestWarehouseConnectionMutation(projectUuid);

    const [changedOnSave, setChangedOnSave] = useState<string[] | null>(null);
    const pendingCompileChanges =
        section === 'warehouse'
            ? compileAffectingChanges(
                  project.warehouseConnection,
                  form.values.warehouse,
              )
            : [];

    const handleTestConnection = () => {
        resetConnectionTest();
        runConnectionTest(form.values.warehouse);
    };

    const handleSubmit = async ({
        dbt: dbtConnection,
        warehouse: warehouseConnection,
        dbtVersion,
    }: ProjectConnectionForm) => {
        // The warehouse page saves credentials on their own, without a compile.
        if (section === 'warehouse') {
            const changes = compileAffectingChanges(
                project.warehouseConnection,
                warehouseConnection,
            );
            await updateWarehouseCredentials(warehouseConnection);
            setChangedOnSave(changes.length > 0 ? changes : null);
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
                            defaultType={health.data?.defaultProject?.type}
                        />
                    </ProjectFormProvider>

                    {connectionTestResults && (
                        <ConnectionTestResults
                            results={connectionTestResults}
                        />
                    )}

                    {section === 'warehouse' && changedOnSave && (
                        <CompileNowNote
                            onDismiss={() => setChangedOnSave(null)}
                        >
                            Saved. You changed {describeChanges(changedOnSave)},
                            so the semantic layer is out of date until you
                            compile.
                        </CompileNowNote>
                    )}

                    {section === 'semanticLayer' && !isIdle && (
                        <ProjectStatusCallout
                            isSuccess={isSuccess}
                            isError={isError}
                            isLoading={isSaving}
                            error={error}
                        />
                    )}

                    <Card
                        className={classes.stickyFooter}
                        shadow="sm"
                        radius="sm"
                    >
                        <Box>
                            {section === 'warehouse' &&
                                pendingCompileChanges.length > 0 && (
                                    <Text size="xs" c="dimmed">
                                        You changed{' '}
                                        {describeChanges(pendingCompileChanges)}
                                        . After you save, compile to update the
                                        semantic layer.
                                    </Text>
                                )}
                            {section === 'semanticLayer' &&
                                latestCompilationLog && (
                                    <Button
                                        variant="subtle"
                                        color="gray"
                                        size="xs"
                                        rightSection={
                                            <MantineIcon
                                                icon={IconExternalLink}
                                            />
                                        }
                                        component="a"
                                        target="_blank"
                                        href={`/generalSettings/projectManagement/${projectUuid}/dataConnections/compilationHistory`}
                                    >
                                        Last compiled at{' '}
                                        {new Date(
                                            latestCompilationLog.createdAt,
                                        ).toLocaleString()}
                                    </Button>
                                )}
                        </Box>
                        <Flex gap="sm" className={classes.actions}>
                            {section === 'warehouse' ? (
                                <>
                                    <Button
                                        variant="default"
                                        loading={isTestingConnection}
                                        disabled={
                                            isDisabled || isTestingConnection
                                        }
                                        onClick={handleTestConnection}
                                    >
                                        Test connection
                                    </Button>
                                    <Button
                                        type="submit"
                                        loading={isSavingCredentials}
                                        disabled={isDisabled}
                                    >
                                        Save
                                    </Button>
                                </>
                            ) : (
                                <Button
                                    type="submit"
                                    loading={isSaving}
                                    disabled={isDisabled}
                                >
                                    {project.dbtConnection?.type ===
                                    DbtProjectType.NONE
                                        ? 'Save and test'
                                        : 'Test & deploy project'}
                                </Button>
                            )}
                        </Flex>
                    </Card>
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
        return null;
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
