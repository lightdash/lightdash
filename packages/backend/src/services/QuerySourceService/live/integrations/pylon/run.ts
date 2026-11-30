import {
    ApiConnectorType,
    assertUnreachable,
    DimensionType,
    getPylonCustomObjectSearchPath,
    isPylonCustomObjectType,
    ParameterError,
    PYLON_ACCOUNTS_SEARCH_PATH,
    PYLON_CONTACTS_SEARCH_PATH,
    PYLON_ISSUES_SEARCH_PATH,
    PYLON_USERS_PATH,
} from '@lightdash/common';
import { z } from 'zod';
import {
    assertMaxRows,
    readRowsWithinCap,
    tooManyRowsError,
    type LiveColumn,
    type LiveRunArgs,
    type LiveRunResult,
    type LiveRuntime,
} from '../../sdk';
import {
    isPylonCustomFieldColumn,
    pylonCustomFieldsSchema,
    readPylonCustomFieldSlug,
    readPylonCustomFieldValue,
    type PylonCustomFieldValueType,
} from './customFields';
import {
    getPylonCustomObjectAccountId,
    getPylonCustomObjectMaxRows,
    PYLON_CUSTOM_OBJECT_COLUMNS,
    PYLON_CUSTOM_OBJECT_PAGE_SIZE,
    pylonCustomObjectSchema,
    type PylonCustomObject,
} from './customObjects';

const LABEL = 'Pylon';

/** Search reads at most 1,000 records a page. */
export const PYLON_PAGE_SIZE = 1_000;
export const PYLON_MAX_PAGES = 10;

/** How long one query may page; search gives no total to refuse from up front. */
export const PYLON_MAX_READ_MS = 20_000;

/**
 * The most rows one query reads: one fewer than ten full pages, so reading
 * every page detects truncation.
 */
export const PYLON_MAX_QUERY_ROWS = PYLON_PAGE_SIZE * PYLON_MAX_PAGES - 1;

/** Account names are read 1,000 IDs a call, up to this many calls. */
const MAX_NAME_CALLS = PYLON_MAX_PAGES;

/**
 * Pages, the account and assignee filter lookups, the teammate list, and
 * the account names of the records read.
 */
export const PYLON_CALLS_PER_QUERY = PYLON_MAX_PAGES + 3 + MAX_NAME_CALLS;

const COLUMNS = {
    issues: [
        'number',
        'title',
        'link',
        'state',
        'type',
        'source',
        'account_name',
        'account_id',
        'assignee_email',
        'team_id',
        'tags',
        'created_at',
        'created_at_week',
        'created_at_month',
        'updated_at',
        'updated_at_week',
        'updated_at_month',
        'resolved_at',
        'resolved_at_week',
        'resolved_at_month',
        'first_response_minutes',
        'resolution_hours',
        'touches',
        'csat_score',
        'first_response_due',
        'first_response_breached',
        'resolution_due',
        'resolution_breached',
        'next_reply_due',
        'first_resolved_at',
        'business_first_response_minutes',
        'business_resolution_hours',
        'created_time',
        'priority',
        'csat_comment',
        'linked_issue_sources',
        'linked_issue_links',
    ],
    accounts: [
        'id',
        'name',
        'domain',
        'type',
        'owner_email',
        'tags',
        'created_at',
        'last_customer_activity_at',
        'last_vendor_activity_at',
    ],
    contacts: [
        'id',
        'name',
        'email',
        'account_name',
        'account_id',
        'portal_role',
    ],
    // Plus custom_fields.<slug>, one per custom field
    custom_objects: PYLON_CUSTOM_OBJECT_COLUMNS,
} as const;

type PylonKind = keyof typeof COLUMNS;

const SORT_FIELDS = {
    issues: ['created_at', 'updated_at', 'latest_message_time'],
    accounts: ['name', 'created_at', 'last_customer_activity_at'],
    contacts: [],
    custom_objects: [],
} as const;

const NUMBER_COLUMNS = new Set([
    'number',
    'first_response_minutes',
    'resolution_hours',
    'touches',
    'csat_score',
    'business_first_response_minutes',
    'business_resolution_hours',
]);

const TIMESTAMP_COLUMNS = new Set([
    'first_response_due',
    'resolution_due',
    'next_reply_due',
    'created_time',
]);

const BOOLEAN_COLUMNS = new Set([
    'first_response_breached',
    'resolution_breached',
]);

const DATE_COLUMNS = new Set([
    'created_at',
    'created_at_week',
    'created_at_month',
    'updated_at',
    'updated_at_week',
    'updated_at_month',
    'resolved_at',
    'resolved_at_week',
    'resolved_at_month',
    'first_resolved_at',
    'last_customer_activity_at',
    'last_vendor_activity_at',
]);

/** Filters resolved here before the search: Pylon filters these by ID only. */
const LOOKUP_FIELDS = {
    issues: ['account_name', 'assignee_email'],
    accounts: [],
    contacts: ['account_name'],
    custom_objects: [],
} as const;

const leafSchema = z
    .object({
        field: z.string().min(1),
        operator: z.enum([
            'equals',
            'not_equals',
            'in',
            'not_in',
            'contains',
            'does_not_contain',
            'string_contains',
            'string_does_not_contain',
            'is_set',
            'is_unset',
            'greater_than',
            'less_than',
            'time_range',
        ]),
        value: z.string().optional(),
        values: z.array(z.string()).optional(),
    })
    .strict();

const groupSchema = z
    .object({
        operator: z.enum(['and', 'or']),
        subfilters: z.array(leafSchema).min(1),
    })
    .strict();

/** A filter applied here on the rows read, where Pylon's search can't be trusted. */
const localFilterSchema = z.union([
    z
        .object({
            column: z.literal('first_response_minutes'),
            operator: z.enum(['greater_than', 'less_than']),
            value: z.number(),
        })
        .strict(),
    z
        .object({
            column: z.enum(['account_id', 'assignee_id']),
            operator: z.enum(['is_null', 'is_not_null']),
        })
        .strict(),
]);

export type PylonLocalFilter = z.infer<typeof localFilterSchema>;

export type PylonFilterLeaf = z.infer<typeof leafSchema>;
export type PylonFilter = PylonFilterLeaf | z.infer<typeof groupSchema>;

/** One Pylon request, as compile writes it and agents send it. */
export const pylonRequestSchema = z
    .object({
        kind: z.enum(['issues', 'accounts', 'contacts', 'custom_objects']),
        /** The custom object type's slug; custom objects only. */
        type: z
            .string()
            .refine(isPylonCustomObjectType, {
                message: 'type must be a Pylon custom object type slug',
            })
            .optional(),
        /** ANDed; Pylon's own search filters, plus the lookup fields. */
        filters: z.array(z.union([leafSchema, groupSchema])),
        columns: z.array(z.string()).min(1, 'Ask for at least one column'),
        /** How typed custom field columns are read; any other column is text. */
        customFieldTypes: z
            .record(z.string(), z.enum(['number', 'boolean', 'date']))
            .optional(),
        /** ANDed; applied to the rows read, which are then read up to the cap. */
        localFilters: z.array(localFilterSchema).optional(),
        sort: z
            .object({
                field: z.string(),
                order: z.enum(['asc', 'desc']),
            })
            .strict()
            .optional(),
    })
    .strict()
    .superRefine((request, context) => {
        const allowed = (values: readonly string[], value: string) =>
            values.some((candidate) => candidate === value);
        const isCustomObject = request.kind === 'custom_objects';
        if (isCustomObject !== (request.type !== undefined)) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['type'],
                message: 'Custom objects take a type, and only they do',
            });
        }
        request.columns.forEach((column, index) => {
            if (
                !allowed(COLUMNS[request.kind], column) &&
                !isPylonCustomFieldColumn(column)
            ) {
                context.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['columns', index],
                    message: `"${column}" isn't a ${request.kind} column. Use one of: ${COLUMNS[request.kind].join(', ')}, or custom_fields.<slug>`,
                });
            }
        });
        if (request.localFilters?.length && request.kind !== 'issues') {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['localFilters'],
                message: 'Only issues take local filters',
            });
        }
        if (
            request.sort &&
            !allowed(SORT_FIELDS[request.kind], request.sort.field)
        ) {
            context.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['sort', 'field'],
                message: `Pylon sorts ${request.kind} by ${SORT_FIELDS[request.kind].join(', ') || 'nothing'}`,
            });
        }
        const lookups: readonly string[] = LOOKUP_FIELDS[request.kind];
        request.filters.forEach((filter) => {
            // Lookups become ID filters before the search, so only at the top
            const leaves = 'subfilters' in filter ? filter.subfilters : [];
            const nested = leaves.find((leaf) => allowed(lookups, leaf.field));
            if (nested) {
                context.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['filters'],
                    message: `${nested.field} can't be inside an "and" or "or" group`,
                });
            }
            if (
                !('subfilters' in filter) &&
                allowed(lookups, filter.field) &&
                filter.operator !== 'in' &&
                filter.operator !== 'not_in'
            ) {
                context.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['filters'],
                    message: `${filter.field} takes "in" or "not_in"`,
                });
            }
        });
    });

export type PylonRequest = z.infer<typeof pylonRequestSchema>;

const refSchema = z.object({ id: z.string() }).nullable().optional();

const issueSchema = z.object({
    number: z.number(),
    title: z.string(),
    link: z.string(),
    state: z.string(),
    type: z.string(),
    source: z.string(),
    account: refSchema,
    assignee: refSchema,
    team: refSchema,
    tags: z.array(z.string()).nullable().optional(),
    created_at: z.string(),
    updated_at: z.string(),
    resolution_time: z.string().nullable().optional(),
    resolution_seconds: z.number().optional(),
    first_response_time: z.string().nullable().optional(),
    first_response_seconds: z.number().optional(),
    number_of_touches: z.number(),
    csat_responses: z
        .array(
            z.object({
                score: z.number(),
                comment: z.string().nullable().optional(),
            }),
        )
        .optional(),
    // Issue-level SLAs only; per-team SLAs (team_slas) stay out
    first_response_breach_time: z.string().nullable().optional(),
    resolution_breach_time: z.string().nullable().optional(),
    next_reply: z
        .object({ breach_time: z.string().nullable().optional() })
        .nullable()
        .optional(),
    first_resolution_time: z.string().nullable().optional(),
    business_hours_first_response_seconds: z.number().nullable().optional(),
    business_hours_resolution_seconds: z.number().nullable().optional(),
    custom_fields: pylonCustomFieldsSchema,
    external_issues: z
        .array(
            z
                .object({
                    source: z.string().nullable().optional(),
                    link: z.string().nullable().optional(),
                })
                .passthrough(),
        )
        .nullable()
        .optional(),
});
type PylonIssue = z.infer<typeof issueSchema>;

const accountSchema = z.object({
    id: z.string(),
    name: z.string(),
    domain: z.string().nullable().optional(),
    primary_domain: z.string().nullable().optional(),
    type: z.string(),
    owner: refSchema,
    tags: z.array(z.string()).nullable().optional(),
    created_at: z.string(),
    latest_customer_activity_time: z.string().optional(),
    latest_vendor_activity_time: z.string().optional(),
    custom_fields: pylonCustomFieldsSchema,
});
type PylonAccount = z.infer<typeof accountSchema>;

const contactSchema = z.object({
    id: z.string(),
    name: z.string(),
    email: z.string().optional(),
    account: refSchema,
    portal_role: z.string().optional(),
    custom_fields: pylonCustomFieldsSchema,
});
type PylonContact = z.infer<typeof contactSchema>;

const pageSchema = <T extends z.ZodTypeAny>(item: T) =>
    z.object({
        data: z.array(item),
        pagination: z
            .object({ cursor: z.string(), has_next_page: z.boolean() })
            .optional(),
    });

const usersSchema = z.object({
    data: z.array(
        z.object({
            id: z.string(),
            email: z.string(),
            emails: z.array(z.string()).nullable().optional(),
        }),
    ),
});

/** A UTC day from a timestamp; Pylon reports empty strings for none. */
const toDay = (timestamp: string | null | undefined) =>
    timestamp ? timestamp.slice(0, 10) : null;

const DAY_MS = 86_400_000;

/** The Monday of a UTC day's week. */
const toWeek = (day: string | null) => {
    if (!day) {
        return null;
    }
    const date = new Date(`${day}T00:00:00Z`);
    const daysSinceMonday = (date.getUTCDay() + 6) % 7;
    return new Date(date.getTime() - daysSinceMonday * DAY_MS)
        .toISOString()
        .slice(0, 10);
};

/** The first day of a UTC day's month. */
const toMonth = (day: string | null) => (day ? `${day.slice(0, 7)}-01` : null);

const round = (value: number, digits: number) =>
    Math.round(value * 10 ** digits) / 10 ** digits;

const toText = (value: unknown) =>
    typeof value === 'string' && value !== '' ? value : null;

const joinTags = (tags: string[] | null | undefined) =>
    tags && tags.length > 0 ? tags.join(', ') : null;

/**
 * Whether an SLA was missed: answered after its deadline, or unanswered with
 * the deadline passed. Empty without a deadline.
 */
const isBreached = (
    deadline: string | null | undefined,
    met: string | null | undefined,
    now: number,
) => {
    if (!deadline) return null;
    const due = Date.parse(deadline);
    return met ? Date.parse(met) > due : now > due;
};

/** What issues and contacts hold only by ID, read for the columns asked for. */
type Names = {
    accounts: Map<string, string>;
    users: Map<string, string>;
};

const nameOf = (
    names: Map<string, string>,
    ref: { id: string } | null | undefined,
) => (ref ? (names.get(ref.id) ?? null) : null);

const readIssueColumn = (
    issue: PylonIssue,
    column: string,
    names: Names,
): unknown => {
    switch (column) {
        case 'number':
            return issue.number;
        case 'title':
            return issue.title;
        case 'link':
            return issue.link;
        case 'state':
            return issue.state;
        case 'type':
            return issue.type;
        case 'source':
            return issue.source;
        case 'account_name':
            return nameOf(names.accounts, issue.account);
        case 'account_id':
            return issue.account?.id ?? null;
        case 'assignee_email':
            return nameOf(names.users, issue.assignee);
        case 'team_id':
            return issue.team?.id ?? null;
        case 'tags':
            return joinTags(issue.tags);
        case 'created_at':
            return toDay(issue.created_at);
        case 'created_at_week':
            return toWeek(toDay(issue.created_at));
        case 'created_at_month':
            return toMonth(toDay(issue.created_at));
        case 'updated_at':
            return toDay(issue.updated_at);
        case 'updated_at_week':
            return toWeek(toDay(issue.updated_at));
        case 'updated_at_month':
            return toMonth(toDay(issue.updated_at));
        case 'resolved_at':
            return toDay(issue.resolution_time);
        case 'resolved_at_week':
            return toWeek(toDay(issue.resolution_time));
        case 'resolved_at_month':
            return toMonth(toDay(issue.resolution_time));
        case 'first_response_minutes':
            return issue.first_response_time &&
                issue.first_response_seconds !== undefined
                ? round(issue.first_response_seconds / 60, 2)
                : null;
        case 'resolution_hours':
            return issue.resolution_time &&
                issue.resolution_seconds !== undefined
                ? round(issue.resolution_seconds / 3600, 2)
                : null;
        case 'touches':
            return issue.number_of_touches;
        case 'csat_score':
            return issue.csat_responses?.[0]?.score ?? null;
        case 'csat_comment':
            return issue.csat_responses?.[0]?.comment || null;
        case 'first_response_due':
            return issue.first_response_breach_time || null;
        case 'first_response_breached':
            return isBreached(
                issue.first_response_breach_time,
                issue.first_response_time,
                Date.now(),
            );
        case 'resolution_due':
            return issue.resolution_breach_time || null;
        case 'resolution_breached':
            return isBreached(
                issue.resolution_breach_time,
                issue.resolution_time,
                Date.now(),
            );
        case 'next_reply_due':
            return issue.next_reply?.breach_time || null;
        case 'first_resolved_at':
            return toDay(issue.first_resolution_time);
        case 'business_first_response_minutes':
            return issue.first_response_time &&
                typeof issue.business_hours_first_response_seconds === 'number'
                ? round(issue.business_hours_first_response_seconds / 60, 2)
                : null;
        case 'business_resolution_hours':
            return issue.resolution_time &&
                typeof issue.business_hours_resolution_seconds === 'number'
                ? round(issue.business_hours_resolution_seconds / 3600, 2)
                : null;
        case 'created_time':
            return issue.created_at;
        // The workspace's "priority" custom field, declared before the others
        case 'priority':
            return readPylonCustomFieldValue(issue.custom_fields, 'priority');
        case 'linked_issue_sources':
            return joinTags(
                issue.external_issues?.flatMap(({ source }) => source || []),
            );
        case 'linked_issue_links':
            return joinTags(
                issue.external_issues?.flatMap(({ link }) => link || []),
            );
        default:
            return null;
    }
};

const readAccountColumn = (
    account: PylonAccount,
    column: string,
    names: Names,
): unknown => {
    switch (column) {
        case 'id':
            return account.id;
        case 'name':
            return account.name;
        case 'domain':
            return account.primary_domain || account.domain || null;
        case 'type':
            return account.type;
        case 'owner_email':
            return nameOf(names.users, account.owner);
        case 'tags':
            return joinTags(account.tags);
        case 'created_at':
            return toDay(account.created_at);
        case 'last_customer_activity_at':
            return toDay(account.latest_customer_activity_time);
        case 'last_vendor_activity_at':
            return toDay(account.latest_vendor_activity_time);
        default:
            return null;
    }
};

const readContactColumn = (
    contact: PylonContact,
    column: string,
    names: Names,
): unknown => {
    switch (column) {
        case 'id':
            return contact.id;
        case 'name':
            return contact.name;
        case 'email':
            return contact.email || null;
        case 'account_name':
            return nameOf(names.accounts, contact.account);
        case 'account_id':
            return contact.account?.id ?? null;
        case 'portal_role':
            return contact.portal_role || null;
        default:
            return null;
    }
};

const KINDS = {
    issues: { path: PYLON_ISSUES_SEARCH_PATH, schema: issueSchema },
    accounts: { path: PYLON_ACCOUNTS_SEARCH_PATH, schema: accountSchema },
    contacts: { path: PYLON_CONTACTS_SEARCH_PATH, schema: contactSchema },
} as const;

/** Where a kind is searched; a custom object type has a path of its own. */
const toSearch = (kind: PylonKind, type: string | undefined) => {
    if (kind !== 'custom_objects') {
        return KINDS[kind];
    }
    if (type === undefined) {
        throw new ParameterError('Custom objects take a type');
    }
    return {
        path: getPylonCustomObjectSearchPath(type),
        schema: pylonCustomObjectSchema,
    };
};

type PylonRecord = PylonIssue | PylonAccount | PylonContact | PylonCustomObject;

const readCustomObjectColumn = (
    record: PylonCustomObject,
    column: string,
    names: Names,
): unknown => {
    const accountId = getPylonCustomObjectAccountId(record);
    switch (column) {
        case 'id':
            return record.id;
        case 'name':
            return toText(record.name);
        case 'account_id':
            return accountId;
        case 'account_name':
            return accountId ? (names.accounts.get(accountId) ?? null) : null;
        case 'created_at':
            return toDay(record.created_at);
        case 'updated_at':
            return toDay(record.updated_at);
        default:
            return null;
    }
};

const readColumn = (
    kind: PylonKind,
    record: PylonRecord,
    column: string,
    names: Names,
    customFieldTypes: Record<string, PylonCustomFieldValueType>,
) => {
    const slug = readPylonCustomFieldSlug(column);
    if (slug !== null) {
        return readPylonCustomFieldValue(
            record.custom_fields,
            slug,
            customFieldTypes[column],
        );
    }
    switch (kind) {
        case 'issues':
            return readIssueColumn(record as PylonIssue, column, names);
        case 'accounts':
            return readAccountColumn(record as PylonAccount, column, names);
        case 'custom_objects':
            return readCustomObjectColumn(
                record as PylonCustomObject,
                column,
                names,
            );
        default:
            return readContactColumn(record as PylonContact, column, names);
    }
};

const toPylonFilter = (filters: PylonFilter[]) => {
    if (filters.length === 0) {
        return {};
    }
    return {
        filter:
            filters.length === 1
                ? filters[0]
                : { operator: 'and', subfilters: filters },
    };
};

const searchPage = async ({
    runtime,
    kind,
    type,
    filters,
    sort,
    limit,
    cursor,
}: {
    runtime: LiveRuntime;
    kind: PylonKind;
    type?: string;
    filters: PylonFilter[];
    sort?: PylonRequest['sort'];
    limit: number;
    cursor: string | undefined;
}) => {
    const { path, schema } = toSearch(kind, type);
    const response = await runtime.fetch(
        {
            method: 'POST',
            path,
            body: {
                ...toPylonFilter(filters),
                limit,
                ...(sort ? { sort: [sort] } : {}),
                ...(cursor ? { cursor } : {}),
            },
        },
        pageSchema(schema as z.ZodType<PylonRecord>),
    );
    const { pagination } = response;
    return {
        records: response.data,
        nextCursor:
            pagination?.has_next_page && pagination.cursor
                ? pagination.cursor
                : undefined,
    };
};

const chunk = <T>(values: T[], size: number): T[][] =>
    Array.from({ length: Math.ceil(values.length / size) }, (_, index) =>
        values.slice(index * size, (index + 1) * size),
    );

/** Account IDs by name; names match exactly, as Pylon shows them. */
const findAccountIds = async (runtime: LiveRuntime, names: string[]) => {
    const { records } = await searchPage({
        runtime,
        kind: 'accounts',
        filters: [{ field: 'name', operator: 'in', values: names }],
        limit: PYLON_PAGE_SIZE,
        cursor: undefined,
    });
    return records.map((account) => (account as PylonAccount).id);
};

const readUsers = async (runtime: LiveRuntime) => {
    const { data } = await runtime.fetch(
        { method: 'GET', path: PYLON_USERS_PATH, body: undefined },
        usersSchema,
    );
    return data;
};

/** Teammate IDs by email, including their secondary emails. */
const findUserIds = async (runtime: LiveRuntime, emails: string[]) => {
    const wanted = new Set(emails.map((email) => email.trim().toLowerCase()));
    const users = await readUsers(runtime);
    return users
        .filter((user) =>
            [user.email, ...(user.emails ?? [])].some((email) =>
                wanted.has(email.toLowerCase()),
            ),
        )
        .map((user) => user.id);
};

/**
 * Turns the lookup filters into Pylon's ID filters. Null when an "in"
 * lookup matched nothing, so nothing can match the search.
 */
const resolveLookups = async (
    filters: PylonFilter[],
    runtime: LiveRuntime,
): Promise<PylonFilter[] | null> => {
    const resolved: PylonFilter[] = [];
    for (const filter of filters) {
        const isLookup =
            !('subfilters' in filter) &&
            (filter.field === 'account_name' ||
                filter.field === 'assignee_email');
        if (!isLookup) {
            resolved.push(filter);
        } else {
            const values = filter.values ?? [];
            const ids =
                filter.field === 'account_name'
                    ? // eslint-disable-next-line no-await-in-loop
                      await findAccountIds(runtime, values)
                    : // eslint-disable-next-line no-await-in-loop
                      await findUserIds(runtime, values);
            if (ids.length === 0 && filter.operator === 'in') {
                return null;
            }
            if (ids.length > 0) {
                resolved.push({
                    field:
                        filter.field === 'account_name'
                            ? 'account_id'
                            : 'assignee_id',
                    operator: filter.operator,
                    values: ids,
                });
            }
        }
    }
    return resolved;
};

/** Account names by ID, 1,000 IDs a call. */
const readAccountNames = async (
    runtime: LiveRuntime,
    ids: string[],
): Promise<Map<string, string>> => {
    const values = new Map<string, string>();
    const batches = chunk([...new Set(ids)], PYLON_PAGE_SIZE);
    if (batches.length > MAX_NAME_CALLS) {
        throw tooManyRowsError({ label: LABEL, maxRows: PYLON_MAX_QUERY_ROWS });
    }
    for (const batch of batches) {
        // eslint-disable-next-line no-await-in-loop
        const { records } = await searchPage({
            runtime,
            kind: 'accounts',
            filters: [{ field: 'account_id', operator: 'in', values: batch }],
            limit: PYLON_PAGE_SIZE,
            cursor: undefined,
        });
        records.forEach((record) => {
            const { id, name } = record as PylonAccount;
            values.set(id, name);
        });
    }
    return values;
};

const accountIdsOf = (kind: PylonKind, records: PylonRecord[]) =>
    records.flatMap((record) => {
        if (kind === 'custom_objects') {
            return (
                getPylonCustomObjectAccountId(record as PylonCustomObject) ?? []
            );
        }
        const { account } = record as Partial<
            Record<'account', { id: string } | null>
        >;
        return account ? [account.id] : [];
    });

/** Reads the names behind the IDs of the records, for the columns asked for. */
const readNames = async (
    runtime: LiveRuntime,
    kind: PylonKind,
    records: PylonRecord[],
    columns: string[],
): Promise<Names> => ({
    accounts: columns.includes('account_name')
        ? await readAccountNames(runtime, accountIdsOf(kind, records))
        : new Map(),
    users: columns.some(
        (column) => column === 'assignee_email' || column === 'owner_email',
    )
        ? new Map(
              (await readUsers(runtime)).map(({ id, email }) => [id, email]),
          )
        : new Map(),
});

const CUSTOM_FIELD_COLUMN_TYPES: Record<
    PylonCustomFieldValueType,
    DimensionType
> = {
    number: DimensionType.NUMBER,
    boolean: DimensionType.BOOLEAN,
    date: DimensionType.DATE,
};

const toColumns = (
    names: string[],
    customFieldTypes: Record<string, PylonCustomFieldValueType>,
): LiveColumn[] =>
    names.map((name) => {
        const customFieldType = isPylonCustomFieldColumn(name)
            ? customFieldTypes[name]
            : undefined;
        if (customFieldType) {
            return { name, type: CUSTOM_FIELD_COLUMN_TYPES[customFieldType] };
        }
        if (DATE_COLUMNS.has(name)) {
            return { name, type: DimensionType.DATE };
        }
        if (TIMESTAMP_COLUMNS.has(name)) {
            return { name, type: DimensionType.TIMESTAMP };
        }
        if (BOOLEAN_COLUMNS.has(name)) {
            return { name, type: DimensionType.BOOLEAN };
        }
        return {
            name,
            type: NUMBER_COLUMNS.has(name)
                ? DimensionType.NUMBER
                : DimensionType.STRING,
        };
    });

/** Whether an issue passes a local filter; a missing number never matches, as in SQL. */
const matchesLocalFilter = (issue: PylonIssue, filter: PylonLocalFilter) => {
    switch (filter.column) {
        case 'first_response_minutes': {
            const value = readIssueColumn(issue, filter.column, {
                accounts: new Map(),
                users: new Map(),
            });
            if (typeof value !== 'number') return false;
            return filter.operator === 'greater_than'
                ? value > filter.value
                : value < filter.value;
        }
        case 'account_id':
        case 'assignee_id': {
            const ref =
                filter.column === 'account_id' ? issue.account : issue.assignee;
            const isNull = !ref?.id;
            return filter.operator === 'is_null' ? isNull : !isNull;
        }
        default:
            return assertUnreachable(filter, 'Unknown Pylon local filter');
    }
};

/** Runs one Pylon request: one search, paged by cursor. */
export const runPylonQuery = async ({
    request,
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.PYLON,
    PylonRequest
>): Promise<LiveRunResult> => {
    assertMaxRows(limit, PYLON_MAX_QUERY_ROWS);
    const { kind, type, columns, sort, localFilters = [] } = request;
    // Custom object search reads 100 records a page, so fewer in all
    const isCustomObject = kind === 'custom_objects';
    const pageSize = isCustomObject
        ? PYLON_CUSTOM_OBJECT_PAGE_SIZE
        : PYLON_PAGE_SIZE;
    const maxRows = isCustomObject
        ? getPylonCustomObjectMaxRows(PYLON_MAX_PAGES)
        : PYLON_MAX_QUERY_ROWS;
    const customFieldTypes = request.customFieldTypes ?? {};
    const resultColumns = toColumns(columns, customFieldTypes);
    const filters = await resolveLookups(request.filters, runtime);
    if (!filters) {
        return { columns: resultColumns, rows: [], hasMoreRows: false };
    }
    // Rows filtered here are read up to the cap, so the limit counts kept rows
    const rowsToRead = localFilters.length > 0 ? maxRows : limit;
    const { rows: readRecords, hasMoreRows: hasMoreRead } =
        await readRowsWithinCap({
            label: LABEL,
            requestedRows: rowsToRead,
            maxRows,
            pageSize: Math.min(pageSize, rowsToRead + 1),
            maxPages: PYLON_MAX_PAGES,
            maxReadMs: PYLON_MAX_READ_MS,
            fetchPage: async ({ limit: pageLimit, cursor }) => {
                const page = await searchPage({
                    runtime,
                    kind,
                    type,
                    filters,
                    sort,
                    limit: pageLimit,
                    cursor,
                });
                return { rows: page.records, nextCursor: page.nextCursor };
            },
        });
    // Matches past the rows read would be missed, so the filter needs them all
    if (localFilters.length > 0 && hasMoreRead) {
        throw tooManyRowsError({ label: LABEL, maxRows });
    }
    const keptRecords = (readRecords as PylonRecord[]).filter((record) =>
        localFilters.every((filter) =>
            matchesLocalFilter(record as PylonIssue, filter),
        ),
    );
    const typedRecords = keptRecords.slice(0, limit);
    const hasMoreRows =
        localFilters.length > 0 ? keptRecords.length > limit : hasMoreRead;
    const names = await readNames(runtime, kind, typedRecords, columns);
    return {
        columns: resultColumns,
        rows: typedRecords.map((record) =>
            Object.fromEntries(
                columns.map((column) => [
                    column,
                    readColumn(kind, record, column, names, customFieldTypes),
                ]),
            ),
        ),
        hasMoreRows,
    };
};
