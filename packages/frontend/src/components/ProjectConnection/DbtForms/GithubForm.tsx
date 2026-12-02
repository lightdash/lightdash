import { DbtProjectType, type DbtGithubProjectConfig } from '@lightdash/common';
import {
    TextInput,
    Button,
    Group,
    Stack,
    Text,
    ActionIcon,
    Anchor,
    Select,
    PasswordInput,
    Avatar,
    Tooltip,
    Divider,
} from '@mantine/core';
import { useInterval } from '@mantine/hooks';
import { IconCheck, IconRefresh } from '@tabler/icons-react';
import React, { useEffect, type FC } from 'react';
import useToaster from '../../../hooks/toaster/useToaster';
import { useIndividualDbtSourceCompileEnabled } from '../../../hooks/useIndividualDbtSourceCompileEnabled';
import githubIcon from '../../../svgs/github-icon.svg';
import {
    useGithubConfig,
    useGitHubRepositories,
} from '../../common/GithubIntegration/hooks/useGithubIntegration';
import MantineIcon from '../../common/MantineIcon';
import { SelectWithFooter } from '../../common/Select/SelectWithFooter';
import { CollapsibleFields, GitLocationSummary } from '../CollapsibleFields';
import { useFormContext } from '../formContext';
import DbtVersionSelect from '../Inputs/DbtVersion';
import { useProjectFormContext } from '../useProjectFormContext';
import { githubDefaultValues } from './defaultValues';
import styles from './GithubForm.module.css';
import { useAwaitingGithubSignIn } from './useAwaitingGithubSignIn';

const GITHUB_INSTALL_URL = `/api/v1/github/install`;

const GithubLoginForm: FC<{ disabled: boolean }> = ({ disabled }) => {
    const form = useFormContext();
    const { progressive } = useProjectFormContext();
    const { data: config, refetch } = useGithubConfig();
    const {
        data: repos,
        isError,
        refetch: refetchRepos,
    } = useGitHubRepositories();
    const isValidGithubInstallation =
        config?.installationId !== undefined && !isError;

    useEffect(() => {
        if (
            config?.installationId &&
            form.values.dbt.type === DbtProjectType.GITHUB &&
            form.values.dbt.installation_id != config.installationId
        ) {
            form.setFieldValue('dbt.installation_id', config.installationId);
        }
    }, [config?.installationId, form]);

    const { showToastSuccess } = useToaster();
    const installationPolling = useInterval(() => {
        void refetch()
            .then((status) => {
                if (status.status === 'success' && status.data.installationId) {
                    showToastSuccess({
                        title: 'Successfully connected to GitHub',
                    });
                    installationPolling.stop();
                    void refetchRepos();
                }
            })
            .catch(() => {});
    }, 2000);

    const repositoryField = form.getInputProps('dbt.repository');

    if (isValidGithubInstallation) {
        return (
            <>
                {repos && repos.length > 0 && (
                    <Group gap="xs">
                        <SelectWithFooter
                            name="dbt.repository"
                            searchable
                            required
                            w="90%"
                            label="Repository"
                            placeholder="Select a repository"
                            disabled={disabled}
                            data={repos.map((repo) => ({
                                value: repo.fullName,
                                label: repo.fullName,
                            }))}
                            footer={
                                <Tooltip
                                    position="left"
                                    w={300}
                                    label="Click here to open your Github installation page to add more repositories."
                                >
                                    <Text
                                        c="dimmed"
                                        size="xs"
                                        px="sm"
                                        p="xxs"
                                        className={styles.repositoryHint}
                                        onClick={() =>
                                            window.open(
                                                `https://github.com/settings/installations/${config?.installationId}`,
                                                '_blank',
                                            )
                                        }
                                    >
                                        Don't see your repository?{' '}
                                        <Anchor inherit>Configure here</Anchor>
                                    </Text>
                                </Tooltip>
                            }
                            {...repositoryField}
                            value={repositoryField.value}
                            onChange={(value) => {
                                if (value === 'configure') {
                                    window.open(
                                        `https://github.com/settings/installations/${config?.installationId}`,
                                        '_blank',
                                    );
                                    return;
                                }
                                repositoryField.onChange(value);
                            }}
                        />

                        <Tooltip label="Refresh repositories after updating access on Github">
                            <ActionIcon
                                mt="lg"
                                onClick={() => refetchRepos()}
                                disabled={!isValidGithubInstallation}
                            >
                                <MantineIcon icon={IconRefresh} color="gray" />
                            </ActionIcon>
                        </Tooltip>
                    </Group>
                )}
            </>
        );
    }

    return (
        <>
            {' '}
            <Button
                leftSection={
                    <Avatar
                        src={githubIcon}
                        size="sm"
                        alt=""
                        classNames={{ image: styles.githubButtonLogo }}
                    />
                }
                className={styles.githubButton}
                onClick={() => {
                    window.open(
                        GITHUB_INSTALL_URL,
                        '_blank',
                        'popup=true,width=600,height=700',
                    );
                    installationPolling.start();
                }}
            >
                Sign in with GitHub
            </Button>
            {form.errors['dbt.installation_id'] && (
                <Text c="red" fz="xs">
                    {form.errors['dbt.installation_id']}
                </Text>
            )}
            {progressive ? null : (
                <TextInput
                    label="Repository"
                    readOnly
                    description="Login first in order to be able to select a repository"
                    required
                    classNames={{ input: styles.disabledInput }}
                    autoComplete="off"
                    value=""
                />
            )}
        </>
    );
};

const GithubPersonalAccessTokenForm: FC<{ disabled: boolean }> = ({
    disabled,
}) => {
    const { savedProject, isDbtSource } = useProjectFormContext();
    const form = useFormContext();
    const requireSecrets: boolean =
        !isDbtSource &&
        savedProject?.dbtConnection.type !== DbtProjectType.GITHUB;

    return (
        <>
            <PasswordInput
                name="dbt.personal_access_token"
                label="Personal access token"
                description={
                    <>
                        {isDbtSource && (
                            <p>Required for private repositories</p>
                        )}
                        <p>
                            This is used to access your repo.
                            <Anchor
                                inherit
                                target="_blank"
                                href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project#github"
                                rel="noreferrer"
                            >
                                {' '}
                                Click to open documentation
                            </Anchor>
                            .
                        </p>
                    </>
                }
                required={requireSecrets}
                {...form.getInputProps('dbt.personal_access_token')}
                placeholder={
                    disabled || !requireSecrets ? '**************' : undefined
                }
                disabled={disabled}
            />
            <TextInput
                label="Repository"
                description={
                    <p>
                        This should be in the format <b>my-org/my-repo</b>. e.g.{' '}
                        <b>lightdash/lightdash-analytics</b>
                    </p>
                }
                required
                {...form.getInputProps('dbt.repository')}
                disabled={disabled}
                placeholder="org/project"
            />
        </>
    );
};

const GithubForm: FC<{ disabled: boolean }> = ({ disabled }) => {
    const { savedProject, isDbtSource, progressive, hideSemanticLayerFormat } =
        useProjectFormContext();
    const form = useFormContext();
    const { data: githubConfig } = useGithubConfig();
    const sourcesCanBeLightdashYaml = useIndividualDbtSourceCompileEnabled();

    if (form.values.dbt.type !== DbtProjectType.GITHUB) {
        throw new Error('GithubForm can only be used for Github projects');
    }

    const isNative = form.values.dbt.semanticLayer === 'lightdash';

    const formAuthorizationMethod = form.values.dbt?.authorization_method;
    // Saved connections always carry a method (the API normalises legacy
    // rows), so only a brand-new form can be missing one. The old fallback on
    // savedProject.personal_access_token never fired: the API strips secrets.
    const authorizationMethod: DbtGithubProjectConfig['authorization_method'] =
        formAuthorizationMethod ?? 'installation_id';

    useEffect(() => {
        if (formAuthorizationMethod !== authorizationMethod) {
            form.setFieldValue('dbt.authorization_method', authorizationMethod);
        }
    }, [authorizationMethod, formAuthorizationMethod, form]);

    const isInstallationValid =
        githubConfig?.enabled && authorizationMethod === 'installation_id';
    const awaitingSignIn = useAwaitingGithubSignIn();

    const locationFields = (
        <>
            <TextInput
                name="dbt.branch"
                {...form.getInputProps('dbt.branch')}
                label="Branch"
                description={
                    progressive ? (
                        'The branch Lightdash reads from.'
                    ) : (
                        <>
                            <p>
                                This is the branch in your GitHub repo that
                                Lightdash should sync to. e.g. <b>main</b>,{' '}
                                <b>master</b> or <b>dev</b>
                            </p>
                            <p>
                                By default, we've set this to <b>main</b> but
                                you can change it to whatever you'd like.
                            </p>
                        </>
                    )
                }
                required
                defaultValue={githubDefaultValues.branch}
                disabled={disabled}
            />
            <TextInput
                name="dbt.project_sub_path"
                {...form.getInputProps('dbt.project_sub_path')}
                label="Project directory path"
                description={
                    isNative ? (
                        <Text size="sm">
                            Use / for the repository root, or the subdirectory
                            containing lightdash.config.yml and models/ (or
                            lightdash/models/).
                        </Text>
                    ) : progressive ? (
                        'The folder that holds dbt_project.yml. Use / for the repository root.'
                    ) : (
                        <>
                            <p>
                                Put <b>/</b> if your <b>dbt_project.yml</b> file
                                is in the main folder of your repo (e.g.
                                lightdash/lightdash-analytics/dbt_project.yml).
                            </p>
                            <p>
                                Include the path to the sub-folder where your
                                dbt project is if your dbt project is in a
                                sub-folder in your repo. For example, if my
                                project was in
                                lightdash/lightdash-analytics/dbt/dbt_project.yml,
                                I'd write <b>/dbt</b> in this field.
                            </p>
                        </>
                    )
                }
                required
                disabled={disabled}
                defaultValue={githubDefaultValues.project_sub_path}
            />
            <TextInput
                name="dbt.host_domain"
                {...form.getInputProps('dbt.host_domain')}
                label="Host domain (for Github Enterprise)"
                description="If you've customized the domain for your Github, you can add the custom domain for your project in here."
                disabled={disabled}
                defaultValue={githubDefaultValues.host_domain}
            />
        </>
    );

    const switchAuthorizationMethod = () =>
        form.setFieldValue(
            'dbt.authorization_method',
            authorizationMethod === 'personal_access_token'
                ? 'installation_id'
                : 'personal_access_token',
        );

    return (
        <>
            <Stack mt="xs">
                {(!isDbtSource || sourcesCanBeLightdashYaml) &&
                    !hideSemanticLayerFormat &&
                    !awaitingSignIn && (
                        <Select
                            label="Semantic layer format"
                            name="dbt.semanticLayer"
                            value={form.values.dbt.semanticLayer ?? 'dbt'}
                            allowDeselect={false}
                            disabled={disabled}
                            data={[
                                { value: 'dbt', label: 'dbt' },
                                {
                                    value: 'lightdash',
                                    label: 'Native Lightdash YAML',
                                },
                            ]}
                            onChange={(value) => {
                                if (value !== 'dbt' && value !== 'lightdash')
                                    return;
                                if (
                                    form.values.dbt.type !==
                                    DbtProjectType.GITHUB
                                )
                                    return;
                                form.setFieldValue('dbt', {
                                    ...form.values.dbt,
                                    semanticLayer: value,
                                    ...(value === 'lightdash'
                                        ? {
                                              target: undefined,
                                              selector: undefined,
                                              environment: undefined,
                                          }
                                        : {}),
                                });
                            }}
                        />
                    )}
                {progressive ? null : (
                    <Group gap="sm">
                        <Select
                            allowDeselect={false}
                            name="dbt.authorization_method"
                            {...form.getInputProps('dbt.authorization_method')}
                            defaultValue={
                                // If installation is not valid, we still show personal_access_token on existing saved projects
                                isInstallationValid ||
                                savedProject === undefined
                                    ? 'installation_id'
                                    : 'personal_access_token'
                            }
                            description={
                                isInstallationValid ? (
                                    <>
                                        You are connected to GitHub.{' '}
                                        <Anchor
                                            inherit
                                            href="/generalSettings/integrations"
                                            target="_blank"
                                        >
                                            Click here to use another account
                                        </Anchor>
                                    </>
                                ) : undefined
                            }
                            w={isInstallationValid ? '90%' : '100%'}
                            label="Authorization method"
                            data={[
                                {
                                    value: 'installation_id',
                                    label: 'OAuth (recommended)',
                                },
                                {
                                    value: 'personal_access_token',
                                    label: 'Personal Access Token',
                                },
                            ]}
                            disabled={disabled}
                        />

                        {isInstallationValid && (
                            <Tooltip label="You are connected to GitHub">
                                <Group mt="40px">
                                    <MantineIcon
                                        icon={IconCheck}
                                        color="green"
                                    />
                                </Group>
                            </Tooltip>
                        )}
                    </Group>
                )}
                {authorizationMethod === 'installation_id' ? (
                    <GithubLoginForm disabled={disabled} />
                ) : (
                    <GithubPersonalAccessTokenForm disabled={disabled} />
                )}
                {progressive && awaitingSignIn && (
                    <Stack gap={8} mt={-6}>
                        <Divider
                            label="or"
                            labelPosition="center"
                            classNames={{ label: styles.orLabel }}
                        />
                        <Anchor
                            component="button"
                            type="button"
                            size="sm"
                            c="dimmed"
                            underline="always"
                            className={styles.quietLink}
                            disabled={disabled}
                            onClick={switchAuthorizationMethod}
                        >
                            Use a personal access token
                        </Anchor>
                    </Stack>
                )}
                {progressive && !awaitingSignIn && (
                    <Anchor
                        component="button"
                        type="button"
                        size="sm"
                        w="fit-content"
                        disabled={disabled}
                        onClick={switchAuthorizationMethod}
                    >
                        {authorizationMethod === 'personal_access_token'
                            ? 'Sign in with GitHub instead'
                            : 'Use a personal access token instead'}
                    </Anchor>
                )}

                {!awaitingSignIn && (
                    <>
                        {!isNative && <DbtVersionSelect disabled={disabled} />}
                        {progressive ? (
                            <CollapsibleFields
                                summary={
                                    <GitLocationSummary
                                        branch={
                                            form.values.dbt.branch || 'main'
                                        }
                                        path={
                                            form.values.dbt.project_sub_path ||
                                            '/'
                                        }
                                    />
                                }
                                label="Change branch and folder"
                                forceOpen={
                                    !!form.errors['dbt.branch'] ||
                                    !!form.errors['dbt.project_sub_path'] ||
                                    !!form.errors['dbt.host_domain']
                                }
                            >
                                {locationFields}
                            </CollapsibleFields>
                        ) : (
                            locationFields
                        )}
                    </>
                )}
            </Stack>
        </>
    );
};

export default GithubForm;
