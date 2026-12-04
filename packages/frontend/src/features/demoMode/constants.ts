/** The website's booking page: a call with the Lightdash team, or sign up. */
export const DEMO_BOOK_CALL_URL = 'https://www.lightdash.com/start';

/** Actions the public demo shows but can't carry out. */
export type DemoGatedAction =
    | 'createAgent'
    | 'createDashboard'
    | 'createDataApp'
    | 'exportGoogleSheets'
    | 'moveToSpace';

export const DEMO_GATED_ACTION_LABELS: Record<DemoGatedAction, string> = {
    createAgent: 'Creating AI agents',
    createDashboard: 'Creating dashboards',
    createDataApp: 'Building data apps',
    exportGoogleSheets: 'Exporting to Google Sheets',
    moveToSpace: 'Moving charts to a space',
};
