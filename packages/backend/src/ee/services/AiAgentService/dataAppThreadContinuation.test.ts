import { ForbiddenError, type AiThreadCreatedFrom } from '@lightdash/common';
import { describe, expect, it, vi } from 'vitest';
import { AiAgentService } from './AiAgentService';

const buildService = (settings: {
    projectAllowed: boolean;
    continueEnabled?: boolean;
}) => {
    const aiOrganizationSettingsService = {
        isDataAppAnalysisProjectAllowed: vi.fn(
            async () => settings.projectAllowed,
        ),
        isDataAppContinueInAskAiEnabled: vi.fn(
            async () => settings.continueEnabled ?? true,
        ),
    };
    const aiAgentModel = {
        getThreadMessages: vi.fn(async () => []),
    };
    const service = Object.assign(Object.create(AiAgentService.prototype), {
        aiOrganizationSettingsService,
        aiAgentModel,
    }) as unknown as {
        assertDataAppThreadContinuable: (
            thread: { createdFrom: AiThreadCreatedFrom },
            organizationUuid: string,
            projectUuid: string,
        ) => Promise<void>;
        prepareThreadResponse: (
            user: { organizationUuid: string },
            authorized: {
                agent: { projectUuid: string };
                thread: { createdFrom: AiThreadCreatedFrom };
            },
            ids: { agentUuid: string; threadUuid: string },
            options: Record<string, never>,
        ) => Promise<unknown>;
    };
    return { service, aiOrganizationSettingsService, aiAgentModel };
};

const assertContinuable = (
    createdFrom: AiThreadCreatedFrom,
    settings: Parameters<typeof buildService>[0],
) => {
    const { service, aiOrganizationSettingsService } = buildService(settings);
    return {
        result: service.assertDataAppThreadContinuable(
            { createdFrom },
            'org-uuid',
            'project-a',
        ),
        aiOrganizationSettingsService,
    };
};

const prepareResponse = (
    createdFrom: AiThreadCreatedFrom,
    settings: Parameters<typeof buildService>[0],
) => {
    const built = buildService(settings);
    return {
        ...built,
        result: built.service.prepareThreadResponse(
            { organizationUuid: 'org-uuid' },
            { agent: { projectUuid: 'project-a' }, thread: { createdFrom } },
            { agentUuid: 'agent-uuid', threadUuid: 'thread-uuid' },
            {},
        ),
    };
};

describe('assertDataAppThreadContinuable', () => {
    it.each(['data_app', 'dashboard_analysis'] as const)(
        'refuses a follow-up on a %s thread once its project is left out',
        async (createdFrom) => {
            const { result, aiOrganizationSettingsService } = assertContinuable(
                createdFrom,
                { projectAllowed: false },
            );
            await expect(result).rejects.toThrow(
                'AI analysis is turned off for this project',
            );
            // Asks about the project alone, so the answer holds while AI
            // analysis is off for the whole organization.
            expect(
                aiOrganizationSettingsService.isDataAppAnalysisProjectAllowed,
            ).toHaveBeenCalledWith('org-uuid', 'project-a');
        },
    );

    it('allows a follow-up in a selected project', async () => {
        await expect(
            assertContinuable('data_app', { projectAllowed: true }).result,
        ).resolves.toBeUndefined();
    });

    it('still honours the continuation toggle', async () => {
        await expect(
            assertContinuable('data_app', {
                projectAllowed: true,
                continueEnabled: false,
            }).result,
        ).rejects.toThrow(ForbiddenError);
    });

    it('leaves ordinary threads alone', async () => {
        const { result, aiOrganizationSettingsService } = assertContinuable(
            'web_app',
            { projectAllowed: false, continueEnabled: false },
        );
        await expect(result).resolves.toBeUndefined();
        expect(
            aiOrganizationSettingsService.isDataAppAnalysisProjectAllowed,
        ).not.toHaveBeenCalled();
    });
});

describe('prepareThreadResponse', () => {
    it.each(['data_app', 'dashboard_analysis'] as const)(
        'refuses to answer a %s thread once its project is left out',
        async (createdFrom) => {
            const { result, aiAgentModel } = prepareResponse(createdFrom, {
                projectAllowed: false,
            });
            await expect(result).rejects.toThrow(
                'AI analysis is turned off for this project',
            );
            expect(aiAgentModel.getThreadMessages).not.toHaveBeenCalled();
        },
    );

    it('does not apply the continuation toggle to a turn already saved', async () => {
        const { result, aiOrganizationSettingsService, aiAgentModel } =
            prepareResponse('data_app', {
                projectAllowed: true,
                continueEnabled: false,
            });
        await expect(result).rejects.toThrow('No messages found in thread');
        expect(aiAgentModel.getThreadMessages).toHaveBeenCalled();
        expect(
            aiOrganizationSettingsService.isDataAppContinueInAskAiEnabled,
        ).not.toHaveBeenCalled();
    });

    it('leaves ordinary threads alone', async () => {
        const { result, aiOrganizationSettingsService } = prepareResponse(
            'web_app',
            { projectAllowed: false },
        );
        await expect(result).rejects.toThrow('No messages found in thread');
        expect(
            aiOrganizationSettingsService.isDataAppAnalysisProjectAllowed,
        ).not.toHaveBeenCalled();
    });
});
