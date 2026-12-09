import { ForbiddenError, type AiThreadCreatedFrom } from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { AiAgentService } from './AiAgentService';

const assertContinuable = (
    createdFrom: AiThreadCreatedFrom,
    settings: {
        block: 'org_setting_disabled' | 'project_not_enabled' | null;
        continueEnabled?: boolean;
    },
) => {
    const aiOrganizationSettingsService = {
        getDataAppAnalysisBlock: vi.fn(async () => settings.block),
        isDataAppContinueInAskAiEnabled: vi.fn(
            async () => settings.continueEnabled ?? true,
        ),
    };
    const service = Object.assign(Object.create(AiAgentService.prototype), {
        aiOrganizationSettingsService,
    }) as unknown as {
        assertDataAppThreadContinuable: (
            thread: { createdFrom: AiThreadCreatedFrom },
            organizationUuid: string,
            projectUuid: string,
        ) => Promise<void>;
    };
    return {
        result: service.assertDataAppThreadContinuable(
            { createdFrom },
            'org-uuid',
            'project-a',
        ),
        aiOrganizationSettingsService,
    };
};

describe('assertDataAppThreadContinuable', () => {
    it.each(['data_app', 'dashboard_analysis'] as const)(
        'refuses a follow-up on a %s thread once its project is left out',
        async (createdFrom) => {
            const { result, aiOrganizationSettingsService } = assertContinuable(
                createdFrom,
                {
                    block: 'project_not_enabled',
                },
            );
            await expect(result).rejects.toThrow(ForbiddenError);
            expect(
                aiOrganizationSettingsService.getDataAppAnalysisBlock,
            ).toHaveBeenCalledWith('org-uuid', 'project-a');
        },
    );

    it('allows a follow-up in a selected project', async () => {
        await expect(
            assertContinuable('data_app', { block: null }).result,
        ).resolves.toBeUndefined();
    });

    it('still honours the continuation toggle', async () => {
        await expect(
            assertContinuable('data_app', {
                block: null,
                continueEnabled: false,
            }).result,
        ).rejects.toThrow(ForbiddenError);
    });

    it('leaves ordinary threads alone', async () => {
        const { result, aiOrganizationSettingsService } = assertContinuable(
            'web_app',
            { block: 'project_not_enabled', continueEnabled: false },
        );
        await expect(result).resolves.toBeUndefined();
        expect(
            aiOrganizationSettingsService.getDataAppAnalysisBlock,
        ).not.toHaveBeenCalled();
    });
});
