import {
    DimensionType,
    FilterOperator,
    getPylonCustomObjectSearchPath,
    isPylonCustomObjectType,
    ParameterError,
    PYLON_MAX_CUSTOM_OBJECT_TYPES,
    TooManyRequestsError,
    type PylonApiSource,
} from '@lightdash/common';
import { z } from 'zod';
import {
    dimension,
    toLiveModelName,
    type LiveDimensionDefinition,
    type LiveExploreDefinition,
    type LiveRuntime,
} from '../../sdk';

/** Custom object search reads at most 100 records a page. */
export const PYLON_CUSTOM_OBJECT_PAGE_SIZE = 100;

/**
 * The most records one custom object query reads: one fewer than the pages
 * a query may read, so reading every page detects truncation.
 */
export const getPylonCustomObjectMaxRows = (maxPages: number) =>
    PYLON_CUSTOM_OBJECT_PAGE_SIZE * maxPages - 1;

/** A custom field's API name: its slug under `custom_fields.`. */
const CUSTOM_FIELD_PREFIX = 'custom_fields.';

/** Custom field slugs; anything else would break API names. */
const CUSTOM_FIELD_SLUG = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;

const MAX_CUSTOM_FIELDS = 200;

export const toPylonCustomFieldApiName = (slug: string) =>
    `${CUSTOM_FIELD_PREFIX}${slug}`;

/** The custom field slug an API name reads, or null for a record field. */
export const readPylonCustomFieldSlug = (apiName: string): string | null =>
    apiName.startsWith(CUSTOM_FIELD_PREFIX)
        ? apiName.slice(CUSTOM_FIELD_PREFIX.length)
        : null;

/** Whether a column is a custom field a custom object request may ask for. */
export const isPylonCustomFieldColumn = (column: string) => {
    const slug = readPylonCustomFieldSlug(column);
    return slug !== null && CUSTOM_FIELD_SLUG.test(slug);
};

/** The fields every custom object record has, by API name. */
export const PYLON_CUSTOM_OBJECT_COLUMNS = [
    'id',
    'name',
    'account_id',
    'account_name',
    'created_at',
    'updated_at',
] as const;

/** Pylon's search names the account relation `account`. */
export const PYLON_CUSTOM_OBJECT_FILTER_FIELDS: Record<string, string> = {
    account_id: 'account',
};

const customFieldValueSchema = z
    .object({
        value: z.unknown().optional(),
        values: z.array(z.unknown()).nullable().optional(),
    })
    .passthrough();

export const pylonCustomObjectSchema = z.object({
    id: z.string(),
    name: z.string().nullable().optional(),
    created_at: z.string().nullable().optional(),
    updated_at: z.string().nullable().optional(),
    custom_fields: z
        .record(z.string(), customFieldValueSchema.nullable())
        .nullable()
        .optional(),
    relations: z
        .array(z.object({ object_id: z.string(), object_type: z.string() }))
        .nullable()
        .optional(),
});

export type PylonCustomObject = z.infer<typeof pylonCustomObjectSchema>;

/** The first account a record relates to. */
export const getPylonCustomObjectAccountId = (
    record: PylonCustomObject,
): string | null =>
    record.relations?.find(({ object_type: type }) => type === 'account')
        ?.object_id ?? null;

const toText = (value: unknown): string | null => {
    if (value === null || value === undefined || value === '') return null;
    return typeof value === 'string' ? value : JSON.stringify(value);
};

/** A custom field's value as text; several values join with commas. */
export const readPylonCustomFieldValue = (
    record: PylonCustomObject,
    slug: string,
): string | null => {
    const field = record.custom_fields?.[slug];
    if (!field) return null;
    if (field.values && field.values.length > 0) {
        const values = field.values.flatMap((value) => toText(value) ?? []);
        return values.length > 0 ? values.join(', ') : null;
    }
    return toText(field.value);
};

/** A custom object type and the custom fields a Refresh saw on its records. */
const customObjectSchema = z.object({
    type: z.string(),
    fields: z.array(z.string()),
});

export type PylonCustomObjectType = z.infer<typeof customObjectSchema>;

export const pylonCustomObjectsMetadataSchema = z.object({
    customObjects: z.array(customObjectSchema).catch([]),
});

export type PylonCustomObjectsMetadata = z.infer<
    typeof pylonCustomObjectsMetadataSchema
>;

const scanPageSchema = z.object({
    data: z.array(
        z.object({
            custom_fields: z
                .record(z.string(), z.unknown())
                .nullable()
                .optional(),
        }),
    ),
});

const unique = <T>(values: T[]) => [...new Set(values)];

/**
 * Reads one page of one custom object type and lists the custom fields its
 * records carry. Pylon has no field list, so fields seen at an earlier
 * Refresh stay, and a field shows once a record carries it.
 */
const scanCustomObjectType = async (
    runtime: LiveRuntime,
    type: string,
    previous: PylonCustomObjectType | undefined,
): Promise<PylonCustomObjectType> => {
    try {
        const { data } = await runtime.fetch(
            {
                method: 'POST',
                path: getPylonCustomObjectSearchPath(type),
                body: { limit: PYLON_CUSTOM_OBJECT_PAGE_SIZE },
            },
            scanPageSchema,
        );
        const seen = data.flatMap(({ custom_fields: fields }) =>
            Object.keys(fields ?? {}),
        );
        return {
            type,
            fields: unique([...(previous?.fields ?? []), ...seen])
                .filter((slug) => CUSTOM_FIELD_SLUG.test(slug))
                .slice(0, MAX_CUSTOM_FIELDS),
        };
    } catch (error) {
        if (error instanceof TooManyRequestsError) {
            throw error;
        }
        // Pylon can't list types, so a mistyped slug only shows here
        throw new ParameterError(
            `Pylon couldn't read the custom object type "${type}". ${
                error instanceof Error ? error.message : ''
            } Check the slug in Pylon's Settings, Account data, Objects, or remove it from this source.`.replace(
                /\s+/g,
                ' ',
            ),
        );
    }
};

/**
 * Reads each custom object type the source names, one call each. Any
 * failed call fails the Refresh, so the last good scan stays.
 */
export const scanPylonCustomObjects = async ({
    settings,
    runtime,
    previous,
}: {
    settings: PylonApiSource;
    runtime: LiveRuntime;
    previous: PylonCustomObjectsMetadata | null;
}): Promise<PylonCustomObjectsMetadata> => {
    const types = (settings.customObjectTypes ?? [])
        .filter(isPylonCustomObjectType)
        .slice(0, PYLON_MAX_CUSTOM_OBJECT_TYPES);
    const customObjects = await Promise.all(
        types.map((type) =>
            scanCustomObjectType(
                runtime,
                type,
                previous?.customObjects.find(
                    (scanned) => scanned.type === type,
                ),
            ),
        ),
    );
    return { customObjects };
};

/** "renewal_date" → "Renewal date". */
const toLabel = (slug: string) => {
    const words = slug.replace(/[_-]+/g, ' ').trim();
    return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * The field name of a custom field: its slug, unless that is a record
 * field's name or not a field name at all.
 */
const toFieldName = (slug: string) => {
    const name = slug.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    return /^[a-z]/.test(name) &&
        !PYLON_CUSTOM_OBJECT_COLUMNS.some((column) => column === name)
        ? name
        : `field_${name}`;
};

const CUSTOM_FIELD_HINT =
    'Values are the text Pylon stores: select fields show option slugs, and several values are joined with commas.';

const toCustomFieldDimensions = (
    fields: string[],
    filterOperators: FilterOperator[],
): LiveDimensionDefinition[] => {
    const taken = new Set<string>();
    return fields.flatMap((slug) => {
        const name = toFieldName(slug);
        if (taken.has(name)) return [];
        taken.add(name);
        return [
            dimension({
                name,
                apiName: toPylonCustomFieldApiName(slug),
                label: toLabel(slug),
                type: DimensionType.STRING,
                filterOperators,
                description: `The ${slug} custom field in Pylon.`,
                aiHint: CUSTOM_FIELD_HINT,
            }),
        ];
    });
};

/**
 * One custom object type's explore: the fields every record has, then one
 * per custom field a Refresh saw. Named for the type, unless that is a
 * fixed explore's name.
 */
export const toPylonCustomObjectExplore = (
    { type, fields }: PylonCustomObjectType,
    {
        reservedNames,
        maxRows,
        recordDimensions,
        customFieldFilters,
    }: {
        reservedNames: readonly string[];
        maxRows: number;
        recordDimensions: LiveDimensionDefinition[];
        customFieldFilters: FilterOperator[];
    },
): LiveExploreDefinition => {
    const modelName = toLiveModelName(type);
    const label = toLabel(type);
    return {
        name: reservedNames.includes(modelName)
            ? toLiveModelName(`custom_${modelName}`)
            : modelName,
        apiName: type,
        label,
        description: `${label} records in Pylon (a custom object type of the workspace), one row per record.`,
        aiHint: `Read live from Pylon custom object search, one row per record; a query reads at most ${maxRows.toLocaleString(
            'en-US',
        )} records. There are no metrics: count by aggregating rows. ${CUSTOM_FIELD_HINT} A custom field shows once a record carried it at a Refresh.`,
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        dimensions: [
            ...recordDimensions,
            ...toCustomFieldDimensions(fields, customFieldFilters),
        ],
        metrics: [],
    };
};
