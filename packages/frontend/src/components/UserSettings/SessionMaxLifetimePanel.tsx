import { Loader, Select } from '@mantine/core';
import { type FC } from 'react';
import {
    useOrganizationSettings,
    useUpdateOrganizationSettings,
} from '../../hooks/organization/useOrganizationSettings';
import { SettingRow } from '../common/Settings/SettingLayout';

const NO_LIMIT = 'none';

const PRESET_HOURS = [8, 12, 24, 48, 168, 720];

const formatHours = (hours: number): string => {
    if (hours % 24 === 0) {
        const days = hours / 24;
        return `${days} ${days === 1 ? 'day' : 'days'}`;
    }
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
};

const SessionMaxLifetimePanel: FC = () => {
    const organizationSettings = useOrganizationSettings();
    const updateOrganizationSettings = useUpdateOrganizationSettings();
    const pendingValue = updateOrganizationSettings.isLoading
        ? updateOrganizationSettings.variables?.sessionMaxLifetimeHours
        : undefined;
    const sessionMaxLifetimeHours =
        pendingValue !== undefined
            ? pendingValue
            : (organizationSettings.data?.sessionMaxLifetimeHours ?? null);

    // A value set through the API may not be one of the presets.
    const hourOptions =
        sessionMaxLifetimeHours === null ||
        PRESET_HOURS.includes(sessionMaxLifetimeHours)
            ? PRESET_HOURS
            : [...PRESET_HOURS, sessionMaxLifetimeHours].sort((a, b) => a - b);

    return (
        <SettingRow
            title="Maximum session length"
            description="How long people stay signed in before they must sign in again, even while active. Applies to browser sessions, not to API tokens."
            control={
                organizationSettings.isInitialLoading ? (
                    <Loader size="sm" />
                ) : organizationSettings.data ? (
                    <Select
                        aria-label="Maximum session length"
                        size="xs"
                        w={160}
                        data={[
                            { value: NO_LIMIT, label: 'No limit' },
                            ...hourOptions.map((hours) => ({
                                value: String(hours),
                                label: formatHours(hours),
                            })),
                        ]}
                        value={
                            sessionMaxLifetimeHours === null
                                ? NO_LIMIT
                                : String(sessionMaxLifetimeHours)
                        }
                        disabled={updateOrganizationSettings.isLoading}
                        onChange={(value) => {
                            if (value !== null) {
                                updateOrganizationSettings.mutate({
                                    sessionMaxLifetimeHours:
                                        value === NO_LIMIT
                                            ? null
                                            : Number(value),
                                });
                            }
                        }}
                    />
                ) : null
            }
        />
    );
};

export default SessionMaxLifetimePanel;
