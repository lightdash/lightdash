import {
    DimensionType,
    FilterOperator,
    getItemMap,
    isDimension,
    ParameterError,
    STRIPE_LIST_OBJECTS,
    STRIPE_SEARCH_OBJECTS,
    type Explore,
    type FilterRule,
    type MetricQuery,
    type StripeListObject,
    type StripeSearchObject,
} from '@lightdash/common';
import {
    getActiveFilterRules,
    getApiName,
    getLiveDateRange,
    getLiveDefinitionName,
    getLiveExplore,
    toAbsoluteDateRange,
    type LiveCompiledRequest,
} from '../../sdk';
import {
    STRIPE_AMOUNT_FIELDS,
    STRIPE_COUNT_REASON,
    STRIPE_MAX_CLAUSES,
} from './api';
import { type StripeRequest } from './run';

/** Stripe launched in 2011; open-ended date filters start here. */
const STRIPE_EARLIEST_DATE = '2011-01-01';
const DAY_SECONDS = 86_400;
/** Stripe needs at least this many characters to match part of a text. */
const MIN_SUBSTRING = 3;

type SearchKind = 'token' | 'text' | 'date';

/**
 * Fields each object's search can filter, by the field's path, with the name
 * search knows it by and how it matches.
 * https://docs.stripe.com/search#supported-query-fields-for-each-resource
 */
const SEARCH_FIELDS: Record<
    StripeSearchObject,
    Record<string, { key: string; kind: SearchKind }>
> = {
    charges: {
        created: { key: 'created', kind: 'date' },
        currency: { key: 'currency', kind: 'token' },
        status: { key: 'status', kind: 'token' },
        disputed: { key: 'disputed', kind: 'token' },
        customer: { key: 'customer', kind: 'token' },
        'payment_method_details.card.brand': {
            key: 'payment_method_details.card.brand',
            kind: 'token',
        },
    },
    customers: {
        created: { key: 'created', kind: 'date' },
        email: { key: 'email', kind: 'text' },
        name: { key: 'name', kind: 'text' },
        phone: { key: 'phone', kind: 'text' },
    },
    invoices: {
        created: { key: 'created', kind: 'date' },
        number: { key: 'number', kind: 'token' },
        status: { key: 'status', kind: 'token' },
        currency: { key: 'currency', kind: 'token' },
        customer: { key: 'customer', kind: 'token' },
        'parent.subscription_details.subscription': {
            key: 'subscription',
            kind: 'token',
        },
    },
    subscriptions: {
        created: { key: 'created', kind: 'date' },
        canceled_at: { key: 'canceled_at', kind: 'date' },
        status: { key: 'status', kind: 'token' },
    },
};

/** Filters each list endpoint takes besides its creation date, by path. */
const LIST_PARAMS: Record<StripeListObject, Record<string, string>> = {
    refunds: { charge: 'charge', payment_intent: 'payment_intent' },
    disputes: { charge: 'charge', payment_intent: 'payment_intent' },
    balance_transactions: {
        type: 'type',
        currency: 'currency',
        source: 'source',
    },
};

const isSearchObject = (name: string): name is StripeSearchObject =>
    (STRIPE_SEARCH_OBJECTS as readonly string[]).includes(name);
const isListObject = (name: string): name is StripeListObject =>
    (STRIPE_LIST_OBJECTS as readonly string[]).includes(name);

/** Unix seconds of a UTC day's start. */
const toEpochSeconds = (isoDate: string) =>
    Date.parse(`${isoDate}T00:00:00Z`) / 1000;

/** A date filter as whole UTC days, `[start, end)` in Unix seconds. */
const toSecondsRange = (rule: FilterRule, today: string) => {
    const { startDate, endDate } = toAbsoluteDateRange(
        getLiveDateRange({
            rule,
            defaultDays: 30,
            today,
            earliestDate: STRIPE_EARLIEST_DATE,
        }),
        today,
    );
    return {
        start: toEpochSeconds(startDate),
        end: toEpochSeconds(endDate) + DAY_SECONDS,
    };
};

const oneValue = (rule: FilterRule) => {
    const values = rule.values ?? [];
    if (values.length !== 1) {
        throw new ParameterError(
            `"${rule.target.fieldId}" takes one value on Stripe.`,
        );
    }
    return String(values[0]);
};

/** A quoted search value; Stripe escapes with a backslash. */
const quote = (value: string) =>
    `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/** One filter rule as search clauses. Expects a rule that passed the shared check. */
const toClauses = (
    rule: FilterRule,
    { key, kind }: { key: string; kind: SearchKind },
    today: string,
): string[] => {
    if (kind === 'date') {
        const { start, end } = toSecondsRange(rule, today);
        return [`${key}>=${start}`, `${key}<${end}`];
    }
    const value = oneValue(rule);
    switch (rule.operator) {
        case FilterOperator.EQUALS:
            return [`${key}:${quote(value)}`];
        case FilterOperator.NOT_EQUALS:
            return [`-${key}:${quote(value)}`];
        case FilterOperator.INCLUDE:
            if (kind !== 'text' || value.length < MIN_SUBSTRING) {
                throw new ParameterError(
                    `"contains" needs at least ${MIN_SUBSTRING} characters on Stripe.`,
                );
            }
            return [`${key}~${quote(value)}`];
        default:
            throw new ParameterError(
                `"${rule.target.fieldId}" can't be filtered with "${rule.operator}" on Stripe.`,
            );
    }
};

const toColumnType = (
    apiName: string,
    type: DimensionType,
): Extract<StripeRequest, { kind: 'search' }>['columns'][number]['type'] => {
    switch (type) {
        case DimensionType.NUMBER:
            return STRIPE_AMOUNT_FIELDS.has(apiName) ? 'amount' : 'number';
        case DimensionType.BOOLEAN:
            return 'boolean';
        case DimensionType.DATE:
        case DimensionType.TIMESTAMP:
            return 'timestamp';
        default:
            return 'string';
    }
};

/**
 * Compiles a metric query on a Stripe explore into one search, count or
 * list. Filters all have to match; `today` is in UTC.
 */
export const compileStripeQuery = ({
    explore,
    metricQuery,
    today,
}: {
    explore: Explore;
    metricQuery: MetricQuery;
    today: string;
}): LiveCompiledRequest => {
    const apiSource = getLiveExplore(explore);
    const object = getLiveDefinitionName(explore);
    const itemsMap = getItemMap(explore);
    const apiName = (fieldId: string) => getApiName(apiSource, fieldId);
    const columns = metricQuery.dimensions.map((fieldId) => {
        const item = itemsMap[fieldId];
        const type =
            item && isDimension(item) ? item.type : DimensionType.STRING;
        return {
            name: apiName(fieldId),
            type: toColumnType(apiName(fieldId), type),
        };
    });
    const rules = getActiveFilterRules(metricQuery.filters.dimensions);
    // Stripe returns the newest first; any other order is ours
    const localSorts = metricQuery.sorts.filter(
        (sort) => !(apiName(sort.fieldId) === 'created' && sort.descending),
    );

    if (isSearchObject(object)) {
        const fields = SEARCH_FIELDS[object];
        const clauses = rules.flatMap((rule) => {
            const field = fields[apiName(rule.target.fieldId)];
            if (!field) {
                throw new ParameterError(
                    `Stripe search can't filter by "${rule.target.fieldId}".`,
                );
            }
            return toClauses(rule, field, today);
        });
        if (clauses.length > STRIPE_MAX_CLAUSES) {
            throw new ParameterError(
                `Stripe takes at most ${STRIPE_MAX_CLAUSES} conditions in one search, and a date range counts as two. These filters make ${clauses.length}; remove some.`,
            );
        }
        // Stripe refuses an empty query, and every object has a creation time
        const query = clauses.length > 0 ? clauses.join(' AND ') : 'created>0';
        if (metricQuery.metrics.length > 0) {
            if (metricQuery.dimensions.length > 0) {
                throw new ParameterError(STRIPE_COUNT_REASON);
            }
            const request: StripeRequest = { kind: 'count', object, query };
            return { query: JSON.stringify(request), localSorts: [] };
        }
        const request: StripeRequest = {
            kind: 'search',
            object,
            query,
            columns,
        };
        return {
            query: JSON.stringify(request),
            localSorts: localSorts.length > 0 ? metricQuery.sorts : [],
        };
    }

    if (isListObject(object)) {
        const allowed = LIST_PARAMS[object];
        const params: Extract<StripeRequest, { kind: 'list' }>['params'] = {};
        rules.forEach((rule) => {
            const name = apiName(rule.target.fieldId);
            if (name === 'created') {
                const { start, end } = toSecondsRange(rule, today);
                params['created[gte]'] = String(start);
                params['created[lt]'] = String(end);
                return;
            }
            const param = allowed[name];
            if (!param || rule.operator !== FilterOperator.EQUALS) {
                throw new ParameterError(
                    `Stripe can't list ${object.replaceAll('_', ' ')} filtered that way by "${rule.target.fieldId}".`,
                );
            }
            params[param as keyof typeof params] = oneValue(rule);
        });
        const request: StripeRequest = {
            kind: 'list',
            object,
            params,
            columns,
        };
        return {
            query: JSON.stringify(request),
            localSorts: localSorts.length > 0 ? metricQuery.sorts : [],
        };
    }

    throw new ParameterError(`"${explore.name}" isn't a Stripe explore.`);
};
