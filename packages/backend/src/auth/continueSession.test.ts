import { type Request } from 'express';
import { continueSessionAtVersion } from './continueSession';

const passportUser = {
    id: 'user-uuid',
    organization: 'org-uuid',
    loginAt: 1,
    sessionVersion: 3,
};

const buildRequest = (data: Record<string, unknown>) => {
    const save = vi.fn((done: (err?: unknown) => void) => done());
    const regenerate = vi.fn();
    const req = {
        sessionID: 'session-id',
        session: { cookie: { path: '/' }, ...data, save, regenerate },
    } as unknown as Request;
    return { req, save, regenerate };
};

describe('continueSessionAtVersion', () => {
    it('saves the session at the given version under the same id', async () => {
        const { req, save, regenerate } = buildRequest({
            passport: { user: passportUser },
            captureExpiresAt: 123,
        });

        await continueSessionAtVersion(req, 4);

        expect(save).toHaveBeenCalledOnce();
        // A new id would be undone by the cookie of a slower, earlier request
        expect(regenerate).not.toHaveBeenCalled();
        expect(req.sessionID).toBe('session-id');
        expect(req.session).toMatchObject({
            passport: { user: { ...passportUser, sessionVersion: 4 } },
            // A capture session must stay one
            captureExpiresAt: 123,
        });
    });

    it('does not keep a session that something else ended first', async () => {
        const { req, save } = buildRequest({
            passport: { user: passportUser },
        });

        // Two steps past the session: a sign-out landed before the change
        await continueSessionAtVersion(req, 5);

        expect(save).not.toHaveBeenCalled();
        expect(req.session).toMatchObject({
            passport: { user: { sessionVersion: 3 } },
        });
    });

    it('counts a session from before versions existed as version 0', async () => {
        const { sessionVersion, ...legacyUser } = passportUser;
        const { req, save } = buildRequest({
            passport: { user: legacyUser },
        });

        await continueSessionAtVersion(req, 1);

        expect(save).toHaveBeenCalledOnce();
        expect(req.session).toMatchObject({
            passport: { user: { sessionVersion: 1 } },
        });
    });

    it('does nothing for a request without a session sign-in', async () => {
        const { req, save } = buildRequest({});

        await continueSessionAtVersion(req, 4);

        expect(save).not.toHaveBeenCalled();
    });

    it('rejects when the session cannot be saved', async () => {
        const { req, save } = buildRequest({
            passport: { user: passportUser },
        });
        save.mockImplementationOnce((done) => done(new Error('store down')));

        await expect(continueSessionAtVersion(req, 4)).rejects.toThrow(
            'store down',
        );
    });
});
