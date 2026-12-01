import { Button } from '@mantine/core';
import { IconKey, IconPlus } from '@tabler/icons-react';
import { useState, type FC } from 'react';
import { useOrganizationPersonalAccessTokenStatus } from '../../../hooks/organization/useOrganizationPersonalAccessTokenStatus';
import { useAccessToken } from '../../../hooks/useAccessToken';
import Callout from '../../common/Callout';
import MantineIcon from '../../common/MantineIcon';
import { SettingsEmptyState } from '../../common/Settings/SettingsEmptyState';
import { SettingsPage } from '../../common/Settings/SettingsPage';
import { CreateTokenModal } from './CreateTokenModal';
import { TokensTable } from './TokensTable';

const AccessTokensPanel: FC = () => {
    const { data } = useAccessToken();
    const [isCreatingToken, setIsCreatingToken] = useState(false);
    const hasAvailableTokens = data && data.length > 0;
    const { data: status } = useOrganizationPersonalAccessTokenStatus();
    const isTurnedOff = status !== undefined && !status.enabled;

    return (
        <SettingsPage
            title="Personal access tokens"
            description="Create and revoke tokens used to access the Lightdash API."
            actions={
                isTurnedOff ? null : (
                    <Button
                        size="xs"
                        leftSection={<MantineIcon icon={IconPlus} />}
                        onClick={() => setIsCreatingToken(true)}
                    >
                        Generate new token
                    </Button>
                )
            }
        >
            {isTurnedOff && (
                <Callout variant="warning">
                    {status.disabledBy === 'instance'
                        ? 'Personal access tokens are turned off for this instance.'
                        : 'Your organization has turned off personal access tokens.'}{' '}
                    Existing tokens don't work while this is off. Use a service
                    account for automation.
                </Callout>
            )}
            {hasAvailableTokens ? (
                <TokensTable isInactive={isTurnedOff} />
            ) : (
                <SettingsEmptyState
                    icon={IconKey}
                    title="No personal access tokens"
                    description={
                        isTurnedOff
                            ? 'You have no tokens.'
                            : 'Generate your first token to authenticate with the Lightdash API.'
                    }
                />
            )}

            {isCreatingToken && (
                <CreateTokenModal
                    onBackClick={() => setIsCreatingToken(false)}
                />
            )}
        </SettingsPage>
    );
};

export default AccessTokensPanel;
