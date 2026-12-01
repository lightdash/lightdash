import { subject } from '@casl/ability';
import { ProjectType } from '@lightdash/common';
import {
    Anchor,
    Button,
    Group,
    Paper,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { type FC } from 'react';
import { Link } from 'react-router';
import {
    useProject,
    useUpdateProjectDetailsMutation,
} from '../../hooks/useProject';
import { useAbilityContext } from '../../providers/Ability/useAbilityContext';
import { SettingsCard } from '../common/Settings/SettingsCard';
import {
    getSemanticLayerSettingsPath,
    getWarehouseSettingsPath,
} from './warehouseSettingsPath';

const ProjectNameForm: FC<{
    projectUuid: string;
    name: string;
    disabled: boolean;
}> = ({ projectUuid, name, disabled }) => {
    const { mutate, isLoading } = useUpdateProjectDetailsMutation(projectUuid);
    const form = useForm({
        initialValues: { name },
        validate: {
            name: (value) =>
                value.trim().length === 0 ? 'Enter a project name' : null,
        },
    });

    return (
        <form
            onSubmit={form.onSubmit(({ name: nextName }) =>
                mutate(
                    { name: nextName.trim() },
                    {
                        onSuccess: () =>
                            form.resetDirty({ name: nextName.trim() }),
                    },
                ),
            )}
        >
            <Group align="flex-end" gap="sm" wrap="nowrap">
                <TextInput
                    flex={1}
                    label="Project name"
                    required
                    disabled={disabled}
                    {...form.getInputProps('name')}
                />
                <Button
                    type="submit"
                    loading={isLoading}
                    disabled={disabled || !form.isDirty()}
                >
                    Save
                </Button>
            </Group>
        </form>
    );
};

const ProjectGeneralSettings: FC<{ projectUuid: string }> = ({
    projectUuid,
}) => {
    const { data: project } = useProject(projectUuid);
    const ability = useAbilityContext();

    if (!project) return null;

    const canUpdate = ability.can(
        'update',
        subject('Project', {
            organizationUuid: project.organizationUuid,
            projectUuid,
        }),
    );

    return (
        <Stack gap="md">
            <SettingsCard>
                <ProjectNameForm
                    key={project.name}
                    projectUuid={projectUuid}
                    name={project.name}
                    disabled={
                        !canUpdate || project.type === ProjectType.PREVIEW
                    }
                />
            </SettingsCard>
            <Paper withBorder p="sm" radius="md" bg="transparent">
                <Text fz="sm" c="dimmed">
                    Looking for connection settings? Go to{' '}
                    <Anchor
                        component={Link}
                        to={getWarehouseSettingsPath(projectUuid)}
                        inherit
                    >
                        Warehouse connections
                    </Anchor>{' '}
                    or{' '}
                    <Anchor
                        component={Link}
                        to={getSemanticLayerSettingsPath(projectUuid)}
                        inherit
                    >
                        Semantic layer
                    </Anchor>
                    .
                </Text>
            </Paper>
        </Stack>
    );
};

export default ProjectGeneralSettings;
