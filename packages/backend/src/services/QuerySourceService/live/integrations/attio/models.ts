import {
    buildLiveExploreDefinition,
    buildLiveExploreDefinitions,
    toLiveColumnKey,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveExploreDefinition,
    type LiveModelDimension,
    type LiveModels,
} from '../../sdk';
import { ATTIO_MAX_RECORDS } from './api';
import {
    ATTIO_TABLES,
    parseAttioApiName,
    toAttioAttributeColumns,
    toAttioObjectTable,
    type AttioValueProperty,
} from './catalog';

const ATTIO_RECORDS_HINT = `Read live, one row per record; a query lists at most ${ATTIO_MAX_RECORDS.toLocaleString('en-US')} records. There is no Count metric: count or sum by aggregating rows in the query. Multi-select attributes join several values with commas. Owner name fields are empty when the access token lacks the user_management:read scope.`;

/** The record's ID, link and creation day, as every object's model names them. */
const RECORD_DIMENSIONS: LiveModelDimension[] = [
    {
        column: 'record_id',
        label: 'Record ID',
        description: "Attio's ID for the record.",
    },
    {
        column: 'web_url',
        label: 'URL',
        description: 'Link to open the record in Attio.',
    },
    {
        column: 'created_at',
        label: 'Created',
        description: 'Day the record was created, in UTC.',
    },
];

/** A default model of one Attio object's records, with the fields every record has. */
const toAttioObjectModel = ({
    name,
    label,
    description,
}: Pick<
    LiveDefaultModel,
    'name' | 'label' | 'description'
>): LiveDefaultModel => ({
    name,
    table: name,
    label,
    description,
    aiHint: ATTIO_RECORDS_HINT,
    dimensions: RECORD_DIMENSIONS,
    metrics: [],
});

/** Companies first: an integration's first explore is its main one. */
export const ATTIO_MODELS: LiveDefaultModel[] = [
    toAttioObjectModel({
        name: 'companies',
        label: 'Companies',
        description:
            'Company records in Attio, one row per company, with their attributes.',
    }),
    toAttioObjectModel({
        name: 'people',
        label: 'People',
        description:
            'People records in Attio, one row per person, with their attributes.',
    }),
    toAttioObjectModel({
        name: 'deals',
        label: 'Deals',
        description:
            'Deal records in Attio, one row per deal, with their attributes.',
    }),
    toAttioObjectModel({
        name: 'users',
        label: 'Users',
        description:
            "User records in Attio (users of your product, from Attio's Users object), one row per user, with their attributes.",
    }),
    toAttioObjectModel({
        name: 'workspaces',
        label: 'Workspaces',
        description:
            "Workspace records in Attio (your product's customer workspaces, from Attio's Workspaces object), one row per workspace, with their attributes.",
    }),
];

export const ATTIO_EXPLORES = buildLiveExploreDefinitions(
    { tables: ATTIO_TABLES },
    ATTIO_MODELS,
);

export const [
    ATTIO_COMPANIES_EXPLORE,
    ATTIO_PEOPLE_EXPLORE,
    ATTIO_DEALS_EXPLORE,
    ATTIO_USERS_EXPLORE,
    ATTIO_WORKSPACES_EXPLORE,
] = ATTIO_EXPLORES;

/**
 * How the field of a derived column is named and worded, by the property
 * the column reads. Its name ends in `__<suffix>`, which real slugs can't
 * take.
 */
type AttioDerivedField = {
    suffix: string;
    label: (title: string) => string;
    description: (title: string) => string;
    /** Guidance only the AI agent reads. */
    aiHint?: string;
};

const DERIVED_FIELDS: Partial<Record<AttioValueProperty, AttioDerivedField>> = {
    active_from: {
        suffix: 'entered_at',
        label: (title) => `${title} entered at`,
        description: (title) =>
            `When the record moved into its current ${title} value, in UTC.`,
    },
    member_name: {
        suffix: 'name',
        label: (title) => `${title} name`,
        description: (title) => `Name of the workspace member in ${title}.`,
        aiHint: 'Empty when the access token lacks the user_management:read scope, or when the actor is not a workspace member.',
    },
};

const MULTISELECT_HINT =
    'Multi-select attribute: values are joined with commas.';

/**
 * Names attribute fields can't take: declared fields, and fields of earlier
 * versions (created_at grains, count, total_*) that saved charts may still
 * name.
 */
const RESERVED_NAMES = new Set([
    // Every object's explore has the same declared fields
    ...ATTIO_COMPANIES_EXPLORE.dimensions.map(({ name }) => name),
    'created_at_week',
    'created_at_month',
    'created_at_year',
    'count',
]);

/** Name endings derived fields use, which attribute fields can't take. */
const DERIVED_SUFFIXES = Object.values(DERIVED_FIELDS).map(
    ({ suffix }) => `__${suffix}`,
);

/**
 * The field name of an attribute. It depends on the slug alone, so it never
 * changes as attributes come and go. A slug ending like a derived field
 * (`stage__entered_at`) is prefixed so the two can't collide.
 */
const toDimensionName = (slug: string) =>
    RESERVED_NAMES.has(slug) ||
    slug.startsWith('total_') ||
    DERIVED_SUFFIXES.some((suffix) => slug.endsWith(suffix))
        ? `attribute_${slug}`
        : slug;

/**
 * The dimension of one attribute column: named by the attribute's slug,
 * labelled by its title and described as Attio has it. A derived column's
 * is named and worded after its attribute, and a system column's starts
 * off.
 */
const toAttioAttributeDimension = (
    col: LiveCatalogColumn,
): LiveModelDimension => {
    const { slug, property } = parseAttioApiName(col.vendorKey);
    const name = toDimensionName(slug);
    const title = col.label ?? slug;
    const derived = property ? DERIVED_FIELDS[property] : undefined;
    const aiHint = [
        col.facts?.multiselect ? MULTISELECT_HINT : '',
        derived?.aiHint ?? '',
    ]
        .filter(Boolean)
        .join(' ');
    return {
        ...(derived
            ? {
                  name: `${name}__${derived.suffix}`,
                  label: derived.label(title),
                  description: derived.description(title),
              }
            : {
                  name,
                  label: title,
                  description:
                      col.description ?? `The ${title} attribute in Attio.`,
              }),
        ...(aiHint ? { aiHint } : {}),
        column: col.key,
        ...(col.system ? { onByDefault: false } : {}),
    };
};

/** A dimension per attribute column: the columns that state a vendor type. */
const toAttioAttributeDimensions = (
    columns: readonly LiveCatalogColumn[],
): LiveModelDimension[] =>
    columns
        .filter(({ vendorType }) => vendorType !== undefined)
        .map(toAttioAttributeDimension);

/**
 * Adds a dimension per attribute of the object (see
 * `toAttioAttributeColumns`). Unknown types and unreadable lists add nothing.
 */
export const withAttioAttributeFields = <D extends LiveExploreDefinition>(
    definition: D,
    attributes: unknown,
): D => {
    const columns = toAttioAttributeColumns(
        attributes,
        [...definition.dimensions, ...definition.metrics].map(
            (field) => field.column ?? toLiveColumnKey(field.apiName),
        ),
    );
    if (columns.length === 0) {
        return definition;
    }
    const tableName = definition.table ?? definition.name;
    const { dimensions } = buildLiveExploreDefinition(
        { ...toAttioObjectTable(tableName), columns },
        {
            name: definition.name,
            table: tableName,
            label: definition.label,
            description: definition.description,
            dimensions: toAttioAttributeDimensions(columns),
            metrics: [],
        },
    );
    return {
        ...definition,
        dimensions: [...definition.dimensions, ...dimensions],
    };
};

/**
 * One custom object's model: the fields every record has, then one per
 * attribute. It starts off, and reference ids start hidden, as on the
 * standard objects.
 */
const toAttioCustomObjectModel = (
    table: LiveCatalogTable,
): LiveDefaultModel => {
    const label = table.label ?? table.name;
    const singular = String(table.facts?.singular ?? label);
    const model = toAttioObjectModel({
        name: table.name,
        label,
        description: `${label} records in Attio (a custom object of the workspace), one row per ${singular.toLowerCase()}, with their attributes.`,
    });
    return {
        ...model,
        onByDefault: false,
        dimensions: [
            ...model.dimensions,
            ...toAttioAttributeDimensions(table.columns),
        ],
    };
};

/**
 * The standard objects' models, each gaining a dimension per attribute the
 * workspace has, then one model per custom object.
 */
export const attioModels: LiveModels = {
    declared: ATTIO_MODELS,
    toModel: toAttioCustomObjectModel,
    toFields: ({ columns }) => ({
        dimensions: toAttioAttributeDimensions(columns),
    }),
};
