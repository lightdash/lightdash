import { getEmailSchema } from '@lightdash/common';
import {
    TextInput,
    Center,
    Stack,
    Text,
    Title,
    Button,
    Anchor,
    List,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { zod4Resolver as zodResolver } from 'mantine-form-zod-resolver';
import { type FC } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import { usePasswordResetLinkMutation } from '../hooks/usePasswordReset';
import useApp from '../providers/App/useApp';

type RecoverPasswordForm = { email: string };

export const PasswordRecoveryForm: FC = () => {
    const { health } = useApp();
    const form = useForm<RecoverPasswordForm>({
        initialValues: {
            email: '',
        },
        validate: zodResolver(
            z.object({
                email: getEmailSchema(),
            }),
        ),
    });

    const { isLoading, isSuccess, mutate, reset } =
        usePasswordResetLinkMutation(
            health.data?.auth.recaptchaSiteKey ??
                health.data?.auth.passwordResetRecaptchaSiteKey,
        );

    return (
        <div>
            {!isSuccess ? (
                <>
                    <Title order={3} ta="left" mb="sm">
                        Forgot your password?
                    </Title>
                    <Text ta="left" mb="md" c="dimmed">
                        Enter your email address and we’ll send you a password
                        reset link
                    </Text>
                    <form
                        name="password-recovery"
                        onSubmit={form.onSubmit((values) => mutate(values))}
                    >
                        <Stack gap="lg">
                            <TextInput
                                label="Email address"
                                name="email"
                                type="email"
                                autoComplete="email"
                                placeholder="Your email address"
                                required
                                autoFocus
                                {...form.getInputProps('email')}
                                disabled={isLoading || isSuccess}
                            />

                            <Button
                                type="submit"
                                loading={isLoading}
                                disabled={!health.data}
                            >
                                Send reset email
                            </Button>
                            {!health.data?.isAuthenticated && (
                                <Center>
                                    <Anchor
                                        inherit
                                        component={Link}
                                        to="/login"
                                    >
                                        Back to sign in
                                    </Anchor>
                                </Center>
                            )}
                        </Stack>
                    </form>
                </>
            ) : (
                <>
                    <Title order={3} ta="left" mb="sm">
                        Check your inbox!
                    </Title>
                    <Text ta="left" mb="lg" c="dimmed">
                        If an account exists for this email, we have sent
                        instructions to reset your password. Haven’t received
                        anything yet?
                    </Text>

                    <List size="sm" spacing="xs">
                        <List.Item>Try checking your spam folder</List.Item>
                        <List.Item>
                            Try{' '}
                            <Anchor
                                inherit
                                component={Link}
                                to="/recover-password"
                                onClick={reset}
                            >
                                resubmitting a password reset
                            </Anchor>{' '}
                            request,
                            <br /> ensuring that there are no typos!
                        </List.Item>
                    </List>

                    <Center mt="lg">
                        <Anchor inherit component={Link} to="/login">
                            Back to sign in
                        </Anchor>
                    </Center>
                </>
            )}
        </div>
    );
};
