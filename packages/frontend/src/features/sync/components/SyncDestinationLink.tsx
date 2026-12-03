import { type SchedulerGsheetsOptions } from '@lightdash/common';
import { Anchor, Group, Text, Tooltip } from '@mantine/core';
import { IconExternalLink } from '@tabler/icons-react';
import MantineIcon from '../../../components/common/MantineIcon';
import classes from './SelectGoogleSheetButton.module.css';

export const OpenSpreadsheetLink = ({
    gdriveId,
    url,
}: Pick<SchedulerGsheetsOptions, 'gdriveId' | 'url'>) => (
    <Tooltip label="Open in Google Sheets">
        <Anchor
            aria-label="Open in Google Sheets"
            className={classes.externalLink}
            href={
                url?.startsWith('https://')
                    ? url
                    : `https://docs.google.com/spreadsheets/d/${encodeURIComponent(gdriveId)}/edit`
            }
            target="_blank"
            rel="noopener noreferrer"
            c="dimmed"
        >
            <MantineIcon icon={IconExternalLink} size={16} />
        </Anchor>
    </Tooltip>
);

export const SyncDestinationLink = ({
    gdriveId,
    gdriveName,
    url,
}: Pick<SchedulerGsheetsOptions, 'gdriveId' | 'gdriveName' | 'url'>) => {
    if (!gdriveId) {
        return <Text size="sm">{gdriveName || 'Select a Google Sheet'}</Text>;
    }

    return (
        <Group gap={6} wrap="nowrap">
            <Text size="sm">{gdriveName || 'Spreadsheet'}</Text>
            <OpenSpreadsheetLink gdriveId={gdriveId} url={url} />
        </Group>
    );
};
