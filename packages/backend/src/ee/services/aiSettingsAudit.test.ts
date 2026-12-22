import { ParameterError } from '@lightdash/common';
import * as auditLogger from '../../logging/winston';
import { auditRefusedWrite, diffForAudit } from './aiSettingsAudit';

describe('diffForAudit', () => {
    it('reports keys that were added, changed and removed', () => {
        expect(
            diffForAudit(
                { kept: 1, changed: 'a', removed: { label: 'old' } },
                { kept: 1, changed: 'b', added: true },
            ),
        ).toEqual({
            changed: { from: 'a', to: 'b' },
            removed: { from: { label: 'old' }, to: null },
            added: { from: null, to: true },
        });
    });
});

describe('auditRefusedWrite', () => {
    const describeEvent = () => ({
        actor: {
            type: 'session' as const,
            uuid: 'user-uuid',
            organizationUuid: 'org-uuid',
            organizationRole: 'admin',
        },
        requestContext: { ip: '203.0.113.7' },
        action: 'update',
        resource: {
            type: 'OrganizationSettings',
            organizationUuid: 'org-uuid',
        },
    });

    it('records a refused write with a bounded reason, then rethrows', async () => {
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => undefined);
        try {
            await expect(
                auditRefusedWrite(describeEvent, async () => {
                    throw new ParameterError('x'.repeat(5000));
                }),
            ).rejects.toThrow(ParameterError);
            expect(audit).toHaveBeenCalledTimes(1);
            const [event] = audit.mock.calls[0];
            expect(event.status).toBe('denied');
            expect(event.context.ip).toBe('203.0.113.7');
            expect(event.reason?.length).toBeLessThan(400);
        } finally {
            audit.mockRestore();
        }
    });

    it('logs nothing when the write succeeds', async () => {
        const audit = vi
            .spyOn(auditLogger, 'logAuditEvent')
            .mockImplementation(() => undefined);
        try {
            await expect(
                auditRefusedWrite(describeEvent, async () => 'saved'),
            ).resolves.toBe('saved');
            expect(audit).not.toHaveBeenCalled();
        } finally {
            audit.mockRestore();
        }
    });
});
