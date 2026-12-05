import {
    ApiConnectorType,
    type ExternalConnection,
    type ExternalConnectionApiSource,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { SHAREPOINT_TOKEN_FORM } from './sharepointConnection';
import {
    toTokenLiveSourceCreatePayload,
    toTokenLiveSourceUpdatePayload,
} from './tokenLiveSource';

const { account } = SHAREPOINT_TOKEN_FORM;
const TENANT = '11111111-2222-3333-4444-555555555555';
const CLIENT = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

describe('SharePoint token form', () => {
    it('joins the tenant and client ids into one account id and back', () => {
        const target = account.parts.join([TENANT, CLIENT]);

        expect(account.isValid(target)).toBe(true);
        expect(account.parts.split(target)).toEqual([TENANT, CLIENT]);
        expect(SHAREPOINT_TOKEN_FORM.toApiSource(target)).toEqual({
            connector: ApiConnectorType.SHAREPOINT,
            tenantId: TENANT,
            selection: { items: [] },
        });
    });

    it('refuses ids that are not GUIDs', () => {
        expect(account.isValid(account.parts.join(['acme', CLIENT]))).toBe(
            false,
        );
        expect(account.isValid(account.parts.join([TENANT, '']))).toBe(false);
    });

    it("signs in with the app's client credentials against its tenant", () => {
        const payload = toTokenLiveSourceCreatePayload(SHAREPOINT_TOKEN_FORM, {
            name: 'SharePoint',
            accountId: account.parts.join([TENANT, CLIENT]),
            token: ' secret ',
        });

        expect(payload).toMatchObject({
            type: 'oauth_client_credentials',
            origin: 'https://graph.microsoft.com',
            secret: 'secret',
            oauthTokenUrl: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`,
            oauthClientId: CLIENT,
            oauthClientAuthMethod: 'body',
            oauthScopes: ['https://graph.microsoft.com/.default'],
        });
    });

    it('keeps the picked files and reads the client id back when editing', () => {
        const apiSource = {
            connector: ApiConnectorType.SHAREPOINT,
            tenantId: TENANT,
            selection: {
                items: [{ id: 'item:b!1:2', kind: 'file', name: 'a.xlsx' }],
            },
        } satisfies ExternalConnectionApiSource;
        const connection = {
            apiSource,
            oauthClientId: CLIENT,
        } as unknown as ExternalConnection;
        const accountId = SHAREPOINT_TOKEN_FORM.getAccountId(connection);

        expect(accountId).toBe(account.parts.join([TENANT, CLIENT]));
        expect(
            toTokenLiveSourceUpdatePayload(
                SHAREPOINT_TOKEN_FORM,
                { name: 'Files', accountId, token: '' },
                apiSource,
            ),
        ).toEqual({
            name: 'Files',
            apiSource,
            type: 'oauth_client_credentials',
            oauthTokenUrl: `https://login.microsoftonline.com/${TENANT}/oauth2/v2.0/token`,
            oauthClientId: CLIENT,
            oauthClientAuthMethod: 'body',
            oauthScopes: ['https://graph.microsoft.com/.default'],
        });
    });
});
