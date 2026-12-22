import { type LightdashUserWithOrg } from '@lightdash/common';
import knex from 'knex';
import { getTracker, MockClient, Tracker } from 'knex-mock-client';
import { EncryptionUtil } from '../../utils/EncryptionUtil/EncryptionUtil';
import { GitlabAppInstallationsModel } from './GitlabAppInstallationsModel';

describe('GitlabAppInstallationsModel.getAuth', () => {
    const model = new GitlabAppInstallationsModel({
        database: knex({ client: MockClient, dialect: 'pg' }),
        encryptionUtil: {} as EncryptionUtil,
    });
    let tracker: Tracker;

    const mockRow = (instanceUrl: string) =>
        tracker.on.select('gitlab_app_installations').response([
            {
                auth_token: 'token',
                refresh_token: 'refresh',
                gitlab_instance_url: instanceUrl,
            },
        ]);

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('returns the tokens of a gitlab.com installation', async () => {
        mockRow('https://gitlab.com');

        await expect(model.getAuth('org')).resolves.toEqual({
            token: 'token',
            refreshToken: 'refresh',
            gitlabInstanceUrl: 'https://gitlab.com',
        });
    });

    it.each([
        'http://169.254.169.254',
        'https://gitlab.com.attacker.example',
        'http://gitlab.com',
    ])('refuses a stored installation pointing at %s', async (instanceUrl) => {
        mockRow(instanceUrl);

        await expect(model.getAuth('org')).rejects.toThrow(
            'unsupported instance URL',
        );
    });
});

describe('GitlabAppInstallationsModel.updateInstallation', () => {
    const model = new GitlabAppInstallationsModel({
        database: knex({ client: MockClient, dialect: 'pg' }),
        encryptionUtil: {
            encrypt: (value: string) => Buffer.from(value),
        } as unknown as EncryptionUtil,
    });
    let tracker: Tracker;

    beforeAll(() => {
        tracker = getTracker();
    });

    afterEach(() => {
        tracker.reset();
    });

    it('replaces the tokens and resets the instance URL on reconnect', async () => {
        tracker.on.update('gitlab_app_installations').response(1);

        await model.updateInstallation(
            {
                organizationUuid: 'org',
                userUuid: 'user',
            } as LightdashUserWithOrg,
            '42',
            'new-token',
            'new-refresh',
        );

        const [update] = tracker.history.update;
        expect(update.bindings).toEqual(
            expect.arrayContaining([
                'new-token',
                'new-refresh',
                'https://gitlab.com',
                'org',
            ]),
        );
    });
});
