import {
    FeatureFlagOverridesTableName,
    FeatureFlagsTableName,
} from '../../database/entities/featureFlags';

type RecordedQuery = { sql: string; bindings: readonly unknown[] };

/** What one `FeatureFlagModel` flag statement asks the database for. */
export type FlagLookup = {
    flagId: string;
    /** `null` when the statement does not look for a user override. */
    userUuid: string | null;
    /** `null` when the statement does not look for an organization override. */
    organizationUuid: string | null;
};

/** The row that statement returns: the flag's default with both overrides beside it. */
export type FlagLookupRow = {
    default_enabled: boolean | null;
    user_enabled: boolean | null;
    organization_enabled: boolean | null;
};

/**
 * Matches the single statement `FeatureFlagModel` resolves a flag with. The
 * separate override reads of the preview and write paths select from
 * `feature_flag_overrides` and do not match.
 */
export const isFlagLookup = ({ sql }: Pick<RecordedQuery, 'sql'>): boolean =>
    sql.includes(`from "${FeatureFlagsTableName}"`) &&
    sql.includes('AS organization_enabled');

/** Reads the flag, user and organization out of a recorded flag statement. */
export const parseFlagLookup = ({
    sql,
    bindings,
}: RecordedQuery): FlagLookup => {
    if (!isFlagLookup({ sql })) {
        throw new Error(`Not a feature flag lookup: ${sql}`);
    }
    // Bindings follow the statement: user, organization, then the flag id.
    const overrides = `FROM "${FeatureFlagOverridesTableName}" WHERE flag_id = "${FeatureFlagsTableName}".flag_id AND`;
    const values = bindings.map(String);
    const userUuid = sql.includes(`${overrides} user_uuid = `)
        ? (values.shift() ?? null)
        : null;
    const organizationUuid = sql.includes(`${overrides} organization_uuid = `)
        ? (values.shift() ?? null)
        : null;
    const [flagId] = values;
    return { flagId, userUuid, organizationUuid };
};

/** A flag row with no opinion and no overrides, for tests to fill in. */
export const flagLookupRow = (
    row: Partial<FlagLookupRow> = {},
): FlagLookupRow => ({
    default_enabled: null,
    user_enabled: null,
    organization_enabled: null,
    ...row,
});
