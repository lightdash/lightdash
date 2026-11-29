import {
    ApiConnectorType,
    TooManyRequestsError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { stripeIntegration } from '.';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpResponse } from '../../types';
import { STRIPE_MAX_ROWS, toStripeMajorUnits } from './api';
import { summarizeStripeTest } from './connection';

const response = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

const connect = (...responses: LiveHttpResponse[]) => {
    const send = vi.fn();
    responses.forEach((item) => send.mockResolvedValueOnce(item));
    return {
        send,
        source: connectLiveSource(
            stripeIntegration,
            { connector: ApiConnectorType.STRIPE },
            send,
        ),
    };
};

const run = (
    source: ReturnType<typeof connect>['source'],
    request: Record<string, unknown>,
    limit = 10,
) => source.run({ query: JSON.stringify(request), limit });

const charge = (id: number, overrides: Record<string, unknown> = {}) => ({
    id: `ch_${id}`,
    object: 'charge',
    amount: 14250,
    currency: 'eur',
    created: 1795966922,
    refunded: false,
    outcome: { reason: 'generic_decline' },
    customer: null,
    ...overrides,
});

const searchPage = (
    data: unknown[],
    nextPage: string | null = null,
    extra: Record<string, unknown> = {},
) =>
    response({
        object: 'search_result',
        data,
        has_more: nextPage !== null,
        next_page: nextPage,
        ...extra,
    });

describe('stripeIntegration search', () => {
    it('counts with one call that expands the total', async () => {
        const { source, send } = connect(
            searchPage([charge(1)], 'page-2', { total_count: 244 }),
        );

        const result = await run(source, {
            kind: 'count',
            object: 'charges',
            query: "status:'failed'",
        });

        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith({
            method: 'GET',
            path: '/v1/charges/search',
            query: {
                query: "status:'failed'",
                limit: '1',
                'expand[]': 'total_count',
            },
            body: undefined,
        });
        expect(result.rows).toEqual([{ total_count: 244 }]);
        expect(result.hasMoreRows).toBe(false);
    });

    it('reads amounts in whole units, nested paths, times and nulls', async () => {
        const { source } = connect(
            searchPage([
                charge(1),
                charge(2, { amount: 5000, currency: 'jpy', outcome: null }),
            ]),
        );

        const result = await run(source, {
            kind: 'search',
            object: 'charges',
            query: 'created>0',
            columns: [
                { name: 'id', type: 'string' },
                { name: 'amount', type: 'amount' },
                { name: 'outcome.reason', type: 'string' },
                { name: 'created', type: 'timestamp' },
                { name: 'refunded', type: 'boolean' },
                { name: 'customer', type: 'string' },
            ],
        });

        expect(result.rows).toEqual([
            {
                id: 'ch_1',
                amount: 142.5,
                'outcome.reason': 'generic_decline',
                created: '2026-11-29T15:42:02.000Z',
                refunded: false,
                customer: null,
            },
            {
                id: 'ch_2',
                amount: 5000,
                'outcome.reason': null,
                created: '2026-11-29T15:42:02.000Z',
                refunded: false,
                customer: null,
            },
        ]);
        expect(result.hasMoreRows).toBe(false);
    });

    it('follows next_page until it has the rows the limit asks for', async () => {
        const first = Array.from({ length: 100 }, (_, i) => charge(i + 1));
        const second = Array.from({ length: 100 }, (_, i) => charge(i + 101));
        const { source, send } = connect(
            searchPage(first, 'page-2'),
            searchPage(second, 'page-3'),
        );

        const result = await run(
            source,
            {
                kind: 'search',
                object: 'charges',
                query: 'created>0',
                columns: [{ name: 'id', type: 'string' }],
            },
            150,
        );

        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0].query).toEqual({
            query: 'created>0',
            limit: '50',
            page: 'page-2',
        });
        expect(result.rows).toHaveLength(150);
        expect(result.hasMoreRows).toBe(true);
    });

    it('refuses more rows than it reads', async () => {
        const { source, send } = connect();
        await expect(
            run(
                source,
                {
                    kind: 'search',
                    object: 'charges',
                    query: 'created>0',
                    columns: [{ name: 'id', type: 'string' }],
                },
                STRIPE_MAX_ROWS + 1,
            ),
        ).rejects.toThrow(/limit must be between/);
        expect(send).not.toHaveBeenCalled();
    });

    it('refuses an object it does not search', async () => {
        const { source, send } = connect();
        await expect(
            run(source, {
                kind: 'search',
                object: 'refunds',
                query: 'created>0',
                columns: [{ name: 'id', type: 'string' }],
            }),
        ).rejects.toThrow();
        expect(send).not.toHaveBeenCalled();
    });
});

describe('stripeIntegration list', () => {
    it('pages after the last object and passes its filters', async () => {
        const first = Array.from({ length: 100 }, (_, i) => ({
            id: `re_${i + 1}`,
            amount: 100,
            currency: 'usd',
        }));
        const { source, send } = connect(
            response({ object: 'list', data: first, has_more: true }),
            response({
                object: 'list',
                data: [{ id: 're_101', amount: 250, currency: 'usd' }],
                has_more: false,
            }),
        );

        const result = await run(
            source,
            {
                kind: 'list',
                object: 'refunds',
                params: { charge: 'ch_1', 'created[gte]': '1793491200' },
                columns: [
                    { name: 'id', type: 'string' },
                    { name: 'amount', type: 'amount' },
                ],
            },
            500,
        );

        expect(send.mock.calls[0][0]).toEqual({
            method: 'GET',
            path: '/v1/refunds',
            query: {
                charge: 'ch_1',
                'created[gte]': '1793491200',
                limit: '100',
            },
            body: undefined,
        });
        expect(send.mock.calls[1][0].query.starting_after).toBe('re_100');
        expect(result.rows).toHaveLength(101);
        expect(result.rows[100]).toEqual({ id: 're_101', amount: 2.5 });
        expect(result.hasMoreRows).toBe(false);
    });

    it('refuses a filter the endpoint does not take', async () => {
        const { source, send } = connect();
        await expect(
            run(source, {
                kind: 'list',
                object: 'refunds',
                params: { status: 'succeeded' },
                columns: [{ name: 'id', type: 'string' }],
            }),
        ).rejects.toThrow();
        expect(send).not.toHaveBeenCalled();
    });
});

describe('stripeIntegration errors', () => {
    const request = {
        kind: 'count',
        object: 'charges',
        query: 'created>0',
    };

    it('explains a key without the permission', async () => {
        const { source } = connect(
            response(
                {
                    error: {
                        message:
                            "The provided key does not have the required permissions for this endpoint. Having the 'rak_charge_read' permission would allow this request to continue.",
                    },
                },
                403,
            ),
        );
        const error = await run(source, request).catch((caught) => caught);
        expect(error).toBeInstanceOf(WarehouseConnectionError);
        expect(error.message).toContain('rak_charge_read');
    });

    it('passes on a refused query', async () => {
        const { source } = connect(
            response(
                {
                    error: {
                        message:
                            'The operator `~` is not a supported search operator for field `number`.',
                    },
                },
                400,
            ),
        );
        await expect(run(source, request)).rejects.toBeInstanceOf(
            WarehouseQueryError,
        );
    });

    it('waits a second after a rate limit that names no time', async () => {
        const { source } = connect(
            response({ error: { message: 'Too many requests' } }, 429),
            response({ error: { message: 'Too many requests' } }, 429),
            response({ error: { message: 'Too many requests' } }, 429),
            response({ error: { message: 'Too many requests' } }, 429),
        );
        const error = await run(source, request).catch((caught) => caught);
        expect(error).toBeInstanceOf(TooManyRequestsError);
    });
});

describe('Stripe amounts and setup test', () => {
    it('reads each currency in its whole units', () => {
        expect(toStripeMajorUnits(14250, 'eur')).toBe(142.5);
        expect(toStripeMajorUnits(5000, 'JPY')).toBe(5000);
        expect(toStripeMajorUnits(12340, 'kwd')).toBe(12.34);
        expect(toStripeMajorUnits(100, null)).toBe(1);
    });

    it('summarizes the setup test with the charge count', () => {
        expect(
            summarizeStripeTest({ object: 'search_result', total_count: 1234 }),
        ).toEqual({
            summary: 'Connected to your Stripe account',
            facts: [{ label: 'Charges', value: '1,234' }],
        });
        expect(summarizeStripeTest({ data: [] })).toBeNull();
    });
});
