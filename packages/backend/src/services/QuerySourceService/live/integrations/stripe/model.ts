import {
    ApiConnectorType,
    DimensionType,
    FilterOperator,
    MetricType,
} from '@lightdash/common';
import {
    ADDITIVE,
    dimension,
    metric,
    type LiveExploreDefinition,
    type LiveModel,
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

const MAX_ROWS = STRIPE_MAX_ROWS.toLocaleString('en-US');
const SEARCH_HINT = `Read live from Stripe's Search API, one row per object, newest first; listing reads at most ${MAX_ROWS} records. Count is Stripe's search total for the filters (one call, any size) and cannot be split by any field: query Count alone with filters, or list records without Count. At most ${STRIPE_MAX_CLAUSES} filter clauses, and a date range counts as two. Search trails writes by under a minute. Amounts are in the currency's whole units; read them with Currency.`;
const LIST_HINT = `Read live from Stripe's list API, one row per object, newest first; reads at most ${MAX_ROWS} records and has no Count. Amounts are in the currency's whole units; read them with Currency.`;

export const STRIPE_CHARGES_EXPLORE: LiveExploreDefinition = {
    name: 'charges',
    label: 'Charges',
    description:
        'Charges in Stripe, one row per payment attempt, with its outcome and card.',
    aiHint: `${SEARCH_HINT} Status is succeeded, pending or failed.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [
        {
            fields: ['count'],
            with: [
                'charge_id',
                'created_at',
                'amount',
                'amount_captured',
                'amount_refunded',
                'currency',
                'status',
                'paid',
                'captured',
                'refunded',
                'disputed',
                'customer_id',
                'payment_intent_id',
                'description',
                'failure_code',
                'failure_message',
                'outcome_type',
                'outcome_reason',
                'risk_level',
                'payment_method_type',
                'card_brand',
                'card_country',
                'billing_email',
            ],
            reason: STRIPE_COUNT_REASON,
            selectedOnly: true,
        },
    ],
    dimensions: [
        dimension({
            name: 'charge_id',
            apiName: 'id',
            label: 'Charge ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "Stripe's ID for the charge, starting ch_.",
        }),
        dimension({
            name: 'created_at',
            apiName: 'created',
            label: 'Created',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description: 'When the charge was created, in UTC.',
        }),
        dimension({
            name: 'amount',
            label: 'Amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Amount charged, in the currency’s whole units.',
        }),
        dimension({
            name: 'amount_captured',
            label: 'Amount captured',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'Amount captured, which can be less than the amount for a partial capture.',
        }),
        dimension({
            name: 'amount_refunded',
            label: 'Amount refunded',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Amount refunded so far, including partial refunds.',
        }),
        dimension({
            name: 'currency',
            label: 'Currency',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description: 'Three-letter ISO code, lowercase, such as usd.',
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description: 'succeeded, pending or failed.',
        }),
        dimension({
            name: 'paid',
            label: 'Paid',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description:
                'Whether the charge succeeded or was authorized for a later capture.',
        }),
        dimension({
            name: 'captured',
            label: 'Captured',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description: 'Whether the charge was captured.',
        }),
        dimension({
            name: 'refunded',
            label: 'Fully refunded',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description:
                'Whether the whole charge was refunded; a partial refund leaves it false.',
        }),
        dimension({
            name: 'disputed',
            label: 'Disputed',
            type: DimensionType.BOOLEAN,
            filterOperators: STRIPE_BOOLEAN_FILTERS,
            description: 'Whether the charge was disputed.',
        }),
        dimension({
            name: 'customer_id',
            apiName: 'customer',
            label: 'Customer ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description: 'The customer charged, starting cus_.',
        }),
        dimension({
            name: 'payment_intent_id',
            apiName: 'payment_intent',
            label: 'Payment intent ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'The payment intent the charge belongs to, starting pi_.',
        }),
        dimension({
            name: 'description',
            label: 'Description',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Free text the charge was created with.',
        }),
        dimension({
            name: 'failure_code',
            label: 'Failure code',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Why a failed charge failed, such as card_declined.',
        }),
        dimension({
            name: 'failure_message',
            label: 'Failure message',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Stripe’s explanation of the failure.',
        }),
        dimension({
            name: 'outcome_type',
            apiName: 'outcome.type',
            label: 'Outcome type',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'authorized, manual_review, issuer_declined, blocked or invalid.',
        }),
        dimension({
            name: 'outcome_reason',
            apiName: 'outcome.reason',
            label: 'Outcome reason',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'Why the charge was declined or blocked, such as generic_decline or highest_risk_level.',
        }),
        dimension({
            name: 'risk_level',
            apiName: 'outcome.risk_level',
            label: 'Risk level',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Radar’s risk level: normal, elevated or highest.',
        }),
        dimension({
            name: 'payment_method_type',
            apiName: 'payment_method_details.type',
            label: 'Payment method type',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'card, sepa_debit, us_bank_account and so on.',
        }),
        dimension({
            name: 'card_brand',
            apiName: 'payment_method_details.card.brand',
            label: 'Card brand',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description:
                'visa, mastercard, amex and so on; empty for other methods.',
        }),
        dimension({
            name: 'card_country',
            apiName: 'payment_method_details.card.country',
            label: 'Card country',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Two-letter country code of the card’s issuer.',
        }),
        dimension({
            name: 'billing_email',
            apiName: 'billing_details.email',
            label: 'Billing email',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Email given with the payment method.',
        }),
    ],
    metrics: [
        metric({
            name: 'count',
            apiName: 'total_count',
            label: 'Count',
            type: MetricType.NUMBER,
            filterOperators: [],
            description: 'Number of charges that match the filters.',
            aiHint: "Stripe's search total: cannot be split by any field. Query it alone with filters, or list records without it.",
            // A count over disjoint filters adds up
            aggregation: ADDITIVE,
        }),
    ],
};

export const STRIPE_CUSTOMERS_EXPLORE: LiveExploreDefinition = {
    name: 'customers',
    label: 'Customers',
    description: 'Customers in Stripe, one row per customer.',
    aiHint: `${SEARCH_HINT} Email, name and phone also match part of the text, 3 characters or more.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [
        {
            fields: ['count'],
            with: [
                'customer_id',
                'created_at',
                'email',
                'name',
                'phone',
                'description',
                'currency',
                'balance',
                'delinquent',
                'country',
            ],
            reason: STRIPE_COUNT_REASON,
            selectedOnly: true,
        },
    ],
    dimensions: [
        dimension({
            name: 'customer_id',
            apiName: 'id',
            label: 'Customer ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "Stripe's ID for the customer, starting cus_.",
        }),
        dimension({
            name: 'created_at',
            apiName: 'created',
            label: 'Created',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description: 'When the customer was created, in UTC.',
        }),
        dimension({
            name: 'email',
            label: 'Email',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TEXT_FILTERS,
            description: 'The customer’s email.',
        }),
        dimension({
            name: 'name',
            label: 'Name',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TEXT_FILTERS,
            description: 'The customer’s full name or business name.',
        }),
        dimension({
            name: 'phone',
            label: 'Phone',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TEXT_FILTERS,
            description: 'The customer’s phone number.',
        }),
        dimension({
            name: 'description',
            label: 'Description',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Free text kept on the customer.',
        }),
        dimension({
            name: 'currency',
            label: 'Currency',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'The currency the customer is billed in; empty until it is first charged.',
        }),
        dimension({
            name: 'balance',
            label: 'Balance',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'Credit (negative) or amount owed (positive) applied to the next invoice, in the currency’s whole units.',
        }),
        dimension({
            name: 'delinquent',
            label: 'Delinquent',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description:
                'Whether the customer’s latest invoice or charge failed or is overdue.',
        }),
        dimension({
            name: 'country',
            apiName: 'address.country',
            label: 'Country',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Two-letter country code of the customer’s address.',
        }),
    ],
    metrics: [
        metric({
            name: 'count',
            apiName: 'total_count',
            label: 'Count',
            type: MetricType.NUMBER,
            filterOperators: [],
            description: 'Number of customers that match the filters.',
            aiHint: "Stripe's search total: cannot be split by any field. Query it alone with filters, or list records without it.",
            // A count over disjoint filters adds up
            aggregation: ADDITIVE,
        }),
    ],
};

export const STRIPE_INVOICES_EXPLORE: LiveExploreDefinition = {
    name: 'invoices',
    label: 'Invoices',
    description:
        'Invoices in Stripe, one row per invoice, with what it is due and what was paid.',
    aiHint: `${SEARCH_HINT} Status is draft, open, paid, uncollectible or void.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [
        {
            fields: ['count'],
            with: [
                'invoice_id',
                'number',
                'created_at',
                'status',
                'currency',
                'customer_id',
                'customer_email',
                'customer_name',
                'subscription_id',
                'billing_reason',
                'collection_method',
                'subtotal',
                'total',
                'amount_due',
                'amount_paid',
                'amount_remaining',
                'attempt_count',
                'due_date',
                'paid_at',
                'period_start',
                'period_end',
            ],
            reason: STRIPE_COUNT_REASON,
            selectedOnly: true,
        },
    ],
    dimensions: [
        dimension({
            name: 'invoice_id',
            apiName: 'id',
            label: 'Invoice ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "Stripe's ID for the invoice, starting in_.",
        }),
        dimension({
            name: 'number',
            label: 'Number',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description: 'The number printed on the invoice; empty for drafts.',
        }),
        dimension({
            name: 'created_at',
            apiName: 'created',
            label: 'Created',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description: 'When the invoice was created, in UTC.',
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description: 'draft, open, paid, uncollectible or void.',
        }),
        dimension({
            name: 'currency',
            label: 'Currency',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description: 'Three-letter ISO code, lowercase, such as usd.',
        }),
        dimension({
            name: 'customer_id',
            apiName: 'customer',
            label: 'Customer ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description: 'The customer billed, starting cus_.',
        }),
        dimension({
            name: 'customer_email',
            label: 'Customer email',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'The customer’s email when the invoice was finalized.',
        }),
        dimension({
            name: 'customer_name',
            label: 'Customer name',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'The customer’s name when the invoice was finalized.',
        }),
        dimension({
            name: 'subscription_id',
            apiName: 'parent.subscription_details.subscription',
            label: 'Subscription ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description:
                'The subscription that billed it, starting sub_; empty for one-off invoices.',
        }),
        dimension({
            name: 'billing_reason',
            label: 'Billing reason',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'Why it was created, such as subscription_create, subscription_cycle or manual.',
        }),
        dimension({
            name: 'collection_method',
            label: 'Collection method',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'charge_automatically or send_invoice.',
        }),
        dimension({
            name: 'subtotal',
            label: 'Subtotal',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Total before discounts and taxes.',
        }),
        dimension({
            name: 'total',
            label: 'Total',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Total after discounts and taxes.',
        }),
        dimension({
            name: 'amount_due',
            label: 'Amount due',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'What the customer owes once credit is applied.',
        }),
        dimension({
            name: 'amount_paid',
            label: 'Amount paid',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'What has been paid so far.',
        }),
        dimension({
            name: 'amount_remaining',
            label: 'Amount remaining',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'What is still owed.',
        }),
        dimension({
            name: 'attempt_count',
            label: 'Payment attempts',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'How many times Stripe tried to collect payment.',
        }),
        dimension({
            name: 'due_date',
            label: 'Due date',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description:
                'When payment is due, in UTC; empty for invoices charged automatically.',
        }),
        dimension({
            name: 'paid_at',
            apiName: 'status_transitions.paid_at',
            label: 'Paid at',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'When the invoice was paid, in UTC.',
        }),
        dimension({
            name: 'period_start',
            label: 'Period start',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'Start of the period the invoice covers, in UTC.',
        }),
        dimension({
            name: 'period_end',
            label: 'Period end',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'End of the period the invoice covers, in UTC.',
        }),
    ],
    metrics: [
        metric({
            name: 'count',
            apiName: 'total_count',
            label: 'Count',
            type: MetricType.NUMBER,
            filterOperators: [],
            description: 'Number of invoices that match the filters.',
            aiHint: "Stripe's search total: cannot be split by any field. Query it alone with filters, or list records without it.",
            // A count over disjoint filters adds up
            aggregation: ADDITIVE,
        }),
    ],
};

export const STRIPE_SUBSCRIPTIONS_EXPLORE: LiveExploreDefinition = {
    name: 'subscriptions',
    label: 'Subscriptions',
    description:
        'Subscriptions in Stripe, one row per subscription, with its status and plan.',
    aiHint: `${SEARCH_HINT} Status is incomplete, incomplete_expired, trialing, active, past_due, canceled, unpaid or paused. Plan fields describe the subscription's price when it has one item.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [
        {
            fields: ['count'],
            with: [
                'subscription_id',
                'created_at',
                'status',
                'customer_id',
                'currency',
                'collection_method',
                'start_date',
                'trial_start',
                'trial_end',
                'cancel_at_period_end',
                'canceled_at',
                'ended_at',
                'cancellation_reason',
                'latest_invoice_id',
                'plan_id',
                'plan_nickname',
                'plan_interval',
                'plan_amount',
            ],
            reason: STRIPE_COUNT_REASON,
            selectedOnly: true,
        },
    ],
    dimensions: [
        dimension({
            name: 'subscription_id',
            apiName: 'id',
            label: 'Subscription ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "Stripe's ID for the subscription, starting sub_.",
        }),
        dimension({
            name: 'created_at',
            apiName: 'created',
            label: 'Created',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description: 'When the subscription was created, in UTC.',
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: STRIPE_TOKEN_FILTERS,
            description:
                'incomplete, incomplete_expired, trialing, active, past_due, canceled, unpaid or paused.',
        }),
        dimension({
            name: 'customer_id',
            apiName: 'customer',
            label: 'Customer ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'The customer subscribed, starting cus_.',
        }),
        dimension({
            name: 'currency',
            label: 'Currency',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Three-letter ISO code, lowercase, such as usd.',
        }),
        dimension({
            name: 'collection_method',
            label: 'Collection method',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'charge_automatically or send_invoice.',
        }),
        dimension({
            name: 'start_date',
            label: 'Start date',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'When the subscription started, in UTC.',
        }),
        dimension({
            name: 'trial_start',
            label: 'Trial start',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'When its trial started, in UTC.',
        }),
        dimension({
            name: 'trial_end',
            label: 'Trial end',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'When its trial ends or ended, in UTC.',
        }),
        dimension({
            name: 'cancel_at_period_end',
            label: 'Cancels at period end',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description:
                'Whether it is set to cancel when the current period ends.',
        }),
        dimension({
            name: 'canceled_at',
            label: 'Canceled at',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description:
                'When it was canceled, in UTC; for a cancellation at period end, when that was asked for.',
        }),
        dimension({
            name: 'ended_at',
            label: 'Ended at',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'When it ended, in UTC.',
        }),
        dimension({
            name: 'cancellation_reason',
            apiName: 'cancellation_details.reason',
            label: 'Cancellation reason',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'cancellation_requested, payment_failed or payment_disputed.',
        }),
        dimension({
            name: 'latest_invoice_id',
            apiName: 'latest_invoice',
            label: 'Latest invoice ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Its most recent invoice, starting in_.',
        }),
        dimension({
            name: 'plan_id',
            apiName: 'plan.id',
            label: 'Price ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'The price it bills, starting price_; empty when it has several items.',
        }),
        dimension({
            name: 'plan_nickname',
            apiName: 'plan.nickname',
            label: 'Price nickname',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'The price’s nickname, when it has one.',
        }),
        dimension({
            name: 'plan_interval',
            apiName: 'plan.interval',
            label: 'Billing interval',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'day, week, month or year.',
        }),
        dimension({
            name: 'plan_amount',
            apiName: 'plan.amount',
            label: 'Price amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'The price per unit and interval, in the currency’s whole units.',
        }),
    ],
    metrics: [
        metric({
            name: 'count',
            apiName: 'total_count',
            label: 'Count',
            type: MetricType.NUMBER,
            filterOperators: [],
            description: 'Number of subscriptions that match the filters.',
            aiHint: "Stripe's search total: cannot be split by any field. Query it alone with filters, or list records without it.",
            // A count over disjoint filters adds up
            aggregation: ADDITIVE,
        }),
    ],
};

export const STRIPE_REFUNDS_EXPLORE: LiveExploreDefinition = {
    name: 'refunds',
    label: 'Refunds',
    description: 'Refunds in Stripe, one row per refund.',
    aiHint: `${LIST_HINT} Filters: created date, charge ID and payment intent ID.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'refund_id',
            apiName: 'id',
            label: 'Refund ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "Stripe's ID for the refund, starting re_.",
        }),
        dimension({
            name: 'created_at',
            apiName: 'created',
            label: 'Created',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description: 'When the refund was created, in UTC.',
        }),
        dimension({
            name: 'amount',
            label: 'Amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Amount refunded, in the currency’s whole units.',
        }),
        dimension({
            name: 'currency',
            label: 'Currency',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Three-letter ISO code, lowercase, such as usd.',
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'pending, requires_action, succeeded, failed or canceled.',
        }),
        dimension({
            name: 'reason',
            label: 'Reason',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'duplicate, fraudulent, requested_by_customer or expired_uncaptured_charge.',
        }),
        dimension({
            name: 'charge_id',
            apiName: 'charge',
            label: 'Charge ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
            description: 'The charge refunded, starting ch_.',
        }),
        dimension({
            name: 'payment_intent_id',
            apiName: 'payment_intent',
            label: 'Payment intent ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
            description: 'The payment intent refunded, starting pi_.',
        }),
    ],
    metrics: [],
};

export const STRIPE_DISPUTES_EXPLORE: LiveExploreDefinition = {
    name: 'disputes',
    label: 'Disputes',
    description:
        'Disputes in Stripe, one row per chargeback or inquiry, with its deadline.',
    aiHint: `${LIST_HINT} Filters: created date, charge ID and payment intent ID. Status is warning_needs_response, warning_under_review, warning_closed, needs_response, under_review, won, lost or prevented.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'dispute_id',
            apiName: 'id',
            label: 'Dispute ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "Stripe's ID for the dispute, starting du_.",
        }),
        dimension({
            name: 'created_at',
            apiName: 'created',
            label: 'Created',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description: 'When the dispute was opened, in UTC.',
        }),
        dimension({
            name: 'amount',
            label: 'Amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Amount disputed, in the currency’s whole units.',
        }),
        dimension({
            name: 'currency',
            label: 'Currency',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'Three-letter ISO code, lowercase, such as usd.',
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'needs_response, under_review, won, lost and the warning_ states of inquiries.',
        }),
        dimension({
            name: 'reason',
            label: 'Reason',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'The cardholder’s reason, such as fraudulent, product_not_received or duplicate.',
        }),
        dimension({
            name: 'evidence_due_by',
            apiName: 'evidence_details.due_by',
            label: 'Evidence due by',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'Deadline to submit evidence, in UTC.',
        }),
        dimension({
            name: 'is_charge_refundable',
            label: 'Charge refundable',
            type: DimensionType.BOOLEAN,
            filterOperators: [],
            description: 'Whether the disputed charge can still be refunded.',
        }),
        dimension({
            name: 'card_brand',
            apiName: 'payment_method_details.card.brand',
            label: 'Card brand',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'visa, mastercard, amex and so on.',
        }),
        dimension({
            name: 'charge_id',
            apiName: 'charge',
            label: 'Charge ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
            description: 'The charge disputed, starting ch_.',
        }),
        dimension({
            name: 'payment_intent_id',
            apiName: 'payment_intent',
            label: 'Payment intent ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
            description: 'The payment intent disputed, starting pi_.',
        }),
    ],
    metrics: [],
};

export const STRIPE_BALANCE_TRANSACTIONS_EXPLORE: LiveExploreDefinition = {
    name: 'balance_transactions',
    label: 'Balance transactions',
    description:
        'Every movement of money in the Stripe balance, one row each, with its fee and net.',
    aiHint: `${LIST_HINT} Filters: created date, type, currency and source ID. Fee and net are what Stripe kept and what reached the balance.`,
    maxDimensions: null,
    maxMetrics: null,
    dateRange: null,
    incompatible: [],
    dimensions: [
        dimension({
            name: 'balance_transaction_id',
            apiName: 'id',
            label: 'Balance transaction ID',
            type: DimensionType.STRING,
            filterOperators: [],
            description: "Stripe's ID for the transaction, starting txn_.",
        }),
        dimension({
            name: 'created_at',
            apiName: 'created',
            label: 'Created',
            type: DimensionType.TIMESTAMP,
            filterOperators: STRIPE_DATE_FILTERS,
            description: 'When the transaction was created, in UTC.',
        }),
        dimension({
            name: 'available_on',
            label: 'Available on',
            type: DimensionType.TIMESTAMP,
            filterOperators: [],
            description: 'When the funds become available to pay out, in UTC.',
        }),
        dimension({
            name: 'amount',
            label: 'Amount',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Gross amount, in the currency’s whole units.',
        }),
        dimension({
            name: 'fee',
            label: 'Fee',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Fees Stripe took, in the currency’s whole units.',
        }),
        dimension({
            name: 'net',
            label: 'Net',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description: 'Amount less fees, in the currency’s whole units.',
        }),
        dimension({
            name: 'currency',
            label: 'Currency',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
            description:
                'Three-letter ISO code of the balance, lowercase, such as usd.',
        }),
        dimension({
            name: 'type',
            label: 'Type',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
            description:
                'charge, refund, payout, adjustment, stripe_fee and about 60 more.',
        }),
        dimension({
            name: 'reporting_category',
            label: 'Reporting category',
            type: DimensionType.STRING,
            filterOperators: [],
            description:
                'Stripe’s grouping for reports, such as charge, refund, dispute or fee.',
        }),
        dimension({
            name: 'status',
            label: 'Status',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'available or pending.',
        }),
        dimension({
            name: 'description',
            label: 'Description',
            type: DimensionType.STRING,
            filterOperators: [],
            description: 'What the transaction is for.',
        }),
        dimension({
            name: 'source_id',
            apiName: 'source',
            label: 'Source ID',
            type: DimensionType.STRING,
            filterOperators: STRIPE_LIST_FILTERS,
            description:
                'The object that moved the money, such as a charge (ch_) or refund (re_).',
        }),
        dimension({
            name: 'exchange_rate',
            label: 'Exchange rate',
            type: DimensionType.NUMBER,
            filterOperators: [],
            description:
                'Rate used to convert into the balance currency; empty when none was needed.',
        }),
    ],
    metrics: [],
};

export const STRIPE_EXPLORES = [
    STRIPE_CHARGES_EXPLORE,
    STRIPE_CUSTOMERS_EXPLORE,
    STRIPE_INVOICES_EXPLORE,
    STRIPE_SUBSCRIPTIONS_EXPLORE,
    STRIPE_REFUNDS_EXPLORE,
    STRIPE_DISPUTES_EXPLORE,
    STRIPE_BALANCE_TRANSACTIONS_EXPLORE,
] as const;

export const stripeModel: LiveModel<ApiConnectorType.STRIPE> = {
    explores: STRIPE_EXPLORES,
};
