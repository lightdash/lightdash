import { type Request } from 'express';

type PassportSessionUser = { sessionVersion?: number };

/**
 * Keeps the caller signed in after their own request ended all sessions of
 * their user: writes the session back under the same id, stamped with the
 * version that request moved to.
 *
 * Call it only when the transaction that ended the sessions deleted this
 * session's own row, and pass the version from that transaction, never one
 * read later: a sign-out in between must stay in force. For the same reason
 * a session that was already ended before that transaction is not kept.
 *
 * The id stays the same on purpose. Every response sets the session cookie
 * again, so a slower request that started earlier would put a replaced id
 * back in the browser and sign the caller out.
 */
export const continueSessionAtVersion = (
    req: Request,
    sessionVersion: number,
): Promise<void> => {
    const passportUser = req.session.passport?.user as
        | PassportSessionUser
        | null
        | undefined;
    // Not signed in with a session cookie, so there is nothing to keep
    if (typeof passportUser !== 'object' || passportUser === null) {
        return Promise.resolve();
    }
    // Ending the sessions adds one to the version. Any other gap means
    // something else ended this session first. Sessions from before
    // versions existed count as version 0.
    if ((passportUser.sessionVersion ?? 0) !== sessionVersion - 1) {
        return Promise.resolve();
    }
    req.session.passport = { user: { ...passportUser, sessionVersion } };
    return new Promise((resolve, reject) => {
        req.session.save((saveError) =>
            saveError ? reject(saveError) : resolve(),
        );
    });
};
