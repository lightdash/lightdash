import {
    NotificationCategory,
    NotificationChannelId,
    type NotificationPreference,
    type NotificationReason,
    type UUID,
} from '@lightdash/common';
import { Knex } from 'knex';
import { NotificationPreferencesTableName } from '../database/entities/notificationPreferences';

const UNIQUE_INDEX_COLUMNS =
    "(scope_type, scope_uuid, category, channel, COALESCE(reason, ''))";

type PreferenceScope = { type: 'organization'; organizationUuid: UUID };

const getScopeColumns = ({ type, organizationUuid }: PreferenceScope) => ({
    scope_type: type,
    scope_uuid: organizationUuid,
    organization_uuid: organizationUuid,
});

const IS_CHANNEL_ON_BY_DEFAULT: Record<NotificationChannelId, boolean> = {
    [NotificationChannelId.EMAIL]: false,
};

export class NotificationPreferencesModel {
    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    /** Every category and channel, with the channel's default if nothing is saved. */
    async getOrganizationPreferences(
        organizationUuid: UUID,
    ): Promise<NotificationPreference[]> {
        const saved = await this.database(NotificationPreferencesTableName)
            .select('category', 'channel', 'enabled')
            .where({
                ...getScopeColumns({ type: 'organization', organizationUuid }),
                reason: null,
            });
        return Object.values(NotificationCategory).flatMap((category) =>
            Object.values(NotificationChannelId).map((channel) => ({
                category,
                channel,
                enabled:
                    saved.find(
                        (row) =>
                            row.category === category &&
                            row.channel === channel,
                    )?.enabled ?? IS_CHANNEL_ON_BY_DEFAULT[channel],
            })),
        );
    }

    async upsertOrganizationPreference(
        organizationUuid: UUID,
        { category, channel, enabled }: NotificationPreference,
    ): Promise<void> {
        await this.database(NotificationPreferencesTableName)
            .insert({
                ...getScopeColumns({ type: 'organization', organizationUuid }),
                category,
                reason: null,
                channel,
                enabled,
            })
            .onConflict(this.database.raw(UNIQUE_INDEX_COLUMNS))
            .merge({ enabled, updated_at: new Date() });
    }

    /** The one place that decides if a recipient gets a category on a channel. */
    async isChannelOn({
        organizationUuid,
        category,
        channel,
    }: {
        organizationUuid: UUID;
        userUuid: UUID;
        category: NotificationCategory;
        reason: NotificationReason;
        channel: NotificationChannelId;
    }): Promise<boolean> {
        const preferences =
            await this.getOrganizationPreferences(organizationUuid);
        return preferences.some(
            (preference) =>
                preference.category === category &&
                preference.channel === channel &&
                preference.enabled,
        );
    }
}
