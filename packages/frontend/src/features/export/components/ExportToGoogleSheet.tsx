import { subject } from '@casl/ability';
import { type ApiScheduledDownloadCsv } from '@lightdash/common';
import { Button, Loader, Menu } from '@mantine/core';
import { IconShare2 } from '@tabler/icons-react';
import { memo, useEffect, type FC } from 'react';
import { GSheetsIcon } from '../../../components/common/GSheetsIcon';
import MantineIcon from '../../../components/common/MantineIcon';
import { useGdriveAccessToken } from '../../../hooks/gdrive/useGdrive';
import useHealth from '../../../hooks/health/useHealth';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import useApp from '../../../providers/App/useApp';
import { openDemoBookCallPrompt } from '../../demoMode/openDemoBookCallPrompt';
import { useIsDemoMode } from '../../demoMode/useIsDemoMode';
import { useExportToGoogleSheet } from '../hooks/useExportToGoogleSheet';

export type ExportToGoogleSheetProps = {
    getGsheetLink: () => Promise<ApiScheduledDownloadCsv>;
    asMenuItem?: boolean;
    disabled?: boolean;
};

export const ExportToGoogleSheet: FC<ExportToGoogleSheetProps> = memo(
    ({ getGsheetLink, asMenuItem, disabled }) => {
        const health = useHealth();
        const { user } = useApp();
        const projectUuid = useProjectUuid();
        const hasGoogleDrive =
            health.data?.auth.google.oauth2ClientId !== undefined &&
            health.data?.auth.google.googleDriveApiKey !== undefined;

        const { startExporting, isExporting } = useExportToGoogleSheet({
            getGsheetLink,
        });

        const { mutate, token } = useGdriveAccessToken();
        const isDemoMode = useIsDemoMode();

        useEffect(() => {
            if (token) {
                startExporting();
            }
        }, [token, startExporting]);

        // The public demo shows the export to everyone, without Google keys,
        // and opens the book-a-call prompt in place of the export
        if (isDemoMode) {
            const openPrompt = () =>
                openDemoBookCallPrompt('exportGoogleSheets');
            return asMenuItem ? (
                <Menu.Item
                    leftSection={<MantineIcon icon={IconShare2} />}
                    disabled={disabled}
                    onClick={openPrompt}
                >
                    Export Google Sheets
                </Menu.Item>
            ) : (
                <Button
                    size="xs"
                    variant="subtle"
                    fullWidth
                    justify="flex-start"
                    leftSection={<MantineIcon icon={GSheetsIcon} />}
                    onClick={openPrompt}
                    disabled={disabled}
                >
                    Google Sheets
                </Button>
            );
        }

        if (!hasGoogleDrive) {
            // We should not load this component on `ExporSelector` if google keys are not available
            console.warn('Using ExportGsheets without Google Drive API keys');
            return null;
        }

        const cannotAccessGoogleSheets = user.data?.ability?.cannot(
            'manage',
            subject('GoogleSheets', {
                organizationUuid: user.data?.organizationUuid,
                projectUuid,
            }),
        );

        if (cannotAccessGoogleSheets) {
            return null;
        }

        if (asMenuItem) {
            return (
                <Menu.Item
                    leftSection={
                        isExporting ? (
                            <Loader size="xs" />
                        ) : (
                            <MantineIcon icon={IconShare2} />
                        )
                    }
                    disabled={isExporting || disabled}
                    onClick={() => mutate()}
                    closeMenuOnClick={false}
                >
                    Export Google Sheets
                </Menu.Item>
            );
        }

        return (
            <Button
                size="xs"
                variant="subtle"
                fullWidth
                justify="flex-start"
                loading={isExporting}
                leftSection={<MantineIcon icon={GSheetsIcon} />}
                onClick={() => mutate()}
                disabled={disabled}
            >
                Google Sheets
            </Button>
        );
    },
);
