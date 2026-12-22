import { ApiConnectorType } from '@lightdash/common';
import Logger from '../../../logging/logger';
import { GOOGLE_ADS_ACCESS_LEVEL_HINT } from '../../../services/QuerySourceService/live/integrations/googleAds/api';
import {
    GOOGLE_CONNECTORS,
    type GoogleApiGet,
    type GoogleApiPost,
} from './googleOAuth';

describe('GA4 property choices', () => {
    const { listChoices, toApiSource, choiceOf } =
        GOOGLE_CONNECTORS[ApiConnectorType.GA4];

    it('lists every property across accounts and pages', async () => {
        const get = vi
            .fn<GoogleApiGet>()
            .mockResolvedValueOnce({
                status: 200,
                body: {
                    accountSummaries: [
                        {
                            displayName: 'Acme',
                            propertySummaries: [
                                {
                                    property: 'properties/222',
                                    displayName: 'Website',
                                },
                            ],
                        },
                    ],
                    nextPageToken: 'page-2',
                },
            })
            .mockResolvedValueOnce({
                status: 200,
                body: {
                    accountSummaries: [
                        {
                            displayName: 'Beta',
                            propertySummaries: [
                                {
                                    property: 'properties/111',
                                    displayName: 'App',
                                },
                            ],
                        },
                    ],
                },
            });

        await expect(
            listChoices({ get, post: vi.fn() }, 'token'),
        ).resolves.toEqual([
            { value: '111', label: 'App', description: 'Beta · property 111' },
            {
                value: '222',
                label: 'Website',
                description: 'Acme · property 222',
            },
        ]);
        expect(get).toHaveBeenCalledTimes(2);
        expect(
            new URL(get.mock.calls[1][0]).searchParams.get('pageToken'),
        ).toBe('page-2');
    });

    it('explains a disabled Admin API', async () => {
        const get = vi
            .fn<GoogleApiGet>()
            .mockResolvedValue({ status: 403, body: {} });

        await expect(
            listChoices({ get, post: vi.fn() }, 'token'),
        ).rejects.toThrow(
            'Check that the Google Analytics Admin API is enabled',
        );
    });

    it('round-trips a chosen property', () => {
        const apiSource = toApiSource('111');
        expect(apiSource).toEqual({
            connector: ApiConnectorType.GA4,
            propertyId: '111',
        });
        expect(choiceOf(apiSource)).toBe('111');
    });
});

describe('Google Ads account choices', () => {
    const { listChoices, toApiSource, choiceOf } =
        GOOGLE_CONNECTORS[ApiConnectorType.GOOGLE_ADS];
    const client = (
        id: string,
        descriptiveName: string,
        status = 'ENABLED',
    ) => ({
        customerClient: { id, descriptiveName, currencyCode: 'USD', status },
    });
    const listed = (...ids: string[]) =>
        vi.fn<GoogleApiGet>().mockResolvedValue({
            status: 200,
            body: { resourceNames: ids.map((id) => `customers/${id}`) },
        });

    it('offers client accounts reached directly and through a manager', async () => {
        const post = vi
            .fn<GoogleApiPost>()
            .mockResolvedValueOnce({
                status: 200,
                body: { results: [client('2222222222', 'Direct')] },
            })
            .mockResolvedValueOnce({
                status: 200,
                body: {
                    results: [client('3333333333', 'Client', 'CANCELED')],
                },
            });

        await expect(
            listChoices(
                { get: listed('2222222222', '1111111111'), post },
                'token',
            ),
        ).resolves.toEqual([
            {
                value: '1111111111/3333333333',
                label: 'Client',
                description:
                    '333-333-3333 · USD · via manager 111-111-1111 · CANCELED',
            },
            {
                value: '2222222222',
                label: 'Direct',
                description: '222-222-2222 · USD',
            },
        ]);
        expect(post).toHaveBeenCalledWith(
            'https://googleads.googleapis.com/v26/customers/1111111111/googleAds:search',
            'token',
            {
                query: expect.stringContaining(
                    'customer_client.manager = FALSE',
                ),
            },
            { 'login-customer-id': '1111111111' },
        );
    });

    it('skips ids that are not ten digits, without calling for them', async () => {
        const get = listed('1111111111', '22/../33', 'abc');
        const post = vi.fn<GoogleApiPost>().mockResolvedValue({
            status: 200,
            body: {
                results: [
                    client('1111111111', 'Direct'),
                    client('44?x=1', 'Odd'),
                ],
            },
        });

        const choices = await listChoices({ get, post }, 'token');

        expect(post).toHaveBeenCalledTimes(1);
        expect(choices.map(({ value }) => value)).toEqual(['1111111111']);
    });

    it('skips an account that can not be read when another can', async () => {
        const post = vi
            .fn<GoogleApiPost>()
            .mockResolvedValueOnce({ status: 403, body: {} })
            .mockResolvedValueOnce({
                status: 200,
                body: { results: [client('2222222222', 'Open')] },
            });

        await expect(
            listChoices(
                { get: listed('1111111111', '2222222222'), post },
                'token',
            ),
        ).resolves.toHaveLength(1);
    });

    it('reports the failure when no account can be read', async () => {
        const post = vi.fn<GoogleApiPost>().mockResolvedValue({
            status: 403,
            body: { error: { message: 'Project has test access' } },
        });

        await expect(
            listChoices({ get: listed('1111111111'), post }, 'token'),
        ).rejects.toThrow(/Project has test access/);
    });

    it('names the access-level code, says what to apply for and logs the body', async () => {
        const body = {
            error: {
                message: 'The caller does not have permission',
                status: 'PERMISSION_DENIED',
                details: [
                    {
                        errors: [
                            {
                                errorCode: {
                                    authorizationError:
                                        'CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION',
                                },
                                message: 'Not approved for production.',
                            },
                        ],
                        requestId: 'req-1',
                    },
                ],
            },
        };
        const get = vi
            .fn<GoogleApiGet>()
            .mockResolvedValue({ status: 403, body });
        const warn = vi.spyOn(Logger, 'warn');

        const error = await listChoices({ get, post: vi.fn() }, 'token').catch(
            (e) => e,
        );

        expect(error.message).toContain(
            `Google said: Not approved for production. (AuthorizationError.CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION) ${GOOGLE_ADS_ACCESS_LEVEL_HINT}`,
        );
        expect(warn).toHaveBeenCalledWith(
            'Google sign-in listing failed for Google Ads',
            { status: 403, body },
        );
        warn.mockRestore();
    });

    it('round-trips a choice through the stored source', () => {
        const viaManager = toApiSource('1111111111/3333333333');
        expect(viaManager).toEqual({
            connector: ApiConnectorType.GOOGLE_ADS,
            customerId: '3333333333',
            loginCustomerId: '1111111111',
        });
        expect(choiceOf(viaManager)).toBe('1111111111/3333333333');

        const direct = toApiSource('2222222222');
        expect(direct).toEqual({
            connector: ApiConnectorType.GOOGLE_ADS,
            customerId: '2222222222',
            loginCustomerId: null,
        });
        expect(choiceOf(direct)).toBe('2222222222');
    });
});

describe('YouTube channel choices', () => {
    const { listChoices, toApiSource, choiceOf, scope } =
        GOOGLE_CONNECTORS[ApiConnectorType.YOUTUBE_ANALYTICS];

    it('lists the channels of the signed-in account', async () => {
        const get = vi.fn<GoogleApiGet>().mockResolvedValue({
            status: 200,
            body: {
                items: [
                    { id: 'UCb', snippet: { title: 'Studio' } },
                    { id: 'UCa', snippet: { title: 'Brand' } },
                ],
            },
        });

        await expect(
            listChoices({ get, post: vi.fn() }, 'token'),
        ).resolves.toEqual([
            { value: 'UCa', label: 'Brand', description: 'Channel UCa' },
            { value: 'UCb', label: 'Studio', description: 'Channel UCb' },
        ]);
        expect(get.mock.calls[0][0]).toContain('mine=true');
    });

    it('lists the channels on every page', async () => {
        const get = vi
            .fn<GoogleApiGet>()
            .mockResolvedValueOnce({
                status: 200,
                body: {
                    items: [{ id: 'UCb', snippet: { title: 'Studio' } }],
                    nextPageToken: 'page-2',
                },
            })
            .mockResolvedValueOnce({
                status: 200,
                body: { items: [{ id: 'UCa', snippet: { title: 'Brand' } }] },
            });

        await expect(
            listChoices({ get, post: vi.fn() }, 'token'),
        ).resolves.toEqual([
            { value: 'UCa', label: 'Brand', description: 'Channel UCa' },
            { value: 'UCb', label: 'Studio', description: 'Channel UCb' },
        ]);
        expect(get).toHaveBeenCalledTimes(2);
        const secondPage = new URL(get.mock.calls[1][0]).searchParams;
        expect(secondPage.get('pageToken')).toBe('page-2');
        expect(secondPage.get('mine')).toBe('true');
    });

    it('stops paging when YouTube keeps returning a next page', async () => {
        const get = vi.fn<GoogleApiGet>().mockResolvedValue({
            status: 200,
            body: { items: [], nextPageToken: 'again' },
        });

        await listChoices({ get, post: vi.fn() }, 'token');

        expect(get).toHaveBeenCalledTimes(20);
    });

    it('explains a disabled YouTube Data API', async () => {
        const get = vi.fn<GoogleApiGet>().mockResolvedValue({
            status: 403,
            body: { error: { message: 'API not enabled' } },
        });

        await expect(
            listChoices({ get, post: vi.fn() }, 'token'),
        ).rejects.toThrow('YouTube Data API is enabled');
    });

    it('asks only for read access and round-trips the channel', () => {
        expect(scope.split(' ')).toEqual([
            'https://www.googleapis.com/auth/yt-analytics.readonly',
            'https://www.googleapis.com/auth/youtube.readonly',
        ]);
        const apiSource = toApiSource('UCa');
        expect(apiSource).toEqual({
            connector: ApiConnectorType.YOUTUBE_ANALYTICS,
            channelId: 'UCa',
        });
        expect(choiceOf(apiSource)).toBe('UCa');
    });
});
