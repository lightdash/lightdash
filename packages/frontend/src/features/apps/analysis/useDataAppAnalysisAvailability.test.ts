import { type AiOrganizationRuntimeSettings } from '@lightdash/common';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    isAnalysisEntryVisible,
    useAnalysisAvailability,
    type DataAppAnalysisAvailability,
} from './useDataAppAnalysisAvailability';

const { settingsQuery } = vi.hoisted(() => ({
    settingsQuery: {
        data: undefined as Partial<AiOrganizationRuntimeSettings> | undefined,
    },
}));

vi.mock(
    '../../../ee/features/aiCopilot/hooks/useAiOrganizationSettings',
    () => ({
        useAiOrganizationSettings: () => ({
            data: settingsQuery.data,
            isInitialLoading: false,
        }),
    }),
);

const available: DataAppAnalysisAvailability = {
    status: 'available',
    canContinueInAskAi: true,
};
const orgSettingOff: DataAppAnalysisAvailability = {
    status: 'unavailable',
    reason: 'org_setting_off',
};
const copilotOff: DataAppAnalysisAvailability = {
    status: 'unavailable',
    reason: 'copilot_off',
};

const projectOff: DataAppAnalysisAvailability = {
    status: 'unavailable',
    reason: 'project_off',
};

describe('isAnalysisEntryVisible', () => {
    it.each([
        ['available, viewer', available, false, true],
        ['available, admin', available, true, true],
        ['turned off, viewer', orgSettingOff, false, false],
        ['turned off, admin', orgSettingOff, true, true],
        ['project not selected, viewer', projectOff, false, false],
        ['project not selected, admin', projectOff, true, false],
        ['no AI, viewer', copilotOff, false, false],
        ['no AI, admin', copilotOff, true, false],
        ['loading, admin', { status: 'loading' } as const, true, false],
    ])('%s', (_, availability, canManageOrganization, expected) => {
        expect(
            isAnalysisEntryVisible(availability, canManageOrganization),
        ).toBe(expected);
    });
});

describe('useAnalysisAvailability', () => {
    const on = { isCopilotEnabled: true, dataAppRuntimeAiEnabled: true };
    beforeEach(() => {
        settingsQuery.data = undefined;
    });

    it.each([
        // Older servers send no policy: every project is analysed.
        ['no policy', on, 'available'],
        [
            'all projects',
            { ...on, dataAppAnalysisProjectAccess: { mode: 'all' as const } },
            'available',
        ],
        [
            'project selected',
            {
                ...on,
                dataAppAnalysisProjectAccess: {
                    mode: 'selected' as const,
                    projectUuids: ['project-a'],
                },
            },
            'available',
        ],
        [
            'project not selected',
            {
                ...on,
                dataAppAnalysisProjectAccess: {
                    mode: 'selected' as const,
                    projectUuids: ['project-b'],
                },
            },
            'project_off',
        ],
        [
            'org off wins over the selection',
            {
                ...on,
                dataAppRuntimeAiEnabled: false,
                dataAppAnalysisProjectAccess: {
                    mode: 'selected' as const,
                    projectUuids: ['project-b'],
                },
            },
            'org_setting_off',
        ],
    ])('%s', (_, settings, expected) => {
        settingsQuery.data = settings;
        const { result } = renderHook(() =>
            useAnalysisAvailability('project-a'),
        );
        expect(
            result.current.status === 'unavailable'
                ? result.current.reason
                : result.current.status,
        ).toBe(expected);
    });
});
