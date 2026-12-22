import { ParameterError } from '@lightdash/common';
import fetch, { Response } from 'node-fetch';
import {
    exchangeDatabricksOAuthCredentials,
    refreshDatabricksOAuthToken,
} from './DatabricksWarehouseClient';

vi.mock('node-fetch', async (importOriginal) => {
    const actual = await importOriginal<typeof import('node-fetch')>();
    return { ...actual, default: vi.fn() };
});

const exchanges = [
    [
        'refresh token',
        (host: string) =>
            refreshDatabricksOAuthToken(host, 'client', 'refresh', 'secret'),
    ],
    [
        'client credentials',
        (host: string) =>
            exchangeDatabricksOAuthCredentials(host, 'client', 'secret'),
    ],
] as const;

describe('Databricks OAuth host validation', () => {
    beforeEach(() => {
        vi.mocked(fetch).mockReset();
    });

    it.each(exchanges)(
        '%s exchange rejects an untrusted host before sending credentials',
        async (_name, exchange) => {
            await expect(exchange('attacker.example')).rejects.toThrow(
                ParameterError,
            );
            expect(fetch).not.toHaveBeenCalled();
        },
    );

    describe.each([
        'attacker.example/.cloud.databricks.com',
        'attacker.example/?x=.cloud.databricks.com',
        'attacker.example#.cloud.databricks.com',
        'attacker.example\\.cloud.databricks.com',
        'attacker.example:443/.cloud.databricks.com',
        'dbc-123.cloud.databricks.com@attacker.example/.cloud.databricks.com',
        'user@dbc-123.cloud.databricks.com',
        'dbc-123.cloud.databricks.com:8443',
        'https://dbc-123.cloud.databricks.com',
        'attacker.example/.cloud.databricKs.com',
        ' dbc-123.cloud.databricks.com',
        '.cloud.databricks.com',
    ])('host %j', (host) => {
        it.each(exchanges)(
            '%s exchange rejects it before sending credentials',
            async (_name, exchange) => {
                await expect(exchange(host)).rejects.toThrow(ParameterError);
                expect(fetch).not.toHaveBeenCalled();
            },
        );
    });

    it.each(exchanges)(
        '%s exchange allows a Databricks workspace host',
        async (_name, exchange) => {
            const host = 'dbc-123.cloud.databricks.com';
            vi.mocked(fetch).mockResolvedValue(
                new Response(
                    JSON.stringify({
                        access_token: 'access',
                        refresh_token: 'rotated-refresh',
                        expires_in: 3600,
                    }),
                    { status: 200 },
                ),
            );

            await expect(exchange(host)).resolves.toMatchObject({
                accessToken: 'access',
            });
            expect(fetch).toHaveBeenCalledExactlyOnceWith(
                `https://${host}/oidc/v1/token`,
                expect.objectContaining({ method: 'POST' }),
            );
        },
    );
});
