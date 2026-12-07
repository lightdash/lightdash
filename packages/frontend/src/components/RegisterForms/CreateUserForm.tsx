import {
    getSignupEmailSchema,
    getPasswordSchema,
    getUserNameSchema,
    type CreateUserArgs,
} from '@lightdash/common';
import {
    Anchor,
    Button,
    Flex,
    PasswordInput,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useForm } from '@mantine/form';
import { zod4Resolver as zodResolver } from 'mantine-form-zod-resolver';
import { type FC } from 'react';
import { Link } from 'react-router';
import { z } from 'zod';
import PasswordTextInput from '../PasswordTextInput';

type Props = {
    isLoading: boolean;
    readOnlyEmail?: string;
    /** Refuses personal addresses, such as gmail.com, before they are sent. */
    requireWorkEmail?: boolean;
    onSubmit: (data: CreateUserArgs) => void;
};

const getValidationSchema = (requireWorkEmail: boolean) =>
    z.object({
        firstName: getUserNameSchema(),
        lastName: getUserNameSchema(),
        email: getSignupEmailSchema(requireWorkEmail),
        password: getPasswordSchema(),
    });

const CreateUserForm: FC<Props> = ({
    isLoading,
    readOnlyEmail,
    requireWorkEmail = false,
    onSubmit,
}) => {
    const form = useForm<CreateUserArgs>({
        initialValues: {
            firstName: '',
            lastName: '',
            email: readOnlyEmail || '',
            password: '',
        },
        validate: zodResolver(getValidationSchema(requireWorkEmail)),
    });

    return (
        <form name="register" onSubmit={form.onSubmit(onSubmit)}>
            <Stack gap="md">
                <Flex direction={{ base: 'column', sm: 'row' }} gap="xs">
                    <TextInput
                        label="First name"
                        name="firstName"
                        autoComplete="given-name"
                        flex={1}
                        placeholder="Your first name"
                        disabled={isLoading}
                        required
                        autoFocus
                        {...form.getInputProps('firstName')}
                    />
                    <TextInput
                        label="Last name"
                        name="lastName"
                        autoComplete="family-name"
                        flex={1}
                        placeholder="Your last name"
                        disabled={isLoading}
                        required
                        {...form.getInputProps('lastName')}
                    />
                </Flex>
                <TextInput
                    label={requireWorkEmail ? 'Work email' : 'Email address'}
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder={
                        requireWorkEmail
                            ? 'Your work email address'
                            : 'Your email address'
                    }
                    required
                    {...form.getInputProps('email')}
                    disabled={isLoading || !!readOnlyEmail}
                    data-cy="email-address-input"
                />
                <PasswordTextInput
                    passwordValue={form.values.password as string}
                >
                    <PasswordInput
                        label="Password"
                        name="password"
                        autoComplete="new-password"
                        placeholder="Your password"
                        required
                        {...form.getInputProps('password')}
                        data-cy="password-input"
                        disabled={isLoading}
                    />
                </PasswordTextInput>
                <Button
                    type="submit"
                    loading={isLoading}
                    disabled={isLoading}
                    data-cy="signup-button"
                >
                    Sign up
                </Button>
                <Text mx="auto" c="dimmed" ta="center" fz="sm" fw={500}>
                    Already Registered?{' '}
                    <Anchor component={Link} to="/login" fz="sm" fw={500}>
                        Sign in
                    </Anchor>
                </Text>
            </Stack>
        </form>
    );
};

export default CreateUserForm;
