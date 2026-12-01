import { Switch, Text } from '@mantine/core';
import { useState, type FC } from 'react';
import { useOrganizationPersonalAccessTokenStatus } from '../../../hooks/organization/useOrganizationPersonalAccessTokenStatus';
import { useUpdateOrganizationSettings } from '../../../hooks/organization/useOrganizationSettings';
import MantineModal from '../../common/MantineModal';
import { SettingRow } from '../../common/Settings/SettingLayout';

const getActiveTokensSentence = (activeTokenCount: number | null): string => {
    if (activeTokenCount === null) {
        return 'Existing tokens in your organization stop working right away.';
    }
    if (activeTokenCount === 0) {
        return 'Your organization has no active tokens.';
    }
    return activeTokenCount === 1
        ? '1 active token in your organization stops working right away.'
        : `${activeTokenCount} active tokens in your organization stop working right away.`;
};

const PersonalAccessTokensSettingPanel: FC = () => {
    const { data: status, isLoading } =
        useOrganizationPersonalAccessTokenStatus();
    const update = useUpdateOrganizationSettings();
    const [isConfirmingTurnOff, setIsConfirmingTurnOff] = useState(false);

    const isTurnedOffForInstance = status?.disabledBy === 'instance';
    // The API returns the effective value; reflect an in-flight edit so the
    // toggle doesn't snap back while saving.
    const pending = update.isLoading
        ? update.variables?.personalAccessTokensEnabled
        : undefined;
    const isEnabled = pending ?? status?.enabled ?? false;

    return (
        <SettingRow
            title="Personal access tokens"
            description="Let members create and use personal access tokens for the API, CLI, and MCP. When off, nobody can create a token and existing tokens stop working until you turn this back on. Use service accounts for CI and deploys."
            control={
                <Switch
                    aria-label="Personal access tokens"
                    size="md"
                    checked={isEnabled}
                    disabled={
                        isLoading || update.isLoading || isTurnedOffForInstance
                    }
                    onChange={(event) => {
                        if (event.currentTarget.checked) {
                            update.mutate({
                                personalAccessTokensEnabled: true,
                            });
                        } else {
                            setIsConfirmingTurnOff(true);
                        }
                    }}
                />
            }
        >
            {isTurnedOffForInstance && (
                <Text fz="xs" mt="xs" fw={500}>
                    Personal access tokens are turned off for this instance.
                </Text>
            )}
            <MantineModal
                opened={isConfirmingTurnOff}
                onClose={() => setIsConfirmingTurnOff(false)}
                title="Turn off personal access tokens?"
                size="md"
                confirmLabel="Turn off"
                onConfirm={() => {
                    update.mutate({ personalAccessTokensEnabled: false });
                    setIsConfirmingTurnOff(false);
                }}
            >
                <Text fz="sm">
                    {getActiveTokensSentence(status?.activeTokenCount ?? null)}{' '}
                    Tokens aren't deleted and work again if you turn this back
                    on. Sign-in and service accounts keep working.
                </Text>
            </MantineModal>
        </SettingRow>
    );
};

export default PersonalAccessTokensSettingPanel;
