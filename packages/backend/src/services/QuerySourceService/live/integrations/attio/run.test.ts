import {
    ApiConnectorType,
    ParameterError,
    TooManyRequestsError,
    UnexpectedServerError,
    WarehouseConnectionError,
    WarehouseQueryError,
} from '@lightdash/common';
import { attioIntegration } from '.';
import { type LiveExploreDefinition } from '../../explores/definition';
import {
    connectLiveSource,
    getExploresWithDiscoveredFields,
} from '../../liveSource.mock';
import { getLiveQueryFailure } from '../../query/outcome';
import { type LiveHttpResponse } from '../../types';
import {
    ATTIO_MAX_PAGES,
    ATTIO_MAX_RECORDS,
    ATTIO_PAGE_SIZE,
    toAttioError,
} from './api';
import { ATTIO_DEAL_ATTRIBUTES, attioDeal } from './attio.fixtures';
import { ATTIO_EXPLORES } from './models';

const response = (
    body: unknown,
    status = 200,
    headers: Record<string, string> = {},
): LiveHttpResponse => ({ status, headers, body });

const page = (records: unknown[]) => response({ data: records });

const SETTINGS = { connector: ApiConnectorType.ATTIO } as const;

const connect = (...responses: LiveHttpResponse[]) => {
    const send = vi.fn();
    responses.forEach((item) => send.mockResolvedValueOnce(item));
    return {
        send,
        source: connectLiveSource(attioIntegration, SETTINGS, send),
    };
};

/** Answers records and members calls by path, whichever starts first. */
const connectWithMembers = (
    records: LiveHttpResponse,
    members: LiveHttpResponse,
) => {
    const send = vi.fn((call: { path: string }) =>
        Promise.resolve(
            call.path === '/v2/workspace_members' ? members : records,
        ),
    );
    return {
        send,
        source: connectLiveSource(attioIntegration, SETTINGS, send),
    };
};

const run = (
    source: ReturnType<typeof connect>['source'],
    request: Record<string, unknown>,
    limit = 10,
) =>
    source.run({
        query: JSON.stringify({ object: 'deals', ...request }),
        limit,
    });

const deals = (count: number, from = 0) =>
    Array.from({ length: count }, (_, index) => attioDeal(`d${from + index}`));

describe('attioIntegration listing', () => {
    it('reads each column from the property its type keeps the value in', async () => {
        const { source, send } = connect(page([attioDeal('d1')]));

        const result = await run(source, {
            columns: [
                'record_id',
                'web_url',
                'created_at',
                'name',
                'stage.status',
                'value.currency_value',
                'probability',
                'close_date',
                'is_won',
                'categories.option',
                'owner.referenced_actor_id',
                'associated_company.target_record_id',
                'point_of_contact.full_name',
                'contact_email.email_address',
                'missing_attribute',
            ],
            filter: { stage: 'Won' },
            sorts: [{ attribute: 'name', direction: 'asc' }],
        });

        // No owner name selected, so no members call
        expect(send).toHaveBeenCalledTimes(1);
        expect(send).toHaveBeenCalledWith({
            method: 'POST',
            path: '/v2/objects/deals/records/query',
            body: {
                filter: { stage: 'Won' },
                sorts: [{ attribute: 'name', direction: 'asc' }],
                limit: 11,
                offset: 0,
            },
        });
        expect(result.rows).toEqual([
            {
                record_id: 'd1',
                web_url: 'https://app.attio.com/acme/deals/d1',
                created_at: '2026-11-12',
                name: 'Deal d1',
                'stage.status': 'Won',
                'value.currency_value': 1000,
                probability: 0.5,
                close_date: '2026-12-01',
                is_won: true,
                'categories.option': 'Enterprise, EMEA',
                'owner.referenced_actor_id': 'member-1',
                'associated_company.target_record_id': 'company-1',
                'point_of_contact.full_name': 'Ada Lovelace',
                // Only the current email; the replaced one has ended
                'contact_email.email_address': 'ada@example.com',
                missing_attribute: null,
            },
        ]);
        expect(result.hasMoreRows).toBe(false);
        expect(
            Object.fromEntries(
                result.columns.map(({ name, type }) => [name, type]),
            ),
        ).toMatchObject({
            created_at: 'date',
            'value.currency_value': 'number',
            is_won: 'boolean',
            close_date: 'date',
            name: 'string',
        });
    });

    it('reads an attribute called web_url apart from the record link', async () => {
        const deal = attioDeal('d1');
        const { source } = connect(
            page([
                {
                    ...deal,
                    values: {
                        ...deal.values,
                        web_url: [{ value: 'https://acme.example' }],
                    },
                },
            ]),
        );

        const result = await run(source, {
            columns: ['web_url', 'web_url.value'],
        });

        expect(result.rows).toEqual([
            {
                web_url: 'https://app.attio.com/acme/deals/d1',
                'web_url.value': 'https://acme.example',
            },
        ]);
    });

    it('types a column from all of its values, whichever row comes first', async () => {
        const named = (recordId: string, name: unknown) => {
            const deal = attioDeal(recordId);
            return {
                ...deal,
                values: { ...deal.values, name: [{ value: name }] },
            };
        };
        const typeOfName = async (...names: unknown[]) => {
            const { source } = connect(
                page(names.map((name, index) => named(`d${index}`, name))),
            );
            const { columns } = await run(source, { columns: ['name'] });
            return columns[0].type;
        };

        // Text that starts with a date-like value stays text
        expect(await typeOfName('2026-01-01', 'Acme renewal')).toBe('string');
        expect(await typeOfName('Acme renewal', '2026-01-01')).toBe('string');
        expect(await typeOfName('2026-01-01', '2026-02-01')).toBe('date');
        expect(await typeOfName(null, 12, 7)).toBe('number');
    });

    it("reads when the stage was entered, and the owner's name with one members call", async () => {
        const { source, send } = connectWithMembers(
            page([attioDeal('d1'), attioDeal('d2')]),
            response({
                data: [
                    {
                        id: { workspace_member_id: 'member-1' },
                        first_name: 'Grace',
                        last_name: 'Hopper',
                    },
                ],
            }),
        );

        const result = await run(source, {
            columns: ['stage.active_from', 'owner.member_name'],
        });

        expect(send).toHaveBeenCalledTimes(2);
        expect(send).toHaveBeenCalledWith({
            method: 'GET',
            path: '/v2/workspace_members',
            body: undefined,
        });
        expect(result.rows).toEqual([
            {
                'stage.active_from': '2026-01-01T00:00:00.000000000Z',
                'owner.member_name': 'Grace Hopper',
            },
            {
                'stage.active_from': '2026-01-01T00:00:00.000000000Z',
                'owner.member_name': 'Grace Hopper',
            },
        ]);
        expect(result.columns).toContainEqual({
            name: 'stage.active_from',
            type: 'timestamp',
        });
    });

    it('leaves owner names empty when the token cannot read members', async () => {
        const { source } = connectWithMembers(
            page([attioDeal('d1')]),
            response({ message: 'Missing scope user_management:read' }, 403),
        );

        const result = await run(source, {
            columns: ['name', 'owner.member_name'],
        });

        expect(result.rows).toEqual([
            { name: 'Deal d1', 'owner.member_name': null },
        ]);
    });

    it('still fails when the members call is throttled', async () => {
        const { source } = connectWithMembers(
            page([attioDeal('d1')]),
            response({ message: 'Slow down' }, 429),
        );

        await expect(
            run(source, { columns: ['owner.member_name'] }),
        ).rejects.toBeInstanceOf(TooManyRequestsError);
    });

    it('pages with offsets and reports rows past the limit', async () => {
        const { source, send } = connect(
            page(deals(ATTIO_PAGE_SIZE)),
            page(deals(101, ATTIO_PAGE_SIZE)),
        );

        const result = await run(source, { columns: ['record_id'] }, 600);

        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0].body).toEqual({
            limit: 101,
            offset: ATTIO_PAGE_SIZE,
        });
        expect(result.rows).toHaveLength(600);
        expect(result.hasMoreRows).toBe(true);
    });

    it('reads up to 9,999 records, one fewer than 20 pages', () => {
        expect(ATTIO_MAX_PAGES).toBe(20);
        expect(ATTIO_MAX_RECORDS).toBe(9_999);
    });

    it('stops paging after 20 seconds, naming the pages read', async () => {
        let clock = Date.parse('2026-11-30T12:00:00Z');
        vi.spyOn(Date, 'now').mockImplementation(() => clock);
        const send = vi.fn(async () => {
            clock += 7_000;
            return page(
                deals(
                    ATTIO_PAGE_SIZE,
                    send.mock.calls.length * ATTIO_PAGE_SIZE,
                ),
            );
        });
        const source = connectLiveSource(attioIntegration, SETTINGS, send);

        await expect(
            run(source, { columns: ['record_id'] }, ATTIO_MAX_RECORDS),
        ).rejects.toThrow(
            'read 3 pages (1,500 rows), as many as fit in the time one query may take, and there are more',
        );
        expect(send).toHaveBeenCalledTimes(3);
        vi.restoreAllMocks();
    });

    it('refuses a query that needs every record after two calls when more than the cap match', async () => {
        const { source, send } = connect(
            page(deals(ATTIO_PAGE_SIZE)),
            page(deals(1, ATTIO_MAX_RECORDS)),
        );

        await expect(
            run(
                source,
                { columns: ['record_id'], readsAllRecords: true },
                ATTIO_MAX_RECORDS,
            ),
        ).rejects.toThrow('has more than 9,999 rows');
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[1][0].body).toEqual({
            limit: 1,
            offset: ATTIO_MAX_RECORDS,
        });
    });

    it('keeps paging a query that needs every record when the cap holds them all', async () => {
        const { source, send } = connect(
            page(deals(ATTIO_PAGE_SIZE)),
            page([]),
            page(deals(10, ATTIO_PAGE_SIZE)),
        );

        const result = await run(
            source,
            { columns: ['record_id'], readsAllRecords: true },
            ATTIO_MAX_RECORDS,
        );

        expect(send).toHaveBeenCalledTimes(3);
        expect(send.mock.calls[2][0].body).toEqual({
            limit: ATTIO_PAGE_SIZE,
            offset: ATTIO_PAGE_SIZE,
        });
        expect(result.rows).toHaveLength(ATTIO_PAGE_SIZE + 10);
        expect(result.hasMoreRows).toBe(false);
    });

    it('makes no extra call when the first page holds every record', async () => {
        const { source, send } = connect(page(deals(3)));

        const result = await run(
            source,
            { columns: ['record_id'], readsAllRecords: true },
            ATTIO_MAX_RECORDS,
        );

        expect(send).toHaveBeenCalledTimes(1);
        expect(result.rows).toHaveLength(3);
    });

    it('refuses to list more rows than one query can read, before calling', async () => {
        const { source, send } = connect();
        await expect(
            run(source, { columns: ['record_id'] }, ATTIO_MAX_RECORDS + 1),
        ).rejects.toBeInstanceOf(ParameterError);
        expect(send).not.toHaveBeenCalled();
    });

    it('refuses a column that is not an attribute, before calling', async () => {
        const { source, send } = connect();
        await expect(
            run(source, { columns: ['name.secret_property'] }),
        ).rejects.toThrow('columns are attribute slugs');
        expect(send).not.toHaveBeenCalled();
    });

    it('fails clearly when Attio answers in an unexpected shape', async () => {
        const { source } = connect(response({ records: [] }));
        await expect(run(source, { columns: ['name'] })).rejects.toThrow();
    });
});

const withAttributeFields = (explores: LiveExploreDefinition[]) =>
    getExploresWithDiscoveredFields(ATTIO_EXPLORES, explores);

describe('attioIntegration discover', () => {
    const ATTRIBUTES_PATHS = [
        '/v2/objects/companies/attributes',
        '/v2/objects/people/attributes',
        '/v2/objects/deals/attributes',
        '/v2/objects/users/attributes',
        '/v2/objects/workspaces/attributes',
    ];

    // A workspace with only the standard objects
    const NO_CUSTOM_OBJECTS = response({ data: [] });

    it("reads every standard object's attributes", async () => {
        const { source, send } = connect(
            NO_CUSTOM_OBJECTS,
            ...ATTRIBUTES_PATHS.map(() => response(ATTIO_DEAL_ATTRIBUTES)),
        );

        const explores = await source.discover();

        expect(send.mock.calls.map(([call]) => call.path)).toEqual([
            '/v2/objects',
            ...ATTRIBUTES_PATHS,
        ]);
        expect(withAttributeFields(explores)).toEqual([
            'companies',
            'people',
            'deals',
            'users',
            'workspaces',
        ]);
    });

    it("skips objects the workspace lacks or the token can't read", async () => {
        const { source } = connect(
            NO_CUSTOM_OBJECTS,
            response(ATTIO_DEAL_ATTRIBUTES),
            response(ATTIO_DEAL_ATTRIBUTES),
            response(ATTIO_DEAL_ATTRIBUTES),
            response(
                {
                    code: 'standard_object_disabled',
                    message: 'Must be enabled by a Workspace admin',
                },
                400,
            ),
            response({ message: 'Forbidden' }, 403),
        );

        const explores = await source.discover();

        expect(withAttributeFields(explores)).toEqual([
            'companies',
            'people',
            'deals',
        ]);
    });

    it('fails on a throttled call, so the last good scan stays', async () => {
        const { source } = connect(
            NO_CUSTOM_OBJECTS,
            response(ATTIO_DEAL_ATTRIBUTES),
            response({ message: 'Slow down' }, 429),
            response(ATTIO_DEAL_ATTRIBUTES),
            response(ATTIO_DEAL_ATTRIBUTES),
            response(ATTIO_DEAL_ATTRIBUTES),
        );

        await expect(source.discover()).rejects.toBeInstanceOf(
            TooManyRequestsError,
        );
    });

    it('fails when it can read no object', async () => {
        const { source } = connect(
            NO_CUSTOM_OBJECTS,
            ...ATTRIBUTES_PATHS.map(() =>
                response({ message: 'Forbidden' }, 403),
            ),
        );

        await expect(source.discover()).rejects.toThrow(
            'record_permission:read',
        );
    });
});

describe('toAttioError', () => {
    const error = (status: number, headers: Record<string, string> = {}) =>
        toAttioError(
            response(
                { status_code: status, code: 'x', message: 'Nope' },
                status,
                headers,
            ),
            new Date('2026-11-17T12:00:00Z'),
        );

    it('says when to retry after a rate limit', () => {
        const rateLimited = error(429, {
            'retry-after': 'Tue, 17 Nov 2026 12:00:03 GMT',
        });
        expect(rateLimited).toBeInstanceOf(TooManyRequestsError);
        expect(rateLimited.message).toContain('Retry in 3 seconds');
        expect(rateLimited).toMatchObject({ data: { retryAfterSeconds: 3 } });
    });

    it('names what to fix for token, scope and object problems', () => {
        expect(error(401)).toBeInstanceOf(WarehouseConnectionError);
        expect(error(401).message).toContain('Create a new token');
        expect(error(403).message).toContain('record_permission:read');
        expect(error(404).message).toContain(
            "This Attio workspace doesn't have this object turned on",
        );
    });

    it('codes an object turned off in the workspace as not enabled', () => {
        const disabled = toAttioError(
            response(
                {
                    status_code: 400,
                    code: 'standard_object_disabled',
                    message: 'The deals object is not enabled.',
                },
                400,
            ),
        );
        expect(disabled).toBeInstanceOf(WarehouseConnectionError);
        expect(disabled.message).toContain(
            'Attio says: The deals object is not enabled (standard_object_disabled).',
        );
        expect(getLiveQueryFailure(disabled)).toEqual({
            outcome: 'connection_error',
            errorCode: 'live_source.upstream.not_enabled',
        });
        expect(getLiveQueryFailure(error(403)).errorCode).toBe(
            'live_source.upstream.auth',
        );
    });

    it('explains a rejected query and an Attio outage', () => {
        expect(error(400)).toBeInstanceOf(WarehouseQueryError);
        expect(error(400).message).toBe(
            "Attio couldn't run this query. Check the filter values, or use fewer filters and sorts. Attio says: Nope (x).",
        );
        expect(error(503)).toBeInstanceOf(UnexpectedServerError);
    });

    it('is what a failed call throws', async () => {
        const { source } = connect(response({ message: 'Nope' }, 404));
        await expect(run(source, { columns: ['name'] })).rejects.toBeInstanceOf(
            WarehouseConnectionError,
        );
    });
});
