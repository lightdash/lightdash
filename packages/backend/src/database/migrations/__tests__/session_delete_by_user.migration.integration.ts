import { randomUUID } from 'node:crypto';
import { SessionModel } from '../../../models/SessionModel';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';
import { SessionTableName } from '../../entities/sessions';

let migrated: MigratedDatabase;
beforeAll(async () => {
    migrated = await createMigratedDatabase();
});
afterAll(async () => {
    await migrated?.destroy();
});

// Mirrors what express-session and passport.serializeUser write
const sessionRow = (userUuid: string, organizationUuid: string) => ({
    sid: randomUUID(),
    sess: {
        cookie: { path: '/', httpOnly: true, originalMaxAge: 86400000 },
        passport: { user: { id: userUuid, organization: organizationUuid } },
    },
    expired: new Date(Date.now() + 86400000),
});

describe('SessionModel.deleteAllByUserUuid', () => {
    it('deletes every session of the user and keeps other sessions', async () => {
        const { database } = migrated;
        const organizationUuid = randomUUID();
        const userUuid = randomUUID();
        const otherUserUuid = randomUUID();
        const otherUserSession = sessionRow(otherUserUuid, organizationUuid);
        const anonymousSession = {
            sid: randomUUID(),
            sess: { cookie: { path: '/' } },
            expired: new Date(Date.now() + 86400000),
        };
        await database(SessionTableName).insert([
            sessionRow(userUuid, organizationUuid),
            sessionRow(userUuid, randomUUID()),
            otherUserSession,
            anonymousSession,
        ]);

        await new SessionModel(database).deleteAllByUserUuid(userUuid);

        const remaining = await database(SessionTableName)
            .select('sid')
            .orderBy('sid');
        expect(remaining.map((row) => row.sid)).toEqual(
            [otherUserSession.sid, anonymousSession.sid].sort(),
        );
    });
});
