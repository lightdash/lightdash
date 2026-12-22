import {
    ApiConnectorType,
    ATTIO_WORKSPACE_MEMBERS_PATH,
    DimensionType,
    getAttioRecordsQueryPath,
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
    ATTIO_MAX_PAGES,
    ATTIO_MAX_READ_MS,
    ATTIO_MAX_RECORDS,
    ATTIO_PAGE_SIZE,
    AttioObjectAccessError,
} from './api';
import {
    ATTIO_OBJECT_SLUG,
    parseAttioApiName,
    type AttioValueProperty,
} from './catalog';

const LABEL = 'Attio';

const VALUE_PROPERTIES = [
    'currency_value',
    'option',
    'status',
    'full_name',
    'email_address',
    'domain',
    'original_phone_number',
    'address',
    'target_record_id',
    'referenced_actor_id',
    'interacted_at',
    'active_from',
    'member_name',
    'value',
] as const satisfies readonly AttioValueProperty[];

const RECORD_COLUMNS = ['record_id', 'web_url', 'created_at'] as const;

const ATTRIBUTE_COLUMN = new RegExp(
    `^[a-z0-9_]+(\\.(${VALUE_PROPERTIES.join('|')}))?$`,
);

const columnSchema = z
    .string()
    .refine((column) => ATTRIBUTE_COLUMN.test(column), {
        message: `columns are attribute slugs, optionally with .property (${VALUE_PROPERTIES.join(
            ', ',
        )}), or declared fields (${RECORD_COLUMNS.join(', ')})`,
    });

const sortSchema = z
    .object({
        attribute: z.string(),
        field: z.string().optional(),
        direction: z.enum(['asc', 'desc']),
    })
    .strict();

export type AttioSort = z.infer<typeof sortSchema>;

/** One records query, as compile writes it: one row per record. */
export const attioRequestSchema = z
    .object({
        /** The standard or custom object to read, by its slug. */
        object: z
            .string()
            .regex(ATTIO_OBJECT_SLUG, 'object must be an Attio object slug'),
        columns: z.array(columnSchema).min(1),
        /** Attio's own filter object, sent as it is. */
        filter: z.record(z.string(), z.unknown()).optional(),
        sorts: z.array(sortSchema).optional(),
        /**
         * The rows are sorted here, so the query needs every matching
         * record and is refused, not cut off, past the cap.
         */
        readsAllRecords: z.boolean().optional(),
    })
    .strict();

export type AttioRequest = z.infer<typeof attioRequestSchema>;

const valueSchema = z.record(z.string(), z.unknown());

const recordSchema = z.object({
    id: z.object({ record_id: z.string() }),
    created_at: z.string(),
    web_url: z.string().optional(),
    values: z.record(z.string(), z.array(valueSchema)),
});
type AttioRecord = z.infer<typeof recordSchema>;

const recordsResponseSchema = z.object({ data: z.array(recordSchema) });

/**
 * A record with only the attributes the query reads, current values only.
 * Attio returns every attribute of every record, tens of KB each, and its
 * query endpoint can't select attributes, so the rest is dropped per page.
 */
const keepColumns = (
    record: AttioRecord,
    slugs: ReadonlySet<string>,
): AttioRecord => ({
    id: { record_id: record.id.record_id },
    created_at: record.created_at,
    web_url: record.web_url,
    values: Object.fromEntries(
        Object.entries(record.values)
            .filter(([slug]) => slugs.has(slug))
            .map(([slug, values]) => [
                slug,
                values.filter(({ active_until: activeUntil }) => !activeUntil),
            ]),
    ),
});

const readRecordColumn = (
    record: AttioRecord,
    column: (typeof RECORD_COLUMNS)[number],
): unknown => {
    switch (column) {
        case 'record_id':
            return record.id.record_id;
        case 'web_url':
            return record.web_url ?? null;
        case 'created_at':
            return record.created_at.slice(0, 10);
        default:
            return null;
    }
};

const titleOf = (value: unknown) =>
    typeof value === 'object' && value !== null && 'title' in value
        ? (value as { title: unknown }).title
        : null;

const ADDRESS_PARTS = [
    'line_1',
    'line_2',
    'locality',
    'region',
    'postcode',
    'country_code',
];

/** Workspace member names by id, for owner name fields. */
type MemberNames = ReadonlyMap<string, string>;

const readValue = (
    value: Record<string, unknown>,
    property: AttioValueProperty | null,
    memberNames: MemberNames,
): unknown => {
    switch (property) {
        case 'member_name':
            return typeof value.referenced_actor_id === 'string'
                ? (memberNames.get(value.referenced_actor_id) ?? null)
                : null;
        case null:
            return value.value;
        case 'option':
            return titleOf(value.option);
        case 'status':
            return titleOf(value.status);
        case 'address':
            return (
                ADDRESS_PARTS.map((part) => value[part])
                    .filter(
                        (part): part is string =>
                            typeof part === 'string' && part.trim() !== '',
                    )
                    .join(', ') || null
            );
        default:
            return value[property];
    }
};

/** An attribute's current values: text joined with commas, otherwise the first. */
const readAttribute = (
    record: AttioRecord,
    column: string,
    memberNames: MemberNames,
): unknown => {
    const { slug, property } = parseAttioApiName(column);
    const values = (record.values[slug] ?? [])
        .map((value) => readValue(value, property, memberNames))
        .filter((value) => value !== null && value !== undefined);
    if (values.length === 0) {
        return null;
    }
    return values.every((value) => typeof value === 'string')
        ? values.join(', ')
        : values[0];
};

const readColumn = (
    record: AttioRecord,
    column: string,
    memberNames: MemberNames,
): unknown =>
    (RECORD_COLUMNS as readonly string[]).includes(column)
        ? readRecordColumn(record, column as (typeof RECORD_COLUMNS)[number])
        : readAttribute(record, column, memberNames);

const membersResponseSchema = z.object({
    data: z.array(
        z.object({
            id: z.object({ workspace_member_id: z.string() }),
            first_name: z.string().nullable().optional(),
            last_name: z.string().nullable().optional(),
        }),
    ),
});

/**
 * Names of the workspace's members, read once when an owner name is
 * selected. A token without the user_management:read scope reads none, so
 * names are empty and the query still runs.
 */
const readMemberNames = async (
    columns: string[],
    runtime: LiveRuntime,
): Promise<MemberNames> => {
    const needed = columns.some(
        (column) => parseAttioApiName(column).property === 'member_name',
    );
    if (!needed) {
        return new Map();
    }
    try {
        const { data } = await runtime.fetch(
            {
                method: 'GET',
                path: ATTIO_WORKSPACE_MEMBERS_PATH,
                body: undefined,
            },
            membersResponseSchema,
        );
        return new Map(
            data.flatMap(({ id, first_name: first, last_name: last }) => {
                const name = [first, last]
                    .filter((part) => part?.trim())
                    .join(' ');
                return name ? [[id.workspace_member_id, name]] : [];
            }),
        );
    } catch (error) {
        if (error instanceof AttioObjectAccessError) {
            return new Map();
        }
        throw error;
    }
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T/;

const toValueType = (value: unknown): DimensionType => {
    if (typeof value === 'number') return DimensionType.NUMBER;
    if (typeof value === 'boolean') return DimensionType.BOOLEAN;
    if (typeof value === 'string' && ISO_DATE.test(value)) {
        return DimensionType.DATE;
    }
    if (typeof value === 'string' && ISO_TIMESTAMP.test(value)) {
        return DimensionType.TIMESTAMP;
    }
    return DimensionType.STRING;
};

/** The type every value of the column has; text when they differ, so row order never decides it. */
const toColumnType = (
    column: string,
    rows: Record<string, unknown>[],
): DimensionType => {
    if (column === 'created_at') {
        return DimensionType.DATE;
    }
    const types = new Set(
        rows
            .map((row) => row[column])
            .filter((value) => value !== null && value !== undefined)
            .map(toValueType),
    );
    const [type] = types;
    return types.size === 1 ? type : DimensionType.STRING;
};

/** Reads matching records page by page, refusing past what one query can read. */
const readRecords = async ({
    object,
    request,
    requestedRows,
    runtime,
}: {
    object: string;
    request: AttioRequest;
    requestedRows: number;
    runtime: LiveRuntime;
}) => {
    const slugs = new Set(
        request.columns.map((column) => parseAttioApiName(column).slug),
    );
    const fetchRecords = async (limit: number, offset: number) => {
        const { data } = await runtime.fetch(
            {
                method: 'POST',
                path: getAttioRecordsQueryPath(object),
                body: {
                    ...(request.filter ? { filter: request.filter } : {}),
                    ...(request.sorts ? { sorts: request.sorts } : {}),
                    limit,
                    offset,
                },
            },
            recordsResponseSchema,
        );
        return data.map((record) => keepColumns(record, slugs));
    };
    const records: AttioRecord[] = [];
    const { hasMoreRows } = await readRowsWithinCap({
        label: LABEL,
        requestedRows,
        maxRows: ATTIO_MAX_RECORDS,
        pageSize: ATTIO_PAGE_SIZE,
        maxPages: ATTIO_MAX_PAGES,
        maxReadMs: ATTIO_MAX_READ_MS,
        fetchPage: async ({ limit, cursor }) => {
            const offset = cursor ? Number(cursor) : 0;
            const data = await fetchRecords(limit, offset);
            const hasNextPage = data.length === limit;
            // Attio gives no total, so a query that needs every record asks
            // for the one past the cap once its first page is full
            if (request.readsAllRecords && offset === 0 && hasNextPage) {
                const pastTheCap = await fetchRecords(1, ATTIO_MAX_RECORDS);
                if (pastTheCap.length > 0) {
                    throw tooManyRowsError({
                        label: LABEL,
                        maxRows: ATTIO_MAX_RECORDS,
                    });
                }
            }
            records.push(...data);
            return {
                // Rows are only counted here; records keep the values
                rows: data.map(() => ({})),
                nextCursor: hasNextPage
                    ? String(offset + data.length)
                    : undefined,
            };
        },
    });
    return { records: records.slice(0, requestedRows), hasMoreRows };
};

/** Runs one Attio records query: one row per record, in pages of 500. */
export const runAttioQuery = async ({
    request,
    limit,
    runtime,
}: LiveRunArgs<
    ApiConnectorType.ATTIO,
    AttioRequest
>): Promise<LiveRunResult> => {
    assertMaxRows(limit, ATTIO_MAX_RECORDS);
    const { columns } = request;
    // Neither call needs the other's result, so they run together
    const [{ records, hasMoreRows }, memberNames] = await Promise.all([
        readRecords({
            object: request.object,
            request,
            requestedRows: limit,
            runtime,
        }),
        readMemberNames(columns, runtime),
    ]);
    const rows = records.map((record) =>
        Object.fromEntries(
            columns.map((column) => [
                column,
                readColumn(record, column, memberNames),
            ]),
        ),
    );
    return {
        columns: columns.map((name): LiveColumn => ({
            name,
            type: toColumnType(name, rows),
        })),
        rows,
        hasMoreRows,
    };
};
