import {
    NotificationCategory,
    NotificationChannelId,
    type NotificationPreference,
    type NotificationReason,
    type SwitchableChannelId,
    type UserNotificationPreference,
    type UUID,
} from '@lightdash/common';
import { Knex } from 'knex';
import { NotificationPreferencesTableName } from '../database/entities/notificationPreferences';

const UNIQUE_INDEX_COLUMNS =
    "(scope_type, scope_uuid, category, channel, COALESCE(reason, ''))";

type UserInOrganization = { organizationUuid: UUID; userUuid: UUID };

/** Whether the channel is set up is not stored, so the service adds it. */
type StoredUserPreference = Omit<UserNotificationPreference, 'status'> & {
    status: Exclude<
        UserNotificationPreference['status'],
        'channel_unavailable'
    >;
};

type PreferenceScope =
    | { type: 'organization'; organizationUuid: UUID }
    | { type: 'user'; organizationUuid: UUID; userUuid: UUID };

const getScopeColumns = (scope: PreferenceScope) => ({
    scope_type: scope.type,
    scope_uuid: scope.type === 'user' ? scope.userUuid : scope.organizationUuid,
    organization_uuid: scope.organizationUuid,
});

const IS_CHANNEL_ON_BY_DEFAULT: Record<SwitchableChannelId, boolean> = {
    [NotificationChannelId.EMAIL]: false,
};

const SWITCHABLE_CHANNELS = Object.values(NotificationChannelId).filter(
    (channel) => channel !== NotificationChannelId.IN_APP,
);

export class NotificationPreferencesModel {
    private readonly database: Knex;

    constructor({ database }: { database: Knex }) {
        this.database = database;
    }

    private async findSaved(
        scope: PreferenceScope,
    ): Promise<NotificationPreference[]> {
        return this.database(NotificationPreferencesTableName)
            .select('category', 'channel', 'enabled')
            .where({ ...getScopeColumns(scope), reason: null });
    }

    private async save(
        scope: PreferenceScope,
        { category, channel, enabled }: NotificationPreference,
    ): Promise<void> {
        await this.database(NotificationPreferencesTableName)
            .insert({
                ...getScopeColumns(scope),
                category,
                reason: null,
                channel,
                enabled,
            })
            .onConflict(this.database.raw(UNIQUE_INDEX_COLUMNS))
            .merge({ enabled, updated_at: new Date() });
    }

    /** Every category and channel, with the channel's default if nothing is saved. */
    async getOrganizationPreferences(
        organizationUuid: UUID,
    ): Promise<NotificationPreference[]> {
        const saved = await this.findSaved({
            type: 'organization',
            organizationUuid,
        });
        return Object.values(NotificationCategory).flatMap((category) =>
            SWITCHABLE_CHANNELS.map((channel) => ({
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
        preference: NotificationPreference,
    ): Promise<void> {
        await this.save({ type: 'organization', organizationUuid }, preference);
    }

    /** The organization's preferences, as far as this user left them on. */
    async getUserPreferences({
        organizationUuid,
        userUuid,
    }: UserInOrganization): Promise<StoredUserPreference[]> {
        const preferences =
            await this.getOrganizationPreferences(organizationUuid);
        const optOuts = await this.findSaved({
            type: 'user',
            organizationUuid,
            userUuid,
        });
        return preferences.map(({ category, channel, enabled }) => {
            const hasOptedOut = optOuts.some(
                (row) => row.category === category && row.channel === channel,
            );
            const statusIfOn = hasOptedOut ? 'off' : 'on';
            return {
                category,
                channel,
                status: enabled ? statusIfOn : 'off_for_organization',
            };
        });
    }

    /** Only opt-outs are stored: turning a preference back on deletes the row. */
    async updateUserPreference(
        { organizationUuid, userUuid }: UserInOrganization,
        { category, channel, enabled }: NotificationPreference,
    ): Promise<void> {
        const scope = { type: 'user', organizationUuid, userUuid } as const;
        if (enabled) {
            await this.database(NotificationPreferencesTableName)
                .where({ ...getScopeColumns(scope), category, channel })
                .delete();
        } else {
            await this.save(scope, { category, channel, enabled });
        }
    }

    /** The one place that decides if a recipient gets a category on a channel. */
    async isChannelOn({
        category,
        channel,
        ...user
    }: UserInOrganization & {
        category: NotificationCategory;
        reason: NotificationReason;
        channel: SwitchableChannelId;
    }): Promise<boolean> {
        const preferences = await this.getUserPreferences(user);
        return preferences.some(
            (preference) =>
                preference.category === category &&
                preference.channel === channel &&
                preference.status === 'on',
        );
    }
}
