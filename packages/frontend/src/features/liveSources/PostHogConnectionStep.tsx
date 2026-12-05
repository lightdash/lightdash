import { POSTHOG_TEST_QUERY } from '@lightdash/common';
import {
    Button,
    Group,
    PasswordInput,
    SegmentedControl,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { type UseFormReturnType } from '@mantine/form';
import { type FC, type ReactNode } from 'react';
import { ConnectionTestResult } from '../externalConnections/components/ConnectionTestResult';
import { useTestConnectionConfig } from '../externalConnections/hooks/useTestConnectionConfig';
import { LiveSourceHintField } from './LiveSourceHintField';
import {
    getPostHogQueryPath,
    toPostHogCreatePayload,
    type PostHogAuthMethod,
    type PostHogConnectionValues,
    type PostHogRegion,
} from './postHogConnection';

type Props = {
    projectUuid: string;
    form: UseFormReturnType<PostHogConnectionValues>;
    isEditing: boolean;
    canSignIn: boolean;
    onReconnect: (() => void) | null;
    showIntro: boolean;
    sourceIdField?: ReactNode;
};

export const PostHogConnectionStep: FC<Props> = ({
    projectUuid,
    form,
    isEditing,
    canSignIn,
    onReconnect,
    showIntro,
    sourceIdField,
}) => {
    const isSignIn = form.values.authMethod === 'signIn';
    const testMutation = useTestConnectionConfig();

    const handleTest = () => {
        if (form.validate().hasErrors) return;
        const config = toPostHogCreatePayload(form.values);
        testMutation.mutate({
            projectUuid,
            config,
            method: 'POST',
            path: getPostHogQueryPath(form.values.projectId.trim()),
            body: { query: { kind: 'HogQLQuery', query: POSTHOG_TEST_QUERY } },
        });
    };

    return (
        <Stack gap="sm">
            {showIntro && (
                <Text c="dimmed" fz="sm">
                    AI agents send HogQL queries to this PostHog project and
                    read the results live.{' '}
                    {isSignIn
                        ? 'Sign in to PostHog and pick the project to allow read-only query access.'
                        : 'Use a personal API key with the Query Read and Property Definition Read scopes.'}
                </Text>
            )}
            {canSignIn && !isEditing && (
                <SegmentedControl
                    fullWidth
                    data={[
                        { value: 'signIn', label: 'Sign in with PostHog' },
                        { value: 'apiKey', label: 'Personal API key' },
                    ]}
                    value={form.values.authMethod}
                    onChange={(value) =>
                        form.setFieldValue(
                            'authMethod',
                            value as PostHogAuthMethod,
                        )
                    }
                />
            )}
            <TextInput
                required
                label="Name"
                data-autofocus
                {...form.getInputProps('name')}
            />
            {sourceIdField}
            <Stack gap={4}>
                <Text fz="sm" fw={500}>
                    Region
                </Text>
                <SegmentedControl
                    fullWidth
                    disabled={isEditing && isSignIn}
                    data={[
                        { value: 'us', label: 'US Cloud' },
                        { value: 'eu', label: 'EU Cloud' },
                    ]}
                    value={form.values.region}
                    onChange={(value) =>
                        form.setFieldValue('region', value as PostHogRegion)
                    }
                />
            </Stack>
            {isSignIn && isEditing && (
                <TextInput
                    disabled
                    label="Project ID"
                    value={form.values.projectId}
                />
            )}
            {onReconnect && (
                <Group>
                    <Button
                        type="button"
                        variant="default"
                        onClick={onReconnect}
                    >
                        {isSignIn
                            ? 'Reconnect to PostHog'
                            : 'Sign in with PostHog instead'}
                    </Button>
                </Group>
            )}
            {isEditing && (
                <LiveSourceHintField {...form.getInputProps('aiHint')} />
            )}
            {!isSignIn && (
                <>
                    <TextInput
                        required
                        label="Project ID"
                        description="The number after /project/ in your PostHog URL"
                        placeholder="12345"
                        {...form.getInputProps('projectId')}
                    />
                    <PasswordInput
                        required={!isEditing}
                        label="Personal API key"
                        description={
                            isEditing
                                ? 'Leave blank to keep the current key'
                                : null
                        }
                        placeholder="phx_..."
                        {...form.getInputProps('apiKey')}
                    />
                    <Group>
                        <Button
                            type="button"
                            variant="default"
                            onClick={handleTest}
                            loading={testMutation.isLoading}
                            disabled={
                                isEditing && form.values.apiKey.trim() === ''
                            }
                        >
                            Test
                        </Button>
                    </Group>
                </>
            )}
            {testMutation.data && (
                <ConnectionTestResult response={testMutation.data} />
            )}
        </Stack>
    );
};
