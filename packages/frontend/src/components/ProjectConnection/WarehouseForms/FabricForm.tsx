import { WarehouseTypes } from '@lightdash/common';
import { PasswordInput, Stack, TextInput } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import { useToggle } from 'react-use';
import { NumberInput } from '../../common/NumberInput';
import FormCollapseButton from '../FormCollapseButton';
import { useFormContext } from '../formContext';
import BooleanSwitch from '../Inputs/BooleanSwitch';
import FormSection from '../Inputs/FormSection';
import StartOfWeekSelect from '../Inputs/StartOfWeekSelect';
import { useProjectFormContext } from '../useProjectFormContext';
import { FabricDefaultValues } from './defaultValues';

export const FabricSchemaInput: FC<{
    disabled: boolean;
    description?: ReactNode;
}> = ({ disabled, description }) => {
    const form = useFormContext();

    return (
        <TextInput
            name="warehouse.schema"
            label="Schema"
            description={description}
            required
            {...form.getInputProps('warehouse.schema')}
            disabled={disabled}
        />
    );
};

const FabricForm: FC<{
    disabled: boolean;
}> = ({ disabled }) => {
    const [isOpen, toggleOpen] = useToggle(false);
    const { savedProject } = useProjectFormContext();
    const requireSecrets: boolean =
        savedProject?.warehouseConnection?.type !== WarehouseTypes.FABRIC;
    const form = useFormContext();

    if (form.values.warehouse?.type !== WarehouseTypes.FABRIC) {
        throw new Error('This form is only available for Microsoft Fabric');
    }

    return (
        <>
            <Stack mt="xs">
                <TextInput
                    name="warehouse.host"
                    label="Host"
                    description="The SQL connection string of your warehouse or SQL analytics endpoint."
                    placeholder="xxxx.datawarehouse.fabric.microsoft.com"
                    required
                    {...form.getInputProps('warehouse.host')}
                    disabled={disabled}
                    labelProps={{ mt: 'xs' }}
                />
                <TextInput
                    name="warehouse.database"
                    label="Database"
                    description="The name of your warehouse or lakehouse."
                    required
                    {...form.getInputProps('warehouse.database')}
                    disabled={disabled}
                />
                <TextInput
                    name="warehouse.tenantId"
                    label="Tenant ID"
                    description="The Microsoft Entra tenant ID of the service principal."
                    required
                    {...form.getInputProps('warehouse.tenantId')}
                    disabled={disabled}
                />
                <TextInput
                    name="warehouse.clientId"
                    label="Client ID"
                    description="The application ID of the service principal."
                    required
                    {...form.getInputProps('warehouse.clientId')}
                    disabled={disabled}
                />
                <PasswordInput
                    name="warehouse.clientSecret"
                    label="Client secret"
                    required={requireSecrets}
                    placeholder={
                        disabled || !requireSecrets
                            ? '**************'
                            : undefined
                    }
                    {...form.getInputProps('warehouse.clientSecret')}
                    disabled={disabled}
                />

                <FormSection isOpen={isOpen} name="advanced">
                    <Stack mt="xs">
                        <BooleanSwitch
                            name="warehouse.requireUserCredentials"
                            label="Require users to provide their own credentials"
                            {...form.getInputProps(
                                'warehouse.requireUserCredentials',
                                { type: 'checkbox' },
                            )}
                            defaultChecked={
                                FabricDefaultValues.requireUserCredentials
                            }
                            disabled={disabled}
                        />

                        <NumberInput
                            name="warehouse.port"
                            {...form.getInputProps('warehouse.port')}
                            defaultValue={FabricDefaultValues.port}
                            label="Port"
                            required
                            disabled={disabled}
                        />

                        <NumberInput
                            name="warehouse.timeoutSeconds"
                            defaultValue={FabricDefaultValues.timeoutSeconds}
                            {...form.getInputProps('warehouse.timeoutSeconds')}
                            label="Timeout in seconds"
                            description="If a query takes longer than this timeout to complete, then the query will be cancelled."
                            required
                            disabled={disabled}
                        />

                        {/* No DataTimezoneField: non-UTC timezones aren't supported on Fabric yet */}
                        <StartOfWeekSelect disabled={disabled} />
                    </Stack>
                </FormSection>
                <FormCollapseButton isSectionOpen={isOpen} onClick={toggleOpen}>
                    Advanced configuration options
                </FormCollapseButton>
            </Stack>
        </>
    );
};

export default FabricForm;
