import {
    ProjectType,
    WarehouseTypes,
    type DbtProjectType,
} from '@lightdash/common';
import { TextInput, Flex, Stack, Title, Avatar, Box } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import { useIndividualDbtSourceCompileEnabled } from '../../hooks/useIndividualDbtSourceCompileEnabled';
import LightdashLogo from '../../svgs/logo-icon.svg';
import { SettingsGridCard } from '../common/Settings/SettingsCard';
import DocumentationHelpButton from '../DocumentationHelpButton';
import ConnectionsPanel from './ConnectionsPanel';
import DbtSettingsForm from './DbtSettingsForm';
import DbtSourcesPanel from './DbtSourcesPanel';
import { useFormContext } from './formContext';
import { isNativeDbtConnection } from './isNativeDbtConnection';
import DbtLogo from './ProjectConnectFlow/Assets/dbt.svg';
import {
    getWarehouseIcon,
    getWarehouseLabel,
} from './ProjectConnectFlow/utils';
import { SemanticLayerRunsOn } from './SemanticLayerRunsOn';
import { useProjectFormContext } from './useProjectFormContext';
import WarehouseSchemaInput from './WarehouseSchemaInput';
import WarehouseSettingsForm from './WarehouseSettingsForm';

// These warehouses only read the schema when running dbt, and onboarding
// prefills it, so the field stays hidden until it has an error. BigQuery
// needs its dataset to find tables and has no conventional default, so it
// stays visible.
const DBT_ONLY_SCHEMA_WAREHOUSES = new Set<WarehouseTypes>([
    WarehouseTypes.POSTGRES,
    WarehouseTypes.REDSHIFT,
]);

export type ProjectFormSection = 'all' | 'warehouse' | 'semanticLayer';

interface Props {
    showGeneralSettings: boolean;
    section: ProjectFormSection;
    disabled: boolean;
    readOnly?: boolean;
    defaultType?: DbtProjectType;
    isProjectUpdate?: boolean;
    warehouseOnly?: boolean;
    dbtTypePicker?: 'select' | 'tiles';
    primarySaveLabel?: string;
    primarySaving?: boolean;
    onPrimaryCancel?: () => void;
    primaryDirty?: boolean;
    primarySavedAt?: number;
    primaryHint?: ReactNode;
    primaryTestBand?: ReactNode;
}

export const ProjectForm: FC<Props> = ({
    showGeneralSettings,
    section,
    disabled,
    readOnly = false,
    defaultType,
    isProjectUpdate,
    warehouseOnly = false,
    dbtTypePicker = 'select',
    primarySaveLabel,
    primarySaving,
    onPrimaryCancel,
    primaryDirty,
    primarySavedAt,
    primaryHint,
    primaryTestBand,
}) => {
    const form = useFormContext();
    const { savedProject } = useProjectFormContext();
    const sourcesCanBeLightdashYaml = useIndividualDbtSourceCompileEnabled();
    const warehouse = form.values.warehouse.type;
    const isNative = isNativeDbtConnection(form.values.dbt);

    const showsWarehouse = section !== 'semanticLayer';
    const connectionsHoldWarehouseForm =
        section === 'warehouse' && !!savedProject;
    const showsSemanticLayer = section !== 'warehouse' && !warehouseOnly;
    const showsSourcesPanel =
        section !== 'warehouse' &&
        !!savedProject &&
        savedProject.type !== ProjectType.PREVIEW;
    const sourcesHoldPrimaryEditor =
        section === 'semanticLayer' && showsSourcesPanel;
    const hasPrimaryErrors = Object.keys(form.errors).some(
        (key) => key.startsWith('dbt') || key.startsWith('warehouse'),
    );
    const hasWarehouseErrors = Object.keys(form.errors).some((key) =>
        key.startsWith('warehouse'),
    );

    const warehouseForm = (
        <WarehouseSettingsForm
            allowMixedWarehouseTypes={false}
            disabled={disabled}
            isProjectUpdate={isProjectUpdate}
        >
            {(warehouseOnly || isNative) && warehouse && (
                <Box
                    data-dbt-only-schema={DBT_ONLY_SCHEMA_WAREHOUSES.has(
                        warehouse,
                    )}
                >
                    <WarehouseSchemaInput
                        warehouseType={warehouse}
                        disabled={disabled}
                        warehouseOnly
                    />
                </Box>
            )}
        </WarehouseSettingsForm>
    );

    return (
        <Stack gap="xl">
            {section === 'semanticLayer' &&
                savedProject &&
                !sourcesHoldPrimaryEditor && (
                    <SemanticLayerRunsOn project={savedProject} />
                )}

            {showGeneralSettings && (
                <SettingsGridCard data-connection-card>
                    <div>
                        <Title order={5}>General settings</Title>
                    </div>

                    <div>
                        <TextInput
                            name="name"
                            label="Project name"
                            required
                            disabled={disabled}
                            {...form.getInputProps('name')}
                        />
                    </div>
                </SettingsGridCard>
            )}

            {showsWarehouse && !connectionsHoldWarehouseForm && (
                <SettingsGridCard
                    p={warehouseOnly ? 'xl' : 'md'}
                    data-connection-card
                >
                    <div>
                        {warehouse && getWarehouseIcon(warehouse)}
                        <Flex align="center" gap={2}>
                            <Title order={5}>Warehouse connection</Title>
                            <DocumentationHelpButton
                                href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project#warehouse-connection"
                                pos="relative"
                                top="2px"
                            />
                        </Flex>
                    </div>

                    <div>{warehouseForm}</div>
                </SettingsGridCard>
            )}

            {connectionsHoldWarehouseForm && savedProject && (
                <ConnectionsPanel
                    readOnly={readOnly}
                    savedProject={savedProject}
                    primaryEditor={warehouseForm}
                    primaryEditorForcedOpen={hasWarehouseErrors}
                    primaryHint={primaryHint}
                    primaryTestBand={primaryTestBand}
                    primarySaveLabel={primarySaveLabel}
                    primarySaving={primarySaving}
                    onPrimaryCancel={onPrimaryCancel}
                    primaryDirty={primaryDirty}
                    primarySavedAt={primarySavedAt}
                    disabled={disabled}
                />
            )}

            {showsSemanticLayer && !sourcesHoldPrimaryEditor && (
                <SettingsGridCard data-connection-card="dbt">
                    <div>
                        <Avatar
                            size="md"
                            src={isNative ? LightdashLogo : DbtLogo}
                            alt={isNative ? 'Lightdash icon' : 'dbt icon'}
                        />

                        <Flex align="center" gap={2}>
                            <Title order={5}>Model source</Title>
                            <DocumentationHelpButton
                                href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project"
                                pos="relative"
                                top="2px"
                            />
                        </Flex>
                    </div>

                    <div>
                        <DbtSettingsForm
                            disabled={disabled}
                            defaultType={defaultType}
                            typePicker={dbtTypePicker}
                        />
                    </div>
                </SettingsGridCard>
            )}

            {showsSourcesPanel && savedProject && (
                <DbtSourcesPanel
                    readOnly={readOnly}
                    project={savedProject}
                    primaryEditor={
                        sourcesHoldPrimaryEditor ? (
                            <DbtSettingsForm
                                disabled={disabled}
                                defaultType={defaultType}
                                typePicker={dbtTypePicker}
                                settingsPage
                            />
                        ) : undefined
                    }
                    primaryEditorForcedOpen={hasPrimaryErrors}
                    primarySaveLabel={primarySaveLabel}
                    primarySaving={primarySaving}
                    onPrimaryCancel={onPrimaryCancel}
                    primaryDirty={primaryDirty}
                    primarySavedAt={primarySavedAt}
                    disabled={disabled}
                    primaryConnection={savedProject.dbtConnection}
                    primaryIsLightdashYaml={isNativeDbtConnection(
                        savedProject.dbtConnection,
                    )}
                    addDisabledReason={
                        isNativeDbtConnection(savedProject.dbtConnection) &&
                        !sourcesCanBeLightdashYaml
                            ? 'More sources need dbt projects. A Lightdash YAML project has one source for now.'
                            : undefined
                    }
                    singleConnectionName={
                        savedProject.warehouseConnection
                            ? getWarehouseLabel(
                                  savedProject.warehouseConnection.type,
                              )
                            : null
                    }
                    singleConnectionType={
                        savedProject.warehouseConnection?.type
                    }
                />
            )}
        </Stack>
    );
};
