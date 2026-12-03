import {
    ApiConnectorType,
    ParameterError,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { supabaseIntegration } from '.';
import { findAccessRule } from '../../integration';
import { connectLiveSource } from '../../liveSource.mock';
import { type LiveHttpRequest, type LiveHttpResponse } from '../../types';
import { toSupabaseTableExplore } from './models';
import {
    SUPABASE_MAX_CALLS,
    SUPABASE_MAX_QUERY_ROWS,
    toSupabaseQuery,
} from './run';
import { OPEN_API, ORDERS_TABLE } from './supabase.fixtures';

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
            supabaseIntegration,
            { connector: ApiConnectorType.SUPABASE },
            send,
        ),
    };
};

const run = (
    source: ReturnType<typeof connect>['source'],
    request: Record<string, unknown>,
    limit = 10,
) =>
    source.run({
        query: JSON.stringify({ table: 'orders', ...request }),
        limit,
    });

const rows = (count: number, start = 0) =>
    Array.from({ length: count }, (_, index) => ({
        id: start + index,
        status: 'paid',
        metadata: { source: 'web' },
    }));

/** A table of `count` rows behind PostgREST, which caps every page at `maxRows`. */
const serve = (count: number, maxRows = 1000) => {
    const send = vi.fn(async ({ query = {} }: LiveHttpRequest) => {
        const offset = Number(query.offset);
        const size = Math.min(Number(query.limit), maxRows);
        return response(
            rows(Math.max(0, Math.min(size, count - offset)), offset),
        );
    });
    return {
        send,
        source: connectLiveSource(
            supabaseIntegration,
            { connector: ApiConnectorType.SUPABASE },
            send,
        ),
    };
};

const calls = (send: ReturnType<typeof serve>['send']) =>
    send.mock.calls.map(([{ query = {} }]) => ({
        offset: query.offset,
        limit: query.limit,
        order: query.order,
    }));

describe('toSupabaseQuery', () => {
    it('writes select, an and=(…) of filters and the order', () => {
        expect(
            toSupabaseQuery({
                table: 'orders',
                select: ['id', 'Customer Name'],
                filters: [
                    { column: 'status', operator: 'in', value: ['a,b', 'c'] },
                    { column: 'amount', operator: 'gte', value: '10.5' },
                    { column: 'amount', operator: 'lt', value: '20' },
                    { column: 'note', operator: 'is_null' },
                    { column: 'note', operator: 'not_null' },
                    {
                        column: 'Customer Name',
                        operator: 'not_ilike',
                        value: ['*x*', '*"y"*'],
                    },
                    { column: 'status', operator: 'neq', value: '' },
                ],
                order: [{ column: 'id', ascending: false }],
            }),
        ).toEqual({
            select: 'id,"Customer Name"',
            and: '(status.in.("a,b",c),amount.gte.10.5,amount.lt.20,note.is.null,note.not.is.null,"Customer Name".not.ilike(any).{*x*,"*\\"y\\"*"},status.neq."")',
            order: 'id.desc',
        });
    });
});

describe('supabaseIntegration run', () => {
    it('reads the table with the query and a limit', async () => {
        const { source, send } = connect(response(rows(3)), response([]));

        const result = await run(source, {
            select: ['id', 'metadata'],
            filters: [{ column: 'status', operator: 'eq', value: 'paid' }],
        });

        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[0][0]).toMatchObject({
            method: 'GET',
            path: '/rest/v1/orders',
            query: {
                select: 'id,metadata',
                and: '(status.eq.paid)',
                limit: '11',
                offset: '0',
            },
        });
        expect(result.rows[0]).toEqual({
            id: 0,
            metadata: '{"source":"web"}',
        });
        expect(result.columns).toEqual([
            { name: 'id', type: 'number' },
            { name: 'metadata', type: 'string' },
        ]);
        expect(result.hasMoreRows).toBe(false);
    });

    it('reads past a full first page again in a stable order', async () => {
        const { source, send } = serve(1200);

        const result = await run(
            source,
            { select: ['id'], tieBreakers: ['id'] },
            4000,
        );

        expect(calls(send)).toEqual([
            { offset: '0', limit: '1000', order: undefined },
            { offset: '0', limit: '1000', order: 'id.asc' },
            { offset: '1000', limit: '1000', order: 'id.asc' },
            { offset: '1200', limit: '1000', order: 'id.asc' },
        ]);
        expect(result.rows).toHaveLength(1200);
        expect(result.hasMoreRows).toBe(false);
    });

    it("keeps reading when the project's max rows caps each page", async () => {
        const { source, send } = serve(250, 100);

        const result = await run(
            source,
            {
                select: ['id'],
                order: [{ column: 'status', ascending: false }],
                tieBreakers: ['id'],
            },
            4000,
        );

        expect(calls(send)).toEqual([
            { offset: '0', limit: '1000', order: 'status.desc' },
            { offset: '100', limit: '1', order: 'status.desc' },
            { offset: '0', limit: '1000', order: 'status.desc,id.asc' },
            { offset: '100', limit: '1000', order: 'status.desc,id.asc' },
            { offset: '200', limit: '1000', order: 'status.desc,id.asc' },
            { offset: '250', limit: '1000', order: 'status.desc,id.asc' },
        ]);
        expect(result.rows).toHaveLength(250);
        expect(result.hasMoreRows).toBe(false);
    });

    it('reads every row of a table that needs all five pages', async () => {
        const { source } = serve(4200);

        const result = await run(
            source,
            { select: ['id'] },
            SUPABASE_MAX_QUERY_ROWS,
        );

        expect(result.rows).toHaveLength(4200);
        expect(result.hasMoreRows).toBe(false);
    });

    it("marks more rows past the limit when the project's max rows caps pages", async () => {
        const { source } = serve(600, 100);

        const result = await run(source, { select: ['id'] }, 500);

        expect(result.rows).toHaveLength(500);
        expect(result.hasMoreRows).toBe(true);
    });

    it('refuses a read that needs more calls than one query makes', async () => {
        const { source, send } = serve(1000, 10);

        await expect(
            run(source, { select: ['id'] }, SUPABASE_MAX_QUERY_ROWS),
        ).rejects.toThrow("Raise max rows in the project's Data API settings");
        expect(send).toHaveBeenCalledTimes(SUPABASE_MAX_CALLS);
    });

    it('refuses more rows than one query can read', async () => {
        const { source, send } = connect();
        await expect(
            run(source, { select: ['id'] }, SUPABASE_MAX_QUERY_ROWS + 1),
        ).rejects.toBeInstanceOf(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });

    it('marks a table with rows past the cap as having more', async () => {
        const { source, send } = serve(6000);
        const result = await run(
            source,
            { select: ['id'] },
            SUPABASE_MAX_QUERY_ROWS,
        );
        expect(send).toHaveBeenCalledTimes(6);
        expect(result.rows).toHaveLength(SUPABASE_MAX_QUERY_ROWS);
        expect(result.hasMoreRows).toBe(true);
    });

    it('reads the table the request names', async () => {
        const { source, send } = connect(response(rows(1)), response([]));
        await run(source, { table: 'customers', select: ['id'] });
        expect(send.mock.calls[0][0]).toMatchObject({
            method: 'GET',
            path: '/rest/v1/customers',
        });
    });

    it('refuses a malformed request before calling', async () => {
        const { source, send } = connect();
        await expect(
            run(source, {
                select: ['id'],
                filters: [{ column: 'id', operator: 'in', value: '1' }],
            }),
        ).rejects.toBeInstanceOf(ParameterError);
        await expect(
            run(source, { select: ['id'], columns: ['id'] }),
        ).rejects.toBeInstanceOf(ParameterError);
        await expect(
            run(source, { select: ['id'], table: 'a/b' }),
        ).rejects.toBeInstanceOf(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });

    it('explains an unexpected response shape', async () => {
        const { source } = connect(response({ nope: true }));
        await expect(run(source, { select: ['id'] })).rejects.toThrow();
    });

    it.each([
        [
            401,
            { message: 'Invalid API key' },
            WarehouseConnectionError,
            'secret key',
        ],
        [
            404,
            { code: 'PGRST205', message: 'Could not find the table' },
            WarehouseConnectionError,
            "can't find the table: Could not find the table",
        ],
        [
            400,
            { code: '22P02', message: 'invalid input syntax for type bigint' },
            WarehouseQueryError,
            'invalid input syntax',
        ],
        [429, {}, TooManyRequestsError, 'retry in 5 seconds'],
        [503, {}, UnexpectedServerError, 'Supabase returned 503'],
    ])('explains a %s', async (status, body, ErrorClass, text) => {
        const { source } = connect(
            response(body, status, { 'retry-after': '5' }),
            response(body, status, { 'retry-after': '5' }),
            response(body, status, { 'retry-after': '5' }),
            response(body, status, { 'retry-after': '5' }),
        );
        const result = run(source, { select: ['id'] });
        await expect(result).rejects.toBeInstanceOf(ErrorClass);
        await expect(result).rejects.toThrow(text);
    });
});

describe('supabaseIntegration discover', () => {
    it('makes every table and view an explore named after it', async () => {
        const { source, send } = connect(
            response(OPEN_API, 200, {
                'content-type': 'application/openapi+json',
            }),
        );
        const explores = await source.discover();

        expect(
            explores.map(({ name, apiName }) => ({ name, apiName })),
        ).toEqual([
            { name: 'orders', apiName: 'orders' },
            { name: 'customers', apiName: 'customers' },
        ]);
        expect(
            explores[1].dimensions.map(({ name, type, description }) => ({
                name,
                type,
                description,
            })),
        ).toEqual([
            { name: 'id', type: 'number', description: 'id (bigint)' },
            { name: 'name', type: 'string', description: 'name (text)' },
        ]);
        expect(send.mock.calls[0][0]).toMatchObject({
            method: 'GET',
            path: '/rest/v1/',
        });
    });

    it('leaves out names that are no table path, and refuses an empty list', async () => {
        const { source } = connect(
            response({ definitions: { 'a/b': {}, orders: ORDERS_TABLE } }),
        );
        const explores = await source.discover();
        expect(explores.map(({ apiName }) => apiName)).toEqual(['orders']);

        const { source: empty } = connect(response({ definitions: {} }));
        await expect(empty.discover()).rejects.toThrow(
            'Supabase lists no tables or views.',
        );
    });
});

describe('supabaseIntegration access', () => {
    const { rules } = supabaseIntegration.connection.access(
        { connector: ApiConnectorType.SUPABASE },
        [
            toSupabaseTableExplore('orders', ORDERS_TABLE),
            toSupabaseTableExplore('customers', {}),
        ],
    );
    const allows = (path: string) =>
        findAccessRule(rules, { method: 'GET', path }) !== undefined;

    it('reads the table list and the discovered tables only', () => {
        expect(allows('/rest/v1/')).toBe(true);
        expect(allows('/rest/v1/orders')).toBe(true);
        expect(allows('/rest/v1/customers')).toBe(true);
        expect(allows('/rest/v1/secrets')).toBe(false);
        expect(allows('/rest/v1/rpc/delete_everything')).toBe(false);
        expect(
            findAccessRule(rules, { method: 'POST', path: '/rest/v1/orders' }),
        ).toBeUndefined();
    });
});
