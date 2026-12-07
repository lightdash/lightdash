import {
    assertUnreachable,
    DbtProjectType,
    DbtProjectTypeLabels,
    WarehouseTypes,
} from '@lightdash/common';
import {
    Anchor,
    Box,
    Image,
    Select,
    SimpleGrid,
    Stack,
    Text,
    TextInput,
    UnstyledButton,
} from '@mantine/core';
import {
    IconBrandAzure,
    IconBrandBitbucket,
    IconBrandGithub,
    IconBrandGitlab,
    IconFileUpload,
    IconFolder,
    IconTerminal2,
} from '@tabler/icons-react';
import { useMemo, useState, type FC, type ReactNode } from 'react';
import { useIndividualDbtSourceCompileEnabled } from '../../hooks/useIndividualDbtSourceCompileEnabled';
import useApp from '../../providers/App/useApp';
import MantineIcon from '../common/MantineIcon';
import AzureDevOpsForm from './DbtForms/AzureDevOpsForm';
import BitBucketForm from './DbtForms/BitBucketForm';
import DbtCloudForm from './DbtForms/DbtCloudForm';
import DbtLocalForm from './DbtForms/DbtLocalForm';
import DbtManifestForm from './DbtForms/DbtManifestForm';
import DbtNoneForm from './DbtForms/DbtNoneForm';
import { dbtDefaults } from './DbtForms/defaultValues';
import GithubForm from './DbtForms/GithubForm';
import GitlabForm from './DbtForms/GitlabForm';
import { useAwaitingGithubSignIn } from './DbtForms/useAwaitingGithubSignIn';
import classes from './DbtSettingsForm.module.css';
import FormCollapseButton from './FormCollapseButton';
import { useFormContext } from './formContext';
import FormSection from './Inputs/FormSection';
import { MultiKeyValuePairsInput } from './Inputs/MultiKeyValuePairsInput';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import { useProjectFormContext } from './useProjectFormContext';
import { getSchemaField } from './WarehouseForms/util';
import WarehouseLocationInputs from './WarehouseLocationInputs';
import WarehouseSchemaInput from './WarehouseSchemaInput';

const SOURCE_TILES: { type: DbtProjectType; label: string; icon: ReactNode }[] =
    [
        {
            type: DbtProjectType.GITHUB,
            label: 'GitHub',
            icon: <MantineIcon icon={IconBrandGithub} size={18} />,
        },
        {
            type: DbtProjectType.GITLAB,
            label: 'GitLab',
            icon: <MantineIcon icon={IconBrandGitlab} size={18} />,
        },
        {
            type: DbtProjectType.BITBUCKET,
            label: 'Bitbucket',
            icon: <MantineIcon icon={IconBrandBitbucket} size={18} />,
        },
        {
            type: DbtProjectType.AZURE_DEVOPS,
            label: 'Azure DevOps',
            icon: <MantineIcon icon={IconBrandAzure} size={18} />,
        },
        {
            type: DbtProjectType.DBT_CLOUD_IDE,
            label: 'dbt Cloud',
            icon: <Image src={DbtLogo} alt="" w={18} h={18} />,
        },
    ];

const SOURCE_ONLY_TILES: {
    type: DbtProjectType;
    label: string;
    icon: ReactNode;
}[] = [
    {
        type: DbtProjectType.DBT,
        label: 'Local dbt project',
        icon: <MantineIcon icon={IconFolder} size={18} />,
    },
];

const PROJECT_ONLY_TILES: typeof SOURCE_TILES = [
    {
        type: DbtProjectType.NONE,
        label: 'Deploy with the CLI',
        icon: <MantineIcon icon={IconTerminal2} size={18} />,
    },
    {
        type: DbtProjectType.MANIFEST,
        label: 'Upload a manifest',
        icon: <MantineIcon icon={IconFileUpload} size={18} />,
    },
];

const SOURCE_TYPES_IN_EVERY_PLACE = [
    DbtProjectType.GITHUB,
    DbtProjectType.BITBUCKET,
    DbtProjectType.GITLAB,
    DbtProjectType.AZURE_DEVOPS,
    DbtProjectType.DBT_CLOUD_IDE,
];

interface DbtSettingsFormProps {
    disabled: boolean;
    defaultType?: DbtProjectType;
    /** Tiles suit a first-time setup, the select suits project settings */
    typePicker?: 'select' | 'tiles' | 'none';
    settingsPage?: boolean;
}

const DbtSettingsForm: FC<DbtSettingsFormProps> = ({
    disabled,
    defaultType,
    typePicker = 'select',
    settingsPage = false,
}) => {
    const form = useFormContext();
    const { isDbtSource, projectUuid, revealAfterSignIn, progressive } =
        useProjectFormContext();
    const selectedWarehouse = form.values.warehouse?.type;

    const type: DbtProjectType =
        form.values.dbt.type ?? (defaultType || DbtProjectType.GITHUB);

    const isNative =
        (form.values.dbt.type === DbtProjectType.GITHUB ||
            form.values.dbt.type === DbtProjectType.BITBUCKET) &&
        form.values.dbt.semanticLayer === 'lightdash';

    const warehouseType: WarehouseTypes =
        form.values.warehouse?.type ??
        selectedWarehouse ??
        WarehouseTypes.BIGQUERY;

    const [isAdvancedSettingsOpen, setIsAdvancedSettingsOpen] =
        useState<boolean>(false);
    const toggleAdvancedSettingsOpen = () =>
        setIsAdvancedSettingsOpen((open) => !open);
    const { health } = useApp();
    const sourcesInEveryPlace = useIndividualDbtSourceCompileEnabled();
    const options = useMemo(() => {
        if (isDbtSource && sourcesInEveryPlace) {
            return [
                ...SOURCE_TYPES_IN_EVERY_PLACE,
                ...(health.data?.localDbtEnabled ? [DbtProjectType.DBT] : []),
            ].map((value) => ({
                value,
                label: DbtProjectTypeLabels[value],
            }));
        }
        // Additional dbt sources are restricted to GitHub and Bitbucket for now
        // (the merge is git-only, and the other providers aren't validated
        // end-to-end yet).
        if (isDbtSource) {
            return [DbtProjectType.GITHUB, DbtProjectType.BITBUCKET].map(
                (value) => ({
                    value,
                    label: DbtProjectTypeLabels[value],
                }),
            );
        }

        const enabledTypes = [
            DbtProjectType.GITHUB,
            DbtProjectType.GITLAB,
            DbtProjectType.BITBUCKET,
            DbtProjectType.AZURE_DEVOPS,
            DbtProjectType.NONE,
            DbtProjectType.MANIFEST,
            DbtProjectType.DBT_CLOUD_IDE,
        ];
        if (health.data?.localDbtEnabled) {
            enabledTypes.push(DbtProjectType.DBT);
        }

        return enabledTypes.map((value) => ({
            value,
            label: DbtProjectTypeLabels[value],
        }));
    }, [health, isDbtSource, sourcesInEveryPlace]);

    const DbtForm = useMemo(() => {
        switch (type) {
            case DbtProjectType.DBT:
                return DbtLocalForm;
            case DbtProjectType.DBT_CLOUD_IDE:
                return DbtCloudForm;
            case DbtProjectType.GITHUB:
                return GithubForm;
            case DbtProjectType.GITLAB:
                return GitlabForm;
            case DbtProjectType.BITBUCKET:
                return BitBucketForm;
            case DbtProjectType.AZURE_DEVOPS:
                return AzureDevOpsForm;
            case DbtProjectType.NONE:
                return DbtNoneForm;
            case DbtProjectType.MANIFEST:
                return DbtManifestForm;
            default: {
                return assertUnreachable(
                    type,
                    `Unknown dbt project type ${type}`,
                );
            }
        }
    }, [type]);

    const targetNameInput = (
        <TextInput
            name="dbt.target"
            {...form.getInputProps('dbt.target')}
            label="Target name"
            description={
                <p>
                    The name Lightdash gives the dbt target it compiles with.
                    Set it to match the target your dbt code branches on. It
                    does not change which database or schema your models are
                    read from.
                </p>
            }
            disabled={disabled}
            placeholder="prod"
        />
    );

    const awaitingSignIn = useAwaitingGithubSignIn();

    const showProjectTiles =
        settingsPage && sourcesInEveryPlace && !isDbtSource;
    const showTiles =
        typePicker !== 'none' &&
        (typePicker === 'tiles' || progressive || showProjectTiles);
    const tiles =
        progressive || showProjectTiles
            ? [
                  ...SOURCE_TILES,
                  ...SOURCE_ONLY_TILES,
                  ...(showProjectTiles ? PROJECT_ONLY_TILES : []),
              ].filter((tile) =>
                  options.some((option) => option.value === tile.type),
              )
            : SOURCE_TILES;
    const targetInAdvanced = settingsPage || progressive;
    const isDbtCloudSource =
        isDbtSource && type === DbtProjectType.DBT_CLOUD_IDE;

    const changeType = (dbtType: DbtProjectType) => {
        form.getInputProps('dbt.type').onChange(dbtType);
        form.setValues({ dbt: dbtDefaults.formValues[dbtType] });
    };

    const baseDocUrl =
        'https://docs.lightdash.com/get-started/setup-lightdash/connect-project#';
    const typeDocUrls = {
        [DbtProjectType.GITHUB]: {
            env: `environment-variables`,
        },
        [DbtProjectType.GITLAB]: {
            env: `environment-variables-1`,
        },
        [DbtProjectType.AZURE_DEVOPS]: {
            env: `environment-variables-2`,
        },
        [DbtProjectType.DBT]: {
            env: `environment-variables-3`,
        },
        [DbtProjectType.BITBUCKET]: {
            env: `environment-variables-3`,
        },
        [DbtProjectType.DBT_CLOUD_IDE]: {
            env: `environment-variables`,
        },
        [DbtProjectType.NONE]: {
            env: `environment-variables-3`,
        },
        [DbtProjectType.MANIFEST]: {
            env: `environment-variables-3`,
        },
    };

    return (
        <div className={classes.root}>
            <Stack mt="xs">
                {typePicker === 'none' ? null : showTiles ? (
                    <SimpleGrid cols={{ base: 2, sm: 3 }} spacing="xs">
                        {tiles.map((tile) => (
                            <UnstyledButton
                                key={tile.type}
                                className={classes.sourceTile}
                                data-active={type === tile.type}
                                disabled={disabled}
                                aria-pressed={
                                    showProjectTiles
                                        ? type === tile.type
                                        : undefined
                                }
                                onClick={() => {
                                    if (!showProjectTiles || type !== tile.type)
                                        changeType(tile.type);
                                }}
                            >
                                <Box className={classes.sourceIcon}>
                                    {tile.icon}
                                </Box>
                                <Text fz="sm" fw={500}>
                                    {tile.label}
                                </Text>
                            </UnstyledButton>
                        ))}
                    </SimpleGrid>
                ) : (
                    <Select
                        allowDeselect={false}
                        name="dbt.type"
                        {...form.getInputProps('dbt.type')}
                        onChange={(value) => {
                            if (!value) return;
                            changeType(value as DbtProjectType);
                        }}
                        defaultValue={DbtProjectType.GITHUB}
                        label="Type"
                        data={options}
                        required
                        disabled={disabled}
                    />
                )}

                <DbtForm disabled={disabled} />

                {/* Skipping still needs a schema, so surface it when the target section does not */}
                {revealAfterSignIn &&
                    (awaitingSignIn ||
                        isNative ||
                        isDbtSource ||
                        type === DbtProjectType.NONE) &&
                    form.errors[getSchemaField(warehouseType)] && (
                        <WarehouseSchemaInput
                            warehouseType={warehouseType}
                            disabled={disabled}
                        />
                    )}

                {type !== DbtProjectType.NONE &&
                    !isNative &&
                    !awaitingSignIn && (
                        <>
                            {progressive ? null : (
                                <FormSection name="target">
                                    <Stack mt="xs">
                                        {settingsPage || isDbtCloudSource
                                            ? null
                                            : targetNameInput}
                                        {/* A source shares the project's warehouse but
                                not necessarily the same location inside it, so
                                it sets its own here. Hidden on the project form
                                when org warehouse credentials provide it. */}
                                        {isDbtSource && projectUuid ? (
                                            <WarehouseLocationInputs
                                                projectUuid={projectUuid}
                                            />
                                        ) : null}
                                        {isDbtSource ? null : (
                                            <WarehouseSchemaInput
                                                warehouseType={warehouseType}
                                                disabled={disabled}
                                                descriptionOverride={
                                                    settingsPage
                                                        ? 'Lightdash saves this on the warehouse connection. A change here also changes it on Warehouse connections.'
                                                        : undefined
                                                }
                                            />
                                        )}
                                    </Stack>
                                </FormSection>
                            )}
                            <FormSection
                                name="Advanced"
                                isOpen={isAdvancedSettingsOpen}
                            >
                                <Stack mt="xs">
                                    {targetInAdvanced && !isDbtCloudSource
                                        ? targetNameInput
                                        : null}
                                    {progressive && projectUuid ? (
                                        <WarehouseLocationInputs
                                            projectUuid={projectUuid}
                                        />
                                    ) : null}
                                    {type !== DbtProjectType.DBT_CLOUD_IDE && (
                                        <TextInput
                                            name="dbt.selector"
                                            {...form.getInputProps(
                                                'dbt.selector',
                                            )}
                                            label="dbt selector"
                                            description={
                                                <p>
                                                    Add dbt selectors to filter
                                                    out models from your dbt
                                                    project. You can see more
                                                    details in{' '}
                                                    <Anchor
                                                        inherit
                                                        href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project/#dbt-selector"
                                                        target="_blank"
                                                        rel="noreferrer"
                                                    >
                                                        our docs
                                                    </Anchor>
                                                    .
                                                </p>
                                            }
                                            disabled={disabled}
                                            placeholder="tag:lightdash"
                                        />
                                    )}

                                    {isDbtCloudSource ? null : (
                                        <MultiKeyValuePairsInput
                                            name="dbt.environment"
                                            label="Environment variables"
                                            documentationUrl={`${baseDocUrl}${typeDocUrls[type].env}`}
                                            disabled={disabled}
                                        />
                                    )}
                                </Stack>
                            </FormSection>
                            <FormCollapseButton
                                isSectionOpen={isAdvancedSettingsOpen}
                                onClick={toggleAdvancedSettingsOpen}
                            >
                                {targetInAdvanced
                                    ? 'More settings'
                                    : 'Advanced configuration options'}
                            </FormCollapseButton>
                        </>
                    )}
            </Stack>
        </div>
    );
};

export default DbtSettingsForm;
