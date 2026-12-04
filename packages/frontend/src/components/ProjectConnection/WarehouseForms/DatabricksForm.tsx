import {
    DatabricksAuthenticationType,
    WarehouseTypes,
} from '@lightdash/common';
import {
    TextInput,
    Group,
    Stack,
    Text,
    Button,
    ActionIcon,
    Anchor,
    Code,
    Select,
    PasswordInput,
    Tooltip,
} from '@mantine/core';
import { IconCheck, IconPlus, IconTrash } from '@tabler/icons-react';
import { type FC, type ReactNode } from 'react';
import { useToggle } from 'react-use';
import useHealth from '../../../hooks/health/useHealth';
import {
    useDatabricksLoginPopup,
    useIsDatabricksAuthenticated,
} from '../../../hooks/useDatabricks';
import MantineIcon from '../../common/MantineIcon';
import FormCollapseButton from '../FormCollapseButton';
import { useFormContext } from '../formContext';
import BooleanSwitch from '../Inputs/BooleanSwitch';
import FormSection from '../Inputs/FormSection';
import StartOfWeekSelect from '../Inputs/StartOfWeekSelect';
import { getWarehouseIcon } from '../ProjectConnectFlow/utils';
import { useProjectFormContext } from '../useProjectFormContext';
import DataTimezoneField from './DataTimezoneField';
import { DatabricksDefaultValues } from './defaultValues';
import { getSsoLabel, PERSONAL_ACCESS_TOKEN_LABEL } from './util';
import styles from './WarehouseButtons.module.css';

export const DatabricksSchemaInput: FC<{
    disabled: boolean;
    description?: ReactNode;
}> = ({ disabled, description }) => {
    const form = useFormContext();

    return (
        <TextInput
            // this supposed to be a `schema` but changing it will break for existing customers
            name="warehouse.database"
            {...form.getInputProps('warehouse.database')}
            label="Schema"
            description={
                description ?? (
                    <p>
                        Check out for more details in{' '}
                        <Anchor
                            inherit
                            target="_blank"
                            href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project/#database-1"
                            rel="noreferrer"
                        >
                            given documentation
                        </Anchor>
                        .
                    </p>
                )
            }
            required
            disabled={disabled}
        />
    );
};

const DatabricksSSOInput: FC<{
    isAuthenticated: boolean;
    disabled: boolean;
    disabledTooltip?: string;
    openLoginPopup: () => void;
}> = ({ isAuthenticated, disabled, disabledTooltip, openLoginPopup }) => {
    if (isAuthenticated) return null;

    const button = (
        <Button
            onClick={() => {
                openLoginPopup();
            }}
            variant="default"
            color="gray"
            disabled={disabled}
            leftSection={getWarehouseIcon(WarehouseTypes.DATABRICKS, 'sm')}
            className={styles.signInButton}
            fullWidth
        >
            Sign in with Databricks
        </Button>
    );

    if (disabled && disabledTooltip) {
        return (
            <Tooltip label={disabledTooltip}>
                <div>{button}</div>
            </Tooltip>
        );
    }

    return button;
};

const DatabricksForm: FC<{
    disabled: boolean;
}> = ({ disabled }) => {
    const form = useFormContext();
    const [isOpen, toggleOpen] = useToggle(false);
    const { savedProject } = useProjectFormContext();
    const requireSecrets: boolean =
        savedProject?.warehouseConnection?.type !== WarehouseTypes.DATABRICKS;

    const serverHostNameForLogin =
        form.values.warehouse.type === WarehouseTypes.DATABRICKS
            ? form.values.warehouse.serverHostName
            : undefined;
    const isServerHostNameProvided = !!serverHostNameForLogin?.trim();
    const health = useHealth();
    const isInstanceSsoEnabled = !!health.data?.auth.databricks.enabled;
    const allowProjectOauthClient =
        !!health.data?.auth.databricks.allowProjectOauthClient;
    const userOauthClientId =
        form.values.warehouse.type === WarehouseTypes.DATABRICKS
            ? (form.values.warehouse.userOauthClientId ?? '')
            : '';

    const {
        data,
        isLoading: isLoadingAuth,
        error: databricksAuthError,
        refetch: refetchAuth,
    } = useIsDatabricksAuthenticated({
        projectUuid: savedProject?.projectUuid,
        serverHostName:
            !savedProject?.projectUuid && isServerHostNameProvided
                ? serverHostNameForLogin
                : undefined,
    });

    const isSso =
        form.values.warehouse?.type === WarehouseTypes.DATABRICKS &&
        form.values.warehouse.authenticationType ===
            DatabricksAuthenticationType.OAUTH_U2M;

    const isAuthenticated =
        data !== undefined && databricksAuthError === null && isSso;

    // `isSsoEnabled` follows the client ID typed in the form, saved or not
    const { mutate: openLoginPopup, isSsoEnabled } = useDatabricksLoginPopup({
        onLogin: async () => {
            await refetchAuth();
        },
        projectUuid: savedProject?.projectUuid,
        projectName: savedProject?.name || form.values.name,
        serverHostName: serverHostNameForLogin,
        userOauthClientId,
    });
    let databricksSsoDisabledTooltip: string | undefined;
    if (!isServerHostNameProvided) {
        databricksSsoDisabledTooltip =
            'Enter server host name to enable Databricks sign-in';
    } else if (!isSsoEnabled) {
        databricksSsoDisabledTooltip =
            'Enter an OAuth client ID for user sign-in to enable Databricks sign-in';
    }

    if (form.values.warehouse?.type !== WarehouseTypes.DATABRICKS) {
        throw new Error(
            'Databricks form is not available for this warehouse type',
        );
    }

    const savedAuthType =
        savedProject?.warehouseConnection?.type === WarehouseTypes.DATABRICKS
            ? savedProject?.warehouseConnection?.authenticationType
            : undefined;

    const defaultAuthType = savedAuthType
        ? savedAuthType
        : isInstanceSsoEnabled
          ? DatabricksAuthenticationType.OAUTH_U2M
          : DatabricksAuthenticationType.PERSONAL_ACCESS_TOKEN;

    if (!form.isTouched()) {
        form.setFieldValue('warehouse.authenticationType', defaultAuthType);
    }

    const authenticationType: DatabricksAuthenticationType =
        form.values.warehouse.authenticationType ?? defaultAuthType;

    // Keep SSO listed for a project already saved with it
    const showSsoOption =
        isInstanceSsoEnabled ||
        allowProjectOauthClient ||
        savedAuthType === DatabricksAuthenticationType.OAUTH_U2M;
    const authOptions = [
        ...(showSsoOption
            ? [
                  {
                      value: DatabricksAuthenticationType.OAUTH_U2M,
                      label: getSsoLabel(WarehouseTypes.DATABRICKS),
                  },
              ]
            : []),
        {
            value: DatabricksAuthenticationType.PERSONAL_ACCESS_TOKEN,
            label: PERSONAL_ACCESS_TOKEN_LABEL,
        },
        {
            value: DatabricksAuthenticationType.OAUTH_M2M,
            label: 'OAuth Machine-to-Machine (Service Principal)',
        },
    ];

    const computes = form.values.warehouse?.compute ?? [];
    const addCompute = () => {
        form.insertListItem('warehouse.compute', {
            name: '',
            httpPath: '',
        });
    };
    const removeCompute = (index: number) => {
        form.removeListItem('warehouse.compute', index);
    };

    return (
        <>
            <Stack mt="xs">
                <TextInput
                    name="warehouse.serverHostName"
                    {...form.getInputProps('warehouse.serverHostName')}
                    label="Server host name"
                    description={
                        <p>
                            Check out for more details in{' '}
                            <Anchor
                                inherit
                                target="_blank"
                                href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project#server-hostname"
                                rel="noreferrer"
                            >
                                given documentation
                            </Anchor>
                            .
                        </p>
                    }
                    required
                    disabled={disabled}
                    placeholder="xxxx.gcp.databricks.com"
                    labelProps={{ mt: 'xs' }}
                />
                <TextInput
                    name="warehouse.httpPath"
                    {...form.getInputProps('warehouse.httpPath')}
                    label="HTTP Path"
                    description={
                        <p>
                            Check out for more details in{' '}
                            <Anchor
                                inherit
                                target="_blank"
                                href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project#http-path"
                                rel="noreferrer"
                            >
                                given documentation
                            </Anchor>
                            .
                        </p>
                    }
                    required
                    disabled={disabled}
                    placeholder="/sql/protocolv1/o/xxxx/xxxx"
                />

                <Group gap="sm">
                    <Select
                        allowDeselect={false}
                        name="warehouse.authenticationType"
                        {...form.getInputProps('warehouse.authenticationType')}
                        defaultValue={defaultAuthType}
                        label="Authentication Type"
                        description={
                            showSsoOption &&
                            isLoadingAuth ? null : isAuthenticated ? (
                                <Text mt="0" c="gray" fs="xs">
                                    You are connected to Databricks,{' '}
                                    <Anchor
                                        inherit
                                        href="#"
                                        onClick={() => {
                                            openLoginPopup();
                                        }}
                                    >
                                        Click here to reauthenticate.
                                    </Anchor>
                                </Text>
                            ) : (
                                'Choose how to authenticate with your data warehouse.'
                            )
                        }
                        data={authOptions}
                        required
                        disabled={disabled}
                        w={isAuthenticated ? '90%' : '100%'}
                    />
                    {isAuthenticated && (
                        <Tooltip label="You are connected to Databricks">
                            <Group mt="40px">
                                <MantineIcon icon={IconCheck} color="green" />
                            </Group>
                        </Tooltip>
                    )}
                </Group>

                {authenticationType ===
                DatabricksAuthenticationType.PERSONAL_ACCESS_TOKEN ? (
                    <PasswordInput
                        name="warehouse.personalAccessToken"
                        {...form.getInputProps('warehouse.personalAccessToken')}
                        label="Personal access token"
                        description={
                            <p>
                                Check out for more details in{' '}
                                <Anchor
                                    inherit
                                    target="_blank"
                                    href="https://docs.lightdash.com/get-started/setup-lightdash/connect-project#personal-access-token"
                                    rel="noreferrer"
                                >
                                    given documentation
                                </Anchor>
                                .
                            </p>
                        }
                        required={requireSecrets}
                        placeholder={
                            disabled || !requireSecrets
                                ? '**************'
                                : undefined
                        }
                        disabled={disabled}
                    />
                ) : authenticationType ===
                  DatabricksAuthenticationType.OAUTH_M2M ? (
                    <Stack gap="sm">
                        <PasswordInput
                            name="warehouse.oauthClientId"
                            {...form.getInputProps('warehouse.oauthClientId')}
                            label="OAuth Client ID"
                            description="Service principal client ID (UUID)."
                            required={requireSecrets}
                            placeholder={
                                disabled || !requireSecrets
                                    ? '**************'
                                    : undefined
                            }
                            disabled={disabled}
                        />
                        <PasswordInput
                            name="warehouse.oauthClientSecret"
                            {...form.getInputProps(
                                'warehouse.oauthClientSecret',
                            )}
                            label="OAuth Client Secret"
                            description="Service principal client secret."
                            required={requireSecrets}
                            placeholder={
                                disabled || !requireSecrets
                                    ? '**************'
                                    : undefined
                            }
                            disabled={disabled}
                        />
                    </Stack>
                ) : (
                    <DatabricksSSOInput
                        isAuthenticated={isAuthenticated}
                        // OAuth re-auth writes to the current user's own credentials,
                        // not the project's warehouse config — so it must stay
                        // available even when the rest of the form is locked
                        // (preview projects, missing update permission, mid-save).
                        disabled={!isServerHostNameProvided || !isSsoEnabled}
                        disabledTooltip={databricksSsoDisabledTooltip}
                        openLoginPopup={openLoginPopup}
                    />
                )}

                {(allowProjectOauthClient || userOauthClientId !== '') && (
                    <TextInput
                        name="warehouse.userOauthClientId"
                        {...form.getInputProps('warehouse.userOauthClientId')}
                        label="OAuth client ID for user sign-in"
                        description={
                            <Text inherit>
                                Client ID of a Databricks OAuth app that people
                                on this project sign in with. Create it without
                                a client secret and with the redirect URL{' '}
                                <Code fz="inherit">
                                    {health.data?.siteUrl}
                                    /api/v1/oauth/redirect/databricks
                                </Code>
                                .
                                {isInstanceSsoEnabled &&
                                    ' Leave blank to use the OAuth app configured for this instance.'}
                            </Text>
                        }
                        disabled={disabled}
                    />
                )}

                <TextInput
                    name="warehouse.catalog"
                    {...form.getInputProps('warehouse.catalog')}
                    label="Catalog name"
                    required
                    disabled={disabled}
                />
                <FormSection isOpen={isOpen} name="advanced">
                    <Stack mt="xs">
                        <BooleanSwitch
                            name="warehouse.requireUserCredentials"
                            label="Require users to provide their own credentials"
                            defaultChecked={
                                DatabricksDefaultValues.requireUserCredentials
                            }
                            disabled={disabled}
                            {...form.getInputProps(
                                'warehouse.requireUserCredentials',
                                {
                                    type: 'checkbox',
                                },
                            )}
                        />
                        <DataTimezoneField disabled={disabled} />
                        <StartOfWeekSelect disabled={disabled} />
                        <Stack gap="xs">
                            <Stack gap={0}>
                                <Text fw={500}>Compute Resources</Text>
                                <Text c="dimmed" size="xs">
                                    Configure compute resources to use in your
                                    models
                                </Text>
                            </Stack>
                            <FormSection name="compute">
                                <Stack>
                                    {computes.map((_, index) => (
                                        <Group
                                            key={index}
                                            wrap="nowrap"
                                            gap="xs"
                                        >
                                            <TextInput
                                                flex={1}
                                                size="xs"
                                                {...form.getInputProps(
                                                    `warehouse.compute.${index}.name`,
                                                )}
                                                placeholder="Compute Name"
                                                required
                                            />
                                            <TextInput
                                                flex={1}
                                                size="xs"
                                                {...form.getInputProps(
                                                    `warehouse.compute.${index}.httpPath`,
                                                )}
                                                placeholder="HTTP Path"
                                                required
                                            />
                                            <Tooltip label="Remove compute">
                                                <ActionIcon
                                                    size="sm"
                                                    onClick={() =>
                                                        removeCompute(index)
                                                    }
                                                >
                                                    <MantineIcon
                                                        icon={IconTrash}
                                                    />
                                                </ActionIcon>
                                            </Tooltip>
                                        </Group>
                                    ))}
                                    <Button
                                        variant="default"
                                        size="xs"
                                        className={styles.addComputeButton}
                                        leftSection={
                                            <MantineIcon icon={IconPlus} />
                                        }
                                        onClick={addCompute}
                                    >
                                        Add compute
                                    </Button>
                                </Stack>
                            </FormSection>
                        </Stack>
                    </Stack>
                </FormSection>
                <FormCollapseButton isSectionOpen={isOpen} onClick={toggleOpen}>
                    Advanced configuration options
                </FormCollapseButton>
            </Stack>
        </>
    );
};

export default DatabricksForm;
