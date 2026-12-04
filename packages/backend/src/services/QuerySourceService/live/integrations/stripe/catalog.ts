import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
} from '@lightdash/common';
import {
    ADDITIVE,
    column,
    defineLiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
} from '../../sdk';
import { STRIPE_COUNT_REASON } from './api';

// Charges, customers, invoices and subscriptions are read with Stripe's
// Search API, which matches each field one way: tokens and most text exactly,
// customer email, name and phone also by substring (3 characters or more),
// dates by range. Clauses all match. Refunds, disputes and balance
// transactions can only be listed, by date and a few ids. Amounts come in
// the currency's whole units.
//
// Every field also exists as a column of Stripe's analytical dataset (the
// tables Sigma and the Queries API read), so the same explores can move
// there without breaking saved charts. Keep it that way when adding fields.

/** Search tokens and exact text, and list ids: one value, equal or not. */
export const STRIPE_TOKEN_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
];

/** Customer email, name and phone also match a substring of 3 or more characters. */
export const STRIPE_TEXT_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.NOT_EQUALS,
    FilterOperator.INCLUDE,
];

/** List endpoints filter by an id or type only when it equals one value. */
export const STRIPE_LIST_FILTERS = [FilterOperator.EQUALS];

export const STRIPE_BOOLEAN_FILTERS = [FilterOperator.EQUALS];

/** Whole UTC days. */
export const STRIPE_DATE_FILTERS = [
    FilterOperator.EQUALS,
    FilterOperator.IN_THE_PAST,
    FilterOperator.IN_THE_CURRENT,
    FilterOperator.IN_BETWEEN,
    FilterOperator.GREATER_THAN,
    FilterOperator.GREATER_THAN_OR_EQUAL,
    FilterOperator.LESS_THAN,
    FilterOperator.LESS_THAN_OR_EQUAL,
];

/** Every object's Stripe ID. */
const ID_COLUMN = column({
    vendorKey: 'id',
    type: DimensionType.STRING,
    filterOperators: [],
});

const CREATED_COLUMN = column({
    vendorKey: 'created',
    type: DimensionType.TIMESTAMP,
    filterOperators: STRIPE_DATE_FILTERS,
});

/** A searchable object's table: its columns, then Stripe search's total, which no column can split. */
const toSearchTable = (
    name: string,
    columns: LiveCatalogColumn[],
): LiveCatalogTable => ({
    name,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [
        {
            columns: ['total_count'],
            with: columns.map(({ key }) => key),
            reason: STRIPE_COUNT_REASON,
            selectedOnly: true,
        },
    ],
    columns: [
        ...columns,
        column({
            vendorKey: 'total_count',
            type: DimensionType.NUMBER,
            filterOperators: [],
            // A count over disjoint filters adds up
            regroup: ADDITIVE,
        }),
    ],
});

/** A listed object's table: no total, no rules. */
const toListTable = (
    name: string,
    columns: LiveCatalogColumn[],
): LiveCatalogTable => ({
    name,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    columns,
});

/** What Stripe offers: four searchable objects, then three listed ones. */
export const STRIPE_TABLES: LiveCatalogTable[] = [
    toSearchTable('charges', [
        ID_COLUMN,
        CREATED_COLUMN,
        column({
            vendorKey: 'amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'amount_refunded',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'currency',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'status',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'paid',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
        }),
        column({
            vendorKey: 'captured',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
        }),
        column({
            vendorKey: 'refunded',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
        }),
        column({
            vendorKey: 'disputed',
            type: DimensionType.BOOLEAN,
            filterOperators: STRIPE_BOOLEAN_FILTERS,
        }),
        column({
            vendorKey: 'customer',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'payment_intent',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'description',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'failure_code',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'failure_message',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'outcome.type',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'outcome.reason',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'outcome.risk_level',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'payment_method_details.type',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'payment_method_details.card.brand',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'payment_method_details.card.country',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'receipt_email',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
    ]),
    toSearchTable('customers', [
        ID_COLUMN,
        CREATED_COLUMN,
        column({
            vendorKey: 'email',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TEXT_FILTERS,
        }),
        column({
            vendorKey: 'name',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TEXT_FILTERS,
        }),
        column({
            vendorKey: 'phone',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TEXT_FILTERS,
        }),
        column({
            vendorKey: 'description',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'currency',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'balance',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'delinquent',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
        }),
        column({
            vendorKey: 'address.country',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
    ]),
    toSearchTable('invoices', [
        ID_COLUMN,
        column({
            vendorKey: 'number',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        CREATED_COLUMN,
        column({
            vendorKey: 'status',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'currency',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'customer',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'customer_email',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'customer_name',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'parent.subscription_details.subscription',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'billing_reason',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'collection_method',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'subtotal',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'total',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'amount_due',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'amount_paid',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'amount_remaining',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'attempt_count',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'due_date',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'status_transitions.paid_at',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'period_start',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'period_end',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
    ]),
    toSearchTable('subscriptions', [
        ID_COLUMN,
        CREATED_COLUMN,
        column({
            vendorKey: 'status',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
        }),
        column({
            vendorKey: 'customer',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'currency',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'collection_method',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'start_date',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'trial_start',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'trial_end',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'cancel_at_period_end',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
        }),
        column({
            vendorKey: 'canceled_at',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
        }),
        column({
            vendorKey: 'ended_at',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'cancellation_details.reason',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'latest_invoice',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'plan.id',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
    ]),
    toListTable('refunds', [
        ID_COLUMN,
        CREATED_COLUMN,
        column({
            vendorKey: 'amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'currency',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'status',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'reason',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'charge',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
        }),
        column({
            vendorKey: 'payment_intent',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
        }),
    ]),
    toListTable('disputes', [
        ID_COLUMN,
        CREATED_COLUMN,
        column({
            vendorKey: 'amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'currency',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'status',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'reason',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'evidence_details.due_by',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'is_charge_refundable',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
        }),
        column({
            vendorKey: 'payment_method_details.card.brand',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'charge',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
        }),
        column({
            vendorKey: 'payment_intent',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
        }),
    ]),
    toListTable('balance_transactions', [
        ID_COLUMN,
        CREATED_COLUMN,
        column({
            vendorKey: 'available_on',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
        }),
        column({
            vendorKey: 'amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'fee',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'net',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
        column({
            vendorKey: 'currency',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
        }),
        column({
            vendorKey: 'type',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
        }),
        column({
            vendorKey: 'reporting_category',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'status',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'description',
            type: DimensionType.STRING,
            filterOperators: [],
        }),
        column({
            vendorKey: 'source',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
        }),
        column({
            vendorKey: 'exchange_rate',
            type: DimensionType.NUMBER,
            filterOperators: [],
        }),
    ]),
];

export const stripeCatalog = defineLiveCatalog<ApiConnectorType.STRIPE>({
    kind: 'records',
    tables: STRIPE_TABLES,
});
