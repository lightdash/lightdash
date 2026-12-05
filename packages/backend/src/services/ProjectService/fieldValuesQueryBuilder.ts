import {
    DimensionType,
    FilterOperator,
    findFieldByIdInExplore,
    ForbiddenError,
    getApiSourceCapabilities,
    getDimensionMapFromTables,
    getFilterAutocompleteLabelDimension,
    getItemId,
    isDimension,
    isExploreError,
    isFilterRule,
    NotFoundError,
    ParameterError,
    parseAllReferences,
    searchFilterAutocompleteValues,
    type Account,
    type AndFilterGroup,
    type CompiledDimension,
    type CustomSqlDimension,
    type Dimension,
    type Explore,
    type ExploreError,
    type FilterAutocompleteValue,
    type FilterGroupItem,
    type MetricQuery,
    type UserAttributeValueMap,
} from '@lightdash/common';
import { v4 as uuidv4 } from 'uuid';
import { getLiveIntegration } from '../QuerySourceService/live/registry';
import {
    auditAndFilterExplore,
    auditFieldAttributeAccess,
} from '../UserAttributesService/userAttributeAudit';

const FIELD_VALUES_FORBIDDEN_MESSAGE =
    'You do not have permission to search values for this field';

/** Dimensions visible to the caller after user-attribute filtering; a gated
 *  base table surfaces as the field values refusal. */
export const getVisibleDimensionsForField = (
    account: Account,
    projectUuid: string,
    explore: Explore,
    userAttributes: UserAttributeValueMap,
    fieldId: string,
): Record<string, CompiledDimension> => {
    let visibleExplore: Explore;
    try {
        visibleExplore = auditAndFilterExplore({
            account,
            projectUuid,
            explore,
            userAttributes,
        });
    } catch (e) {
        if (e instanceof ForbiddenError) {
            throw new ForbiddenError(FIELD_VALUES_FORBIDDEN_MESSAGE);
        }
        throw e;
    }
    auditFieldAttributeAccess({
        account,
        projectUuid,
        explore: visibleExplore,
        fieldIds: [fieldId],
    });
    return getDimensionMapFromTables(visibleExplore.tables);
};

type ExploreResolver = {
    findExploreByTableName(
        projectUuid: string,
        table: string,
    ): Promise<Explore | ExploreError | undefined>;
    findJoinAliasExplore(
        projectUuid: string,
        table: string,
    ): Promise<Explore | ExploreError | undefined>;
    findExploreContainingTable(
        projectUuid: string,
        table: string,
    ): Promise<Explore | ExploreError | undefined>;
};

const parseFieldValuesLimit = (limit: unknown, maxLimit: number): number => {
    if (
        typeof limit !== 'number' ||
        !Number.isSafeInteger(limit) ||
        limit < 0
    ) {
        throw new ParameterError('Query limit must be a non-negative integer');
    }

    if (limit > maxLimit) {
        throw new ParameterError(`Query limit can not exceed ${maxLimit}`);
    }

    return limit;
};

/**
 * Field ids are `${table}_${name}`. When a join alias resolves to the aliased
 * model's own explore, ids that carry the alias prefix must be rewritten to
 * that explore's base table or they will not be found in it.
 */
const remapJoinAliasFieldId = (
    fieldId: string,
    alias: string,
    baseTable: string,
): string =>
    fieldId.startsWith(`${alias}_`)
        ? `${baseTable}_${fieldId.slice(alias.length + 1)}`
        : fieldId;

/**
 * How a live source's field values are finished on our side. Its
 * explores can return a row per record, so the first page is read unsorted,
 * then rows with no value are dropped, values are matched to the search when
 * the integration couldn't search them ("contains" isn't one of the field's
 * operators), de-duplicated, sorted and cut to `limit`.
 */
export type LiveFieldValuesMatch = {
    /** Empty when the integration searched the values itself. */
    search: string;
    valueFieldId: string;
    /** The value field, and its label field when it has one. */
    searchFieldIds: string[];
    /** The label field when there is one, else the value field. */
    sortFieldId: string;
    limit: number;
};

/** A live field value search's distinct values that match the search, sorted. */
export const matchLiveFieldValues = (
    rows: Record<string, unknown>[],
    {
        search,
        valueFieldId,
        searchFieldIds,
        sortFieldId,
        limit,
    }: LiveFieldValuesMatch,
): Record<string, unknown>[] => {
    const needle = search.toLowerCase();
    const toText = (value: unknown) =>
        value === null || value === undefined ? '' : String(value);
    const distinct = new Map<string, Record<string, unknown>>();
    rows.forEach((row) => {
        const value = row[valueFieldId];
        if (value === null || value === undefined) return;
        const matches =
            needle === '' ||
            searchFieldIds.some((id) =>
                toText(row[id]).toLowerCase().includes(needle),
            );
        const key = toText(value);
        if (matches && !distinct.has(key)) distinct.set(key, row);
    });
    // Numbers in number order, empty labels last, as a warehouse sort puts them
    const sortKey = (row: Record<string, unknown>) =>
        row[sortFieldId] ?? row[valueFieldId];
    return [...distinct.values()]
        .sort((a, b) => {
            const left = sortKey(a);
            const right = sortKey(b);
            if (left === null || left === undefined) return 1;
            if (right === null || right === undefined) return -1;
            return typeof left === 'number' && typeof right === 'number'
                ? left - right
                : String(left).localeCompare(String(right), undefined, {
                      numeric: true,
                  });
        })
        .slice(0, limit);
};

/**
 * Rows a live field value search reads: one page of the integration's API
 * (its whole row cap when it doesn't page), at least the values shown.
 */
const getLiveFieldValuesReadLimit = (
    apiSource: NonNullable<Explore['apiSource']>,
    limit: number,
    maxLimit: number,
) => {
    const { pageSize, maxRows } = getLiveIntegration(apiSource.integration)
        .query.limits;
    return Math.min(maxRows, maxLimit, Math.max(limit, pageSize ?? maxRows));
};

export async function getFieldValuesMetricQuery({
    account,
    projectUuid,
    table,
    initialFieldId,
    search,
    limit,
    maxLimit,
    filters,
    exploreResolver,
    userAttributes,
    authorizeInitialExplore,
}: {
    account: Account;
    projectUuid: string;
    table: string;
    initialFieldId: string;
    search: string;
    limit: unknown;
    maxLimit: number;
    filters: AndFilterGroup | undefined;
    exploreResolver: ExploreResolver;
    userAttributes: UserAttributeValueMap;
    authorizeInitialExplore?: (explore: Explore) => void;
}): Promise<{
    metricQuery: MetricQuery;
    explore: Explore;
    field: Dimension;
    initialExplore: Explore;
    initialField: Dimension;
    fieldId: string;
    labelFieldId: string | null;
    /** Set for a live source field: how its rows are matched on our side. */
    liveMatch: LiveFieldValuesMatch | null;
    /** Non-null when the field's config turns warehouse fetching off: the
     *  curated values matching the search (empty when none are configured).
     *  Callers must serve these instead of running the metric query. */
    staticResults: FilterAutocompleteValue[] | null;
}> {
    const parsedLimit = parseFieldValuesLimit(limit, maxLimit);

    if (!table) {
        throw new ParameterError(
            'Field value search requires a non-empty "table"',
        );
    }

    let explore = await exploreResolver.findExploreByTableName(
        projectUuid,
        table,
    );
    let fieldId = initialFieldId;
    let joinAliasBaseTable: string | undefined;
    if (!explore) {
        explore = await exploreResolver.findJoinAliasExplore(
            projectUuid,
            table,
        );
        if (explore && !isExploreError(explore)) {
            joinAliasBaseTable = explore.baseTable;
            fieldId = remapJoinAliasFieldId(
                initialFieldId,
                table,
                joinAliasBaseTable,
            );
        }
    }
    if (!explore) {
        explore = await exploreResolver.findExploreContainingTable(
            projectUuid,
            table,
        );
    }

    if (!explore) {
        throw new NotFoundError(`Explore ${table} does not exist`);
    } else if (isExploreError(explore)) {
        throw new NotFoundError(`Explore ${table} has errors`);
    }

    const initialExplore = explore;
    authorizeInitialExplore?.(initialExplore);
    const initialField = findFieldByIdInExplore(initialExplore, fieldId);

    if (!initialField) {
        throw new NotFoundError(`Can't dimension with id: ${fieldId}`);
    }

    if (!isDimension(initialField)) {
        throw new ParameterError(
            `Searching by field is only available for dimensions, but ${fieldId} is a ${initialField.type}`,
        );
    }

    // Attribute-gated tables/dimensions must not be enumerable, including
    // through curated (static) values.
    let visibleDimensions = getVisibleDimensionsForField(
        account,
        projectUuid,
        initialExplore,
        userAttributes,
        fieldId,
    );
    if (!(fieldId in visibleDimensions)) {
        throw new ForbiddenError(FIELD_VALUES_FORBIDDEN_MESSAGE);
    }

    const { filterAutocomplete } = initialField;
    const staticResults =
        filterAutocomplete && !filterAutocomplete.fetchFromWarehouse
            ? searchFilterAutocompleteValues(
                  filterAutocomplete.values ?? [],
                  search,
              ).slice(0, parsedLimit)
            : null;

    // Curated values answer the search on their own, so the lookup source is
    // only resolved when we would otherwise query the warehouse.
    const optionsFromDimension = staticResults
        ? undefined
        : filterAutocomplete?.optionsFromDimension;

    let field = initialField;
    if (optionsFromDimension) {
        const { model, dimension } = optionsFromDimension;
        const sourceExplore =
            (await exploreResolver.findExploreByTableName(
                projectUuid,
                model,
            )) ??
            (await exploreResolver.findJoinAliasExplore(projectUuid, model));
        if (!sourceExplore) {
            throw new NotFoundError(
                `Filter autocomplete for ${getItemId(
                    initialField,
                )} reads options from model '${model}', which has no explore (hidden models and seeds can't be used as a source)`,
            );
        }
        if (isExploreError(sourceExplore)) {
            throw new NotFoundError(
                `Filter autocomplete for ${getItemId(
                    initialField,
                )} reads options from model '${model}', whose explore has errors`,
            );
        }

        explore = sourceExplore;
        // An explore's name can differ from the table it is built on.
        fieldId = getItemId({
            table: sourceExplore.baseTable,
            name: dimension,
        });
        const sourceField = findFieldByIdInExplore(explore, fieldId);
        if (!sourceField) {
            throw new NotFoundError(
                `Filter autocomplete options source '${model}.${dimension}' does not exist`,
            );
        }
        if (!isDimension(sourceField)) {
            throw new ParameterError(
                `Filter autocomplete options source must be a dimension, but ${fieldId} is a ${sourceField.type}`,
            );
        }
        visibleDimensions = getVisibleDimensionsForField(
            account,
            projectUuid,
            sourceExplore,
            userAttributes,
            fieldId,
        );
        if (!(fieldId in visibleDimensions)) {
            throw new ForbiddenError(FIELD_VALUES_FORBIDDEN_MESSAGE);
        }
        field = sourceField;
    }

    let labelFieldId: string | null = null;
    const labelDimension = staticResults
        ? undefined
        : getFilterAutocompleteLabelDimension(filterAutocomplete);
    if (labelDimension) {
        const candidateLabelFieldId = getItemId({
            table: field.table,
            name: labelDimension,
        });
        if (candidateLabelFieldId !== getItemId(field)) {
            const resolvedLabelField = findFieldByIdInExplore(
                explore,
                candidateLabelFieldId,
            );
            if (!resolvedLabelField) {
                throw new NotFoundError(
                    `Can't find label dimension '${labelDimension}' in table '${field.table}'`,
                );
            }
            if (!isDimension(resolvedLabelField)) {
                throw new ParameterError(
                    `Label field must be a dimension, but ${candidateLabelFieldId} is a ${resolvedLabelField.type}`,
                );
            }
            if (!(candidateLabelFieldId in visibleDimensions)) {
                throw new ForbiddenError(FIELD_VALUES_FORBIDDEN_MESSAGE);
            }
            labelFieldId = candidateLabelFieldId;
        }
    }

    // Autocomplete ignores the field's caseSensitive setting.
    const searchFilter: FilterGroupItem = labelFieldId
        ? {
              id: uuidv4(),
              or: [
                  {
                      id: uuidv4(),
                      target: { fieldId: labelFieldId },
                      operator: FilterOperator.INCLUDE,
                      values: [search],
                      caseSensitive: false,
                  },
                  {
                      id: uuidv4(),
                      target: { fieldId },
                      operator: FilterOperator.INCLUDE,
                      values: [search],
                      caseSensitive: false,
                  },
              ],
          }
        : {
              id: uuidv4(),
              target: { fieldId },
              operator: FilterOperator.INCLUDE,
              values: [search],
              caseSensitive: false,
          };
    const sortFieldId = labelFieldId ?? getItemId(field);
    // A live source refuses operators it doesn't declare. It searches
    // with "contains" where every searched field takes it; otherwise the
    // first rows are read unfiltered and matched to the search here.
    const { apiSource } = explore;
    const searchFieldIds = labelFieldId ? [labelFieldId, fieldId] : [fieldId];
    const searchesInApi =
        !apiSource ||
        (searchFieldIds.every((id) =>
            apiSource.fields[id]?.filterOperators.includes(
                FilterOperator.INCLUDE,
            ),
        ) &&
            // The label/value OR group sits inside the query's AND group
            (searchFieldIds.length === 1 ||
                (getApiSourceCapabilities(apiSource).filters.or &&
                    getApiSourceCapabilities(apiSource).filters.nestedGroups)));
    const liveMatch: LiveFieldValuesMatch | null = apiSource
        ? {
              search: searchesInApi ? '' : search,
              valueFieldId: fieldId,
              searchFieldIds,
              sortFieldId,
              limit: parsedLimit,
          }
        : null;
    const autocompleteDimensionFilters: FilterGroupItem[] = apiSource
        ? [...(search && searchesInApi ? [searchFilter] : [])]
        : [
              searchFilter,
              {
                  id: uuidv4(),
                  target: {
                      fieldId,
                  },
                  operator: FilterOperator.NOT_NULL,
                  values: [],
              },
          ];
    if (filters && !optionsFromDimension) {
        if (!Array.isArray(filters.and)) {
            throw new ParameterError(
                'Filters must include an "and" array of filter rules',
            );
        }
        // Sibling dashboard filters arrive with the same join alias prefix as
        // the value field, so they need the same remap to survive the check.
        const siblingFilters = joinAliasBaseTable
            ? filters.and.map((filter) =>
                  isFilterRule(filter)
                      ? {
                            ...filter,
                            target: {
                                ...filter.target,
                                fieldId: remapJoinAliasFieldId(
                                    filter.target.fieldId,
                                    table,
                                    joinAliasBaseTable,
                                ),
                            },
                        }
                      : filter,
              )
            : filters.and;
        // Restricting to visible dimensions also stops gated dimensions being
        // probed through sibling filters.
        const filtersCompatibleWithExplore = siblingFilters.filter(
            (filter) =>
                isFilterRule(filter) &&
                filter.target.fieldId in visibleDimensions,
        );
        autocompleteDimensionFilters.push(...filtersCompatibleWithExplore);
    }

    const metricQuery: MetricQuery = {
        exploreName: explore.name,
        dimensions: labelFieldId
            ? [getItemId(field), labelFieldId]
            : [getItemId(field)],
        metrics: [],
        filters: {
            dimensions: {
                id: uuidv4(),
                and: autocompleteDimensionFilters,
            },
        },
        tableCalculations: [],
        // A live source's values are sorted here, after de-duplicating
        sorts: apiSource
            ? []
            : [
                  {
                      fieldId: sortFieldId,
                      descending: false,
                  },
              ],
        limit: apiSource
            ? getLiveFieldValuesReadLimit(apiSource, parsedLimit, maxLimit)
            : parsedLimit,
    };

    return {
        metricQuery,
        explore,
        field,
        initialExplore,
        initialField,
        fieldId,
        labelFieldId,
        liveMatch,
        staticResults,
    };
}

/** Distinct values of a chart's custom SQL dimension, queried on the chart's explore. */
export async function getCustomDimensionFieldValuesMetricQuery({
    account,
    projectUuid,
    exploreName,
    customDimension,
    search,
    limit,
    maxLimit,
    filters,
    exploreResolver,
    userAttributes,
}: {
    account: Account;
    projectUuid: string;
    exploreName: string;
    customDimension: CustomSqlDimension;
    search: string;
    limit: unknown;
    maxLimit: number;
    filters: AndFilterGroup | undefined;
    exploreResolver: Pick<ExploreResolver, 'findExploreByTableName'>;
    userAttributes: UserAttributeValueMap;
}) {
    const parsedLimit = parseFieldValuesLimit(limit, maxLimit);
    if (customDimension.dimensionType !== DimensionType.STRING) {
        throw new ParameterError(
            'Searching values is only available for string custom dimensions',
        );
    }
    const explore = await exploreResolver.findExploreByTableName(
        projectUuid,
        exploreName,
    );
    if (!explore || isExploreError(explore)) {
        throw new NotFoundError(`Explore ${exploreName} is not available`);
    }
    let visibleExplore: Explore;
    try {
        visibleExplore = auditAndFilterExplore({
            account,
            projectUuid,
            explore,
            userAttributes,
        });
    } catch (e) {
        if (e instanceof ForbiddenError) {
            throw new ForbiddenError(FIELD_VALUES_FORBIDDEN_MESSAGE);
        }
        throw e;
    }
    if (!(customDimension.table in visibleExplore.tables)) {
        throw new ForbiddenError(FIELD_VALUES_FORBIDDEN_MESSAGE);
    }
    const visibleDimensions = getDimensionMapFromTables(visibleExplore.tables);
    const allDimensions = getDimensionMapFromTables(explore.tables);
    const readsHiddenDimension = parseAllReferences(
        customDimension.sql,
        customDimension.table,
    ).some(({ refTable, refName }) => {
        const id = getItemId({ table: refTable, name: refName });
        return id in allDimensions && !(id in visibleDimensions);
    });
    if (readsHiddenDimension) {
        throw new ForbiddenError(FIELD_VALUES_FORBIDDEN_MESSAGE);
    }
    if (filters && !Array.isArray(filters.and)) {
        throw new ParameterError(
            'Filters must include an "and" array of filter rules',
        );
    }
    const fieldId = customDimension.id;
    const metricQuery: MetricQuery = {
        exploreName: explore.name,
        dimensions: [fieldId],
        metrics: [],
        filters: {
            dimensions: {
                id: uuidv4(),
                and: [
                    {
                        id: uuidv4(),
                        target: { fieldId },
                        operator: FilterOperator.INCLUDE,
                        values: [search],
                        caseSensitive: false,
                    },
                    {
                        id: uuidv4(),
                        target: { fieldId },
                        operator: FilterOperator.NOT_NULL,
                        values: [],
                    },
                    ...(filters?.and ?? []).filter(
                        (filter) =>
                            isFilterRule(filter) &&
                            filter.target.fieldId in visibleDimensions,
                    ),
                ],
            },
        },
        tableCalculations: [],
        sorts: [{ fieldId, descending: false }],
        limit: parsedLimit,
        customDimensions: [customDimension],
    };
    return {
        metricQuery,
        // Compiled like tile queries, so gated fields can't resolve in the SQL
        explore: visibleExplore,
        initialExplore: explore,
        fieldId,
        labelFieldId: null,
        liveMatch: null,
        staticResults: null,
    };
}
