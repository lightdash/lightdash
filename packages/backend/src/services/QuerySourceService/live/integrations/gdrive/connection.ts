import {
    ApiConnectorType,
    describeLiveStorageSelection,
    GDRIVE_ORIGIN,
    LIVE_INTEGRATION_CATALOG,
} from '@lightdash/common';
import { readRule, type LiveConnection } from '../../sdk';
import { assertGoogleSignIn } from '../google/signIn';
import { GDRIVE_FILES_PATH } from './system';

const CATALOG = LIVE_INTEGRATION_CATALOG[ApiConnectorType.GDRIVE];

export const gdriveConnection: LiveConnection<ApiConnectorType.GDRIVE> = {
    settings: CATALOG.settings,
    origins: [GDRIVE_ORIGIN],
    // GET only reads: listing folders, a file's metadata, its bytes and
    // a Sheet's export. `drive.file` limits it to the picked files.
    access: () => ({
        rules: [readRule('GET', GDRIVE_FILES_PATH)],
    }),
    checkAuth: (connection) =>
        assertGoogleSignIn(CATALOG.messageLabel, connection),
    describeTarget: ({ settings: { selection } }) =>
        `Google Drive: ${describeLiveStorageSelection(selection)}, one table per sheet`,
};
