import {
    type ApiCreateSyncSpreadsheet,
    type ApiError,
} from '@lightdash/common';
import {
    Button,
    SegmentedControl,
    Stack,
    Text,
    TextInput,
} from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { useRef, useState, type FC } from 'react';
import { useGoogleLoginPopup } from '../../../hooks/gdrive/useGdrive';
import { useLightdashApi } from '../../../providers/LightdashApi/useLightdashApi';
import { SelectGoogleSheetButton } from './SelectGoogleSheetButton';
import { useSyncModalFormContext } from './syncModalFormContext';

type Props = {
    projectUuid: string;
    canCreate: boolean;
};

export const SpreadsheetDestination: FC<Props> = ({
    projectUuid,
    canCreate,
}) => {
    const form = useSyncModalFormContext();
    const lightdashApi = useLightdashApi();
    const [mode, setMode] = useState('existing');
    const [title, setTitle] = useState('');
    const creating = useRef(false);
    const googleLogin = useGoogleLoginPopup('gdrive');
    const createSpreadsheet = useMutation<
        ApiCreateSyncSpreadsheet['results'],
        ApiError,
        string
    >({
        mutationFn: (name) =>
            lightdashApi({
                url: '/gdrive/spreadsheets',
                method: 'POST',
                body: JSON.stringify({ projectUuid, title: name }),
            }),
        retry: false,
        onSuccess: (sheet) => {
            form.setFieldValue('options', (options) => ({
                ...options,
                ...sheet,
                gdriveOrganizationName: '',
            }));
            setMode('existing');
        },
        onSettled: () => {
            creating.current = false;
        },
    });

    if (form.values.options.gdriveId) {
        return (
            <Stack gap="xs">
                <SelectGoogleSheetButton />
                <Text size="xs" c="dimmed">
                    Future syncs update this spreadsheet.
                </Text>
            </Stack>
        );
    }

    if (!canCreate) return <SelectGoogleSheetButton />;

    return (
        <Stack gap="xs">
            <SegmentedControl
                aria-label="Spreadsheet destination"
                value={mode}
                disabled={createSpreadsheet.isLoading}
                onChange={(value) => {
                    setMode(value);
                    if (value === 'new') setTitle(form.values.name);
                    createSpreadsheet.reset();
                }}
                data={[
                    { value: 'existing', label: 'Select existing' },
                    { value: 'new', label: 'Create new' },
                ]}
            />
            {mode === 'new' ? (
                <>
                    <TextInput
                        label="Spreadsheet name"
                        value={title}
                        disabled={createSpreadsheet.isLoading}
                        onChange={(event) =>
                            setTitle(event.currentTarget.value)
                        }
                        error={createSpreadsheet.error?.error.message}
                    />
                    <Text size="xs" c="dimmed">
                        Create the file now in your Google Drive. It stays there
                        if you cancel this sync.
                    </Text>
                    {createSpreadsheet.isError &&
                        createSpreadsheet.error.error.name !==
                            'GoogleNotConnectedError' && (
                            <Text size="xs" c="dimmed">
                                Check Drive before trying again. If the file
                                exists, choose Select existing.
                            </Text>
                        )}
                    {createSpreadsheet.error?.error.name ===
                        'GoogleNotConnectedError' && (
                        <Button
                            type="button"
                            variant="default"
                            onClick={() => googleLogin.mutate()}
                        >
                            Connect Google account
                        </Button>
                    )}
                    <Button
                        type="button"
                        variant="default"
                        disabled={!title.trim()}
                        loading={createSpreadsheet.isLoading}
                        onClick={() => {
                            if (creating.current) return;
                            creating.current = true;
                            createSpreadsheet.mutate(title.trim());
                        }}
                    >
                        Create spreadsheet
                    </Button>
                </>
            ) : (
                <SelectGoogleSheetButton />
            )}
        </Stack>
    );
};
