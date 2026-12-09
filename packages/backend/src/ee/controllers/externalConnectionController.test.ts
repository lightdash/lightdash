import { ForbiddenError, type ExternalFetchRequest } from '@lightdash/common';
import { type Request } from 'express';
import { fromOauth } from '../../auth/account/account';
import { defaultSessionUser } from '../../auth/account/account.mock';
import { type ServiceRepository } from '../../services/ServiceRepository';
import { ExternalConnectionController } from './externalConnectionController';

const oauthRequest = (scopes: string[]) =>
    ({
        account: fromOauth(
            defaultSessionUser,
            { accessToken: 'secret', client: { id: 'client' }, scope: scopes },
            {
                mode: 'enforce',
                getRequest: () => ({
                    method: 'POST',
                    routeTemplate: '/apps/{appUuid}/external-fetch',
                }),
            },
        ),
    }) as unknown as Request;

const setup = () => {
    const proxyFetch = vi.fn(async () => ({ status: 200 }));
    const controller = new ExternalConnectionController({
        getExternalConnectionService: () => ({ proxyFetch }),
    } as unknown as ServiceRepository);
    const fetch = (scopes: string[], method?: ExternalFetchRequest['method']) =>
        controller.externalFetch(oauthRequest(scopes), 'project', 'app', {
            connectionAlias: 'api',
            path: '/items',
            method,
        });
    return { fetch, proxyFetch };
};

describe('ExternalConnectionController.externalFetch', () => {
    it.each([undefined, 'GET'] as const)(
        'lets a read-only OAuth token fetch with method %s',
        async (method) => {
            const { fetch, proxyFetch } = setup();
            await expect(fetch(['read'], method)).resolves.toMatchObject({
                status: 'ok',
            });
            expect(proxyFetch).toHaveBeenCalledTimes(1);
        },
    );

    it('refuses a non-GET fetch to a read-only OAuth token', async () => {
        const { fetch, proxyFetch } = setup();
        await expect(fetch(['read'], 'POST')).rejects.toBeInstanceOf(
            ForbiddenError,
        );
        expect(proxyFetch).not.toHaveBeenCalled();
    });

    it('lets a write OAuth token send a non-GET fetch', async () => {
        const { fetch, proxyFetch } = setup();
        await expect(fetch(['write'], 'POST')).resolves.toMatchObject({
            status: 'ok',
        });
        expect(proxyFetch).toHaveBeenCalledTimes(1);
    });
});
