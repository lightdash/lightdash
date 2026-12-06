import { Alert, Stack, Text, TextInput } from '@mantine/core';
import { IconExclamationCircle, IconInfoCircle } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../common/MantineIcon';
import { useFormContext } from '../formContext';
import DbtVersionSelect from '../Inputs/DbtVersion';
import { useProjectFormContext } from '../useProjectFormContext';

const DbtLocalForm: FC<{ disabled: boolean }> = ({ disabled }) => {
    const { isDbtSource } = useProjectFormContext();
    const form = useFormContext();
    return (
        <Stack>
            <DbtVersionSelect disabled={disabled} />

            <Alert
                color="orange"
                icon={<MantineIcon icon={IconExclamationCircle} />}
            >
                <Text fz="sm">
                    This connection type should only be used for local
                    development.
                </Text>
            </Alert>

            {isDbtSource ? (
                <TextInput
                    name="dbt.project_dir"
                    {...form.getInputProps('dbt.project_dir')}
                    label="Project folder"
                    description="The absolute path of the dbt project on the server. Leave empty to use the default folder of the server."
                    placeholder="/usr/app/dbt"
                    disabled={disabled}
                />
            ) : (
                <Alert
                    color="blue"
                    icon={<MantineIcon icon={IconInfoCircle} />}
                >
                    <Stack gap="xs">
                        <Text fz="sm">
                            When using the install script, when you&apos;re
                            asked <b>How do you want to setup Lightdash ?</b>,
                            select the option <b>with local dbt</b> and then
                            provide the absolute path to your dbt project.
                        </Text>

                        <Text fz="sm">
                            When using the install script, set the env var{' '}
                            <b>DBT_PROJECT_DIR</b> with the absolute path to
                            your dbt project.
                        </Text>
                    </Stack>
                </Alert>
            )}
        </Stack>
    );
};

export default DbtLocalForm;
