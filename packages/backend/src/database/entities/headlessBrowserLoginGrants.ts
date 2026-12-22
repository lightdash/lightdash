import { Knex } from 'knex';
import { type CapturePurpose } from '../../logging/captureAudit';

export const HeadlessBrowserLoginGrantsTableName =
    'headless_browser_login_grants';

export type DbHeadlessBrowserLoginGrant = {
    token_hash: string;
    user_uuid: string;
    capture_purpose: CapturePurpose | null;
    expires_at: Date;
    created_at: Date;
};

type DbHeadlessBrowserLoginGrantInsert = Omit<
    DbHeadlessBrowserLoginGrant,
    'created_at' | 'expires_at'
> & {
    expires_at: Date | Knex.Raw;
};

export type HeadlessBrowserLoginGrantTable = Knex.CompositeTableType<
    DbHeadlessBrowserLoginGrant,
    DbHeadlessBrowserLoginGrantInsert
>;
