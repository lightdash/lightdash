import { SlackFeature } from '@lightdash/common';
import { WebClient, type Block } from '@slack/web-api';
import { createHmac } from 'crypto';
import express from 'express';
import { request, type Server } from 'http';
import { type AddressInfo } from 'net';
import { CommercialSlackClient } from '../../ee/clients/Slack/SlackClient';
import Logger from '../../logging/logger';
import { SlackClient } from './SlackClient';

const invalidBlocksError = (messages: string[]) => ({
    data: {
        error: 'invalid_blocks',
        response_metadata: { messages },
    },
});

const blocks = [
    { type: 'header', text: { type: 'plain_text', text: 'Chart' } },
    { type: 'section', text: { type: 'mrkdwn', text: 'Description' } },
    {
        type: 'image',
        image_url: 'https://internal.example.com/img.png',
        alt_text: 'Chart',
    },
];

describe('SlackClient.postMessage invalid_blocks retry', () => {
    const postMessageMock = vi.fn();
    let client: SlackClient;

    beforeEach(() => {
        postMessageMock.mockReset();
        client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi
                    .fn()
                    .mockResolvedValue({ appProfilePhotoUrl: undefined }),
            },
            slackChannelCacheModel: {},
            lightdashConfig: { slack: {} },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        vi.spyOn(client, 'getWebClient').mockResolvedValue({
            chat: { postMessage: postMessageMock },
        } as unknown as WebClient);
        vi.spyOn(client, 'resolveChannelToId').mockResolvedValue('C123');
    });

    it('retries once with a notice when Slack only rejected image blocks', async () => {
        postMessageMock
            .mockRejectedValueOnce(
                invalidBlocksError([
                    '[ERROR] downloading image failed [json-pointer:/blocks/2/image_url]',
                ]),
            )
            .mockResolvedValueOnce({ ok: true, ts: '1.2' });

        const result = await client.postMessage({
            organizationUuid: 'org-uuid',
            channel: 'C123',
            text: 'Alert',
            blocks,
        });

        expect(result).toEqual({ ok: true, ts: '1.2' });
        expect(postMessageMock).toHaveBeenCalledTimes(2);
        const retryBlocks = postMessageMock.mock.calls[1][0].blocks;
        expect(retryBlocks).toHaveLength(blocks.length);
        expect(retryBlocks[0]).toEqual(blocks[0]);
        expect(retryBlocks[1]).toEqual(blocks[1]);
        expect(retryBlocks[2].type).toBe('section');
        expect(retryBlocks[2].text.text).toMatch(/preview unavailable/i);
    });

    it('does not retry when Slack rejected a non-image block', async () => {
        const error = invalidBlocksError([
            '[ERROR] failed to match all allowed schemas [json-pointer:/blocks/1]',
        ]);
        postMessageMock.mockRejectedValueOnce(error);

        await expect(
            client.postMessage({
                organizationUuid: 'org-uuid',
                channel: 'C123',
                text: 'Alert',
                blocks,
            }),
        ).rejects.toBe(error);
        expect(postMessageMock).toHaveBeenCalledTimes(1);
    });

    it('logs rejected block types and indices without table cell values', async () => {
        const sensitiveCell = 'private-customer-value';
        const error = invalidBlocksError([
            '[ERROR] failed to match all allowed schemas [json-pointer:/blocks/0/rows/1/0/text]',
        ]);
        const logError = vi
            .spyOn(Logger, 'error')
            .mockImplementation(() => Logger);
        postMessageMock.mockRejectedValueOnce(error);

        try {
            await expect(
                client.postMessage({
                    organizationUuid: 'org-uuid',
                    channel: 'C123',
                    text: 'Table preview',
                    blocks: [
                        {
                            type: 'data_table',
                            caption: 'Customers',
                            rows: [
                                [{ type: 'raw_text', text: 'Customer' }],
                                [{ type: 'raw_text', text: sensitiveCell }],
                            ],
                        } as unknown as Block,
                    ],
                }),
            ).rejects.toBe(error);

            expect(logError).toHaveBeenCalledWith(
                'Slack invalid_blocks error for channel C123',
                { blockTypes: ['data_table'], rejectedIndices: [0] },
            );
            expect(JSON.stringify(logError.mock.calls)).not.toContain(
                sensitiveCell,
            );
        } finally {
            logError.mockRestore();
        }
    });

    it('does not retry when both image and non-image blocks were rejected', async () => {
        const error = invalidBlocksError([
            '[ERROR] downloading image failed [json-pointer:/blocks/2/image_url]',
            '[ERROR] failed to match all allowed schemas [json-pointer:/blocks/1]',
        ]);
        postMessageMock.mockRejectedValueOnce(error);

        await expect(
            client.postMessage({
                organizationUuid: 'org-uuid',
                channel: 'C123',
                text: 'Alert',
                blocks,
            }),
        ).rejects.toBe(error);
        expect(postMessageMock).toHaveBeenCalledTimes(1);
    });

    it('rethrows when the retry also fails', async () => {
        const firstError = invalidBlocksError([
            '[ERROR] downloading image failed [json-pointer:/blocks/2/image_url]',
        ]);
        const retryError = new Error('channel_not_found');
        postMessageMock
            .mockRejectedValueOnce(firstError)
            .mockRejectedValueOnce(retryError);

        await expect(
            client.postMessage({
                organizationUuid: 'org-uuid',
                channel: 'C123',
                text: 'Alert',
                blocks,
            }),
        ).rejects.toBe(retryError);
        expect(postMessageMock).toHaveBeenCalledTimes(2);
    });
});

describe('SlackClient.fetchAllChannelsForCache', () => {
    it('does not spend more than ten seconds pacing a two-page workspace sync', async () => {
        vi.useFakeTimers();
        try {
            const client = new SlackClient({
                slackAuthenticationModel: {},
                slackChannelCacheModel: {},
                lightdashConfig: { slack: {} },
                analytics: {},
                schedulerClient: {},
            } as unknown as ConstructorParameters<typeof SlackClient>[0]);
            const conversationsListMock = vi
                .fn()
                .mockResolvedValueOnce({
                    channels: [{ id: 'C1', name: 'first' }],
                    response_metadata: { next_cursor: 'next-page' },
                })
                .mockResolvedValueOnce({
                    channels: [{ id: 'C2', name: 'second' }],
                    response_metadata: { next_cursor: '' },
                });
            const usersListMock = vi.fn().mockResolvedValue({
                members: [],
                response_metadata: { next_cursor: '' },
            });

            vi.spyOn(client, 'getWebClient').mockResolvedValue({
                conversations: { list: conversationsListMock },
                users: { list: usersListMock },
            } as unknown as WebClient);

            const resultPromise = client.fetchAllChannelsForCache('org-uuid');
            const result = resultPromise.then(() => true);

            await vi.advanceTimersByTimeAsync(10_001);

            await expect(result).resolves.toBe(true);
            await expect(resultPromise).resolves.toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });
});

const makeClient = () =>
    new SlackClient({
        slackAuthenticationModel: {},
        slackChannelCacheModel: {},
        lightdashConfig: { slack: {} },
        analytics: {},
        schedulerClient: {},
    } as unknown as ConstructorParameters<typeof SlackClient>[0]);

const makeCommercialClient = () =>
    new CommercialSlackClient({
        slackAuthenticationModel: {},
        slackChannelCacheModel: {},
        lightdashConfig: { slack: {} },
        analytics: {},
        schedulerClient: {},
    } as unknown as ConstructorParameters<typeof CommercialSlackClient>[0]);

describe('SlackClient scopes', () => {
    it('requests the historical non-commercial install scopes', () => {
        expect([...makeClient().getRequiredScopes()].sort()).toEqual(
            [
                'links:read',
                'links:write',
                'chat:write',
                'chat:write.customize',
                'channels:read',
                'groups:read',
                'users:read',
                'app_mentions:read',
                'files:write',
                'files:read',
                'reactions:write',
            ].sort(),
        );
    });

    it('requests the history scopes as well on the commercial client', () => {
        const scopes = makeCommercialClient().getRequiredScopes();
        expect(scopes).toContain('channels:history');
        expect(scopes).toContain('groups:history');
        expect(makeCommercialClient().getSlackOptions().scopes).toEqual(scopes);
    });

    it('hasRequiredScopes is false when any install scope is missing', () => {
        const client = makeClient();
        const full = client.getRequiredScopes();
        expect(client.hasRequiredScopes(full)).toBe(true);
        expect(
            client.hasRequiredScopes(
                full.filter((s) => s !== 'reactions:write'),
            ),
        ).toBe(false);
    });

    it('reports per-feature availability using the client edition', () => {
        const base = makeClient();
        const commercial = makeCommercialClient();
        const withoutHistory = base.getRequiredScopes();
        expect(
            base.isFeatureAvailable(withoutHistory, SlackFeature.AI_AGENT),
        ).toBe(true);
        expect(
            commercial.isFeatureAvailable(
                withoutHistory,
                SlackFeature.AI_AGENT,
            ),
        ).toBe(false);
        expect(
            commercial.getFeatureAvailability(withoutHistory).aiAgent
                .missingScopes,
        ).toEqual(['channels:history', 'groups:history']);
    });
});

describe('SlackClient custom icon gating', () => {
    const fullScopes = makeClient().getRequiredScopes();

    const clientWithInstallation = (scopes: string[] | undefined) => {
        const postMessageMock = vi.fn().mockResolvedValue({ ok: true });
        const client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi.fn().mockResolvedValue({
                    appProfilePhotoUrl: 'https://img.example.com/logo.png',
                    scopes,
                }),
            },
            slackChannelCacheModel: {},
            lightdashConfig: { slack: {} },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        vi.spyOn(client, 'getWebClient').mockResolvedValue({
            chat: { postMessage: postMessageMock },
        } as unknown as WebClient);
        vi.spyOn(client, 'resolveChannelToId').mockResolvedValue('C123');
        return { client, postMessageMock };
    };

    it('passes icon_url when chat:write.customize is granted', async () => {
        const { client, postMessageMock } = clientWithInstallation(fullScopes);
        await client.postMessage({
            organizationUuid: 'org',
            channel: 'C123',
            text: 'hi',
        });
        expect(postMessageMock).toHaveBeenCalledWith(
            expect.objectContaining({
                icon_url: 'https://img.example.com/logo.png',
            }),
        );
    });

    it('omits icon_url when chat:write.customize is missing', async () => {
        const { client, postMessageMock } = clientWithInstallation(
            fullScopes.filter((s) => s !== 'chat:write.customize'),
        );
        await client.postMessage({
            organizationUuid: 'org',
            channel: 'C123',
            text: 'hi',
        });
        expect(postMessageMock.mock.calls[0][0]).not.toHaveProperty('icon_url');
    });

    it('omits icon_url on the invalid_blocks retry when the scope is missing', async () => {
        const { client, postMessageMock } = clientWithInstallation(
            fullScopes.filter((s) => s !== 'chat:write.customize'),
        );
        postMessageMock
            .mockRejectedValueOnce(
                invalidBlocksError([
                    '[ERROR] downloading image failed [json-pointer:/blocks/2/image_url]',
                ]),
            )
            .mockResolvedValueOnce({ ok: true });
        await client.postMessage({
            organizationUuid: 'org',
            channel: 'C123',
            blocks: blocks as Block[],
        });
        expect(postMessageMock).toHaveBeenCalledTimes(2);
        expect(postMessageMock.mock.calls[1][0]).not.toHaveProperty('icon_url');
    });

    it('still sends when the installation row has no scopes', async () => {
        const { client, postMessageMock } = clientWithInstallation(undefined);
        await client.postMessage({
            organizationUuid: 'org',
            channel: 'C123',
            text: 'hi',
        });
        expect(postMessageMock).toHaveBeenCalledTimes(1);
        expect(postMessageMock.mock.calls[0][0]).not.toHaveProperty('icon_url');
    });
});

describe('SlackClient.syncChannelsToCache scope gate', () => {
    const makeSyncClient = (scopes: string[]) => {
        const client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi
                    .fn()
                    .mockResolvedValue({ scopes }),
            },
            slackChannelCacheModel: {
                getOrganizationId: vi.fn().mockResolvedValue(1),
                startSync: vi.fn(),
                upsertChannels: vi.fn(),
                softDeleteChannelsNotInList: vi.fn(),
                completeSync: vi.fn(),
                failSync: vi.fn(),
            },
            lightdashConfig: { slack: {} },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        vi.spyOn(client, 'fetchAllChannelsForCache').mockResolvedValue([]);
        return client;
    };

    it('skips when a scheduled-delivery scope is missing and names it', async () => {
        const scopes = makeClient()
            .getRequiredScopes()
            .filter((s) => s !== 'channels:read');
        const result = await makeSyncClient(scopes).syncChannelsToCache('org');
        expect(result.status).toBe('skipped');
        expect(result.reason).toContain('channels:read');
    });

    it('runs when only an unrelated scope such as reactions:write is missing', async () => {
        const scopes = makeClient()
            .getRequiredScopes()
            .filter((s) => s !== 'reactions:write');
        const result = await makeSyncClient(scopes).syncChannelsToCache('org');
        expect(result.status).toBe('completed');
    });
});

describe('SlackClient.postMessage custom icon fallback', () => {
    const invalidArgumentsError = () => ({
        data: {
            error: 'invalid_arguments',
            response_metadata: { messages: ['[ERROR] invalid `icon_url`'] },
        },
    });

    const clientWithIcon = (appProfilePhotoUrl: string | undefined) => {
        const postMessageMock = vi.fn();
        const client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi.fn().mockResolvedValue({
                    appProfilePhotoUrl,
                    scopes: makeClient().getRequiredScopes(),
                }),
            },
            slackChannelCacheModel: {},
            lightdashConfig: { slack: {} },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        vi.spyOn(client, 'getWebClient').mockResolvedValue({
            chat: { postMessage: postMessageMock },
        } as unknown as WebClient);
        vi.spyOn(client, 'resolveChannelToId').mockResolvedValue('C123');
        return { client, postMessageMock };
    };

    it('delivers with the default icon when Slack rejects the custom icon URL', async () => {
        const { client, postMessageMock } = clientWithIcon(
            'https://cdn.example.com/signed.jpg?oe=expired',
        );
        postMessageMock
            .mockRejectedValueOnce(invalidArgumentsError())
            .mockResolvedValueOnce({ ok: true, ts: '1.2' });

        const result = await client.postMessage({
            organizationUuid: 'org',
            channel: 'C123',
            text: 'Scheduled delivery',
            blocks,
        });

        expect(result).toEqual({ ok: true, ts: '1.2' });
        expect(postMessageMock).toHaveBeenCalledTimes(2);
        expect(postMessageMock.mock.calls[0][0]).toHaveProperty('icon_url');
        expect(postMessageMock.mock.calls[1][0]).not.toHaveProperty('icon_url');
        expect(postMessageMock.mock.calls[1][0]).toMatchObject({
            channel: 'C123',
            text: 'Scheduled delivery',
            blocks,
        });
    });

    it('does not retry invalid_arguments when no custom icon was sent', async () => {
        const { client, postMessageMock } = clientWithIcon(undefined);
        const error = invalidArgumentsError();
        postMessageMock.mockRejectedValueOnce(error);

        await expect(
            client.postMessage({
                organizationUuid: 'org',
                channel: 'C123',
                text: 'hi',
            }),
        ).rejects.toBe(error);
        expect(postMessageMock).toHaveBeenCalledTimes(1);
    });

    it('rethrows when the message is still rejected without the icon', async () => {
        const { client, postMessageMock } = clientWithIcon(
            'https://cdn.example.com/logo.png',
        );
        const retryError = invalidArgumentsError();
        postMessageMock
            .mockRejectedValueOnce(invalidArgumentsError())
            .mockRejectedValueOnce(retryError);

        await expect(
            client.postMessage({
                organizationUuid: 'org',
                channel: 'C123',
                text: 'hi',
            }),
        ).rejects.toBe(retryError);
        expect(postMessageMock).toHaveBeenCalledTimes(2);
    });
});

describe('SlackClient.joinChannels', () => {
    const clientWithConversations = (conversations: {
        info: ReturnType<typeof vi.fn>;
        join: ReturnType<typeof vi.fn>;
    }) => {
        const client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi
                    .fn()
                    .mockResolvedValue({ scopes: [] }),
            },
            slackChannelCacheModel: {},
            lightdashConfig: { slack: {} },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        vi.spyOn(client, 'getWebClient').mockResolvedValue({
            conversations,
        } as unknown as WebClient);
        vi.spyOn(client, 'resolveChannelToId').mockImplementation(
            async (_org, channel) => channel,
        );
        return client;
    };

    it('does not fail the caller when the app lacks the channels:join scope', async () => {
        const join = vi
            .fn()
            .mockRejectedValue({ data: { error: 'missing_scope' } });
        const client = clientWithConversations({
            info: vi.fn().mockResolvedValue({ channel: { is_member: false } }),
            join,
        });
        vi.spyOn(Logger, 'warn').mockImplementation(() => Logger);

        await expect(
            client.joinChannels('org', ['C123']),
        ).resolves.toBeUndefined();
        expect(join).toHaveBeenCalled();
    });

    it('does not try to join channels the app is already in', async () => {
        const join = vi.fn();
        const client = clientWithConversations({
            info: vi.fn().mockResolvedValue({ channel: { is_member: true } }),
            join,
        });

        await client.joinChannels('org', ['C123']);

        expect(join).not.toHaveBeenCalled();
    });
});

describe('SlackClient.updateAppCustomSettings', () => {
    it('explains that the app must be invited when Slack rejects the confirmation post', async () => {
        const client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi.fn().mockResolvedValue({
                    scopes: [],
                    notificationChannel: 'C_OLD',
                }),
                updateAppCustomSettings: vi.fn().mockResolvedValue(undefined),
            },
            slackChannelCacheModel: {},
            lightdashConfig: { slack: {} },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        vi.spyOn(client, 'getWebClient').mockResolvedValue({
            chat: {
                postMessage: vi
                    .fn()
                    .mockRejectedValue({ data: { error: 'not_in_channel' } }),
            },
        } as unknown as WebClient);
        vi.spyOn(client, 'joinChannels').mockResolvedValue(undefined);

        await expect(
            client.updateAppCustomSettings('Ada', 'org', {
                notificationChannel: 'C_NEW',
                appProfilePhotoUrl: null,
            }),
        ).rejects.toThrow("isn't a member of this channel");
    });
});

describe('SlackClient.startAgentStream custom icon', () => {
    const clientWithIcon = () => {
        const apiCallMock = vi.fn();
        const client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi.fn().mockResolvedValue({
                    appProfilePhotoUrl: 'https://img.example.com/logo.png',
                    scopes: makeClient().getRequiredScopes(),
                }),
            },
            slackChannelCacheModel: {},
            lightdashConfig: { slack: {} },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        vi.spyOn(client, 'getWebClient').mockResolvedValue({
            apiCall: apiCallMock,
        } as unknown as WebClient);
        vi.spyOn(client, 'resolveChannelToId').mockResolvedValue('D123');
        return { client, apiCallMock };
    };

    it('starts the stream with the configured profile photo', async () => {
        const { client, apiCallMock } = clientWithIcon();
        apiCallMock.mockResolvedValueOnce({ ok: true, ts: '1.2' });
        await client.startAgentStream({
            organizationUuid: 'org',
            channelId: 'D123',
            threadTs: '1.1',
            username: 'HAL',
        });
        expect(apiCallMock).toHaveBeenCalledWith(
            'chat.startStream',
            expect.objectContaining({
                username: 'HAL',
                icon_url: 'https://img.example.com/logo.png',
            }),
        );
    });

    it('restarts the stream with the default icon when Slack rejects the URL', async () => {
        const { client, apiCallMock } = clientWithIcon();
        apiCallMock
            .mockRejectedValueOnce({ data: { error: 'invalid_arguments' } })
            .mockResolvedValueOnce({ ok: true, ts: '1.2' });
        const result = await client.startAgentStream({
            organizationUuid: 'org',
            channelId: 'D123',
            threadTs: '1.1',
            username: 'HAL',
        });
        expect(result).toEqual({ ok: true, ts: '1.2' });
        expect(apiCallMock.mock.calls[1][1]).not.toHaveProperty('icon_url');
        expect(apiCallMock.mock.calls[1][1]).toMatchObject({ username: 'HAL' });
    });
});

describe('SlackClient.start HTTP receiver', () => {
    const DUMMY_SECRET = 'dummy-signing-secret';
    let server: Server | undefined;
    let client: SlackClient | undefined;

    afterEach(async () => {
        await client?.getApp()?.stop();
        await new Promise((resolve) => {
            if (server) server.close(resolve);
            else resolve(undefined);
        });
        server = undefined;
        client = undefined;
    });

    const startReceiver = async (signingSecret: string | undefined) => {
        client = new SlackClient({
            slackAuthenticationModel: {
                getInstallationFromOrganizationUuid: vi
                    .fn()
                    .mockResolvedValue({ token: 'dummy-bot-token' }),
            },
            slackChannelCacheModel: {},
            lightdashConfig: {
                siteUrl: 'http://localhost',
                logging: { level: 'error' },
                slack: {
                    clientId: 'dummy-client-id',
                    clientSecret: 'dummy-client-secret',
                    stateSecret: 'dummy-state-secret',
                    signingSecret,
                    socketMode: false,
                },
            },
            analytics: {},
            schedulerClient: {},
        } as unknown as ConstructorParameters<typeof SlackClient>[0]);
        const expressApp = express();
        await client.start(expressApp);
        expressApp.use((_req, res) => {
            res.status(404).end();
        });
        server = expressApp.listen(0);
        await new Promise((resolve) => {
            server!.once('listening', resolve);
        });
        return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    };

    // Global fetch is stubbed in unit tests, so talk to the receiver over node http.
    const postSignedEvent = (baseUrl: string, key: string) => {
        const body = JSON.stringify({
            type: 'url_verification',
            challenge: 'forged-challenge',
        });
        const timestamp = Math.floor(Date.now() / 1000).toString();
        const signature = `v0=${createHmac('sha256', key)
            .update(`v0:${timestamp}:${body}`)
            .digest('hex')}`;
        return new Promise<{ status: number; text: string }>(
            (resolve, reject) => {
                const req = request(
                    `${baseUrl}/slack/events`,
                    {
                        method: 'POST',
                        headers: {
                            'content-type': 'application/json',
                            'x-slack-request-timestamp': timestamp,
                            'x-slack-signature': signature,
                        },
                    },
                    (res) => {
                        let text = '';
                        res.on('data', (chunk) => {
                            text += chunk;
                        });
                        res.on('end', () =>
                            resolve({ status: res.statusCode ?? 0, text }),
                        );
                    },
                );
                req.on('error', reject);
                req.end(body);
            },
        );
    };

    it.each([undefined, ''])(
        'does not accept events signed with an empty key when the signing secret is %j',
        async (signingSecret) => {
            const baseUrl = await startReceiver(signingSecret);

            const response = await postSignedEvent(baseUrl, '');

            expect(response.status).toBe(404);
            expect(client?.getApp()).toBeUndefined();
            // Outgoing messages use the stored installation token, not the receiver.
            await expect(
                client?.getWebClient('org-uuid'),
            ).resolves.toBeInstanceOf(WebClient);
        },
    );

    it('accepts correctly signed events and rejects empty-key ones when the signing secret is set', async () => {
        const baseUrl = await startReceiver(DUMMY_SECRET);

        const signed = await postSignedEvent(baseUrl, DUMMY_SECRET);
        expect(signed.status).toBe(200);
        expect(signed.text).toContain('forged-challenge');

        const forged = await postSignedEvent(baseUrl, '');
        expect(forged.status).toBe(401);
    });
});
