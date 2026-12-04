import { ApiConnectorType } from '@lightdash/common';
import {
    Center,
    Group,
    Loader,
    SimpleGrid,
    Stack,
    Text,
    UnstyledButton,
} from '@mantine/core';
import { IconLock } from '@tabler/icons-react';
import clsx from 'clsx';
import { type FC } from 'react';
import MantineIcon from '../../../components/common/MantineIcon';
import MantineModal from '../../../components/common/MantineModal';
import useHealth from '../../../hooks/health/useHealth';
import useApp from '../../../providers/App/useApp';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import { useEnabledLiveIntegrations } from '../hooks/useEnabledLiveIntegrations';
import styles from './AddLiveSourceModal.module.css';
import { CustomLiveSourceRequest } from './CustomLiveSourceRequest';
import { isGoogleConnector } from './googleConnection';
import { LiveSourceBetaTitle } from './LiveSourceBetaBadge';
import {
    isAvailableLiveSource,
    LIVE_SOURCE_CATALOG,
    LIVE_SOURCES_PITCH,
    type AvailableLiveSource,
    getLiveSourceIconClass,
} from './liveSourceCatalog';

const CUSTOM_LIVE_SOURCE_ID = 'custom';

type PickerProps = {
    projectUuid: string;
    /** Otherwise the integrations are greyed out under why; requests still work. */
    canAdd: boolean;
    onPick: (connector: ApiConnectorType) => void;
};

const CardHead: FC<{ entry: AvailableLiveSource }> = ({ entry }) => (
    <Group gap="sm" wrap="nowrap" align="flex-start">
        <img
            src={entry.icon}
            alt=""
            className={clsx(styles.icon, getLiveSourceIconClass(entry.icon))}
        />
        <Stack gap={2} miw={0}>
            <Text fw={600} fz="sm" truncate>
                {entry.label}
            </Text>
            <Text fz="xs" c="dimmed" lineClamp={2}>
                {entry.description}
            </Text>
        </Stack>
    </Group>
);

/**
 * The integrations this instance can connect, as cards, and a request for
 * any other; the add dialog and the empty Live sources page both show it.
 */
export const AddLiveSourcePicker: FC<PickerProps> = ({
    projectUuid,
    canAdd,
    onPick,
}) => {
    const { data: health } = useHealth();
    const { data: enabledIntegrations, isError: isEnabledIntegrationsError } =
        useEnabledLiveIntegrations();
    const { user } = useApp();
    const { track } = useTracking();
    // Only what this instance can connect: Google sources need its Google
    // sign-in, LinkedIn Ads and Salesforce an app most servers won't have,
    // and only what the organization has turned on.
    const isConnectable = (connector: ApiConnectorType) => {
        if (!enabledIntegrations?.includes(connector)) return false;
        if (isGoogleConnector(connector))
            return health?.hasGoogleLiveSources ?? false;
        if (connector === ApiConnectorType.LINKEDIN_ADS)
            return health?.hasLinkedInAdsOAuth ?? false;
        if (connector === ApiConnectorType.SALESFORCE)
            return health?.hasSalesforceOAuth ?? false;
        return true;
    };
    const entries = LIVE_SOURCE_CATALOG.filter(isAvailableLiveSource).filter(
        (entry) => isConnectable(entry.connector),
    );

    const requestCustom = (customIntegrationName: string) => {
        track({
            name: EventName.LIVE_SOURCE_REQUESTED,
            properties: {
                organizationId: user.data?.organizationUuid ?? null,
                projectId: projectUuid,
                integration: CUSTOM_LIVE_SOURCE_ID,
                customIntegrationName,
            },
        });
    };
    return (
        <Stack gap="sm">
            {!canAdd && (
                <Group
                    gap="sm"
                    wrap="nowrap"
                    align="flex-start"
                    className={styles.notice}
                    role="note"
                >
                    <MantineIcon icon={IconLock} color="dimmed" />
                    <Stack gap={2}>
                        <Text fz="sm" fw={600}>
                            You can't add live sources in this project
                        </Text>
                        <Text fz="xs" c="dimmed">
                            Ask a project admin to add one for you
                        </Text>
                    </Stack>
                </Group>
            )}
            {isEnabledIntegrationsError ? (
                <Text fz="sm" c="red">
                    Couldn't load the integrations you can add. Try again later.
                </Text>
            ) : enabledIntegrations === undefined ? (
                <Center py="lg">
                    <Loader size="sm" />
                </Center>
            ) : (
                <SimpleGrid cols={{ base: 1, xs: 2, sm: 3 }} spacing="sm">
                    {entries.map((entry) => (
                        <UnstyledButton
                            key={entry.id}
                            className={styles.card}
                            disabled={!canAdd}
                            onClick={() => onPick(entry.connector)}
                        >
                            <CardHead entry={entry} />
                        </UnstyledButton>
                    ))}
                </SimpleGrid>
            )}
            <CustomLiveSourceRequest onRequest={requestCustom} />
        </Stack>
    );
};

export const AddLiveSourceModal: FC<
    PickerProps & { opened: boolean; onClose: () => void }
> = ({ opened, onClose, ...picker }) => (
    <MantineModal
        opened={opened}
        onClose={onClose}
        title={<LiveSourceBetaTitle>Add a live source</LiveSourceBetaTitle>}
        subtitle={LIVE_SOURCES_PITCH}
        size="xl"
        cancelLabel={false}
    >
        <AddLiveSourcePicker {...picker} />
    </MantineModal>
);
