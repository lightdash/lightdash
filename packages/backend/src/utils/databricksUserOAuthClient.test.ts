import {
    AuthorizationError,
    DatabricksAuthenticationType,
    ParameterError,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    getProjectDatabricksUserOauthClientId,
    parseDatabricksUserOauthClientId,
    selectDatabricksBrowserOAuthClient,
} from './databricksUserOAuthClient';

describe('parseDatabricksUserOauthClientId', () => {
    it.each([undefined, null, '', '   '])('treats %j as not set', (value) => {
        expect(parseDatabricksUserOauthClientId(value)).toBeNull();
    });

    it('trims a client ID', () => {
        expect(parseDatabricksUserOauthClientId(' app-client-id ')).toBe(
            'app-client-id',
        );
    });

    it.each([
        'has space',
        'https://attacker.example/client',
        'id&redirect_uri=https://attacker.example',
        'a'.repeat(129),
    ])('rejects the malformed client ID %j', (value) => {
        expect(() => parseDatabricksUserOauthClientId(value)).toThrow(
            ParameterError,
        );
    });

    it.each(['databricks-cli', 'dbt-databricks'])(
        'rejects the command line client %s',
        (value) => {
            expect(() => parseDatabricksUserOauthClientId(value)).toThrow(
                ParameterError,
            );
        },
    );
});

describe('getProjectDatabricksUserOauthClientId', () => {
    it.each([
        DatabricksAuthenticationType.PERSONAL_ACCESS_TOKEN,
        DatabricksAuthenticationType.OAUTH_M2M,
        DatabricksAuthenticationType.OAUTH_U2M,
    ])('uses the user sign-in client on a %s project', (authenticationType) => {
        expect(
            getProjectDatabricksUserOauthClientId({
                authenticationType,
                oauthClientId: 'other-client-id',
                userOauthClientId: 'app-client-id',
            }),
        ).toBe('app-client-id');
    });

    it('never signs users in with a service principal', () => {
        expect(
            getProjectDatabricksUserOauthClientId({
                authenticationType: DatabricksAuthenticationType.OAUTH_M2M,
                oauthClientId: 'service-principal-id',
            }),
        ).toBeNull();
    });

    it('keeps using a client saved on a user-account project', () => {
        expect(
            getProjectDatabricksUserOauthClientId({
                authenticationType: DatabricksAuthenticationType.OAUTH_U2M,
                oauthClientId: 'legacy-app-client-id',
            }),
        ).toBe('legacy-app-client-id');
    });

    it('ignores the command line client saved by the CLI', () => {
        expect(
            getProjectDatabricksUserOauthClientId({
                authenticationType: DatabricksAuthenticationType.OAUTH_U2M,
                oauthClientId: 'dbt-databricks',
            }),
        ).toBeNull();
    });
});

describe('selectDatabricksBrowserOAuthClient', () => {
    const instance = {
        clientId: 'instance-client-id',
        clientSecret: 'instance-client-secret',
    };

    it('prefers the requested client, then the project, then the instance', () => {
        expect(
            selectDatabricksBrowserOAuthClient({
                requestedClientId: 'requested',
                projectClientId: 'project',
                instance,
            }).clientId,
        ).toBe('requested');
        expect(
            selectDatabricksBrowserOAuthClient({
                requestedClientId: null,
                projectClientId: 'project',
                instance,
            }).clientId,
        ).toBe('project');
        expect(
            selectDatabricksBrowserOAuthClient({
                requestedClientId: null,
                projectClientId: null,
                instance,
            }),
        ).toEqual(instance);
    });

    it('never sends the instance secret with a project client', () => {
        expect(
            selectDatabricksBrowserOAuthClient({
                requestedClientId: null,
                projectClientId: 'project',
                instance,
            }).clientSecret,
        ).toBeUndefined();
    });

    it('keeps the instance secret when a project names the instance client', () => {
        expect(
            selectDatabricksBrowserOAuthClient({
                requestedClientId: null,
                projectClientId: instance.clientId,
                instance,
            }),
        ).toEqual(instance);
    });

    it('fails when no client is configured anywhere', () => {
        expect(() =>
            selectDatabricksBrowserOAuthClient({
                requestedClientId: null,
                projectClientId: null,
                instance: { clientId: undefined, clientSecret: undefined },
            }),
        ).toThrow(AuthorizationError);
    });
});
