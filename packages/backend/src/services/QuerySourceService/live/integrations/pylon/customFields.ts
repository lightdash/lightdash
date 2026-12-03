import { DimensionType, FilterOperator } from '@lightdash/common';
import { z } from 'zod';
import {
    column,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveModelDimension,
    type LiveRuntime,
} from '../../sdk';
import { PylonAccessError } from './api';

/** A custom field's API name: its slug under `custom_fields.`. */
const CUSTOM_FIELD_PREFIX = 'custom_fields.';

/** Custom field slugs, such as `priority` or `chat_widget.os`. */
const CUSTOM_FIELD_SLUG = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/;

export const isPylonCustomFieldSlug = (slug: string) =>
    CUSTOM_FIELD_SLUG.test(slug);

export const toPylonCustomFieldApiName = (slug: string) =>
    `${CUSTOM_FIELD_PREFIX}${slug}`;

/** The custom field slug an API name reads, or null for a record field. */
export const readPylonCustomFieldSlug = (apiName: string): string | null =>
    apiName.startsWith(CUSTOM_FIELD_PREFIX)
        ? apiName.slice(CUSTOM_FIELD_PREFIX.length)
        : null;

/** Whether a column is a custom field a request may ask for. */
export const isPylonCustomFieldColumn = (requested: string) => {
    const slug = readPylonCustomFieldSlug(requested);
    return slug !== null && isPylonCustomFieldSlug(slug);
};

const customFieldValueSchema = z
    .object({
        value: z.unknown().optional(),
        values: z.array(z.unknown()).nullable().optional(),
    })
    .passthrough();

/** A record's custom fields, as issues, accounts, contacts and custom objects carry them. */
export const pylonCustomFieldsSchema = z
    .record(z.string(), customFieldValueSchema.nullable())
    .nullable()
    .optional();

type PylonCustomFields = z.infer<typeof pylonCustomFieldsSchema>;

/** How a typed custom field's text value is read. */
export type PylonCustomFieldValueType = 'number' | 'boolean' | 'date';

/** Pylon stores custom field values as text; anything else reads as empty. */
const toText = (value: unknown): string | null =>
    typeof value === 'string' && value !== '' ? value : null;

const toTyped = (text: string, type: PylonCustomFieldValueType) => {
    switch (type) {
        case 'number': {
            const number = Number(text);
            return Number.isFinite(number) ? number : null;
        }
        case 'boolean':
            if (text === 'true') return true;
            return text === 'false' ? false : null;
        case 'date':
            // Pylon dates and datetimes are RFC 3339; a UTC day either way
            return /^\d{4}-\d{2}-\d{2}/.test(text) ? text.slice(0, 10) : null;
        default:
            return text;
    }
};

/**
 * A custom field's value: typed when its type is known, else text, with
 * several values joined by commas.
 */
export const readPylonCustomFieldValue = (
    customFields: PylonCustomFields,
    slug: string,
    type?: PylonCustomFieldValueType,
): string | number | boolean | null => {
    const field = customFields?.[slug];
    if (!field) return null;
    if (field.values && field.values.length > 0) {
        const values = field.values.flatMap((value) => toText(value) ?? []);
        return values.length > 0 ? values.join(', ') : null;
    }
    const text = toText(field.value);
    return text !== null && type ? toTyped(text, type) : text;
};

/** The objects whose custom fields Pylon's custom-fields API lists. */
export const PYLON_CUSTOM_FIELD_OBJECTS = {
    issues: 'issue',
    accounts: 'account',
    contacts: 'contact',
} as const;

export type PylonCustomFieldExplore = keyof typeof PYLON_CUSTOM_FIELD_OBJECTS;

/** Custom fields a declared field already reads, by explore. */
const DECLARED_CUSTOM_FIELDS: Record<string, readonly string[]> = {
    issues: ['priority'],
};

export const PYLON_CUSTOM_FIELDS_PATH = '/custom-fields';

const optionSchema = z.object({ slug: z.string(), label: z.string() });

/** A custom field definition, as a Refresh stores it. */
const customFieldSchema = z.object({
    slug: z.string(),
    label: z.string(),
    description: z.string().nullable().optional(),
    type: z.string(),
    select_metadata: z
        .object({ options: z.array(optionSchema).nullable().optional() })
        .nullable()
        .optional(),
});

type PylonCustomField = z.infer<typeof customFieldSchema>;

export const pylonCustomFieldsMetadataSchema = z
    .object({
        issues: z.array(customFieldSchema),
        accounts: z.array(customFieldSchema),
        contacts: z.array(customFieldSchema),
    })
    .partial();

export type PylonCustomFieldsMetadata = z.infer<
    typeof pylonCustomFieldsMetadataSchema
>;

const customFieldsPageSchema = z.object({
    data: z.array(z.unknown()),
    pagination: z
        .object({ cursor: z.string(), has_next_page: z.boolean() })
        .nullable()
        .optional(),
});

/** Pages of definitions a Refresh reads per object. */
const MAX_DEFINITION_PAGES = 5;

const MAX_CUSTOM_FIELDS = 200;

/** One object's custom field definitions; ones in another shape are skipped. */
const readDefinitions = async (
    runtime: LiveRuntime,
    objectType: string,
): Promise<PylonCustomField[]> => {
    const definitions: PylonCustomField[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_DEFINITION_PAGES; page += 1) {
        // eslint-disable-next-line no-await-in-loop
        const { data, pagination } = await runtime.fetch(
            {
                method: 'GET',
                path: PYLON_CUSTOM_FIELDS_PATH,
                query: {
                    object_type: objectType,
                    ...(cursor ? { cursor } : {}),
                },
                body: undefined,
            },
            customFieldsPageSchema,
        );
        data.forEach((item) => {
            const parsed = customFieldSchema.safeParse(item);
            if (parsed.success) definitions.push(parsed.data);
        });
        cursor =
            pagination?.has_next_page && pagination.cursor
                ? pagination.cursor
                : undefined;
        if (!cursor) break;
    }
    return definitions;
};

/**
 * Reads the custom field definitions of issues, accounts and contacts, one
 * call each. A throttled or failing Pylon fails the Refresh, so the last
 * good scan stays; an object the token can't read gets no custom fields.
 */
export const scanPylonCustomFields = async (
    runtime: LiveRuntime,
): Promise<PylonCustomFieldsMetadata> => {
    const entries = await Promise.all(
        Object.entries(PYLON_CUSTOM_FIELD_OBJECTS).map(
            async ([explore, objectType]) => {
                try {
                    return [
                        explore,
                        await readDefinitions(runtime, objectType),
                    ] as const;
                } catch (error) {
                    // Only a token that can't read the object skips it; any
                    // other failure fails the Refresh, so the last good scan stays
                    if (!(error instanceof PylonAccessError)) throw error;
                    return [explore, []] as const;
                }
            },
        ),
    );
    return Object.fromEntries(entries);
};

const VALUE_FILTERS = [FilterOperator.EQUALS, FilterOperator.NOT_EQUALS];
const SET_FILTERS = [FilterOperator.NULL, FilterOperator.NOT_NULL];
const TEXT_FILTERS = [FilterOperator.INCLUDE, FilterOperator.NOT_INCLUDE];

/** Filters on a custom date, searched as a range of UTC days. */
const DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

type CustomFieldRule = {
    type: DimensionType;
    filterOperators: FilterOperator[];
    /** Values are joined with commas. */
    isList?: boolean;
    /** Values are option slugs. */
    hasOptions?: boolean;
};

/**
 * Every custom field type read, with the filters Pylon's search applies to
 * it; relationship and rollup fields aren't read.
 */
const CUSTOM_FIELD_RULES: Record<string, CustomFieldRule> = {
    text: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...TEXT_FILTERS, ...SET_FILTERS],
    },
    url: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...TEXT_FILTERS, ...SET_FILTERS],
    },
    select: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
        hasOptions: true,
    },
    multiselect: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
        isList: true,
        hasOptions: true,
    },
    user: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
    },
    contact: {
        type: DimensionType.STRING,
        filterOperators: [...VALUE_FILTERS, ...SET_FILTERS],
    },
    number: {
        type: DimensionType.NUMBER,
        filterOperators: [
            FilterOperator.GREATER_THAN,
            FilterOperator.LESS_THAN,
            ...SET_FILTERS,
        ],
    },
    boolean: {
        type: DimensionType.BOOLEAN,
        filterOperators: [FilterOperator.EQUALS],
    },
    date: { type: DimensionType.DATE, filterOperators: DATE_FILTERS },
    datetime: { type: DimensionType.DATE, filterOperators: DATE_FILTERS },
};

/** How a request reads a column of this dimension type. */
export const toPylonCustomFieldValueType = (
    type: DimensionType,
): PylonCustomFieldValueType | null => {
    switch (type) {
        case DimensionType.NUMBER:
            return 'number';
        case DimensionType.BOOLEAN:
            return 'boolean';
        case DimensionType.DATE:
            return 'date';
        default:
            return null;
    }
};

const MAX_LISTED_OPTIONS = 20;

const describeOptions = (field: PylonCustomField) => {
    const options = field.select_metadata?.options ?? [];
    if (options.length === 0) return '';
    const listed = options
        .slice(0, MAX_LISTED_OPTIONS)
        .map(({ slug, label }) =>
            slug === label.trim() ? slug : `${slug} (${label.trim()})`,
        );
    const more = options.length - listed.length;
    return `Filter by option slug: ${listed.join(', ')}${
        more > 0 ? ` and ${more} more` : ''
    }.`;
};

const toFieldName = (slug: string, reserved: ReadonlySet<string>) => {
    const name = slug.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    return /^[a-z]/.test(name) && !reserved.has(name) ? name : `field_${name}`;
};

/**
 * A column and a dimension per custom field the explore doesn't declare.
 * Each dimension is named after its slug, or prefixed when that is taken,
 * and each column key comes from its API name, after the `taken` ones;
 * unknown types add nothing.
 */
export const toPylonCustomFieldColumns = (
    explore: string,
    fields: PylonCustomField[] | undefined,
    taken: { names: Iterable<string>; keys: Iterable<string> },
): { columns: LiveCatalogColumn[]; dimensions: LiveModelDimension[] } => {
    const names = new Set(taken.names);
    const declaredSlugs = DECLARED_CUSTOM_FIELDS[explore] ?? [];
    const kept = (fields ?? [])
        .filter(
            ({ slug, type }) =>
                isPylonCustomFieldSlug(slug) &&
                Object.hasOwn(CUSTOM_FIELD_RULES, type) &&
                !declaredSlugs.includes(slug),
        )
        .slice(0, MAX_CUSTOM_FIELDS)
        .flatMap((field) => {
            const name = toFieldName(field.slug, names);
            if (names.has(name)) return [];
            names.add(name);
            return [{ field, name }];
        });
    const keys = toUniqueLiveColumnKeys(
        kept.map(({ field }) => toPylonCustomFieldApiName(field.slug)),
        taken.keys,
    );
    return kept.reduce<{
        columns: LiveCatalogColumn[];
        dimensions: LiveModelDimension[];
    }>(
        (result, { field, name }, index) => {
            const rule = CUSTOM_FIELD_RULES[field.type];
            const aiHint = [
                rule.isList
                    ? 'Several values are joined with commas; "is" keeps records with any of them.'
                    : '',
                rule.hasOptions ? describeOptions(field) : '',
            ]
                .filter(Boolean)
                .join(' ');
            return {
                columns: [
                    ...result.columns,
                    column({
                        key: keys[index],
                        vendorKey: toPylonCustomFieldApiName(field.slug),
                        type: rule.type,
                        filterOperators: rule.filterOperators,
                    }),
                ],
                dimensions: [
                    ...result.dimensions,
                    {
                        name,
                        column: keys[index],
                        label: field.label.trim() || field.slug,
                        description:
                            field.description?.trim() ||
                            `The ${field.label.trim() || field.slug} custom field in Pylon.`,
                        ...(aiHint ? { aiHint } : {}),
                    },
                ],
            };
        },
        { columns: [], dimensions: [] },
    );
};
