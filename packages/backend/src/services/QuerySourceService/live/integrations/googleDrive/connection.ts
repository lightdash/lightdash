import {
    ApiConnectorType,
    describeLiveStorageSelection,
    GOOGLE_DRIVE_ORIGIN,
    LIVE_INTEGRATION_CATALOG,
} from '@lightdash/common';
import { readRule, type LiveConnection } from '../../sdk';
import { assertGoogleSignIn } from '../google/signIn';
import { GOOGLE_DRIVE_FILES_PATH } from './system';

const CATALOG = LIVE_INTEGRATION_CATALOG[ApiConnectorType.GOOGLE_DRIVE];

export const googleDriveConnection: LiveConnection<ApiConnectorType.GOOGLE_DRIVE> =
    {
        settings: CATALOG.settings,
        origins: [GOOGLE_DRIVE_ORIGIN],
        // GET only reads: listing folders, a file's metadata, its bytes and
        // a Sheet's export. `drive.file` limits it to the picked files.
        access: () => ({
            rules: [readRule('GET', GOOGLE_DRIVE_FILES_PATH)],
        }),
        checkAuth: (connection) =>
            assertGoogleSignIn(CATALOG.messageLabel, connection),
        describeTarget: ({ settings: { selection } }) =>
            `Google Drive: ${describeLiveStorageSelection(selection)}, one table per sheet`,
    };
