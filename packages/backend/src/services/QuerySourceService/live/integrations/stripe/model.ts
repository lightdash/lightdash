import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    MetricType,
} from '@lightdash/common';
import {
    ADDITIVE,
    buildLiveExploreDefinitions,
    column,
    defineLiveCatalogModel,
    type LiveCatalog,
    type LiveCatalogColumn,
    type LiveCatalogTable,
    type LiveDefaultModel,
    type LiveModel,
    type LiveModelMetric,
} from '../../sdk';
import {
    STRIPE_COUNT_REASON,
    STRIPE_MAX_CLAUSES,
    STRIPE_MAX_ROWS,
} from './api';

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
export const STRIPE_CATALOG: LiveCatalog = {
    kind: 'records',
    tables: [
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
    ],
};

const MAX_ROWS = STRIPE_MAX_ROWS.toLocaleString('en-US');
const SEARCH_HINT = `Read live from Stripe's Search API, one row per object, newest first; listing reads at most ${MAX_ROWS} records. Count is Stripe's search total for the filters (one call, any size) and cannot be split by any field: query Count alone with filters, or list records without Count. At most ${STRIPE_MAX_CLAUSES} filter clauses, and a date range counts as two. Search trails writes by under a minute. Amounts are in the currency's whole units; read them with Currency.`;
const LIST_HINT = `Read live from Stripe's list API, one row per object, newest first; reads at most ${MAX_ROWS} records and has no Count. Amounts are in the currency's whole units; read them with Currency.`;

/** Stripe search's total, as Count. */
const toCountMetric = (objects: string): LiveModelMetric => ({
    name: 'count',
    column: 'total_count',
    label: 'Count',
    type: MetricType.NUMBER,
    description: `Number of ${objects} that match the filters.`,
    aiHint: "Stripe's search total: cannot be split by any field. Query it alone with filters, or list records without it.",
});

/** Charges first: an integration's first explore is its main one. */
export const STRIPE_MODELS: LiveDefaultModel[] = [
    {
        name: 'charges',
        table: 'charges',
        label: 'Charges',
        description:
            'Charges in Stripe, one row per payment attempt, with its outcome and card.',
        aiHint: `${SEARCH_HINT} Status is succeeded, pending or failed.`,
        dimensions: [
            {
                name: 'charge_id',
                column: 'id',
                label: 'Charge ID',
                description: "Stripe's ID for the charge, starting ch_.",
            },
            {
                name: 'created_at',
                column: 'created',
                label: 'Created',
                description: 'When the charge was created, in UTC.',
            },
            {
                column: 'amount',
                label: 'Amount',
                description: 'Amount charged, in the currency’s whole units.',
            },
            {
                column: 'amount_refunded',
                label: 'Amount refunded',
                description:
                    'Amount refunded so far, including partial refunds.',
            },
            {
                column: 'currency',
                label: 'Currency',
                description: 'Three-letter ISO code, lowercase, such as usd.',
            },
            {
                column: 'status',
                label: 'Status',
                description: 'succeeded, pending or failed.',
            },
            {
                column: 'paid',
                label: 'Paid',
                description:
                    'Whether the charge succeeded or was authorized for a later capture.',
            },
            {
                column: 'captured',
                label: 'Captured',
                description: 'Whether the charge was captured.',
            },
            {
                column: 'refunded',
                label: 'Fully refunded',
                description:
                    'Whether the whole charge was refunded; a partial refund leaves it false.',
            },
            {
                column: 'disputed',
                label: 'Disputed',
                description: 'Whether the charge was disputed.',
            },
            {
                name: 'customer_id',
                column: 'customer',
                label: 'Customer ID',
                description: 'The customer charged, starting cus_.',
            },
            {
                name: 'payment_intent_id',
                column: 'payment_intent',
                label: 'Payment intent ID',
                description:
                    'The payment intent the charge belongs to, starting pi_.',
            },
            {
                column: 'description',
                label: 'Description',
                description: 'Free text the charge was created with.',
            },
            {
                column: 'failure_code',
                label: 'Failure code',
                description:
                    'Why a failed charge failed, such as card_declined.',
            },
            {
                column: 'failure_message',
                label: 'Failure message',
                description: 'Stripe’s explanation of the failure.',
            },
            {
                column: 'outcome_type',
                label: 'Outcome type',
                description:
                    'authorized, manual_review, issuer_declined, blocked or invalid.',
            },
            {
                column: 'outcome_reason',
                label: 'Outcome reason',
                description:
                    'Why the charge was declined or blocked, such as generic_decline or highest_risk_level.',
            },
            {
                name: 'risk_level',
                column: 'outcome_risk_level',
                label: 'Risk level',
                description: 'Radar’s risk level: normal, elevated or highest.',
            },
            {
                name: 'payment_method_type',
                column: 'payment_method_details_type',
                label: 'Payment method type',
                description: 'card, sepa_debit, us_bank_account and so on.',
            },
            {
                name: 'card_brand',
                column: 'payment_method_details_card_brand',
                label: 'Card brand',
                description:
                    'visa, mastercard, amex and so on; empty for other methods.',
            },
            {
                name: 'card_country',
                column: 'payment_method_details_card_country',
                label: 'Card country',
                description: 'Two-letter country code of the card’s issuer.',
            },
            {
                column: 'receipt_email',
                label: 'Receipt email',
                description: 'Email the receipt was sent to.',
            },
        ],
        metrics: [toCountMetric('charges')],
    },
    {
        name: 'customers',
        table: 'customers',
        label: 'Customers',
        description: 'Customers in Stripe, one row per customer.',
        aiHint: `${SEARCH_HINT} Email, name and phone also match part of the text, 3 characters or more.`,
        dimensions: [
            {
                name: 'customer_id',
                column: 'id',
                label: 'Customer ID',
                description: "Stripe's ID for the customer, starting cus_.",
            },
            {
                name: 'created_at',
                column: 'created',
                label: 'Created',
                description: 'When the customer was created, in UTC.',
            },
            {
                column: 'email',
                label: 'Email',
                description: 'The customer’s email.',
            },
            {
                column: 'name',
                label: 'Name',
                description: 'The customer’s full name or business name.',
            },
            {
                column: 'phone',
                label: 'Phone',
                description: 'The customer’s phone number.',
            },
            {
                column: 'description',
                label: 'Description',
                description: 'Free text kept on the customer.',
            },
            {
                column: 'currency',
                label: 'Currency',
                description:
                    'The currency the customer is billed in; empty until it is first charged.',
            },
            {
                column: 'balance',
                label: 'Balance',
                description:
                    'Credit (negative) or amount owed (positive) applied to the next invoice, in the currency’s whole units.',
            },
            {
                column: 'delinquent',
                label: 'Delinquent',
                description:
                    'Whether the customer’s latest invoice or charge failed or is overdue.',
            },
            {
                name: 'country',
                column: 'address_country',
                label: 'Country',
                description:
                    'Two-letter country code of the customer’s address.',
            },
        ],
        metrics: [toCountMetric('customers')],
    },
    {
        name: 'invoices',
        table: 'invoices',
        label: 'Invoices',
        description:
            'Invoices in Stripe, one row per invoice, with what it is due and what was paid.',
        aiHint: `${SEARCH_HINT} Status is draft, open, paid, uncollectible or void.`,
        dimensions: [
            {
                name: 'invoice_id',
                column: 'id',
                label: 'Invoice ID',
                description: "Stripe's ID for the invoice, starting in_.",
            },
            {
                column: 'number',
                label: 'Number',
                description:
                    'The number printed on the invoice; empty for drafts.',
            },
            {
                name: 'created_at',
                column: 'created',
                label: 'Created',
                description: 'When the invoice was created, in UTC.',
            },
            {
                column: 'status',
                label: 'Status',
                description: 'draft, open, paid, uncollectible or void.',
            },
            {
                column: 'currency',
                label: 'Currency',
                description: 'Three-letter ISO code, lowercase, such as usd.',
            },
            {
                name: 'customer_id',
                column: 'customer',
                label: 'Customer ID',
                description: 'The customer billed, starting cus_.',
            },
            {
                column: 'customer_email',
                label: 'Customer email',
                description:
                    'The customer’s email when the invoice was finalized.',
            },
            {
                column: 'customer_name',
                label: 'Customer name',
                description:
                    'The customer’s name when the invoice was finalized.',
            },
            {
                name: 'subscription_id',
                column: 'parent_subscription_details_subscription',
                label: 'Subscription ID',
                description:
                    'The subscription that billed it, starting sub_; empty for one-off invoices.',
            },
            {
                column: 'billing_reason',
                label: 'Billing reason',
                description:
                    'Why it was created, such as subscription_create, subscription_cycle or manual.',
            },
            {
                column: 'collection_method',
                label: 'Collection method',
                description: 'charge_automatically or send_invoice.',
            },
            {
                column: 'subtotal',
                label: 'Subtotal',
                description: 'Total before discounts and taxes.',
            },
            {
                column: 'total',
                label: 'Total',
                description: 'Total after discounts and taxes.',
            },
            {
                column: 'amount_due',
                label: 'Amount due',
                description: 'What the customer owes once credit is applied.',
            },
            {
                column: 'amount_paid',
                label: 'Amount paid',
                description: 'What has been paid so far.',
            },
            {
                column: 'amount_remaining',
                label: 'Amount remaining',
                description: 'What is still owed.',
            },
            {
                column: 'attempt_count',
                label: 'Payment attempts',
                description: 'How many times Stripe tried to collect payment.',
            },
            {
                column: 'due_date',
                label: 'Due date',
                description:
                    'When payment is due, in UTC; empty for invoices charged automatically.',
            },
            {
                name: 'paid_at',
                column: 'status_transitions_paid_at',
                label: 'Paid at',
                description: 'When the invoice was paid, in UTC.',
            },
            {
                column: 'period_start',
                label: 'Period start',
                description: 'Start of the period the invoice covers, in UTC.',
            },
            {
                column: 'period_end',
                label: 'Period end',
                description: 'End of the period the invoice covers, in UTC.',
            },
        ],
        metrics: [toCountMetric('invoices')],
    },
    {
        name: 'subscriptions',
        table: 'subscriptions',
        label: 'Subscriptions',
        description:
            'Subscriptions in Stripe, one row per subscription, with its status and price.',
        aiHint: `${SEARCH_HINT} Status is incomplete, incomplete_expired, trialing, active, past_due, canceled, unpaid or paused. Price ID is empty when it has several items.`,
        dimensions: [
            {
                name: 'subscription_id',
                column: 'id',
                label: 'Subscription ID',
                description: "Stripe's ID for the subscription, starting sub_.",
            },
            {
                name: 'created_at',
                column: 'created',
                label: 'Created',
                description: 'When the subscription was created, in UTC.',
            },
            {
                column: 'status',
                label: 'Status',
                description:
                    'incomplete, incomplete_expired, trialing, active, past_due, canceled, unpaid or paused.',
            },
            {
                name: 'customer_id',
                column: 'customer',
                label: 'Customer ID',
                description: 'The customer subscribed, starting cus_.',
            },
            {
                column: 'currency',
                label: 'Currency',
                description: 'Three-letter ISO code, lowercase, such as usd.',
            },
            {
                column: 'collection_method',
                label: 'Collection method',
                description: 'charge_automatically or send_invoice.',
            },
            {
                column: 'start_date',
                label: 'Start date',
                description: 'When the subscription started, in UTC.',
            },
            {
                column: 'trial_start',
                label: 'Trial start',
                description: 'When its trial started, in UTC.',
            },
            {
                column: 'trial_end',
                label: 'Trial end',
                description: 'When its trial ends or ended, in UTC.',
            },
            {
                column: 'cancel_at_period_end',
                label: 'Cancels at period end',
                description:
                    'Whether it is set to cancel when the current period ends.',
            },
            {
                column: 'canceled_at',
                label: 'Canceled at',
                description:
                    'When it was canceled, in UTC; for a cancellation at period end, when that was asked for.',
            },
            {
                column: 'ended_at',
                label: 'Ended at',
                description: 'When it ended, in UTC.',
            },
            {
                name: 'cancellation_reason',
                column: 'cancellation_details_reason',
                label: 'Cancellation reason',
                description:
                    'cancellation_requested, payment_failed or payment_disputed.',
            },
            {
                name: 'latest_invoice_id',
                column: 'latest_invoice',
                label: 'Latest invoice ID',
                description: 'Its most recent invoice, starting in_.',
            },
            {
                column: 'plan_id',
                label: 'Price ID',
                description:
                    'The price it bills, starting price_; empty when it has several items.',
            },
        ],
        metrics: [toCountMetric('subscriptions')],
    },
    {
        name: 'refunds',
        table: 'refunds',
        label: 'Refunds',
        description: 'Refunds in Stripe, one row per refund.',
        aiHint: `${LIST_HINT} Filters: created date, charge ID and payment intent ID.`,
        dimensions: [
            {
                name: 'refund_id',
                column: 'id',
                label: 'Refund ID',
                description: "Stripe's ID for the refund, starting re_.",
            },
            {
                name: 'created_at',
                column: 'created',
                label: 'Created',
                description: 'When the refund was created, in UTC.',
            },
            {
                column: 'amount',
                label: 'Amount',
                description: 'Amount refunded, in the currency’s whole units.',
            },
            {
                column: 'currency',
                label: 'Currency',
                description: 'Three-letter ISO code, lowercase, such as usd.',
            },
            {
                column: 'status',
                label: 'Status',
                description:
                    'pending, requires_action, succeeded, failed or canceled.',
            },
            {
                column: 'reason',
                label: 'Reason',
                description:
                    'duplicate, fraudulent, requested_by_customer or expired_uncaptured_charge.',
            },
            {
                name: 'charge_id',
                column: 'charge',
                label: 'Charge ID',
                description: 'The charge refunded, starting ch_.',
            },
            {
                name: 'payment_intent_id',
                column: 'payment_intent',
                label: 'Payment intent ID',
                description: 'The payment intent refunded, starting pi_.',
            },
        ],
        metrics: [],
    },
    {
        name: 'disputes',
        table: 'disputes',
        label: 'Disputes',
        description:
            'Disputes in Stripe, one row per chargeback or inquiry, with its deadline.',
        aiHint: `${LIST_HINT} Filters: created date, charge ID and payment intent ID. Status is warning_needs_response, warning_under_review, warning_closed, needs_response, under_review, won, lost or prevented.`,
        dimensions: [
            {
                name: 'dispute_id',
                column: 'id',
                label: 'Dispute ID',
                description: "Stripe's ID for the dispute, starting du_.",
            },
            {
                name: 'created_at',
                column: 'created',
                label: 'Created',
                description: 'When the dispute was opened, in UTC.',
            },
            {
                column: 'amount',
                label: 'Amount',
                description: 'Amount disputed, in the currency’s whole units.',
            },
            {
                column: 'currency',
                label: 'Currency',
                description: 'Three-letter ISO code, lowercase, such as usd.',
            },
            {
                column: 'status',
                label: 'Status',
                description:
                    'needs_response, under_review, won, lost and the warning_ states of inquiries.',
            },
            {
                column: 'reason',
                label: 'Reason',
                description:
                    'The cardholder’s reason, such as fraudulent, product_not_received or duplicate.',
            },
            {
                name: 'evidence_due_by',
                column: 'evidence_details_due_by',
                label: 'Evidence due by',
                description: 'Deadline to submit evidence, in UTC.',
            },
            {
                column: 'is_charge_refundable',
                label: 'Charge refundable',
                description:
                    'Whether the disputed charge can still be refunded.',
            },
            {
                name: 'card_brand',
                column: 'payment_method_details_card_brand',
                label: 'Card brand',
                description: 'visa, mastercard, amex and so on.',
            },
            {
                name: 'charge_id',
                column: 'charge',
                label: 'Charge ID',
                description: 'The charge disputed, starting ch_.',
            },
            {
                name: 'payment_intent_id',
                column: 'payment_intent',
                label: 'Payment intent ID',
                description: 'The payment intent disputed, starting pi_.',
            },
        ],
        metrics: [],
    },
    {
        name: 'balance_transactions',
        table: 'balance_transactions',
        label: 'Balance transactions',
        description:
            'Every movement of money in the Stripe balance, one row each, with its fee and net.',
        aiHint: `${LIST_HINT} Filters: created date, type, currency and source ID. Fee and net are what Stripe kept and what reached the balance.`,
        dimensions: [
            {
                name: 'balance_transaction_id',
                column: 'id',
                label: 'Balance transaction ID',
                description: "Stripe's ID for the transaction, starting txn_.",
            },
            {
                name: 'created_at',
                column: 'created',
                label: 'Created',
                description: 'When the transaction was created, in UTC.',
            },
            {
                column: 'available_on',
                label: 'Available on',
                description:
                    'When the funds become available to pay out, in UTC.',
            },
            {
                column: 'amount',
                label: 'Amount',
                description: 'Gross amount, in the currency’s whole units.',
            },
            {
                column: 'fee',
                label: 'Fee',
                description: 'Fees Stripe took, in the currency’s whole units.',
            },
            {
                column: 'net',
                label: 'Net',
                description: 'Amount less fees, in the currency’s whole units.',
            },
            {
                column: 'currency',
                label: 'Currency',
                description:
                    'Three-letter ISO code of the balance, lowercase, such as usd.',
            },
            {
                column: 'type',
                label: 'Type',
                description:
                    'charge, refund, payout, adjustment, stripe_fee and about 60 more.',
            },
            {
                column: 'reporting_category',
                label: 'Reporting category',
                description:
                    'Stripe’s grouping for reports, such as charge, refund, dispute or fee.',
            },
            {
                column: 'status',
                label: 'Status',
                description: 'available or pending.',
            },
            {
                column: 'description',
                label: 'Description',
                description: 'What the transaction is for.',
            },
            {
                name: 'source_id',
                column: 'source',
                label: 'Source ID',
                description:
                    'The object that moved the money, such as a charge (ch_) or refund (re_).',
            },
            {
                column: 'exchange_rate',
                label: 'Exchange rate',
                description:
                    'Rate used to convert into the balance currency; empty when none was needed.',
            },
        ],
        metrics: [],
    },
];

export const STRIPE_EXPLORES = buildLiveExploreDefinitions(
    STRIPE_CATALOG,
    STRIPE_MODELS,
);

export const [
    STRIPE_CHARGES_EXPLORE,
    STRIPE_CUSTOMERS_EXPLORE,
    STRIPE_INVOICES_EXPLORE,
    STRIPE_SUBSCRIPTIONS_EXPLORE,
    STRIPE_REFUNDS_EXPLORE,
    STRIPE_DISPUTES_EXPLORE,
    STRIPE_BALANCE_TRANSACTIONS_EXPLORE,
] = STRIPE_EXPLORES;

export const stripeModel: LiveModel<ApiConnectorType.STRIPE> =
    defineLiveCatalogModel({ catalog: STRIPE_CATALOG, models: STRIPE_MODELS });
