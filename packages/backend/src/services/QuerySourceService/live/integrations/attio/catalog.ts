import {
    ATTIO_OBJECTS,
    ATTIO_OBJECTS_PATH,
    DimensionType,
    FilterOperator,
    getAttioAttributesPath,
    ParameterError,
    type ApiConnectorType,
    type AttioObject,
} from '@lightdash/common';
import { z } from 'zod';
import {
    column,
    defineLiveCatalog,
    toLiveModelName,
    toUniqueLiveColumnKeys,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveRuntime,
} from '../../sdk';
import { AttioObjectAccessError } from './api';

export const ATTIO_TEXT_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
    FilterOperator.STARTS_WITH,
    FilterOperator.ENDS_WITH,
];

export const ATTIO_NUMBER_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
    FilterOperator.IN_BETWEEN,
];

export const ATTIO_DATE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

/** Select and status options match by title, exactly. */
export const ATTIO_CHOICE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const ATTIO_BOOLEAN_FILTERS = [FilterOperator.EQUALS];

/** The columns every object's table has: the record's ID, link and creation day. */
const RECORD_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'record_id',
        label: 'Record ID',
        description: "Attio's ID for the record.",
        type: DimensionType.STRING,
        filterOperators: ATTIO_CHOICE_FILTERS,
    }),
    column({
        vendorKey: 'web_url',
        label: 'URL',
        description: 'Link to open the record in Attio.',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'created_at',
        label: 'Created',
        description: 'Day the record was created, in UTC.',
        type: DimensionType.DATE,
        filterOperators: ATTIO_DATE_FILTERS,
    }),
];

/** One object's table, read through Attio's records query. */
export const toAttioObjectTable = (
    name: string,
    apiName?: string,
): LiveCatalogTable => ({
    name,
    ...(apiName !== undefined ? { apiName } : {}),
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    columns: RECORD_COLUMNS,
});

/** The tables every Attio source has: each standard object's records. */
export const ATTIO_TABLES: LiveCatalogTable[] = ATTIO_OBJECTS.map((object) =>
    toAttioObjectTable(object),
);

/**
 * How Lightdash reads, filters and sorts one Attio attribute type. A field's
 * API name is the attribute's slug, then `.<property>` when the value keeps
 * what we read in a property of its own (`name.full_name`); compile and run
 * read the property back from the API name.
 */
type AttioAttributeRule = {
    type: DimensionType;
    /** The property of each value to read, when it isn't `value`. */
    property?: AttioValueProperty;
    filterOperators: FilterOperator[];
    /** Attio sorts it itself; the rest is sorted after reading. */
    sortable: boolean;
    /** Ids nobody reads: the column is a system one. */
    system: boolean;
};

export type AttioValueProperty =
    | 'currency_value'
    | 'option'
    | 'status'
    | 'full_name'
    | 'email_address'
    | 'domain'
    | 'original_phone_number'
    | 'address'
    | 'target_record_id'
    | 'referenced_actor_id'
    | 'interacted_at'
    // Named only when the slug alone is a declared field (`web_url.value`)
    | 'value'
    // Derived: when the current status value started, and an owner's name
    | 'active_from'
    | 'member_name';

const rule = (
    type: DimensionType,
    overrides: Partial<AttioAttributeRule> = {},
): AttioAttributeRule => ({
    type,
    filterOperators: [],
    sortable: false,
    system: false,
    ...overrides,
});

/** Every attribute type Attio documents; any other type isn't scanned. */
export const ATTIO_ATTRIBUTE_RULES: Record<string, AttioAttributeRule> = {
    text: rule(DimensionType.STRING, {
        filterOperators: ATTIO_TEXT_FILTERS,
        sortable: true,
    }),
    number: rule(DimensionType.NUMBER, {
        filterOperators: ATTIO_NUMBER_FILTERS,
        sortable: true,
    }),
    rating: rule(DimensionType.NUMBER, {
        filterOperators: ATTIO_NUMBER_FILTERS,
        sortable: true,
    }),
    currency: rule(DimensionType.NUMBER, {
        property: 'currency_value',
        filterOperators: ATTIO_NUMBER_FILTERS,
        sortable: true,
    }),
    date: rule(DimensionType.DATE, {
        filterOperators: ATTIO_DATE_FILTERS,
        sortable: true,
    }),
    timestamp: rule(DimensionType.TIMESTAMP, {
        filterOperators: ATTIO_DATE_FILTERS,
        sortable: true,
    }),
    checkbox: rule(DimensionType.BOOLEAN, {
        filterOperators: ATTIO_BOOLEAN_FILTERS,
        sortable: true,
    }),
    select: rule(DimensionType.STRING, {
        property: 'option',
        filterOperators: ATTIO_CHOICE_FILTERS,
    }),
    status: rule(DimensionType.STRING, {
        property: 'status',
        filterOperators: ATTIO_CHOICE_FILTERS,
    }),
    'personal-name': rule(DimensionType.STRING, {
        property: 'full_name',
        filterOperators: ATTIO_TEXT_FILTERS,
        sortable: true,
    }),
    'email-address': rule(DimensionType.STRING, {
        property: 'email_address',
        filterOperators: ATTIO_TEXT_FILTERS,
    }),
    domain: rule(DimensionType.STRING, {
        property: 'domain',
        filterOperators: ATTIO_TEXT_FILTERS,
    }),
    'phone-number': rule(DimensionType.STRING, {
        property: 'original_phone_number',
    }),
    location: rule(DimensionType.STRING, { property: 'address' }),
    'record-reference': rule(DimensionType.STRING, {
        property: 'target_record_id',
        system: true,
    }),
    'actor-reference': rule(DimensionType.STRING, {
        property: 'referenced_actor_id',
        system: true,
    }),
    interaction: rule(DimensionType.TIMESTAMP, {
        property: 'interacted_at',
    }),
};

/**
 * A column an attribute type adds next to its own, read from the same
 * values: what it is of the attribute, and how it is labelled and
 * described after the attribute's title.
 */
type AttioDerivedColumn = {
    type: DimensionType;
    property: AttioValueProperty;
    as: string;
    label: (title: string) => string;
    description: (title: string) => string;
};

export const ATTIO_DERIVED_COLUMNS: Record<string, AttioDerivedColumn[]> = {
    status: [
        {
            type: DimensionType.TIMESTAMP,
            property: 'active_from',
            as: 'entered_at',
            label: (title) => `${title} entered at`,
            description: (title) =>
                `When the record moved into its current ${title} value, in UTC.`,
        },
    ],
    'actor-reference': [
        {
            type: DimensionType.STRING,
            property: 'member_name',
            as: 'name',
            label: (title) => `${title} name`,
            description: (title) => `Name of the workspace member in ${title}.`,
        },
    ],
};

const SYSTEM_PROPERTIES: ReadonlySet<string> = new Set(
    Object.values(ATTIO_ATTRIBUTE_RULES).flatMap(({ property, system }) =>
        system && property ? [property] : [],
    ),
);

/** An attribute's slug and the property of its values that a field reads. */
export const parseAttioApiName = (
    apiName: string,
): { slug: string; property: AttioValueProperty | null } => {
    const [slug, property] = apiName.split('.');
    return {
        slug,
        property: (property as AttioValueProperty | undefined) ?? null,
    };
};

export const toAttioApiName = (slug: string, property?: AttioValueProperty) =>
    property ? `${slug}.${property}` : slug;

export const isAttioSystemField = (apiName: string) => {
    const { property } = parseAttioApiName(apiName);
    return property !== null && SYSTEM_PROPERTIES.has(property);
};

/** Properties whose filters use Attio's shorthand, matching an option's title. */
export const isAttioChoiceProperty = (property: AttioValueProperty | null) =>
    property === 'option' || property === 'status';

/** Properties Attio sorts by as the sort's `field`. */
export const ATTIO_SORT_FIELDS: ReadonlySet<AttioValueProperty> = new Set([
    'currency_value',
    'full_name',
]);

/** Attributes the declared fields already read. */
const RECORD_SLUGS = new Set(['record_id', 'created_at']);

/**
 * Declared fields that are no attribute. An attribute with the same slug
 * names its value, or its API name would read the declared field.
 */
const DECLARED_ONLY_SLUGS = new Set(['web_url']);

const MAX_SCANNED_ATTRIBUTES = 300;

// Slugs are lowercase snake case; anything else would break API names
const ATTIO_SLUG = /^[a-z0-9_]+$/;

/** An object's slug, as a records query names it. */
export const ATTIO_OBJECT_SLUG = /^[a-z][a-z0-9_]*$/;

/** The object an explore definition reads. */
export const toAttioObject = (definitionName: string): AttioObject => {
    const object = ATTIO_OBJECTS.find(
        (candidate) => candidate === definitionName,
    );
    if (!object) {
        // A source last built when it read one object, before a refresh
        throw new ParameterError(
            "This Attio table is from before one source read every object. Refresh the source's fields in Live sources, then use its Companies, People, Deals, Users or Workspaces table.",
        );
    }
    return object;
};

/** One object's attribute list from a scan; anything else reads as none. */
export const readAttioAttributes = (
    scanned: unknown,
    object: AttioObject,
): unknown =>
    scanned !== null &&
    typeof scanned === 'object' &&
    Object.hasOwn(scanned, object)
        ? (scanned as Record<string, unknown>)[object]
        : undefined;

const attributesSchema = z.object({
    data: z.array(
        z.object({
            api_slug: z.string(),
            title: z.string(),
            description: z.string().nullable().optional(),
            type: z.string(),
            is_archived: z.boolean().optional(),
            is_multiselect: z.boolean().optional(),
        }),
    ),
});

/**
 * A column per attribute of the object, plus the derived ones its type
 * adds. An attribute's column has its title as its label, its description
 * and its type as its vendor type; a derived column is labelled and
 * described after the attribute and names its column. Both say when the
 * attribute holds several values. Column keys come from the API names,
 * after the `taken` ones. Unknown types and unreadable lists add nothing.
 */
export const toAttioAttributeColumns = (
    attributes: unknown,
    taken: Iterable<string> = [],
): LiveCatalogColumn[] => {
    const parsed = attributesSchema.safeParse(attributes);
    if (!parsed.success) {
        return [];
    }
    const scanned = parsed.data.data
        .filter(
            ({ api_slug: slug, type, is_archived: isArchived }) =>
                !isArchived &&
                ATTIO_SLUG.test(slug) &&
                !RECORD_SLUGS.has(slug) &&
                Object.hasOwn(ATTIO_ATTRIBUTE_RULES, type),
        )
        .slice(0, MAX_SCANNED_ATTRIBUTES);
    const columns = scanned.flatMap(
        ({
            api_slug: slug,
            title,
            description,
            type,
            is_multiselect: isMultiselect,
        }) => {
            const attributeRule = ATTIO_ATTRIBUTE_RULES[type];
            const label = title.trim() || slug;
            const shared = {
                vendorType: type,
                multiple: isMultiselect || undefined,
            };
            const isRenamed =
                attributeRule.property === undefined &&
                DECLARED_ONLY_SLUGS.has(slug);
            const vendorKey = toAttioApiName(
                slug,
                isRenamed ? 'value' : attributeRule.property,
            );
            return [
                {
                    ...shared,
                    vendorKey,
                    label,
                    description:
                        description?.trim() ||
                        `The ${label} attribute in Attio.`,
                    system: attributeRule.system || undefined,
                    type: attributeRule.type,
                    // Filters name the slug alone, which Attio has; ours doesn't
                    filterOperators: isRenamed
                        ? []
                        : attributeRule.filterOperators,
                    derivedFrom: undefined,
                },
                ...(ATTIO_DERIVED_COLUMNS[type] ?? []).map((derived) => ({
                    ...shared,
                    vendorKey: toAttioApiName(slug, derived.property),
                    label: derived.label(label),
                    description: derived.description(label),
                    type: derived.type,
                    filterOperators: [],
                    derivedFrom: { vendorKey, as: derived.as },
                })),
            ];
        },
    );
    const keys = toUniqueLiveColumnKeys(
        columns.map(({ vendorKey }) => vendorKey),
        taken,
    );
    const keyOf = new Map(
        columns.map(({ vendorKey }, index) => [vendorKey, keys[index]]),
    );
    return columns.map(({ derivedFrom, ...scannedColumn }, index) =>
        column({
            ...scannedColumn,
            key: keys[index],
            derived: derivedFrom && {
                from: keyOf.get(derivedFrom.vendorKey) ?? keys[index],
                as: derivedFrom.as,
            },
        }),
    );
};

const objectsSchema = z.object({
    data: z.array(
        z.object({
            api_slug: z.string().nullable(),
            plural_noun: z.string().nullable().optional(),
        }),
    ),
});

/** A custom object of the workspace, as a Refresh stores it. */
const customObjectSchema = z.object({
    slug: z.string(),
    label: z.string(),
});

type AttioCustomObject = z.infer<typeof customObjectSchema>;

/** Custom objects a Refresh reads, each one call for its attributes. */
const MAX_CUSTOM_OBJECTS = 50;

const isStandardObject = (slug: string) =>
    ATTIO_OBJECTS.some((object) => object === slug);

/**
 * The workspace's custom objects: every object that isn't a standard one.
 * A token without object_configuration:read reads none, so the standard
 * objects still build.
 */
const scanAttioCustomObjects = async (
    runtime: LiveRuntime,
): Promise<AttioCustomObject[]> => {
    try {
        const { data } = await runtime.fetch(
            { method: 'GET', path: ATTIO_OBJECTS_PATH, body: undefined },
            objectsSchema,
        );
        return data
            .flatMap(
                ({
                    api_slug: slug,
                    plural_noun: plural,
                }): AttioCustomObject[] =>
                    slug &&
                    ATTIO_OBJECT_SLUG.test(slug) &&
                    !isStandardObject(slug)
                        ? [{ slug, label: plural?.trim() || slug }]
                        : [],
            )
            .slice(0, MAX_CUSTOM_OBJECTS);
    } catch (error) {
        if (error instanceof AttioObjectAccessError) {
            return [];
        }
        throw error;
    }
};

/**
 * Reads the workspace's custom objects, then each object's attributes,
 * which become its explore's fields. A standard object the token can't
 * read, or the workspace lacks, keeps its declared fields, and such a
 * custom object is left out; any other failed call, such as
 * a throttled one, fails the scan so the last good scan stays.
 */
export const scanAttioAttributes = async ({
    runtime,
}: {
    runtime: LiveRuntime;
}): Promise<unknown> => {
    const customObjects = await scanAttioCustomObjects(runtime);
    const slugs = [...ATTIO_OBJECTS, ...customObjects.map(({ slug }) => slug)];
    const results = await Promise.allSettled(
        slugs.map((object) =>
            runtime.fetch(
                {
                    method: 'GET',
                    path: getAttioAttributesPath(object),
                    body: undefined,
                },
                z.unknown(),
            ),
        ),
    );
    const failed = results.flatMap((result) =>
        result.status === 'rejected' ? [result.reason as unknown] : [],
    );
    const [unexpected] = failed.filter(
        (error) => !(error instanceof AttioObjectAccessError),
    );
    if (unexpected !== undefined) {
        throw unexpected;
    }
    const read = slugs.flatMap((object, index) => {
        const result = results[index];
        return result.status === 'fulfilled' ? [[object, result.value]] : [];
    });
    if (read.length === 0) {
        throw failed[0];
    }
    const attributes = Object.fromEntries(read);
    return {
        attributes,
        // A custom object whose attributes the token can't read is left out
        customObjects: customObjects.filter(({ slug }) =>
            Object.hasOwn(attributes, slug),
        ),
    };
};

/**
 * One custom object's table, keyed by its slug and named by the core: the
 * columns every record has, then its attributes'. Its label is the
 * object's plural noun.
 */
export const toAttioCustomObjectTable = (
    object: AttioCustomObject,
    attributes: unknown,
): LiveCatalogTable => {
    const table = toAttioObjectTable(toLiveModelName(object.slug), object.slug);
    return {
        ...table,
        label: object.label,
        description: `${object.label} records in Attio (a custom object of the workspace), one row per record, with their attributes.`,
        columns: [
            ...table.columns,
            ...toAttioAttributeColumns(
                attributes,
                table.columns.map(({ key }) => key),
            ),
        ],
    };
};

const metadataSchema = z.object({
    attributes: z.record(
        z.string(),
        attributesSchema.optional().catch(undefined),
    ),
    customObjects: z.array(customObjectSchema).optional().catch(undefined),
});

/**
 * What Attio offers: each standard object's records, with the attributes
 * the workspace has as more columns, and a table per custom object.
 */
export const attioCatalog = defineLiveCatalog<
    ApiConnectorType.ATTIO,
    z.infer<typeof metadataSchema>
>({
    kind: 'records',
    tables: ATTIO_TABLES,
    scan: scanAttioAttributes,
    metadata: metadataSchema,
    extend: ({ attributes, customObjects = [] }) => ({
        columns: Object.fromEntries(
            ATTIO_TABLES.map((table) => [
                table.name,
                toAttioAttributeColumns(
                    readAttioAttributes(attributes, toAttioObject(table.name)),
                    table.columns.map(({ key }) => key),
                ),
            ]),
        ),
        tables: customObjects.map((object) =>
            toAttioCustomObjectTable(
                object,
                Object.hasOwn(attributes, object.slug)
                    ? attributes[object.slug]
                    : undefined,
            ),
        ),
    }),
});
