import {
    NotificationCategory,
    NotificationChannelId,
    type NotificationPreference,
    type UUID,
} from '@lightdash/common';
import { Knex } from 'knex';
import { NotificationPreferencesTableName } from '../database/entities/notificationPreferences';

const UNIQUE_INDEX_COLUMNS =
    "(scope_type, scope_uuid, channel, COALESCE(category, ''), COALESCE(reason, ''))";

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
                scope_type: 'organization',
                scope_uuid: organizationUuid,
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
                scope_type: 'organization',
                scope_uuid: organizationUuid,
                organization_uuid: organizationUuid,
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
        reason: string;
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
