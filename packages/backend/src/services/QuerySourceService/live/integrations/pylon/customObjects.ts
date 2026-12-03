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
    column,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveRuntime,
} from '../../sdk';
import {
    isPylonCustomFieldSlug,
    pylonCustomFieldsSchema,
    toPylonCustomFieldApiName,
} from './customFields';

/** Custom object search reads at most 100 records a page. */
export const PYLON_CUSTOM_OBJECT_PAGE_SIZE = 100;

/**
 * The most records one custom object query reads: one fewer than the pages
 * a query may read, so reading every page detects truncation.
 */
export const getPylonCustomObjectMaxRows = (maxPages: number) =>
    PYLON_CUSTOM_OBJECT_PAGE_SIZE * maxPages - 1;

const MAX_CUSTOM_FIELDS = 200;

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

export const pylonCustomObjectSchema = z.object({
    id: z.string(),
    name: z.string().nullable().optional(),
    created_at: z.string().nullable().optional(),
    updated_at: z.string().nullable().optional(),
    custom_fields: pylonCustomFieldsSchema,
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
                .filter(isPylonCustomFieldSlug)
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

/**
 * The name of a custom field of a custom object: its slug in lower case
 * with `_` for other characters, prefixed when that is a record field's
 * name or doesn't start with a letter.
 */
export const toPylonCustomObjectFieldName = (slug: string) => {
    const name = slug.toLowerCase().replace(/[^a-z0-9_]+/g, '_');
    return /^[a-z]/.test(name) &&
        !PYLON_CUSTOM_OBJECT_COLUMNS.some((record) => record === name)
        ? name
        : `field_${name}`;
};

/**
 * One custom object type's table: the columns every record has, then one
 * per custom field a Refresh saw, keyed from its API name after those and
 * left out when an earlier field has its name. Named for the type, unless
 * that is a declared table's name.
 */
export const toPylonCustomObjectTable = (
    { type, fields }: PylonCustomObjectType,
    {
        reservedNames,
        recordColumns,
        customFieldFilters,
    }: {
        reservedNames: readonly string[];
        /** The columns every record has. */
        recordColumns: LiveCatalogColumn[];
        customFieldFilters: FilterOperator[];
    },
): LiveCatalogTable => {
    const tableName = toLiveModelName(type);
    const names = new Set<string>();
    const kept = fields.filter((slug) => {
        const name = toPylonCustomObjectFieldName(slug);
        if (names.has(name)) return false;
        names.add(name);
        return true;
    });
    const keys = toUniqueLiveColumnKeys(
        kept.map(toPylonCustomFieldApiName),
        recordColumns.map(({ key }) => key),
    );
    return {
        name: reservedNames.includes(tableName)
            ? toLiveModelName(`custom_${tableName}`)
            : tableName,
        apiName: type,
        maxDimensions: null,
        maxMetrics: null,
        dateRange: null,
        incompatible: [],
        columns: [
            ...recordColumns,
            ...kept.map((slug, index) =>
                column({
                    key: keys[index],
                    vendorKey: toPylonCustomFieldApiName(slug),
                    type: DimensionType.STRING,
                    filterOperators: customFieldFilters,
                }),
            ),
        ],
    };
};
