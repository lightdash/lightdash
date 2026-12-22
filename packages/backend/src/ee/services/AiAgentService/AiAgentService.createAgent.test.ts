import {
    ForbiddenError,
    NotFoundError,
    type ApiCreateAiAgent,
    type SessionUser,
} from '@lightdash/common';
import * as winston from '../../../logging/winston';
import type { ProjectModel } from '../../../models/ProjectModel/ProjectModel';
import type { AiAgentModel } from '../../models/AiAgentModel';
import { AiAgentService } from './AiAgentService';

vi.mock('../ai/AiAgentMcpRuntimeClient', () => ({
    AiAgentMcpRuntimeClient: vi
        .fn()
        // eslint-disable-next-line prefer-arrow-callback
        .mockImplementation(function MockAiAgentMcpRuntimeClient() {
            return {};
        }),
}));

const ORGANIZATION_UUID = 'organization-uuid';
const PROJECT_UUID = 'project-uuid';

const user = {
    userUuid: 'user-uuid',
    organizationUuid: ORGANIZATION_UUID,
} as unknown as SessionUser;

const body = {
    name: 'Agent',
    projectUuid: PROJECT_UUID,
    integrations: [{ type: 'slack', channelId: 'channel-id' }],
} as unknown as ApiCreateAiAgent;

const buildService = () => {
    const createAgent = vi.fn<AiAgentModel['createAgent']>();
    const getSummary = vi.fn<ProjectModel['getSummary']>();
    const service = new AiAgentService({
        aiAgentModel: { createAgent },
        projectModel: { getSummary },
    } as unknown as ConstructorParameters<typeof AiAgentService>[0]);
    vi.spyOn(service, 'getIsCopilotEnabled').mockResolvedValue(true);
    return { service, createAgent, getSummary };
};

describe('AiAgentService.createAgent project organization', () => {
    let auditLogSpy: import('vitest').MockInstance<
        typeof winston.logAuditEvent
    >;
    let levelSpy: import('vitest').MockInstance<
        typeof winston.winstonLogger.isLevelEnabled
    >;

    beforeEach(() => {
        levelSpy = vi
            .spyOn(winston.winstonLogger, 'isLevelEnabled')
            .mockReturnValue(true);
        auditLogSpy = vi
            .spyOn(winston, 'logAuditEvent')
            .mockImplementation(() => {});
    });

    afterEach(() => {
        levelSpy.mockRestore();
        auditLogSpy.mockRestore();
    });

    it('refuses a project in another organization', async () => {
        const { service, createAgent, getSummary } = buildService();
        getSummary.mockResolvedValue({
            organizationUuid: 'another-organization-uuid',
        } as Awaited<ReturnType<ProjectModel['getSummary']>>);

        await expect(service.createAgent(user, body)).rejects.toThrow(
            ForbiddenError,
        );
        expect(createAgent).not.toHaveBeenCalled();
        expect(auditLogSpy).toHaveBeenCalledTimes(1);
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'manage',
                status: 'denied',
                reason: 'Project belongs to another organization',
                actor: expect.objectContaining({
                    organizationUuid: ORGANIZATION_UUID,
                }),
                resource: {
                    type: 'AiAgent',
                    organizationUuid: 'another-organization-uuid',
                    projectUuid: PROJECT_UUID,
                },
            }),
        );
    });

    it('refuses a project that does not exist', async () => {
        const { service, createAgent, getSummary } = buildService();
        getSummary.mockRejectedValue(new NotFoundError('Project not found'));

        await expect(service.createAgent(user, body)).rejects.toThrow(
            ForbiddenError,
        );
        expect(createAgent).not.toHaveBeenCalled();
        expect(auditLogSpy).toHaveBeenCalledTimes(1);
        expect(auditLogSpy).toHaveBeenCalledWith(
            expect.objectContaining({
                action: 'manage',
                status: 'denied',
                reason: 'Project not found',
                actor: expect.objectContaining({
                    organizationUuid: ORGANIZATION_UUID,
                }),
                resource: {
                    type: 'AiAgent',
                    organizationUuid: 'unknown',
                    projectUuid: PROJECT_UUID,
                },
            }),
        );
    });

    it('gives the same error for a missing project and another organization', async () => {
        const { service, getSummary } = buildService();
        getSummary.mockResolvedValueOnce({
            organizationUuid: 'another-organization-uuid',
        } as Awaited<ReturnType<ProjectModel['getSummary']>>);
        const otherOrganization = await service
            .createAgent(user, body)
            .catch((error: Error) => error);
        getSummary.mockRejectedValueOnce(
            new NotFoundError('Project not found'),
        );
        const missing = await service
            .createAgent(user, body)
            .catch((error: Error) => error);

        expect(otherOrganization).toBeInstanceOf(ForbiddenError);
        expect(missing).toBeInstanceOf(ForbiddenError);
        expect((missing as Error).message).toBe(
            (otherOrganization as Error).message,
        );
    });

    it('rethrows unexpected project lookup errors', async () => {
        const { service, getSummary } = buildService();
        getSummary.mockRejectedValue(new Error('database down'));

        await expect(service.createAgent(user, body)).rejects.toThrow(
            'database down',
        );
        expect(auditLogSpy).not.toHaveBeenCalled();
    });
});
