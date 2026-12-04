import {
    AthenaAuthenticationType,
    WarehouseTypes,
    type AiServiceAccountSlot,
    type AiServiceAccountTestResult,
    type AthenaAiServiceAccountCredentialInput,
} from '@lightdash/common';
import { Button, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { useForm } from '@mantine/form';
import MantineModal from '../../components/common/MantineModal';
import { useSaveAiServiceAccount, useTestAiServiceAccount } from './api';

const s3LocationPattern = /^s3:\/\/[a-z0-9][a-z0-9.-]*[a-z0-9](?:\/[^?#\s]*)?$/;

type AthenaFormValues = Required<
    Omit<AthenaAiServiceAccountCredentialInput, 'type' | 'authenticationType'>
>;

const getS3LocationError = (value: string) =>
    s3LocationPattern.test(value)
        ? null
        : 'Enter an S3 location such as s3://bucket/path.';

export const AthenaAiServiceAccountForm = ({
    projectUuid,
    onClose,
    onSaved,
}: {
    projectUuid: string;
    onClose: () => void;
    onSaved: (
        slot: AiServiceAccountSlot,
        principal: string | null,
        verification: AiServiceAccountTestResult | null,
    ) => void;
}) => {
    const save = useSaveAiServiceAccount(projectUuid);
    const test = useTestAiServiceAccount(projectUuid);
    const form = useForm<AthenaFormValues>({
        initialValues: {
            accessKeyId: '',
            secretAccessKey: '',
            sessionToken: '',
            workGroup: '',
            s3StagingDir: '',
            s3DataDir: '',
        },
        validateInputOnBlur: true,
        onValuesChange: () => {
            test.reset();
            save.reset();
        },
        validate: {
            accessKeyId: (value) =>
                value.trim() ? null : 'Enter an access key ID.',
            secretAccessKey: (value) =>
                value.trim() ? null : 'Enter a secret access key.',
            sessionToken: (value) =>
                value === '' || value.trim()
                    ? null
                    : 'Enter a session token or leave it empty.',
            workGroup: (value) => (value.trim() ? null : 'Enter a workgroup.'),
            s3StagingDir: getS3LocationError,
            s3DataDir: (value) =>
                value === '' ? null : getS3LocationError(value),
        },
    });
    const busy = save.isLoading || test.isLoading;
    const credentials: AthenaAiServiceAccountCredentialInput = {
        type: WarehouseTypes.ATHENA,
        authenticationType: AthenaAuthenticationType.ACCESS_KEY,
        accessKeyId: form.values.accessKeyId,
        secretAccessKey: form.values.secretAccessKey,
        workGroup: form.values.workGroup,
        s3StagingDir: form.values.s3StagingDir,
        ...(form.values.sessionToken
            ? { sessionToken: form.values.sessionToken }
            : {}),
        ...(form.values.s3DataDir ? { s3DataDir: form.values.s3DataDir } : {}),
    };
    const close = () => {
        form.reset();
        test.reset();
        save.reset();
        onClose();
    };
    return (
        <MantineModal
            opened
            title="Shared agent account"
            onClose={() => {
                if (!busy) close();
            }}
            cancelDisabled={busy}
            confirmLabel="Test and save"
            confirmDisabled={busy}
            confirmLoading={save.isLoading}
            onConfirm={() => {
                if (form.validate().hasErrors || busy) return;
                save.mutate(credentials, {
                    onSuccess: ({ slot, verification }) => {
                        if (slot)
                            onSaved(
                                slot,
                                verification?.ok
                                    ? verification.principal
                                    : null,
                                verification,
                            );
                        close();
                    },
                });
            }}
            actions={
                <Button
                    variant="default"
                    disabled={busy}
                    loading={test.isLoading}
                    onClick={() => {
                        if (!form.validate().hasErrors)
                            test.mutate({ credentials });
                    }}
                >
                    Test
                </Button>
            }
        >
            <Stack gap="sm">
                <TextInput
                    label="Access key ID"
                    required
                    autoComplete="off"
                    disabled={busy}
                    {...form.getInputProps('accessKeyId')}
                />
                <PasswordInput
                    label="Secret access key"
                    required
                    autoComplete="new-password"
                    disabled={busy}
                    {...form.getInputProps('secretAccessKey')}
                />
                <PasswordInput
                    label="Session token (optional)"
                    autoComplete="new-password"
                    disabled={busy}
                    {...form.getInputProps('sessionToken')}
                />
                <TextInput
                    label="Agent workgroup"
                    required
                    disabled={busy}
                    {...form.getInputProps('workGroup')}
                />
                <TextInput
                    label="S3 results location"
                    required
                    disabled={busy}
                    {...form.getInputProps('s3StagingDir')}
                />
                <TextInput
                    label="S3 data location (optional)"
                    disabled={busy}
                    {...form.getInputProps('s3DataDir')}
                />
                {test.data && (
                    <Text size="sm" role={test.data.ok ? 'status' : 'alert'}>
                        {test.data.ok && test.data.principal
                            ? `Signs in as ${test.data.principal}`
                            : test.data.message}
                    </Text>
                )}
                {(save.error || test.error) && (
                    <Text size="sm" c="red" role="alert">
                        {(save.error ?? test.error)?.error.message}
                    </Text>
                )}
            </Stack>
        </MantineModal>
    );
};
