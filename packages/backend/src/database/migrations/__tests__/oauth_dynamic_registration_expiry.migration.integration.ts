import { randomUUID } from 'node:crypto';
import { lightdashConfigMock } from '../../../config/lightdashConfig.mock';
import Logger from '../../../logging/logger';
import { OAuth2Model } from '../../../models/OAuth2Model';
import {
    createMigratedDatabase,
    type MigratedDatabase,
} from '../../../testing/migratedDatabase';

let migrated: MigratedDatabase;
beforeAll(async () => {
    migrated = await createMigratedDatabase();
});
afterAll(async () => {
    await migrated?.destroy();
});
afterEach(() => vi.restoreAllMocks());

it('expires unapproved clients and preserves concurrent approvals and legacy clients', async () => {
    const { database } = migrated;
    const [organization] = await database('organizations')
        .insert({ organization_name: 'OAuth registration' })
        .returning('organization_uuid');
    const [user] = await database('users')
        .insert({ first_name: 'OAuth', last_name: 'User' } as never)
        .returning('user_id');
    const identity = {
        userId: user.user_id,
        organizationUuid: organization.organization_uuid,
    };
    const model = new OAuth2Model(database, lightdashConfigMock, {
        get: vi.fn(),
    });
    const log = vi.spyOn(Logger, 'info');
    const redirectUri = 'https://app.example.com/callback';
    const metadata = {
        clientName: 'Test OAuth app',
        redirectUris: [redirectUri],
    };
    const [approved, expired, legacy] = await Promise.all([
        model.createClient({ ...metadata, dynamicRegistration: true }),
        model.createClient({ ...metadata, dynamicRegistration: true }),
        model.createClient(metadata),
    ]);

    const [approvalClient, expiryClient] = await Promise.all([
        model.getClient(approved.clientId),
        model.getClient(expired.clientId),
    ]);
    if (!approvalClient || !expiryClient)
        throw new Error('Registration failed');
    const registration = await database('oauth2_clients')
        .where('client_id', expired.clientId)
        .first();
    expect(
        registration.registration_expires_at.getTime() -
            registration.created_at.getTime(),
    ).toBe(300_000);

    const approve = (
        client: typeof approvalClient,
        code: string = randomUUID(),
    ) =>
        model.saveAuthorizationCode(
            {
                authorizationCode: code,
                expiresAt: new Date(Date.now() + 60_000),
                redirectUri,
                scope: ['mcp:read'],
                resource: null,
            },
            client,
            identity,
        );
    const [savedCode] = await Promise.all([
        approve(approvalClient),
        approve(approvalClient),
    ]);
    await expect(
        approve(expiryClient, savedCode.authorizationCode),
    ).rejects.toMatchObject({
        code: '23505',
    });
    await expect(
        database('oauth2_clients')
            .where('client_id', expired.clientId)
            .first('registration_approved_at'),
    ).resolves.toEqual({ registration_approved_at: null });
    expect(log).toHaveBeenCalledWith(
        'oauth_client_approved',
        expect.objectContaining({ firstApproval: true }),
    );
    expect(log).toHaveBeenCalledWith(
        'oauth_client_approved',
        expect.objectContaining({ firstApproval: false }),
    );

    await database('oauth2_clients')
        .whereIn('client_id', [approved.clientId, expired.clientId])
        .update({
            registration_expires_at: database.raw(
                "now() - interval '1 second'",
            ),
        });
    await expect(model.getClient(expired.clientId)).resolves.toBe(false);
    await expect(
        model.getDynamicRegistrationStatus(expired.clientId),
    ).resolves.toBe('expired');
    await expect(approve(expiryClient)).rejects.toMatchObject({
        name: 'invalid_client',
    });
    await expect(model.deleteExpiredDynamicRegistrations()).resolves.toBe(1);
    await expect(
        model.getDynamicRegistrationStatus(expired.clientId),
    ).resolves.toBe('missing');
    await expect(model.getClient(approved.clientId)).resolves.toBeTruthy();
    await expect(model.getClient(legacy.clientId)).resolves.toBeTruthy();
});

it('preserves a dynamically registered mobile client when its first authorization issues a token directly', async () => {
    const { database } = migrated;
    const [organization] = await database('organizations')
        .insert({ organization_name: 'Mobile OAuth registration' })
        .returning('organization_uuid');
    const [user] = await database('users')
        .insert({ first_name: 'Mobile', last_name: 'User' } as never)
        .returning('user_id');
    const model = new OAuth2Model(database, lightdashConfigMock, {
        get: vi.fn(async ({ featureFlagId }) => ({
            id: featureFlagId,
            enabled: true,
        })),
    });
    const client = await model.createClient({
        clientName: 'Mobile app',
        redirectUris: ['com.lightdash.mobile://oauth/callback'],
        dynamicRegistration: true,
    });
    const mobileClient = await model.getClient(client.clientId);
    if (!mobileClient) throw new Error('Registration failed');
    const identity = {
        userId: user.user_id,
        organizationUuid: organization.organization_uuid,
    };
    await model.saveToken(
        {
            accessToken: randomUUID(),
            accessTokenExpiresAt: new Date(Date.now() + 3600_000),
            client: mobileClient,
            user: identity,
        },
        mobileClient,
        identity,
    );
    await database('oauth2_clients')
        .where('client_id', client.clientId)
        .update({
            registration_expires_at: database.raw(
                "now() - interval '1 second'",
            ),
        });

    await expect(model.deleteExpiredDynamicRegistrations()).resolves.toBe(0);
    await expect(model.getClient(client.clientId)).resolves.toBeTruthy();
});
