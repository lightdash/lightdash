/** The files and folders a storage live source covers, and the picker that edits them. */
import {
    ApiConnectorType,
    describeLiveStorageSelection,
    type LiveStorageSelection,
} from '@lightdash/common';
import { Button, Tooltip } from '@mantine/core';
import { IconFiles, IconPlus } from '@tabler/icons-react';
import { useEffect, useState, type FC } from 'react';
import useDrivePicker from 'react-google-drive-picker';
import MantineIcon from '../../../components/common/MantineIcon';
import { useGdriveAccessToken } from '../../../hooks/gdrive/useGdrive';
import useHealth from '../../../hooks/health/useHealth';
import {
    LIVE_SOURCE_UPDATE_MESSAGES,
    useUpdateExternalConnection,
} from '../hooks/useUpdateExternalConnection';
import { type LiveSourceConnection } from './liveSourceRows';
import {
    SettingsCard,
    SettingsRow,
    SettingsValue,
} from './LiveSourceSettingsRows';
import { StoragePickerModal } from './StoragePickerModal';
import {
    getStorageSelection,
    toGooglePickerSelection,
    withStorageSelection,
} from './storageSelection';

/** Opens the Google Picker: with `drive.file`, Drive only shares the files picked there. */
const useGoogleDrivePicker = (
    current: LiveStorageSelection | null,
    onPick: (selection: LiveStorageSelection) => void,
) => {
    const [openPicker] = useDrivePicker();
    const { mutate, token } = useGdriveAccessToken();
    const health = useHealth();
    const [isOpening, setIsOpening] = useState(false);
    const google = health.data?.auth.google;
    useEffect(() => {
        if (!isOpening || !token || !google?.oauth2ClientId || !current) {
            return;
        }
        setIsOpening(false);
        openPicker({
            clientId: google.oauth2ClientId,
            developerKey: google.googleDriveApiKey ?? '',
            token,
            viewId: 'DOCS',
            multiselect: true,
            supportDrives: true,
            setIncludeFolders: true,
            setSelectFolderEnabled: false,
            callbackFunction: (data) => {
                const selection = toGooglePickerSelection(data, current);
                if (selection) onPick(selection);
            },
        });
    }, [isOpening, token, google, openPicker, onPick, current]);
    return {
        canPick: !!google?.oauth2ClientId && !!google.googleDriveApiKey,
        open: () => {
            setIsOpening(true);
            mutate();
        },
    };
};

export const LiveSourceFilesCard: FC<{
    projectUuid: string;
    connection: LiveSourceConnection;
}> = ({ projectUuid, connection }) => {
    const selection = getStorageSelection(connection.apiSource);
    const update = useUpdateExternalConnection(LIVE_SOURCE_UPDATE_MESSAGES);
    const [isPicking, setIsPicking] = useState(false);
    const save = (next: LiveStorageSelection) =>
        update.mutate(
            {
                projectUuid,
                connectionUuid: connection.externalConnectionUuid,
                // Saving rescans the source, so tables follow the selection
                data: {
                    apiSource: withStorageSelection(connection.apiSource, next),
                },
            },
            { onSuccess: () => setIsPicking(false) },
        );
    const isDrive =
        connection.apiSource.connector === ApiConnectorType.GOOGLE_DRIVE;
    const drive = useGoogleDrivePicker(selection, save);
    if (!selection) return null;
    return (
        <SettingsCard title="Files">
            <SettingsRow
                label="Files and folders"
                hint="Each sheet of each file is a table; a folder covers the files directly in it"
            >
                <SettingsValue isEmpty={selection.items.length === 0}>
                    {describeLiveStorageSelection(selection)}
                </SettingsValue>
                {isDrive && (
                    <Tooltip
                        label="This instance has no Google Drive API key, so the Google Picker can't open"
                        disabled={drive.canPick}
                    >
                        {/* A disabled button gets no hover, so the tooltip sits on a wrapper */}
                        <span>
                            <Button
                                size="xs"
                                variant="default"
                                ml="sm"
                                leftSection={<MantineIcon icon={IconPlus} />}
                                loading={update.isLoading}
                                disabled={!drive.canPick}
                                onClick={drive.open}
                            >
                                Add from Drive
                            </Button>
                        </span>
                    </Tooltip>
                )}
                <Button
                    size="xs"
                    variant="default"
                    ml="sm"
                    leftSection={<MantineIcon icon={IconFiles} />}
                    loading={update.isLoading}
                    // Drive lists only the files picked in the Google Picker
                    disabled={isDrive && selection.items.length === 0}
                    onClick={() => setIsPicking(true)}
                >
                    {isDrive ? 'Edit files' : 'Pick files'}
                </Button>
            </SettingsRow>
            {isPicking && (
                <StoragePickerModal
                    projectUuid={projectUuid}
                    connectionUuid={connection.externalConnectionUuid}
                    selection={selection}
                    saving={update.isLoading}
                    onClose={() => setIsPicking(false)}
                    onSave={save}
                />
            )}
        </SettingsCard>
    );
};
