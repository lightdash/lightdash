import {
    DimensionType,
    FilterOperator,
    TimeFrames,
    type ApiConnectorType,
} from '@lightdash/common';
import { type z } from 'zod';
import {
    column,
    defineLiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../../sdk';
import {
    pylonCustomFieldsMetadataSchema,
    scanPylonCustomFields,
    toPylonCustomFieldColumns,
    type PylonCustomFieldTable,
} from './customFields';
import {
    pylonCustomObjectsMetadataSchema,
    scanPylonCustomObjects,
    toPylonCustomObjectTable,
} from './customObjects';

/** Search takes a list of values per field, so "is" and "is not" take several. */
export const PYLON_VALUE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

export const PYLON_SET_FILTERS = [FilterOperator.NULL, FilterOperator.NOT_NULL];

export const PYLON_TEXT_FILTERS = [
    FilterOperator.INCLUDE,
    FilterOperator.NOT_INCLUDE,
];

export const PYLON_NUMBER_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.GREATER_THAN,
    FilterOperator.LESS_THAN,
];

export const PYLON_DATE_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.EQUALS,
    // Open-ended: the missing side is today or Pylon's first day
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

/**
 * Created time filters that are whole days at midnight: Pylon searches it by
 * creation day, so "after", "on or before", "equals" and "between" a moment
 * would split a day.
 */
export const PYLON_CREATED_TIME_FILTERS = [
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
];

const ISSUES_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'number',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'title',
        type: DimensionType.STRING,
        filterOperators: PYLON_TEXT_FILTERS,
    }),
    column({
        vendorKey: 'link',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'state',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'type',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'source',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'account_name',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'account_id',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_SET_FILTERS],
    }),
    column({
        vendorKey: 'assignee_email',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_SET_FILTERS],
    }),
    column({
        vendorKey: 'team_id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'tags',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'created_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
        // The day is its own grain, grouped with the coarser ones
        grain: { column: 'created_at', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'created_at_week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'created_at', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'created_at_month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'created_at', grain: TimeFrames.MONTH },
    }),
    column({
        vendorKey: 'updated_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
        // The day is its own grain, grouped with the coarser ones
        grain: { column: 'updated_at', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'updated_at_week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'updated_at', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'updated_at_month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'updated_at', grain: TimeFrames.MONTH },
    }),
    column({
        vendorKey: 'resolved_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
        // The day is its own grain, grouped with the coarser ones
        grain: { column: 'resolved_at', grain: TimeFrames.DAY },
    }),
    column({
        vendorKey: 'resolved_at_week',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'resolved_at', grain: TimeFrames.WEEK },
    }),
    column({
        vendorKey: 'resolved_at_month',
        type: DimensionType.DATE,
        filterOperators: [],
        grain: { column: 'resolved_at', grain: TimeFrames.MONTH },
    }),
    column({
        vendorKey: 'first_response_minutes',
        type: DimensionType.NUMBER,
        filterOperators: [
            FilterOperator.GREATER_THAN,
            FilterOperator.LESS_THAN,
        ],
    }),
    column({
        vendorKey: 'resolution_hours',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'touches',
        type: DimensionType.NUMBER,
        filterOperators: PYLON_NUMBER_FILTERS,
    }),
    column({
        vendorKey: 'csat_score',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'csat_comment',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'first_response_due',
        type: DimensionType.TIMESTAMP,
        filterOperators: [],
    }),
    column({
        vendorKey: 'first_response_breached',
        type: DimensionType.BOOLEAN,
        filterOperators: [],
    }),
    column({
        vendorKey: 'resolution_due',
        type: DimensionType.TIMESTAMP,
        filterOperators: [],
    }),
    column({
        vendorKey: 'resolution_breached',
        type: DimensionType.BOOLEAN,
        filterOperators: [],
    }),
    column({
        vendorKey: 'next_reply_due',
        type: DimensionType.TIMESTAMP,
        filterOperators: [],
    }),
    column({
        vendorKey: 'first_resolved_at',
        type: DimensionType.DATE,
        filterOperators: [],
    }),
    column({
        vendorKey: 'business_first_response_minutes',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'business_resolution_hours',
        type: DimensionType.NUMBER,
        filterOperators: [],
    }),
    column({
        vendorKey: 'created_time',
        type: DimensionType.TIMESTAMP,
        // Pylon searches by creation day: filters run as the Created range
        filterOperators: PYLON_CREATED_TIME_FILTERS,
    }),
    column({
        vendorKey: 'priority',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'linked_issue_sources',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'linked_issue_links',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
];

const ACCOUNTS_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'name',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'domain',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'type',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'owner_email',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'tags',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'created_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
    column({
        vendorKey: 'last_customer_activity_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
    column({
        vendorKey: 'last_vendor_activity_at',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
];

const CONTACTS_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'name',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'email',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'account_name',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'account_id',
        type: DimensionType.STRING,
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'portal_role',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
];

const toTable = (
    name: string,
    columns: LiveCatalogColumn[],
    dateRange: LiveCatalogTable['dateRange'] = null,
): LiveCatalogTable => ({
    name,
    maxDimensions: null,
    maxMetrics: null,
    dateRange,
    incompatible: [],
    columns,
});

const ISSUES_TABLE = toTable('issues', ISSUES_COLUMNS, {
    column: 'created_at',
    defaultDays: 30,
});
const ACCOUNTS_TABLE = toTable('accounts', ACCOUNTS_COLUMNS);
const CONTACTS_TABLE = toTable('contacts', CONTACTS_COLUMNS);

/** The tables every Pylon source has: issues, accounts and contacts, each read through its search. */
export const PYLON_TABLES: LiveCatalogTable[] = [
    ISSUES_TABLE,
    ACCOUNTS_TABLE,
    CONTACTS_TABLE,
];

/** The columns every custom object record has. */
const CUSTOM_OBJECT_RECORD_COLUMNS: LiveCatalogColumn[] = [
    column({
        vendorKey: 'id',
        label: 'ID',
        description: 'Pylon ID of the record.',
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'name',
        label: 'Name',
        description: 'Name of the record.',
        type: DimensionType.STRING,
        filterOperators: [...PYLON_VALUE_FILTERS, ...PYLON_TEXT_FILTERS],
    }),
    column({
        vendorKey: 'account_name',
        label: 'Account',
        description: 'Name of the customer account the record relates to.',
        derived: { from: 'account_id', as: 'name' },
        type: DimensionType.STRING,
        filterOperators: [],
    }),
    column({
        vendorKey: 'account_id',
        label: 'Account ID',
        description: 'Pylon ID of the customer account the record relates to.',
        type: DimensionType.STRING,
        // Pylon may accept "is empty" on the account relation without applying it
        filterOperators: PYLON_VALUE_FILTERS,
    }),
    column({
        vendorKey: 'created_at',
        label: 'Created',
        description: 'Day the record was created, in UTC.',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
    column({
        vendorKey: 'updated_at',
        label: 'Updated',
        description: 'Day the record last changed, in UTC.',
        type: DimensionType.DATE,
        filterOperators: PYLON_DATE_FILTERS,
    }),
];

const pylonMetadataSchema = pylonCustomObjectsMetadataSchema.extend({
    // Absent from scans stored before custom fields were read
    customFields: pylonCustomFieldsMetadataSchema.catch({}),
});

/**
 * What Pylon offers: issues, accounts and contacts with the workspace's
 * custom fields, and a table per custom object type the source names.
 * Pylon can't list those, so a Refresh reads the named ones.
 */
export const pylonCatalog = defineLiveCatalog<
    ApiConnectorType.PYLON,
    z.infer<typeof pylonMetadataSchema>
>({
    kind: 'records',
    tables: PYLON_TABLES,
    // The custom fields of issues, accounts and contacts, then the named
    // custom object types
    scan: async ({ settings, runtime, previous }) => ({
        customFields: await scanPylonCustomFields(runtime),
        ...(await scanPylonCustomObjects({ settings, runtime, previous })),
    }),
    metadata: pylonMetadataSchema,
    extend: ({ customObjects, customFields = {} }) => ({
        columns: Object.fromEntries(
            PYLON_TABLES.map((table) => [
                table.name,
                toPylonCustomFieldColumns(
                    table,
                    customFields[table.name as PylonCustomFieldTable],
                ),
            ]),
        ),
        tables: customObjects.map((customObject) =>
            toPylonCustomObjectTable(customObject, {
                reservedNames: PYLON_TABLES.map(({ name }) => name),
                recordColumns: CUSTOM_OBJECT_RECORD_COLUMNS,
                customFieldFilters: PYLON_VALUE_FILTERS,
            }),
        ),
    }),
});
