import {
    convertItemTypeToDimensionType,
    DimensionType,
    FilterOperator,
    getAggregatedField,
    getItemId,
    getLimitSql,
    getParsedReference,
    getPivotValueColumnBaseName,
    hasPivotFunctions,
    isCustomBinDimension,
    isDimension,
    isSqlTableCalculation,
    isTableCalculation,
    isTransactSqlAdapter,
    lightdashVariablePattern,
    normalizeIndexColumns,
    ParameterError,
    parseTableCalculationFunctions,
    quoteFieldReference,
    renderFilterRuleSql,
    SortByDirection,
    SupportedDbtAdapter,
    TableCalculationFunctionCompiler,
    TimeFrames,
    VizAggregationOptions,
    VizSortBy,
    WarehouseSqlBuilder,
    type FilterRule,
    type ItemsMap,
    type PivotConfiguration,
    type PivotSortAnchor,
    type TableCalculation,
} from '@lightdash/common';
import Logger from '../../logging/logger';
import { prepareSqlForWrapping } from './sqlScript';
import {
    applyLimitToSqlQuery,
    sortDayOfWeekName,
    sortMonthName,
    sortQuarterName,
} from './utils';

const DEFAULT_PIVOT_ROW_LIMIT = 500;

/**
 * Generates SQL queries for pivoting tabular data with aggregations.
 *
 * Supports two modes:
 * 1. Simple aggregation - Groups by index columns and aggregates values
 * 2. Full pivot - Groups by additional columns to spread values across multiple columns
 *    (e.g., transforming rows of categories into separate columns for each category)
 */
export class PivotQueryBuilder {
    /**
     * Output column set to 1 on the row that carries the summed values of the
     * groups past the column limit (see `foldOverflowGroups`).
     */
    static readonly IS_OTHER_GROUP_COLUMN = 'is_other_group';

    private readonly sql: string;

    /**
     * Leading scripting statements (e.g. BigQuery `DECLARE`/`SET`) lifted out of
     * the user's SQL, so the rest can be wrapped in a CTE. Emitted above the
     * generated query, where the declared variables stay in scope.
     */
    private readonly scriptPrelude: string | null;

    private readonly pivotConfiguration: PivotConfiguration;

    private readonly limit: number | undefined;

    private readonly warehouseSqlBuilder: WarehouseSqlBuilder;

    private readonly itemsMap: ItemsMap;

    private readonly pivotTableCalculations: Record<string, TableCalculation>;

    /**
     * Column references for metrics that pivot table calculations depend on
     * but aren't in any pivot column list. These are carried through the CTE
     * pipeline under their original column name (no aggregation suffix).
     */
    private readonly implicitMetricReferences: string[];

    /**
     * Creates a new PivotQueryBuilder instance.
     * @param sql - The base SQL query to transform
     * @param pivotConfiguration - Configuration defining how to pivot the data
     * @param warehouseSqlBuilder - Database-specific SQL builder for proper quoting and syntax
     * @param limit - Optional row limit for the result set (defaults to 500)
     * @param itemsMap - Map of field references to field metadata for resolving time intervals
     */
    constructor(
        sql: string,
        pivotConfiguration: PivotConfiguration,
        warehouseSqlBuilder: WarehouseSqlBuilder,
        limit?: number,
        itemsMap?: ItemsMap,
    ) {
        const script = prepareSqlForWrapping(sql);
        this.sql = script.sql;
        this.scriptPrelude = script.prelude;
        this.pivotConfiguration = pivotConfiguration;
        this.limit = limit;
        this.warehouseSqlBuilder = warehouseSqlBuilder;
        this.itemsMap = itemsMap ?? {};
        this.pivotTableCalculations = this.identifyPivotTableCalculations();
        this.implicitMetricReferences = this.getImplicitMetricReferences();
    }

    private quoteIdentifier(reference: string): string {
        return quoteFieldReference(
            reference,
            this.warehouseSqlBuilder.getFieldQuoteChar(),
            this.warehouseSqlBuilder.getAdapterType(),
        );
    }

    private qualifyIdentifier(alias: string, reference: string): string {
        return `${alias}.${this.quoteIdentifier(reference)}`;
    }

    /**
     * Identifies table calculations that contain pivot functions.
     * @returns Record of table calculations keyed by their ID that use pivot functions
     */
    private identifyPivotTableCalculations(): Record<string, TableCalculation> {
        return Object.values(this.itemsMap).reduce<
            Record<string, TableCalculation>
        >((acc, item) => {
            // Only include if there are pivot functions
            if (
                isTableCalculation(item) &&
                isSqlTableCalculation(item) &&
                hasPivotFunctions(parseTableCalculationFunctions(item.sql))
            ) {
                const tcId = getItemId(item);
                acc[tcId] = item;
            }
            return acc;
        }, {});
    }

    /**
     * Identifies fields (typically metrics) referenced by pivot table calculations
     * that are not already present in valuesColumns, indexColumns, or groupByColumns.
     * These fields must be carried through group_by_query and the pivot pipeline
     * so that pivot_table_calculations can reference them.
     */
    private getImplicitMetricReferences(): string[] {
        if (Object.keys(this.pivotTableCalculations).length === 0) {
            return [];
        }

        const existingRefs = new Set(
            (this.pivotConfiguration.valuesColumns ?? []).map(
                (c) => c.reference,
            ),
        );
        for (const col of normalizeIndexColumns(
            this.pivotConfiguration.indexColumn,
        )) {
            existingRefs.add(col.reference);
        }
        for (const col of this.pivotConfiguration.groupByColumns ?? []) {
            existingRefs.add(col.reference);
        }
        for (const col of this.pivotConfiguration.sortOnlyDimensions ?? []) {
            existingRefs.add(col.reference);
        }
        for (const col of this.pivotConfiguration.passthroughDimensions ?? []) {
            existingRefs.add(col.reference);
        }

        const allTableCalculationIds = new Set(
            Object.values(this.itemsMap)
                .filter(isTableCalculation)
                .map(getItemId),
        );

        const referencedFields = new Set<string>();

        for (const tc of Object.values(this.pivotTableCalculations)) {
            if (isSqlTableCalculation(tc)) {
                const regex = new RegExp(lightdashVariablePattern.source, 'g');
                let match = regex.exec(tc.sql);
                while (match !== null) {
                    const ref = match[1];
                    const { refTable, refName } = getParsedReference(ref, '');
                    const fieldId = getItemId({
                        table: refTable,
                        name: refName,
                    });

                    // Check both fieldId and raw ref (mirrors replaceFieldReferencesWithAliases)
                    if (!existingRefs.has(fieldId) && !existingRefs.has(ref)) {
                        // Use fieldId for table-prefixed refs (metrics), raw ref for bare names (TCs)
                        const reference = refTable ? fieldId : ref;

                        if (!allTableCalculationIds.has(reference)) {
                            if (!(reference in this.itemsMap)) {
                                Logger.warn(
                                    `Pivot TC "${getItemId(tc)}" references unknown field "${reference}" — it will be treated as an implicit metric but may cause a SQL error if the column is missing from the base query`,
                                );
                            }
                            referencedFields.add(reference);
                        }
                    }
                    match = regex.exec(tc.sql);
                }
            }
        }

        return Array.from(referencedFields);
    }

    /**
     * Returns the set of column references that are both custom bin dimensions
     * AND have a sort entry in pivotConfiguration.sortBy.
     * MetricQueryBuilder always generates an `_order` column for bin dimensions,
     * but we only carry it through the pivot query when the bin is actively sorted.
     */
    private getSortedBinDimensionReferences(
        columns: Array<{ reference: string }>,
    ): Set<string> {
        const sortedRefs = new Set(
            this.pivotConfiguration.sortBy?.map((s) => s.reference) ?? [],
        );
        const result = new Set<string>();
        for (const col of columns) {
            if (
                sortedRefs.has(col.reference) &&
                isCustomBinDimension(this.itemsMap[col.reference])
            ) {
                result.add(col.reference);
            }
        }
        return result;
    }

    /**
     * Unpinned sort-only (undisplayed) table-calc sorts use row-level
     * semantics — MAX across all pivot columns — instead of the metric-sort
     * anchor: anchoring a per-(index, group) calc to one group yields NULL for
     * every index tuple absent from that group. Displayed table calcs, metrics
     * and explicitly pinned sorts (`pivotValues`) keep anchor semantics;
     * column ordering is not affected either way.
     */
    private isSortOnlyTableCalculation(reference: string): boolean {
        const item = this.itemsMap[reference];
        if (!item || !isTableCalculation(item)) return false;
        const isSortOnly = (this.pivotConfiguration.sortOnlyColumns ?? []).some(
            (col) => col.reference === reference,
        );
        if (!isSortOnly) return false;
        const sort = this.pivotConfiguration.sortBy?.find(
            (s) => s.reference === reference,
        );
        return !sort?.pivotValues?.length;
    }

    /**
     * Replaces `"reference"` with `alias."reference"` in a sort expression.
     * For custom bin dimensions, also replaces `"reference_order"` with `alias."reference_order"`.
     */
    private prefixSortExprWithAlias(
        sortExpr: string,
        reference: string,
        alias: string,
    ): string {
        let result = sortExpr.replaceAll(
            this.quoteIdentifier(reference),
            this.qualifyIdentifier(alias, reference),
        );
        if (isCustomBinDimension(this.itemsMap[reference])) {
            const orderReference = `${reference}_order`;
            result = result.replaceAll(
                this.quoteIdentifier(orderReference),
                this.qualifyIdentifier(alias, orderReference),
            );
        }
        return result;
    }

    /**
     * Returns the SQL NULLS FIRST/LAST clause based on the nullsFirst flag.
     * @param nullsFirst Whether to sort nulls first (undefined means no clause)
     * @returns SQL clause string (' NULLS FIRST', ' NULLS LAST', or '')
     */
    static getNullsFirstLast(nullsFirst: boolean | undefined): string {
        if (nullsFirst === undefined) return '';
        return nullsFirst ? ' NULLS FIRST' : ' NULLS LAST';
    }

    // Null placement for one sort key. Transact-SQL has no NULLS FIRST/LAST,
    // so it sorts on a leading null flag instead of a trailing clause.
    private nullsOrder(
        sortKey: string,
        nullsFirst: boolean | undefined,
    ): { prefix: string; suffix: string } {
        if (
            nullsFirst !== undefined &&
            isTransactSqlAdapter(this.warehouseSqlBuilder.getAdapterType())
        ) {
            const [whenNull, otherwise] = nullsFirst ? [0, 1] : [1, 0];
            return {
                prefix: `CASE WHEN ${sortKey} IS NULL THEN ${whenNull} ELSE ${otherwise} END, `,
                suffix: '',
            };
        }
        return {
            prefix: '',
            suffix: PivotQueryBuilder.getNullsFirstLast(nullsFirst),
        };
    }

    /**
     * Resolves sort field reference to SQL expression.
     * For name-based time intervals, returns CASE statement for chronological order.
     * @param reference Field reference from sortBy
     * @param descending Sort direction
     * @param nullsFirst Whether to sort nulls first (undefined means no NULLS clause)
     * @returns SQL sort expression
     */
    private resolveSortField(
        reference: string,
        descending: boolean,
        nullsFirst?: boolean,
    ): string {
        const field = this.itemsMap[reference];
        const sorted = (sortKey: string, sortSql: string) => {
            const nulls = this.nullsOrder(sortKey, nullsFirst);
            return `${nulls.prefix}${sortSql}${nulls.suffix}`;
        };

        // Custom bin dimensions use a separate _order column for numeric sorting.
        // MetricQueryBuilder always generates _order, but we only use it for
        // ORDER BY in the pivot query when the dimension is explicitly sorted.
        if (field && isCustomBinDimension(field)) {
            const isSorted = this.pivotConfiguration.sortBy?.some(
                (s) => s.reference === reference,
            );
            if (isSorted) {
                const orderColumn = this.quoteIdentifier(`${reference}_order`);
                return sorted(
                    orderColumn,
                    `${orderColumn}${descending ? ' DESC' : ' ASC'}`,
                );
            }
        }

        const referenceSql = this.quoteIdentifier(reference);
        const referenceSort = sorted(
            referenceSql,
            `${referenceSql}${descending ? ' DESC' : ' ASC'}`,
        );
        if (!field || !isDimension(field)) {
            return referenceSort;
        }

        const startOfWeek = this.warehouseSqlBuilder.getStartOfWeek();
        const fieldSql = this.quoteIdentifier(getItemId(field));

        switch (field.timeInterval) {
            case TimeFrames.MONTH_NAME:
                return sorted(fieldSql, sortMonthName(fieldSql, descending));
            case TimeFrames.DAY_OF_WEEK_NAME:
                return sorted(
                    fieldSql,
                    sortDayOfWeekName(fieldSql, startOfWeek, descending),
                );
            case TimeFrames.QUARTER_NAME:
                return sorted(fieldSql, sortQuarterName(fieldSql, descending));
            default:
                return referenceSort;
        }
    }

    /**
     * Builds a WITH clause from an array of CTE definitions.
     * @param ctes - Array of CTE strings (e.g., ["cte1 AS (...)", "cte2 AS (...)"])
     * @returns Complete WITH clause or empty string if no CTEs
     */
    static buildCtesSQL(ctes: string[]): string {
        return ctes.length > 0 ? `WITH ${ctes.join(',\n')}` : '';
    }

    /**
     * Assembles SQL parts into a complete query, filtering out undefined values.
     * @param parts - Array of SQL fragments to join
     * @returns Combined SQL string with newlines between parts
     */
    static assembleSqlParts(parts: Array<string | undefined>): string {
        return parts.filter((part) => part !== undefined).join('\n');
    }

    /**
     * Calculates the maximum number of columns allowed per value column.
     * @param valuesColumns - The value columns configuration
     * @param columnLimit - Maximum total columns allowed
     * @param metricsAsRows - When true, metrics are rows (not columns), so don't divide by valueColumnsCount
     * @returns Maximum columns per value to stay within pivot column limits
     */
    private static calculateMaxColumnsPerValueColumn(
        valuesColumns: PivotConfiguration['valuesColumns'],
        columnLimit: number,
        metricsAsRows?: boolean,
    ): number {
        // When metricsAsRows is true, metrics become rows instead of columns,
        // so we don't need to divide by valueColumnsCount.
        // This matches the frontend legacy pivot calculation behavior.
        if (metricsAsRows) {
            return columnLimit;
        }

        // Default: divide by value columns count (SQL runner and Explorer without metricsAsRows)
        const valueColumnsCount = valuesColumns?.length || 1;
        return Math.floor(columnLimit / valueColumnsCount);
    }

    /**
     * Generates ORDER BY clause from sort configuration.
     * @param sortBy - Sort configuration with column references and directions
     * @returns ORDER BY SQL clause or empty string if no sorting
     */
    private getOrderBySQL(sortBy: PivotConfiguration['sortBy']): string {
        if (!sortBy?.length) return '';

        return `ORDER BY ${sortBy
            .map((s) =>
                this.resolveSortField(
                    s.reference,
                    s.direction === SortByDirection.DESC,
                    s.nullsFirst,
                ),
            )
            .join(', ')}`;
    }

    /**
     * Returns the ordered, quoted column names exposed by filtered_rows (i.e.
     * the pivot output columns), so the final single-pass total_columns SELECT
     * can project them explicitly and drop the __grp_rn helper. Order mirrors
     * getPivotQuerySQL (+ pivot table calculations) so the output schema is
     * identical to the previous `SELECT p.*` form.
     */
    private getPivotOutputColumns(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        passthroughDimensions: PivotConfiguration['passthroughDimensions'],
    ): string[] {
        const names = [
            ...indexColumns.map((col) => col.reference),
            ...groupByColumns.map((col) => col.reference),
            ...(passthroughDimensions || []).map((col) => col.reference),
            ...(valuesColumns ?? []).map((col) =>
                PivotQueryBuilder.getValueColumnFieldName(
                    col.reference,
                    col.aggregation,
                ),
            ),
            ...this.implicitMetricReferences,
            'row_index',
            'column_index',
            ...Object.values(this.pivotTableCalculations).map(
                (tc) => `${tc.name}_any`,
            ),
        ];
        return [...new Set(names)].map((name) => this.quoteIdentifier(name));
    }

    /**
     * Generates the GROUP BY query CTE that performs aggregations.
     * @param indexColumns - Columns to use as row identifiers
     * @param valuesColumns - Columns to aggregate with their aggregation functions
     * @param groupByColumns - Additional columns to group by for pivoting
     * @param sortOnlyDimensions - Pivot-column dims that are hidden from display
     *   but still need to pass through the GROUP BY so they're available for
     *   column ORDER BY (sortOnlyDimensions in PivotConfiguration).
     * @param passthroughDimensions - Pivot-column dims that are hidden and
     *   NOT sort targets, but still need to pass through the GROUP BY so
     *   other fields' richText / image templates can reference them via
     *   `row.<table>.<field>.raw`. Unlike sortOnlyDimensions, they do NOT
     *   participate in any ORDER BY downstream.
     * @returns SQL for the group_by_query CTE
     */
    private getGroupByQuerySQL(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: PivotConfiguration['groupByColumns'],
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
        passthroughDimensions?: PivotConfiguration['passthroughDimensions'],
    ): string {
        const groupBySelectDimensions = [
            ...(groupByColumns || []).map((col) =>
                this.quoteIdentifier(col.reference),
            ),
            // Sort-only pivot dimensions must be in GROUP BY so their values
            // are available for column ORDER BY downstream. They are not
            // pivot-spread columns (not in groupByColumns), but they still
            // need to survive the aggregation pipeline.
            ...(sortOnlyDimensions || []).map((col) =>
                this.quoteIdentifier(col.reference),
            ),
            // Passthrough dimensions: hidden non-sort pivot dims that need
            // to flow through to row data so cross-field templates can read
            // their values via row.<table>.<field>.raw. Like sortOnlyDimensions
            // they survive GROUP BY but do not affect any ORDER BY.
            ...(passthroughDimensions || []).map((col) =>
                this.quoteIdentifier(col.reference),
            ),
            ...indexColumns.map((col) => this.quoteIdentifier(col.reference)),
        ];

        // Carry _order columns through for sorted custom bin dimensions.
        // sortOnlyDimensions must be included: a hidden, sorted custom-bin pivot
        // column drives the column ORDER BY via its _order companion, so that
        // column has to survive group_by_query.
        const sortedBinRefs = this.getSortedBinDimensionReferences([
            ...(groupByColumns || []),
            ...(sortOnlyDimensions || []),
            ...indexColumns,
        ]);
        for (const ref of sortedBinRefs) {
            groupBySelectDimensions.push(this.quoteIdentifier(`${ref}_order`));
        }

        const groupBySelectMetrics = (valuesColumns ?? []).map((col) => {
            const aggregationField = getAggregatedField(
                this.warehouseSqlBuilder,
                col.aggregation,
                col.reference,
            );
            const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                col.reference,
                col.aggregation,
            );
            return `${aggregationField} AS ${this.quoteIdentifier(fieldName)}`;
        });

        // Carry implicit metrics through using ANY_VALUE — these are already
        // aggregated in original_query, we just need them to survive the GROUP BY.
        // Only needed on the full pivot path (groupByColumns present) where
        // pivot_table_calculations will reference them. On the simple path
        // (no groupByColumns) they would leak into SELECT * with no consumer.
        const implicitMetricSelects =
            groupByColumns && groupByColumns.length > 0
                ? this.implicitMetricReferences.map((ref) => {
                      const passthrough = getAggregatedField(
                          this.warehouseSqlBuilder,
                          VizAggregationOptions.ANY,
                          ref,
                      );
                      return `${passthrough} AS ${this.quoteIdentifier(ref)}`;
                  })
                : [];

        const dedupedDimensions = Array.from(new Set(groupBySelectDimensions));

        // With no dimensions at all the values collapse to a single aggregate
        // row, so there is nothing to group by (big number charts).
        const groupBy = dedupedDimensions.length
            ? ` group by ${dedupedDimensions.join(', ')}`
            : '';

        return `SELECT ${[
            ...dedupedDimensions,
            ...groupBySelectMetrics,
            ...implicitMetricSelects,
        ].join(', ')} FROM original_query${groupBy}`;
    }

    /**
     * Gets the field name with aggregation suffix for value columns.
     * @param reference - The field reference
     * @param aggregation - The aggregation type
     * @returns The field name with aggregation suffix
     */
    static getValueColumnFieldName(
        reference: string,
        aggregation: string,
    ): string {
        return getPivotValueColumnBaseName(reference, aggregation);
    }

    /**
     * Builds ORDER BY clause for groupBy columns with their sort directions.
     * Respects sortBy order and uses column anchor values for value columns when available.
     * Appends any missing group by columns at the end.
     * @param groupByColumns - Group by columns to order by
     * @param valuesColumns - Value columns configuration
     * @param sortBy - Sort configuration for columns
     * @param metricFirstValueQueries - Map of CTE names to their definitions
     * @param sortOnlyDimensions - Hidden pivot-column dims that drive column ORDER BY
     *   but are not pivot-spread columns. They participate in ORDER BY the same way
     *   as groupByColumns but are not included in the groupByColumns DISTINCT SELECT.
     * @returns ORDER BY clause string for groupBy columns
     */
    private buildGroupByOrderBy(
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        sortBy: PivotConfiguration['sortBy'],
        metricFirstValueQueries: Record<
            string,
            { cteName: string; sql: string }
        >,
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
    ): string {
        const orderByParts: string[] = [];

        // All dimension columns that can appear in the ORDER BY:
        // visible groupByColumns + hidden sortOnlyDimensions
        const allOrderableDims = [
            ...groupByColumns,
            ...(sortOnlyDimensions || []),
        ];

        // When the declared pivot-column order is known, order the dimension
        // part of the ORDER BY by it so a hidden sort-only dim sorts at its
        // DECLARED position — i.e. hiding a dim leaves column order identical to
        // when it was visible. Returns undefined when not provided, so callers
        // fall back to the legacy "hoist sort-only to the front" behavior.
        const { pivotColumnsOrder } = this.pivotConfiguration;
        const orderDimsByDeclaredPosition = ():
            | typeof allOrderableDims
            | undefined => {
            if (!pivotColumnsOrder || pivotColumnsOrder.length === 0) {
                return undefined;
            }
            const byRef = new Map(
                allOrderableDims.map((d) => [d.reference, d]),
            );
            const declared = pivotColumnsOrder
                .map((d) => byRef.get(d.reference))
                .filter(
                    (d): d is (typeof allOrderableDims)[number] =>
                        d !== undefined,
                );
            const seen = new Set(declared.map((d) => d.reference));
            // Append any orderable dims missing from pivotColumnsOrder (safety).
            return [
                ...declared,
                ...allOrderableDims.filter((d) => !seen.has(d.reference)),
            ];
        };

        if (sortBy) {
            const isValueColumn = (sort: VizSortBy | undefined) =>
                valuesColumns?.some(
                    (valCol) => valCol.reference === sort?.reference,
                );

            const isOrderableDim = ({ reference }: VizSortBy) =>
                allOrderableDims.some((col) => col.reference === reference);

            // Create values order parts
            const valuesOrderByParts = sortBy
                .filter(isValueColumn)
                // Pinned sorts reorder rows only; columns keep natural order.
                .filter((sort) => !sort.pivotValues?.length)
                .reduce<string[]>((acc, sort) => {
                    const sortDirection =
                        sort.direction === SortByDirection.DESC
                            ? ' DESC'
                            : ' ASC';
                    const colAnchorCteName = `${sort.reference}_ca`;
                    if (metricFirstValueQueries[colAnchorCteName]) {
                        // The anchor value is folded into column_ranking's nested
                        // derived table (aliased `g`), so resolve against it.
                        const anchorValue = this.qualifyIdentifier(
                            'g',
                            `${colAnchorCteName}_value`,
                        );
                        const nulls = this.nullsOrder(
                            anchorValue,
                            sort.nullsFirst,
                        );
                        acc.push(
                            `${nulls.prefix}${anchorValue}${sortDirection}${nulls.suffix}`,
                        );
                    }
                    return acc;
                }, []);

            // Build groups order parts. Prefer declared-position ordering; when
            // pivotColumnsOrder is absent, fall back to the legacy behavior:
            //   1. sortOnlyDimensions that appear in sortBy lead (in sortBy order) —
            //      otherwise the visible groupBy (typically 1-to-1 with the
            //      sort helper) would dominate alphabetically and the helper
            //      would never get to break a tie.
            //   2. groupByColumns follow in their declared order (preserving
            //      issue #16871's invariant: sortBy order does NOT leak into
            //      groupByColumns ordering).
            //   3. remaining sortOnlyDimensions (without sortBy entries) trail.
            const orderedDims =
                orderDimsByDeclaredPosition() ??
                (() => {
                    const sortOnlyRefs = new Set(
                        (sortOnlyDimensions || []).map((d) => d.reference),
                    );
                    const leadingDims = sortBy
                        .filter((s) => sortOnlyRefs.has(s.reference))
                        .map((s) =>
                            allOrderableDims.find(
                                (d) => d.reference === s.reference,
                            ),
                        )
                        .filter(
                            (d): d is (typeof allOrderableDims)[number] =>
                                d !== undefined,
                        );
                    const leadingRefs = new Set(
                        leadingDims.map((d) => d.reference),
                    );
                    const trailingDims = allOrderableDims.filter(
                        (d) => !leadingRefs.has(d.reference),
                    );
                    return [...leadingDims, ...trailingDims];
                })();

            const groupsOrderByParts = orderedDims.map((col) => {
                const sort = sortBy.find((s) => s.reference === col.reference);
                const sortExpr = this.resolveSortField(
                    col.reference,
                    sort?.direction === SortByDirection.DESC,
                    sort?.nullsFirst,
                );
                return this.prefixSortExprWithAlias(
                    sortExpr,
                    col.reference,
                    'g',
                );
            });

            // Order parts cannot have values and groups interleaved. We have to ensure they are together by type
            const sortByValuesFirst = isValueColumn(
                sortBy.find((s) => isValueColumn(s) || isOrderableDim(s)),
            );
            if (sortByValuesFirst) {
                orderByParts.push(...valuesOrderByParts, ...groupsOrderByParts);
            } else {
                orderByParts.push(...groupsOrderByParts, ...valuesOrderByParts);
            }
        } else {
            // Default to all orderable dim columns with ASC direction, in
            // declared position when known (else original groupBy order).
            const dims = orderDimsByDeclaredPosition() ?? allOrderableDims;
            dims.forEach((col) => {
                orderByParts.push(
                    `${this.qualifyIdentifier('g', col.reference)} ASC`,
                );
            });
        }

        return orderByParts.join(', ');
    }

    /**
     * Builds ORDER BY clause for row_index calculation.
     * Maintains sort order from sortBy configuration and includes value columns.
     * When a value column is referenced, uses the anchor value from metric first value CTEs.
     *
     * @param indexColumns - Normalized index columns
     * @param valuesColumns - Value columns configuration
     * @param sortBy - Sort configuration for all columns
     * @param metricFirstValueQueries - Map of value column references to their CTE info
     * @returns ORDER BY clause string for row index ordering
     */
    private buildRowIndexOrderBy(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        sortBy: PivotConfiguration['sortBy'],
        metricFirstValueQueries: Record<
            string,
            { cteName: string; sql: string }
        >,
    ): string {
        if (!sortBy?.length) {
            // Default to all index columns with ASC direction
            return indexColumns
                .map(
                    (col) =>
                        `${this.qualifyIdentifier('g', col.reference)} ASC`,
                )
                .join(', ');
        }

        const orderByParts: string[] = [];
        const orderedIndexReferences = new Set<string>();

        // Process sortBy in order to maintain the specified sort priority
        for (const sort of sortBy) {
            const sortDirection =
                sort.direction === SortByDirection.DESC ? ' DESC' : ' ASC';

            // Check if this sort is for an index column
            const isIndexColumn = indexColumns.some(
                (indexCol) => indexCol.reference === sort.reference,
            );

            // Check if this is a value column
            const isValueColumn = valuesColumns?.some(
                (valCol) => valCol.reference === sort.reference,
            );

            if (isValueColumn) {
                // Use the anchor value folded into row_ranking's nested
                // derived table (aliased `g`).
                const rowAnchorCteName = `${sort.reference}_ra`;
                if (metricFirstValueQueries[rowAnchorCteName]) {
                    const anchorValue = this.qualifyIdentifier(
                        'g',
                        `${rowAnchorCteName}_value`,
                    );
                    const nulls = this.nullsOrder(anchorValue, sort.nullsFirst);
                    orderByParts.push(
                        `${nulls.prefix}${anchorValue}${sortDirection}${nulls.suffix}`,
                    );
                }
            } else if (isIndexColumn) {
                // Only include index columns in row ordering
                const sortExpr = this.resolveSortField(
                    sort.reference,
                    sort.direction === SortByDirection.DESC,
                    sort.nullsFirst,
                );
                const prefixedExpr = this.prefixSortExprWithAlias(
                    sortExpr,
                    sort.reference,
                    'g',
                );
                orderByParts.push(prefixedExpr);
                orderedIndexReferences.add(sort.reference);
            }
            // Skip other column types (like groupBy columns) as they shouldn't affect row ordering
        }

        // Ensure all index columns are included for proper dense_rank calculation,
        // including one also sorted as a value column (composer x that is also a y)
        for (const indexCol of indexColumns) {
            if (!orderedIndexReferences.has(indexCol.reference)) {
                const sortExpr = this.resolveSortField(
                    indexCol.reference,
                    false,
                );
                const prefixedExpr = this.prefixSortExprWithAlias(
                    sortExpr,
                    indexCol.reference,
                    'g',
                );
                orderByParts.push(prefixedExpr);
            }
        }

        return orderByParts.join(', ');
    }

    /**
     * Generates column anchor CTEs for value columns that have sorts.
     * Column anchors are used for column ordering (tie-breaking).
     *
     * @param valuesColumns - Value columns configuration
     * @param groupByColumns - Group by columns for partitioning
     * @param sortBy - Sort configuration to identify which value columns need anchor values
     * @returns Record mapping CTE names to their SQL definitions
     */
    private getColumnAnchorCTEs(
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
    ): Record<string, { cteName: string; sql: string }> {
        const result: Record<string, { cteName: string; sql: string }> = {};

        if (!valuesColumns || !sortBy) {
            return result;
        }

        valuesColumns.forEach((valCol) => {
            const sortConfig = sortBy.find(
                (sort) => sort.reference === valCol.reference,
            );
            if (!sortConfig) return;

            const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                valCol.reference,
                valCol.aggregation,
            );
            const sortDirection =
                sortConfig.direction === SortByDirection.DESC ? 'DESC' : 'ASC';
            const nullsFirstFlag = sortConfig.nullsFirst;

            const colAnchorCteName = `${valCol.reference}_ca`;
            const groupColumnReferences = groupByColumns
                .map((col) => this.quoteIdentifier(col.reference))
                .join(', ');

            const quotedFieldName = this.quoteIdentifier(fieldName);
            const colAnchorSql = `SELECT DISTINCT ${groupColumnReferences}, FIRST_VALUE(${quotedFieldName}) OVER (PARTITION BY ${groupColumnReferences} ORDER BY ${this.nullsOrder(quotedFieldName, nullsFirstFlag).prefix}${quotedFieldName} ${sortDirection}${this.nullsOrder(quotedFieldName, nullsFirstFlag).suffix} ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS ${this.quoteIdentifier(
                `${colAnchorCteName}_value`,
            )} FROM group_by_query`;

            result[colAnchorCteName] = {
                cteName: colAnchorCteName,
                sql: colAnchorSql,
            };
        });

        return result;
    }

    /**
     * Builds the nested derived table for column_ranking: a single DISTINCT scan
     * of group_by_query that produces the groupBy columns (plus any sort-only
     * dims / _order companions needed by the outer ORDER BY) and one
     * FIRST_VALUE `${ref}_ca_value` column per sorted value column. Folding the
     * anchor windows here keeps group_by_query referenced once and avoids a
     * cross-CTE window reference that Databricks/Spark can't resolve.
     */
    private buildColumnAnchorSubquerySQL(
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
    ): string {
        const groupColumnReferences = groupByColumns
            .map((col) => this.quoteIdentifier(col.reference))
            .join(', ');
        const usesGroupRank = this.partitionsByGroupRank();
        const groupRank = this.quoteIdentifier('__grp_rank');
        const anchorPartition = usesGroupRank
            ? groupRank
            : groupColumnReferences;

        // Dims the outer ORDER BY references: visible groupBys, sort-only dims,
        // and the _order companion of any sorted custom-bin dim among them.
        const dimSelects = [
            ...groupByColumns.map((col) => this.quoteIdentifier(col.reference)),
            ...(sortOnlyDimensions || []).map((col) =>
                this.quoteIdentifier(col.reference),
            ),
        ];
        const sortedBinRefs = this.getSortedBinDimensionReferences([
            ...groupByColumns,
            ...(sortOnlyDimensions || []),
        ]);
        for (const ref of sortedBinRefs) {
            dimSelects.push(this.quoteIdentifier(`${ref}_order`));
        }

        const firstValueSelects = (valuesColumns ?? []).reduce<string[]>(
            (acc, valCol) => {
                const sortConfig = sortBy?.find(
                    (sort) => sort.reference === valCol.reference,
                );
                if (!sortConfig) return acc;

                const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                    valCol.reference,
                    valCol.aggregation,
                );
                const sortDirection =
                    sortConfig.direction === SortByDirection.DESC
                        ? 'DESC'
                        : 'ASC';
                const nullsFirstFlag = sortConfig.nullsFirst;
                const colAnchorCteName = `${valCol.reference}_ca`;
                const quotedFieldName = this.quoteIdentifier(fieldName);
                acc.push(
                    `FIRST_VALUE(${quotedFieldName}) OVER (PARTITION BY ${anchorPartition} ORDER BY ${this.nullsOrder(quotedFieldName, nullsFirstFlag).prefix}${quotedFieldName} ${sortDirection}${this.nullsOrder(quotedFieldName, nullsFirstFlag).suffix} ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS ${this.quoteIdentifier(
                        `${colAnchorCteName}_value`,
                    )}`,
                );
                return acc;
            },
            [],
        );

        const selectParts = [...new Set(dimSelects), ...firstValueSelects].join(
            ', ',
        );

        const source = usesGroupRank
            ? `(SELECT q.*, DENSE_RANK() OVER (ORDER BY ${groupColumnReferences}) AS ${groupRank} FROM group_by_query q) q`
            : 'group_by_query';

        return `SELECT DISTINCT ${selectParts} FROM ${source}`;
    }

    /**
     * Generates the column_ranking CTE that computes column_index for each distinct groupBy combination.
     * This is needed to identify the anchor column (column_index = 1) for row sorting.
     *
     * @param groupByColumns - Group by columns (visible pivot-column dims)
     * @param valuesColumns - Value columns configuration
     * @param sortBy - Sort configuration
     * @param columnAnchorCTEs - Column anchor CTEs for metric-based column sorting
     * @param sortOnlyDimensions - Hidden pivot-column dims available in group_by_query
     *   that should influence the ORDER BY of column_ranking (and thus column order)
     *   but should NOT appear in the DISTINCT SELECT (so they don't create extra groups).
     * @returns SQL for the column_ranking CTE
     */
    private getColumnRankingSQL(
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        sortBy: PivotConfiguration['sortBy'],
        columnAnchorCTEs: Record<string, { cteName: string; sql: string }>,
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
    ): string {
        // DISTINCT SELECT contains only visible groupBy columns so that each
        // pivot column header combination maps to exactly one col_idx.
        // sortOnlyDimensions are NOT included here — they are helper dims that
        // only drive the ORDER BY, not the column identity.
        // Alias to bare names for downstream resolution (ClickHouse multi-join scoping).
        const groupByRefs = groupByColumns
            .map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            )
            .join(', ');

        // Build ORDER BY clause for column_index.
        // sortOnlyDimensions participate in the ORDER BY so they influence which
        // groupBy combination gets col_idx = 1, 2, 3, …
        const groupByOrderBy = this.buildGroupByOrderBy(
            groupByColumns,
            valuesColumns,
            sortBy,
            columnAnchorCTEs,
            sortOnlyDimensions,
        );

        // The row source is aliased `g` — the same alias group_by_query carries
        // everywhere else — so the shared ORDER BY builders resolve their
        // `g.`-qualified columns identically. With a metric sort it is the folded
        // anchor subquery (group_by_query scanned once); otherwise it is
        // group_by_query directly (dimension-sort path).
        const fromClause =
            Object.keys(columnAnchorCTEs).length > 0
                ? `(${this.buildColumnAnchorSubquerySQL(
                      valuesColumns,
                      groupByColumns,
                      sortBy,
                      sortOnlyDimensions,
                  )}) g`
                : 'group_by_query g';

        return `SELECT DISTINCT ${groupByRefs}, DENSE_RANK() OVER (ORDER BY ${groupByOrderBy}) AS ${this.quoteIdentifier(
            'col_idx',
        )} FROM ${fromClause}`;
    }

    /**
     * Renders a single anchor equality predicate by delegating to the filter
     * compiler, so boolean/date/timestamp pins emit type-correct SQL on every
     * warehouse. Null pins short-circuit to `IS NULL` since strict equality
     * never matches NULL columns.
     */
    private renderAnchorEqualitySql(
        reference: string,
        value: PivotSortAnchor['value'],
        alias: string = 'cr',
    ): string {
        const colSql = this.qualifyIdentifier(alias, reference);

        if (value === null) {
            return `(${colSql}) IS NULL`;
        }

        const item = this.itemsMap[reference];
        const fieldType = item
            ? convertItemTypeToDimensionType(item)
            : PivotQueryBuilder.inferDimensionTypeFromValue(value);

        const filterRule: FilterRule<FilterOperator, unknown> = {
            id: 'pivot-anchor',
            target: { fieldId: reference },
            operator: FilterOperator.EQUALS,
            values: [value],
        };

        return renderFilterRuleSql(
            filterRule,
            fieldType,
            colSql,
            this.warehouseSqlBuilder.getStringQuoteChar(),
            (s) => this.warehouseSqlBuilder.escapeString(s),
            this.warehouseSqlBuilder.getStartOfWeek(),
            this.warehouseSqlBuilder.getAdapterType(),
        );
    }

    /**
     * Fallback dimension type used when the pin's `reference` isn't a known
     * dimension in `itemsMap` (mostly tests). Cannot recover DATE/TIMESTAMP
     * from a string value here — callers in production paths always pass a
     * populated itemsMap.
     */
    private static inferDimensionTypeFromValue(
        value: string | number | boolean,
    ): DimensionType {
        if (typeof value === 'boolean') return DimensionType.BOOLEAN;
        if (typeof value === 'number') return DimensionType.NUMBER;
        return DimensionType.STRING;
    }

    /**
     * A pin covering every groupBy column. Partial or stale pins don't identify
     * one pivot column, so they are ignored and the sort uses the leftmost column.
     */
    private static getFullPin(
        pivotValues: VizSortBy['pivotValues'] | undefined,
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
    ): Map<string, PivotSortAnchor> | null {
        if (!pivotValues?.length) return null;
        const pinByRef = new Map(pivotValues.map((pv) => [pv.reference, pv]));
        const fullyCovered = groupByColumns.every((c) =>
            pinByRef.has(c.reference),
        );
        return fullyCovered ? pinByRef : null;
    }

    private static isFullyPinned(
        sort: VizSortBy | undefined,
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
    ): boolean {
        return (
            PivotQueryBuilder.getFullPin(sort?.pivotValues, groupByColumns) !==
            null
        );
    }

    /**
     * Predicate matching the pinned pivot column on the aliased group_by_query
     * scan, or null without a full pin. The pin is compared as a literal rather
     * than resolved through an anchor CTE: a pinned value with no rows then
     * yields a NULL row anchor (sorted as empty) instead of an empty CTE that
     * would drop every row on the join.
     */
    private buildPinnedAnchorPredicate(
        pivotValues: VizSortBy['pivotValues'] | undefined,
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        alias: string,
    ): string | null {
        const pinByRef = PivotQueryBuilder.getFullPin(
            pivotValues,
            groupByColumns,
        );
        if (!pinByRef) return null;

        return groupByColumns
            .map((c) =>
                this.renderAnchorEqualitySql(
                    c.reference,
                    pinByRef.get(c.reference)!.value,
                    alias,
                ),
            )
            .join(' AND ');
    }

    /**
     * Generates the anchor_column CTE that identifies the groupBy value(s) used as
     * the row-sort anchor: the "first pivot column" (col_idx = 1). When users
     * sort by a metric, rows are ordered by their metric value in this column
     * (e.g. the latest month when columns are sorted DESC by date). Pinned sorts
     * don't use it — see `buildPinnedAnchorPredicate`. Uses ORDER BY + LIMIT 1
     * for deterministic selection.
     *
     * @param groupByColumns - Group by columns
     * @param sortBy - Sort configuration to determine ORDER BY direction
     * @returns SQL for the anchor_column CTE
     */
    private getAnchorColumnSQL(
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
    ): string {
        // Select each groupBy column with an alias for use in CROSS JOIN
        const selectParts = groupByColumns
            .map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'cr',
                        col.reference,
                    )} AS ${this.quoteIdentifier(`anchor_${col.reference}`)}`,
            )
            .join(', ');

        // Build ORDER BY clause - use the same direction as the column sort
        const orderByParts = groupByColumns.map((col) => {
            const sort = sortBy?.find((s) => s.reference === col.reference);
            const direction =
                sort?.direction === SortByDirection.DESC ? 'DESC' : 'ASC';
            return `${this.qualifyIdentifier('cr', col.reference)} ${direction}`;
        });

        // ORDER BY + LIMIT 1 ensures deterministic, scalar result
        return `SELECT ${selectParts} FROM column_ranking cr WHERE ${this.quoteIdentifier(
            'col_idx',
        )} = 1 ORDER BY ${orderByParts.join(', ')} ${getLimitSql(
            this.warehouseSqlBuilder.getAdapterType(),
            1,
            { hasOrderBy: true },
        )}`;
    }

    /**
     * Generates row anchor CTEs for sorted value columns. Each row anchor pulls
     * the metric value at its anchor column via CROSS JOIN, so row ordering uses
     * that single column rather than an aggregate across all columns.
     */
    private getRowAnchorCTEs(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
    ): Record<string, { cteName: string; sql: string }> {
        const result: Record<string, { cteName: string; sql: string }> = {};

        if (!valuesColumns || !sortBy || indexColumns.length === 0) {
            return result;
        }

        const indexColumnRefs = indexColumns
            .map((col) => this.qualifyIdentifier('q', col.reference))
            .join(', ');

        const indexColumnGroupBy = indexColumns
            .map((col) => this.qualifyIdentifier('q', col.reference))
            .join(', ');

        // Build condition to match anchor column using CROSS JOIN alias.
        const anchorMatchConditions = groupByColumns
            .map((col) =>
                this.warehouseSqlBuilder.getNullSafeEqualSql(
                    this.qualifyIdentifier('q', col.reference),
                    this.qualifyIdentifier('ac', `anchor_${col.reference}`),
                ),
            )
            .join(' AND ');

        valuesColumns.forEach((valCol) => {
            const sortConfig = sortBy.find(
                (sort) => sort.reference === valCol.reference,
            );
            if (!sortConfig) return;

            const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                valCol.reference,
                valCol.aggregation,
            );

            const rowAnchorCteName = `${valCol.reference}_ra`;

            // Sort-only table calcs aggregate across ALL pivot columns — no anchor
            if (this.isSortOnlyTableCalculation(valCol.reference)) {
                result[rowAnchorCteName] = {
                    cteName: rowAnchorCteName,
                    sql: `SELECT ${indexColumnRefs}, MAX(${this.qualifyIdentifier(
                        'q',
                        fieldName,
                    )}) AS ${this.quoteIdentifier(
                        `${rowAnchorCteName}_value`,
                    )} FROM group_by_query q GROUP BY ${indexColumnGroupBy}`,
                };
                return;
            }

            // Use CROSS JOIN with anchor_column and conditional aggregation
            // MAX is used because there should be at most one value per (indexCols, anchorCol)
            const rowAnchorSql = `SELECT ${indexColumnRefs}, MAX(CASE WHEN ${anchorMatchConditions} THEN ${this.qualifyIdentifier(
                'q',
                fieldName,
            )} END) AS ${this.quoteIdentifier(
                `${rowAnchorCteName}_value`,
            )} FROM group_by_query q CROSS JOIN anchor_column ac GROUP BY ${indexColumnGroupBy}`;

            result[rowAnchorCteName] = {
                cteName: rowAnchorCteName,
                sql: rowAnchorSql,
            };
        });

        return result;
    }

    /**
     * Generates all metric anchor CTEs for pivot sorting.
     * Returns column anchors, column ranking, anchor column, and row anchors in the correct order.
     *
     * @param indexColumns - Normalized index columns
     * @param valuesColumns - Value columns configuration
     * @param groupByColumns - Group by columns (visible pivot-column dims)
     * @param sortBy - Sort configuration
     * @param sortOnlyDimensions - Hidden pivot-column dims that influence column ORDER BY
     * @returns Object containing all anchor-related CTEs and the combined metricFirstValueQueries map
     */
    private getMetricAnchorCTEs(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
    ): {
        columnRankingCTE: string | null;
        anchorColumnCTEs: string[];
        metricFirstValueQueries: Record<
            string,
            { cteName: string; sql: string }
        >;
        rowAnchorQueries: Record<string, { cteName: string; sql: string }>;
    } {
        // Column anchor metadata (for column ordering). The map's keys gate which
        // ORDER BY value parts are emitted; the FIRST_VALUE windows themselves are
        // folded into column_ranking's nested scan.
        const columnAnchorQueries = this.getColumnAnchorCTEs(
            valuesColumns,
            groupByColumns,
            sortBy,
        );

        // When sorting by a metric value, we need the column_ranking CTE so
        // that pivot_query can read col_idx from a precomputed scope instead
        // of emitting an inline Window ORDER BY that references the sibling
        // *_ca CTE — Databricks/Spark inlines those CTEs and can't
        // resolve the cross-CTE column reference inside a Window function.
        // Row anchor CTEs (and the anchor_column CTE that feeds them) only
        // make sense when there are row dimensions to rank — without them
        // every row has row_index = 1.
        const sortedValueColumns = (valuesColumns ?? []).filter((valCol) =>
            sortBy?.some((sort) => sort.reference === valCol.reference),
        );
        const hasMetricSort = sortedValueColumns.length > 0;
        // A sort-only dimension also drives the column ORDER BY, which means
        // we need column_ranking (for the precomputed ranking path) even when
        // there is no metric sort. This keeps Databricks/Spark from emitting
        // inline Window functions that reference cross-CTE columns.
        const hasDimSort =
            sortOnlyDimensions?.some((dim) =>
                sortBy?.some((sort) => sort.reference === dim.reference),
            ) ?? false;
        const needsColumnRanking = hasMetricSort || hasDimSort;
        const needsRowAnchor = hasMetricSort && indexColumns.length > 0;

        let columnRankingCTE: string | null = null;
        let anchorColumnCTEs: string[] = [];
        let rowAnchorQueries: Record<string, { cteName: string; sql: string }> =
            {};

        if (needsColumnRanking) {
            const columnRankingSQL = this.getColumnRankingSQL(
                groupByColumns,
                valuesColumns,
                sortBy,
                columnAnchorQueries,
                sortOnlyDimensions,
            );
            columnRankingCTE = `column_ranking AS (${columnRankingSQL})`;

            if (needsRowAnchor) {
                // Sort-only table calcs order by MAX across all pivot columns and
                // pinned sorts compare their pin inline, so anchor_column is only
                // needed for a metric sort anchored to the first column.
                const needsAnchorColumn = sortedValueColumns.some(
                    (valCol) =>
                        !this.isSortOnlyTableCalculation(valCol.reference) &&
                        !PivotQueryBuilder.isFullyPinned(
                            sortBy?.find(
                                (s) => s.reference === valCol.reference,
                            ),
                            groupByColumns,
                        ),
                );
                if (needsAnchorColumn) {
                    const anchorColumnSQL = this.getAnchorColumnSQL(
                        groupByColumns,
                        sortBy,
                    );
                    anchorColumnCTEs = [
                        `anchor_column AS (${anchorColumnSQL})`,
                    ];
                }

                rowAnchorQueries = this.getRowAnchorCTEs(
                    indexColumns,
                    valuesColumns,
                    groupByColumns,
                    sortBy,
                );
            }
        }

        // Combine all queries for the metricFirstValueQueries map (used by getPivotQuerySQL)
        const metricFirstValueQueries = {
            ...columnAnchorQueries,
            ...rowAnchorQueries,
        };

        return {
            columnRankingCTE,
            anchorColumnCTEs,
            metricFirstValueQueries,
            rowAnchorQueries,
        };
    }

    /**
     * Generates the pivot query CTE that adds row and column indexes.
     * Joins with metric first value CTEs when value columns are used for sorting.
     * @param indexColumns - Columns used as row identifiers
     * @param valuesColumns - Aggregated value columns
     * @param groupByColumns - Columns to pivot into separate columns
     * @param sortBy - Sort configuration for row ordering
     * @param metricFirstValueQueries - Map of value column references to their CTE info
     * @returns SQL for the pivot_query CTE with ranking columns
     */

    /**
     * Builds the nested derived table for row_ranking: a single scan of
     * group_by_query grouped by the index columns that produces one
     * MAX(CASE …) `${ref}_ra_value` column per sorted value column — the metric
     * value at that metric's anchor column. Pinned sorts match their pin
     * inline; unpinned metric sorts CROSS JOIN the shared anchor_column once.
     */
    private buildRowAnchorSubquerySQL(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
    ): string {
        // Index columns (and the _order companion of any sorted custom-bin index
        // dim) carried through both SELECT and GROUP BY.
        const indexRefs = indexColumns.map((col) =>
            this.qualifyIdentifier('q', col.reference),
        );
        const sortedBinRefs =
            this.getSortedBinDimensionReferences(indexColumns);
        for (const ref of sortedBinRefs) {
            indexRefs.push(this.qualifyIdentifier('q', `${ref}_order`));
        }
        const indexSelect = indexRefs.join(', ');

        const sortedValueColumns = (valuesColumns ?? []).filter((valCol) =>
            sortBy?.some((sort) => sort.reference === valCol.reference),
        );

        const anchorColumnMatch = groupByColumns
            .map((col) =>
                this.warehouseSqlBuilder.getNullSafeEqualSql(
                    this.qualifyIdentifier('q', col.reference),
                    this.qualifyIdentifier('ac', `anchor_${col.reference}`),
                ),
            )
            .join(' AND ');

        let usesAnchorColumn = false;
        const maxCaseSelects = sortedValueColumns.map((valCol) => {
            const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                valCol.reference,
                valCol.aggregation,
            );
            const valueAlias = this.quoteIdentifier(
                `${valCol.reference}_ra_value`,
            );
            // Sort-only table calcs aggregate across ALL pivot columns (row-level
            // semantics) — only metric sorts need an anchor column.
            if (this.isSortOnlyTableCalculation(valCol.reference)) {
                return `MAX(${this.qualifyIdentifier(
                    'q',
                    fieldName,
                )}) AS ${valueAlias}`;
            }
            const pinPredicate = this.buildPinnedAnchorPredicate(
                sortBy?.find((s) => s.reference === valCol.reference)
                    ?.pivotValues,
                groupByColumns,
                'q',
            );
            if (!pinPredicate) usesAnchorColumn = true;
            return `MAX(CASE WHEN ${
                pinPredicate ?? anchorColumnMatch
            } THEN ${this.qualifyIdentifier('q', fieldName)} END) AS ${valueAlias}`;
        });

        const crossJoin = usesAnchorColumn
            ? ' CROSS JOIN anchor_column ac'
            : '';

        return `SELECT ${indexSelect}, ${maxCaseSelects.join(
            ', ',
        )} FROM group_by_query q${crossJoin} GROUP BY ${indexSelect}`;
    }

    /**
     * Generates the row_ranking CTE that computes row_index for each distinct
     * index column combination. Isolates Window function + anchor value references
     * in a self-contained CTE so Databricks/Spark can resolve them when inlining.
     *
     * @param indexColumns - Index columns for row identification
     * @param valuesColumns - Value columns configuration
     * @param groupByColumns - Group by columns (used to match the anchor column)
     * @param sortBy - Sort configuration
     * @param rowAnchorQueries - Row anchor map (presence drives whether the
     *   anchor aggregation is folded into a nested subquery)
     * @returns SQL for the row_ranking CTE
     */
    private getRowRankingSQL(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
        rowAnchorQueries: Record<string, { cteName: string; sql: string }>,
    ): string {
        // Alias to bare names for downstream resolution (ClickHouse multi-join scoping).
        const indexRefs = indexColumns
            .map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            )
            .join(', ');

        // Reuse buildRowIndexOrderBy to get the same ORDER BY logic
        const rowIndexOrderBy = this.buildRowIndexOrderBy(
            indexColumns,
            valuesColumns,
            sortBy,
            rowAnchorQueries,
        );

        // The row source is aliased `g` — the same alias group_by_query carries
        // everywhere else — so the shared ORDER BY builder resolves its
        // `g.`-qualified columns identically. With a metric sort it is the folded
        // anchor subquery (group_by_query scanned once); otherwise it is
        // group_by_query directly (dimension-sort path).
        const fromClause =
            Object.keys(rowAnchorQueries).length > 0
                ? `(${this.buildRowAnchorSubquerySQL(
                      indexColumns,
                      valuesColumns,
                      groupByColumns,
                      sortBy,
                  )}) g`
                : 'group_by_query g';

        return `SELECT DISTINCT ${indexRefs}, DENSE_RANK() OVER (ORDER BY ${rowIndexOrderBy}) AS ${this.quoteIdentifier(
            'row_index',
        )} FROM ${fromClause}`;
    }

    /**
     * Single-scan pivot body for engines that don't materialize CTEs (Trino,
     * Athena): collapses the column_ranking + anchor_column + row_ranking +
     * pivot_query form into one pivot_query that scans group_by_query once,
     * stacking the anchor/rank windows as four nested derived tables (each
     * aliased `g`). No SELECT DISTINCT is needed because each anchor value is
     * constant within its combo, so the ranks match the DISTINCT form.
     */
    private buildStackedPivotQuerySQL(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
        metricFirstValueQueries: Record<
            string,
            { cteName: string; sql: string }
        >,
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
        passthroughDimensions?: PivotConfiguration['passthroughDimensions'],
    ): string {
        const groupColumnReferences = groupByColumns
            .map((col) => this.quoteIdentifier(col.reference))
            .join(', ');

        // Layer 1 — column anchor: FIRST_VALUE per sorted value column.
        const firstValueSelects = (valuesColumns ?? []).reduce<string[]>(
            (acc, valCol) => {
                const sortConfig = sortBy?.find(
                    (sort) => sort.reference === valCol.reference,
                );
                if (!sortConfig) return acc;

                const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                    valCol.reference,
                    valCol.aggregation,
                );
                const sortDirection =
                    sortConfig.direction === SortByDirection.DESC
                        ? 'DESC'
                        : 'ASC';
                const nullsFirstFlag = sortConfig.nullsFirst;
                const colAnchorCteName = `${valCol.reference}_ca`;
                const quotedFieldName = this.quoteIdentifier(fieldName);
                acc.push(
                    `FIRST_VALUE(${quotedFieldName}) OVER (PARTITION BY ${groupColumnReferences} ORDER BY ${this.nullsOrder(quotedFieldName, nullsFirstFlag).prefix}${quotedFieldName} ${sortDirection}${this.nullsOrder(quotedFieldName, nullsFirstFlag).suffix} ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS ${this.quoteIdentifier(
                        `${colAnchorCteName}_value`,
                    )}`,
                );
                return acc;
            },
            [],
        );
        const columnAnchorLayer = `SELECT g.*${
            firstValueSelects.length > 0
                ? `, ${firstValueSelects.join(', ')}`
                : ''
        } FROM group_by_query g`;

        // Layer 2 — col_idx: DENSE_RANK over the same column ORDER BY as column_ranking.
        const groupByOrderBy = this.buildGroupByOrderBy(
            groupByColumns,
            valuesColumns,
            sortBy,
            metricFirstValueQueries,
            sortOnlyDimensions,
        );
        const colIdxLayer = `SELECT g.*, DENSE_RANK() OVER (ORDER BY ${groupByOrderBy}) AS ${this.quoteIdentifier(
            'col_idx',
        )} FROM (${columnAnchorLayer}) g`;

        // Layer 3 — row anchor: metric value at each metric's anchor column
        // (col_idx = 1, or its rebased pin), constant per index combo.
        const indexPartition = indexColumns
            .map((col) => this.qualifyIdentifier('g', col.reference))
            .join(', ');
        const maxCaseSelects = (valuesColumns ?? []).reduce<string[]>(
            (acc, valCol) => {
                const sortConfig = sortBy?.find(
                    (sort) => sort.reference === valCol.reference,
                );
                if (!sortConfig) return acc;

                const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                    valCol.reference,
                    valCol.aggregation,
                );
                // Sort-only table calcs aggregate across ALL pivot columns — no anchor
                if (this.isSortOnlyTableCalculation(valCol.reference)) {
                    acc.push(
                        `MAX(${this.qualifyIdentifier(
                            'g',
                            fieldName,
                        )}) OVER (PARTITION BY ${indexPartition}) AS ${this.quoteIdentifier(
                            `${valCol.reference}_ra_value`,
                        )}`,
                    );
                    return acc;
                }
                const anchorPredicate =
                    this.buildPinnedAnchorPredicate(
                        sortConfig.pivotValues,
                        groupByColumns,
                        'g',
                    ) ?? `${this.quoteIdentifier('col_idx')} = 1`;
                acc.push(
                    `MAX(CASE WHEN ${anchorPredicate} THEN ${this.qualifyIdentifier(
                        'g',
                        fieldName,
                    )} END) OVER (PARTITION BY ${indexPartition}) AS ${this.quoteIdentifier(
                        `${valCol.reference}_ra_value`,
                    )}`,
                );
                return acc;
            },
            [],
        );
        const rowAnchorLayer = `SELECT g.*${
            maxCaseSelects.length > 0 ? `, ${maxCaseSelects.join(', ')}` : ''
        } FROM (${colIdxLayer}) g`;

        // Layer 4 — row_index + final projection (columns mirror getPivotQuerySQL).
        const selectReferences = [
            ...indexColumns.map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            ),
            ...groupByColumns.map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            ),
            ...(passthroughDimensions || []).map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            ),
            ...(valuesColumns || []).map((col) => {
                const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                    col.reference,
                    col.aggregation,
                );
                return `${this.qualifyIdentifier(
                    'g',
                    fieldName,
                )} AS ${this.quoteIdentifier(fieldName)}`;
            }),
            ...this.implicitMetricReferences.map(
                (ref) =>
                    `${this.qualifyIdentifier(
                        'g',
                        ref,
                    )} AS ${this.quoteIdentifier(ref)}`,
            ),
        ];
        const rowIndexOrderBy = this.buildRowIndexOrderBy(
            indexColumns,
            valuesColumns,
            sortBy,
            metricFirstValueQueries,
        );

        return `SELECT ${selectReferences.join(
            ', ',
        )}, DENSE_RANK() OVER (ORDER BY ${rowIndexOrderBy}) AS ${this.quoteIdentifier(
            'row_index',
        )}, ${this.qualifyIdentifier(
            'g',
            'col_idx',
        )} AS ${this.quoteIdentifier('column_index')} FROM (${rowAnchorLayer}) g`;
    }

    private getPivotQuerySQL(
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
        metricFirstValueQueries: Record<
            string,
            { cteName: string; sql: string }
        >,
        usePrecomputedRankings: boolean = false,
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
        passthroughDimensions?: PivotConfiguration['passthroughDimensions'],
    ): string {
        // Alias to bare names so filtered_rows and the count subquery can
        // resolve them (ClickHouse exposes multi-join CTE columns only under
        // the `g.` qualifier).
        const selectReferences = [
            ...indexColumns.map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            ),
            ...groupByColumns.map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            ),
            // Passthrough dimensions: hidden non-sort pivot dims that need
            // to flow through to row data for cross-field richText/image
            // templates. They are in group_by_query (added by
            // getGroupByQuerySQL) but not pivot-spread, so include them
            // explicitly here so they reach the final SELECT.
            ...(passthroughDimensions || []).map(
                (col) =>
                    `${this.qualifyIdentifier(
                        'g',
                        col.reference,
                    )} AS ${this.quoteIdentifier(col.reference)}`,
            ),
            ...(valuesColumns || []).map((col) => {
                const fieldName = PivotQueryBuilder.getValueColumnFieldName(
                    col.reference,
                    col.aggregation,
                );
                return `${this.qualifyIdentifier(
                    'g',
                    fieldName,
                )} AS ${this.quoteIdentifier(fieldName)}`;
            }),
            // Implicit metrics — carried under their original column name
            ...this.implicitMetricReferences.map(
                (ref) =>
                    `${this.qualifyIdentifier(
                        'g',
                        ref,
                    )} AS ${this.quoteIdentifier(ref)}`,
            ),
        ];

        if (usePrecomputedRankings) {
            // Join with precomputed row_ranking and column_ranking CTEs.
            // This avoids Window functions in pivot_query — anchor column references
            // stay isolated in the ranking CTEs where Databricks/Spark can resolve
            // them within each CTE's self-contained scope.
            let fromClause = 'group_by_query g';
            const joins: string[] = [];

            if (indexColumns.length > 0) {
                const rowRankJoinConditions = indexColumns
                    .map((col) =>
                        this.warehouseSqlBuilder.getNullSafeEqualJoinSql(
                            this.qualifyIdentifier('g', col.reference),
                            this.qualifyIdentifier('rr', col.reference),
                        ),
                    )
                    .join(' AND ');
                joins.push(
                    `LEFT JOIN row_ranking rr ON ${rowRankJoinConditions}`,
                );
            }

            const colRankJoinConditions = groupByColumns
                .map((col) =>
                    this.warehouseSqlBuilder.getNullSafeEqualJoinSql(
                        this.qualifyIdentifier('g', col.reference),
                        this.qualifyIdentifier('cr', col.reference),
                    ),
                )
                .join(' AND ');
            joins.push(
                `LEFT JOIN column_ranking cr ON ${colRankJoinConditions}`,
            );

            if (joins.length > 0) {
                fromClause += ` ${joins.join(' ')}`;
            }

            const rowIndexExpression =
                indexColumns.length > 0
                    ? this.qualifyIdentifier('rr', 'row_index')
                    : '1';

            return `SELECT ${selectReferences.join(
                ', ',
            )}, ${rowIndexExpression} AS ${this.quoteIdentifier(
                'row_index',
            )}, ${this.qualifyIdentifier(
                'cr',
                'col_idx',
            )} AS ${this.quoteIdentifier('column_index')} FROM ${fromClause}`;
        }

        // Original path: compute rankings inline with Window functions
        let fromClause = 'group_by_query g';
        const joins: string[] = [];

        // Add joins for metric first value CTEs
        // Use LEFT JOIN to preserve all rows even when anchor values are NULL
        Object.values(metricFirstValueQueries).forEach(({ cteName }) => {
            if (cteName.endsWith('_ra')) {
                // Join on index columns for row anchor CTEs
                // Skip if no index columns (row anchor CTEs shouldn't exist in this case)
                if (indexColumns.length > 0) {
                    const joinConditions = indexColumns
                        .map((col) =>
                            this.warehouseSqlBuilder.getNullSafeEqualJoinSql(
                                this.qualifyIdentifier('g', col.reference),
                                `${this.quoteIdentifier(
                                    cteName,
                                )}.${this.quoteIdentifier(col.reference)}`,
                            ),
                        )
                        .join(' AND ');
                    joins.push(
                        `LEFT JOIN ${this.quoteIdentifier(cteName)} ON ${joinConditions}`,
                    );
                }
            } else if (cteName.endsWith('_ca')) {
                // Join on group columns for column anchor CTEs
                const joinConditions = groupByColumns
                    .map((col) =>
                        this.warehouseSqlBuilder.getNullSafeEqualJoinSql(
                            this.qualifyIdentifier('g', col.reference),
                            `${this.quoteIdentifier(
                                cteName,
                            )}.${this.quoteIdentifier(col.reference)}`,
                        ),
                    )
                    .join(' AND ');
                joins.push(
                    `LEFT JOIN ${this.quoteIdentifier(cteName)} ON ${joinConditions}`,
                );
            }
        });

        if (joins.length > 0) {
            fromClause += ` ${joins.join(' ')}`;
        }

        // Build ORDER BY for row_index - should only consider index columns, not groupBy columns
        const rowIndexOrderBy = this.buildRowIndexOrderBy(
            indexColumns,
            valuesColumns,
            sortBy,
            metricFirstValueQueries,
        );

        const groupByOrderBy = this.buildGroupByOrderBy(
            groupByColumns,
            valuesColumns,
            sortBy,
            metricFirstValueQueries,
            sortOnlyDimensions,
        );

        // If there are no index columns, use a constant for row_index (all rows have same index)
        const rowIndexExpression = rowIndexOrderBy
            ? `DENSE_RANK() OVER (ORDER BY ${rowIndexOrderBy})`
            : `1`;

        return `SELECT ${selectReferences.join(
            ', ',
        )}, ${rowIndexExpression} AS ${this.quoteIdentifier(
            'row_index',
        )}, DENSE_RANK() OVER (ORDER BY ${groupByOrderBy}) AS ${this.quoteIdentifier(
            'column_index',
        )} FROM ${fromClause}`;
    }

    /**
     * Compiles pivot table calculations into SQL.
     * @returns SQL for table calculations CTE or undefined if no pivot calculations
     */
    private getPivotTableCalculationsSQL(): string | undefined {
        const pivotTableCalcs = Object.values(this.pivotTableCalculations);
        if (pivotTableCalcs.length === 0) {
            return undefined;
        }

        const compiler = new TableCalculationFunctionCompiler(
            this.warehouseSqlBuilder,
        );

        const pivotCalculations: string[] = [];

        for (const tc of pivotTableCalcs) {
            if (isSqlTableCalculation(tc)) {
                // Parse functions from the table calculation SQL
                const functions = parseTableCalculationFunctions(tc.sql);

                // Use the compiler to replace all functions
                let processedSql = compiler.compileFunctions(tc.sql, functions);

                // Replace field references with their aliased names from pivot_query
                processedSql =
                    this.replaceFieldReferencesWithAliases(processedSql);

                pivotCalculations.push(
                    `${processedSql} AS ${this.quoteIdentifier(`${tc.name}_any`)}`, // todo: can we handle dynamic aggregation? hardcode prefix for now.
                );
            }
        }

        if (pivotCalculations.length === 0) {
            return undefined;
        }

        // Select all columns from pivot_query and add the table calculations
        return `SELECT *, ${pivotCalculations.join(', ')} FROM pivot_query`;
    }

    /**
     * Replaces field references in table calculation SQL with their aliased names from pivot_query.
     * For example, 'revenue' becomes 'revenue_sum' if the aggregation is SUM.
     * @param sql - The table calculation SQL containing field references
     * @returns SQL with field references replaced by their pivot_query aliases
     */
    private replaceFieldReferencesWithAliases(sql: string): string {
        // Build a map of original field names to their aliased names
        const fieldAliasMap: Record<string, string> = {};

        // Add value columns with their aggregation suffix
        if (this.pivotConfiguration.valuesColumns) {
            for (const col of this.pivotConfiguration.valuesColumns) {
                const aliasedName = PivotQueryBuilder.getValueColumnFieldName(
                    col.reference,
                    col.aggregation,
                );
                fieldAliasMap[col.reference] = aliasedName;
            }
        }

        // Implicit metrics keep their original column name (no suffix)
        for (const ref of this.implicitMetricReferences) {
            fieldAliasMap[ref] = ref;
        }

        // Add index columns (they keep their original names)
        if (this.pivotConfiguration.indexColumn) {
            const indexColumns = normalizeIndexColumns(
                this.pivotConfiguration.indexColumn,
            );
            for (const col of indexColumns) {
                fieldAliasMap[col.reference] = col.reference;
            }
        }

        // Add group by columns (they keep their original names)
        if (this.pivotConfiguration.groupByColumns) {
            for (const col of this.pivotConfiguration.groupByColumns) {
                fieldAliasMap[col.reference] = col.reference;
            }
        }

        return sql.replace(lightdashVariablePattern, (fullmatch, ref) => {
            const { refTable, refName } = getParsedReference(
                ref,
                '', // todo: explore base table
            );
            const fieldId = getItemId({ table: refTable, name: refName });
            const alias = fieldAliasMap[fieldId] || fieldAliasMap[ref];
            if (alias) {
                return this.quoteIdentifier(alias);
            }
            return fullmatch;
        });
    }

    /**
     * Generates complete pivot SQL with all CTEs for grouped pivot.
     * @param userSql - Original user SQL query
     * @param groupByQuery - GROUP BY query SQL
     * @param indexColumns - Index columns for row identification
     * @param valuesColumns - Value columns to aggregate
     * @param groupByColumns - Columns to pivot across (visible pivot-column dims)
     * @param sortBy - Sort configuration
     * @param columnLimit - Maximum number of columns to return
     * @param sortOnlyDimensions - Hidden pivot-column dims that drive column ORDER BY
     * @returns Complete SQL with CTEs for pivoting with grouping
     */
    private getFullPivotSQL(
        userSql: string,
        groupByQuery: string,
        indexColumns: ReturnType<typeof normalizeIndexColumns>,
        valuesColumns: PivotConfiguration['valuesColumns'],
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>,
        sortBy: PivotConfiguration['sortBy'],
        columnLimit: number | undefined,
        sortOnlyDimensions?: PivotConfiguration['sortOnlyDimensions'],
        passthroughDimensions?: PivotConfiguration['passthroughDimensions'],
    ): string {
        const rowLimit = this.limit ?? DEFAULT_PIVOT_ROW_LIMIT;

        // Exclude Pivot table calculations from valuesColumns - they are handled separately
        const valuesColumnsWithoutPivotTableCalculations = valuesColumns.filter(
            (col) => !this.pivotTableCalculations[col.reference],
        );

        // Get all metric anchor CTEs in the correct order. The column/row anchor
        // windows are folded into column_ranking / row_ranking, so they are no
        // longer standalone CTEs.
        const {
            columnRankingCTE,
            anchorColumnCTEs,
            metricFirstValueQueries,
            rowAnchorQueries,
        } = this.getMetricAnchorCTEs(
            indexColumns,
            valuesColumnsWithoutPivotTableCalculations,
            groupByColumns,
            sortBy,
            sortOnlyDimensions,
        );

        // When metric sorting is active, compute rankings in separate CTEs
        // instead of inline Window functions. This prevents Databricks/Spark
        // from failing when it inlines CTEs and can't resolve anchor column
        // references in Window ORDER BY clauses. row_ranking is only needed
        // when there are row dimensions to rank — column_ranking handles the
        // no-row-dim case on its own (pivot_query emits a literal `1` for
        // row_index).
        const needsPrecomputedRankings = columnRankingCTE !== null;

        // Engines that don't materialize CTEs re-scan group_by_query ~4× on the
        // 3-CTE metric-sort path. There, collapse it into a single-scan
        // pivot_query — capability-gated and scoped to metric sorts (a sorted
        // sortOnlyDimension keeps the 3-CTE form).
        const hasMetricSort = valuesColumnsWithoutPivotTableCalculations.some(
            (valCol) =>
                sortBy?.some((sort) => sort.reference === valCol.reference),
        );
        const useSingleScan =
            !this.warehouseSqlBuilder.supportsCteMaterialization() &&
            needsPrecomputedRankings &&
            hasMetricSort &&
            indexColumns.length > 0;

        let rowRankingCTE: string | null = null;
        if (
            !useSingleScan &&
            needsPrecomputedRankings &&
            indexColumns.length > 0
        ) {
            const rowRankingSQL = this.getRowRankingSQL(
                indexColumns,
                valuesColumnsWithoutPivotTableCalculations,
                groupByColumns,
                sortBy,
                rowAnchorQueries,
            );
            rowRankingCTE = `row_ranking AS (${rowRankingSQL})`;
        }

        const pivotQuery = useSingleScan
            ? this.buildStackedPivotQuerySQL(
                  indexColumns,
                  valuesColumnsWithoutPivotTableCalculations,
                  groupByColumns,
                  sortBy,
                  metricFirstValueQueries,
                  sortOnlyDimensions,
                  passthroughDimensions,
              )
            : this.getPivotQuerySQL(
                  indexColumns,
                  valuesColumnsWithoutPivotTableCalculations,
                  groupByColumns,
                  sortBy,
                  metricFirstValueQueries,
                  needsPrecomputedRankings,
                  sortOnlyDimensions,
                  passthroughDimensions,
              );

        let columnIndexFilterSql = '';
        let maxColumnsPerValueColumn: number | undefined;

        if (columnLimit) {
            maxColumnsPerValueColumn =
                PivotQueryBuilder.calculateMaxColumnsPerValueColumn(
                    valuesColumns,
                    columnLimit,
                    this.pivotConfiguration.metricsAsRows,
                );

            columnIndexFilterSql = ` WHERE ${this.quoteIdentifier(
                'column_index',
            )} <= ${maxColumnsPerValueColumn}`;
        }

        // Fold the groups past the column limit into one "Other" row per
        // row_index instead of dropping them (see foldOverflowGroups). Pivot
        // table calculations and metrics-as-rows are table-only layouts.
        const overflowColumnLimit =
            this.pivotConfiguration.foldOverflowGroups &&
            !this.pivotConfiguration.metricsAsRows &&
            Object.keys(this.pivotTableCalculations).length === 0
                ? maxColumnsPerValueColumn
                : undefined;

        // Build CTEs in correct dependency order:
        // 1. original_query, group_by_query (base data)
        // 2. column_ranking (folds the column-anchor FIRST_VALUE windows into a
        //    nested scan of group_by_query)
        // 3. anchor_column (identifies the first pivot column — reads column_ranking)
        // 4. row_ranking (folds the row-anchor MAX(CASE) aggregation into a nested
        //    scan of group_by_query, cross-joined to anchor_column)
        // 5. pivot_query, filtered_rows (total_columns is computed in the final
        //    SELECT in a single pass over filtered_rows)
        // 6. pivot_table_calculations (if there are any pivot table calculations)
        const ctes = [
            `original_query AS (${userSql})`,
            `group_by_query AS (${groupByQuery})`,
            // On the single-scan path these anchor/ranking CTEs are folded
            // into the stacked pivot_query, so they are not emitted separately.
            ...(useSingleScan || !columnRankingCTE ? [] : [columnRankingCTE]),
            ...(useSingleScan ? [] : anchorColumnCTEs),
            ...(rowRankingCTE ? [rowRankingCTE] : []),
            `pivot_query AS (${pivotQuery})`,
        ];

        // Reference the appropriate table for filtered_rows
        let pivotTableRef = 'pivot_query';

        // Add pivot table calculations CTE if there are any
        const pivotTableCalcsSql = this.getPivotTableCalculationsSQL();
        if (pivotTableCalcsSql) {
            ctes.push(`pivot_table_calculations AS (${pivotTableCalcsSql})`);
            pivotTableRef = 'pivot_table_calculations';
        }

        ctes.push(
            `filtered_rows AS (SELECT * FROM ${pivotTableRef} WHERE ${this.quoteIdentifier(
                'row_index',
            )} <= ${rowLimit})`,
        );

        // total_columns is the distinct groupBy-combination count (× valuesCount
        // unless metricsAsRows). Computed in a single pass over filtered_rows so
        // the base data is referenced once. DISTINCT inside a window function
        // isn't portable, so use the stacked-window count-distinct idiom and
        // count before the column_index filter (matching the old CTEs).
        const valuesCount = valuesColumns?.length || 1;
        const shouldMultiplyByValues =
            !this.pivotConfiguration.metricsAsRows && valuesCount > 1;
        const totalColumnsMultiplier = shouldMultiplyByValues
            ? ` * ${valuesCount}`
            : '';

        const groupByPartition = groupByColumns
            .map((col) => this.quoteIdentifier(col.reference))
            .join(', ');

        const outputColumns = this.getPivotOutputColumns(
            indexColumns,
            valuesColumnsWithoutPivotTableCalculations,
            groupByColumns,
            passthroughDimensions,
        ).join(', ');

        const { groupMarker, totalColumns } = this.getTotalColumnsWindows(
            groupByPartition,
            totalColumnsMultiplier,
        );
        // Quoted so case-folding engines (Snowflake) return it as total_columns.
        const totalColumnsAlias = this.quoteIdentifier('total_columns');
        if (overflowColumnLimit !== undefined) {
            return PivotQueryBuilder.assembleSqlParts([
                PivotQueryBuilder.buildCtesSQL(ctes),
                this.getFoldedOverflowFinalSelect({
                    indexColumns,
                    displayValuesColumns: this.pivotConfiguration.valuesColumns,
                    valuesColumns: valuesColumnsWithoutPivotTableCalculations,
                    groupByColumns,
                    passthroughDimensions,
                    overflowColumnLimit,
                    groupMarker,
                    totalColumns,
                }),
            ]);
        }

        const finalSelect = `SELECT ${outputColumns}, ${totalColumnsAlias} FROM (SELECT p.*, ${totalColumns} AS ${totalColumnsAlias} FROM (SELECT f.*, ${groupMarker} FROM filtered_rows f) p) pivoted${columnIndexFilterSql} order by ${this.quoteIdentifier(
            'row_index',
        )}, ${this.quoteIdentifier('column_index')}`;

        return PivotQueryBuilder.assembleSqlParts([
            PivotQueryBuilder.buildCtesSQL(ctes),
            finalSelect,
        ]);
    }

    // BigQuery refuses FLOAT64 as a PARTITION BY key, so windows over groupBy
    // combinations key on a dense rank of the columns there instead.
    private partitionsByGroupRank(): boolean {
        return (
            this.warehouseSqlBuilder.getAdapterType() ===
            SupportedDbtAdapter.BIGQUERY
        );
    }

    /**
     * Windows counting the distinct groupBy combinations in filtered_rows:
     * `groupMarker` goes on each filtered row, `totalColumns` reads it one
     * level up.
     */
    private getTotalColumnsWindows(
        groupByPartition: string,
        totalColumnsMultiplier: string,
    ): { groupMarker: string; totalColumns: string } {
        if (this.partitionsByGroupRank()) {
            return {
                groupMarker: `DENSE_RANK() OVER (ORDER BY ${groupByPartition}) AS ${this.quoteIdentifier(
                    '__grp_rank',
                )}`,
                totalColumns: `MAX(${this.qualifyIdentifier(
                    'p',
                    '__grp_rank',
                )}) OVER ()${totalColumnsMultiplier}`,
            };
        }
        // __grp_rn flags one row per groupBy combination; its value isn't
        // order-dependent, but warehouses disagree on the window's ORDER BY:
        // Snowflake (and other strict engines) reject ROW_NUMBER() without one,
        // while Trino/Athena throw GENERIC_INTERNAL_ERROR "Could not instantiate
        // sink" when this nested window carries any ORDER BY. So emit it
        // everywhere except the Presto-family engines, which neither need nor
        // tolerate it here.
        const adapterType = this.warehouseSqlBuilder.getAdapterType();
        const grpRnOrderBy =
            adapterType === SupportedDbtAdapter.TRINO ||
            adapterType === SupportedDbtAdapter.ATHENA
                ? ''
                : ` ORDER BY ${groupByPartition}`;
        return {
            groupMarker: `ROW_NUMBER() OVER (PARTITION BY ${groupByPartition}${grpRnOrderBy}) AS ${this.quoteIdentifier(
                '__grp_rn',
            )}`,
            totalColumns: `SUM(CASE WHEN ${this.qualifyIdentifier(
                'p',
                '__grp_rn',
            )} = 1 THEN 1 ELSE 0 END) OVER ()${totalColumnsMultiplier}`,
        };
    }

    /**
     * Final SELECT used when groups past the column limit are folded into one
     * "Other" row per row_index instead of being dropped.
     *
     * Rows within the limit pass through unchanged. For each row_index, the
     * first row past the limit is kept as the "Other" row: its displayed value
     * columns are replaced by the sum of every row past the limit, and
     * `is_other_group` is set so the result transform spreads it into the
     * `OTHER_PIVOT_KEY` column. The sums are window functions over the same
     * scan that computes total_columns, so the base data is still read once.
     */
    private getFoldedOverflowFinalSelect({
        indexColumns,
        displayValuesColumns,
        valuesColumns,
        groupByColumns,
        passthroughDimensions,
        overflowColumnLimit,
        groupMarker,
        totalColumns,
    }: {
        indexColumns: ReturnType<typeof normalizeIndexColumns>;
        displayValuesColumns: PivotConfiguration['valuesColumns'];
        valuesColumns: PivotConfiguration['valuesColumns'];
        groupByColumns: NonNullable<PivotConfiguration['groupByColumns']>;
        passthroughDimensions: PivotConfiguration['passthroughDimensions'];
        overflowColumnLimit: number;
        groupMarker: string;
        totalColumns: string;
    }): string {
        const totalColumnsAlias = this.quoteIdentifier('total_columns');
        const columnIndex = this.quoteIdentifier('column_index');
        const rowIndex = this.quoteIdentifier('row_index');
        const otherColumnIndex = this.quoteIdentifier('__other_column_index');
        const isOverflow = (alias?: string) =>
            `${
                alias
                    ? this.qualifyIdentifier(alias, 'column_index')
                    : columnIndex
            } > ${overflowColumnLimit}`;

        // Index-based aliases keep the helper columns short and unique however
        // long the value column names are.
        const foldedValueAliases = new Map<string, string>(
            [
                ...new Set(
                    displayValuesColumns.map((col) =>
                        PivotQueryBuilder.getValueColumnFieldName(
                            col.reference,
                            col.aggregation,
                        ),
                    ),
                ),
            ].map((name, index) => [
                this.quoteIdentifier(name),
                this.quoteIdentifier(`__other_value_${index}`),
            ]),
        );

        const overflowWindows = [
            `MIN(CASE WHEN ${isOverflow('p')} THEN ${this.qualifyIdentifier(
                'p',
                'column_index',
            )} END) OVER (PARTITION BY ${this.qualifyIdentifier(
                'p',
                'row_index',
            )}) AS ${otherColumnIndex}`,
            ...[...foldedValueAliases].map(
                ([valueColumn, foldedAlias]) =>
                    `SUM(CASE WHEN ${isOverflow('p')} THEN p.${valueColumn} END) OVER (PARTITION BY ${this.qualifyIdentifier(
                        'p',
                        'row_index',
                    )}) AS ${foldedAlias}`,
            ),
        ].join(', ');

        const outputColumns = this.getPivotOutputColumns(
            indexColumns,
            valuesColumns,
            groupByColumns,
            passthroughDimensions,
        )
            .map((column) => {
                const foldedAlias = foldedValueAliases.get(column);
                if (foldedAlias) {
                    return `CASE WHEN ${isOverflow()} THEN ${foldedAlias} ELSE ${column} END AS ${column}`;
                }
                // Every "Other" row gets the same column_index, right after
                // the last kept group, whichever folded group it came from.
                if (column === columnIndex) {
                    return `CASE WHEN ${isOverflow()} THEN ${
                        overflowColumnLimit + 1
                    } ELSE ${columnIndex} END AS ${columnIndex}`;
                }
                return column;
            })
            .join(', ');

        return `SELECT ${outputColumns}, ${totalColumnsAlias}, CASE WHEN ${isOverflow()} THEN 1 ELSE 0 END AS ${this.quoteIdentifier(
            PivotQueryBuilder.IS_OTHER_GROUP_COLUMN,
        )} FROM (SELECT p.*, ${totalColumns} AS ${totalColumnsAlias}, ${overflowWindows} FROM (SELECT f.*, ${groupMarker} FROM filtered_rows f) p) pivoted WHERE ${columnIndex} <= ${overflowColumnLimit} OR ${columnIndex} = ${otherColumnIndex} order by ${rowIndex}, ${this.qualifyIdentifier(
            'pivoted',
            'column_index',
        )}`;
    }

    /**
     * Generates SQL for simple aggregation without pivoting.
     * @param userSql - Original user SQL query
     * @param groupByQuery - GROUP BY query SQL
     * @param sortBy - Sort configuration
     * @returns SQL with CTEs for simple aggregation
     */
    private getSimpleQuerySQL(
        userSql: string,
        groupByQuery: string,
        sortBy: PivotConfiguration['sortBy'],
    ): string {
        const orderBy = this.getOrderBySQL(sortBy);
        const ctes = [
            `original_query AS (${userSql})`,
            `group_by_query AS (${groupByQuery})`,
        ];

        return PivotQueryBuilder.assembleSqlParts([
            PivotQueryBuilder.buildCtesSQL(ctes),
            `SELECT * FROM group_by_query${
                orderBy ? ` ${orderBy}` : ''
            } ${getLimitSql(
                this.warehouseSqlBuilder.getAdapterType(),
                this.limit ?? DEFAULT_PIVOT_ROW_LIMIT,
                { hasOrderBy: !!orderBy },
            )}`,
        ]);
    }

    private getBaseSql(): string {
        // Remove limit and trailing semicolon from base SQL
        return applyLimitToSqlQuery({
            sqlQuery: this.sql,
            limit: null,
            adapterType: this.warehouseSqlBuilder.getAdapterType(),
        }).replace(/;\s*$/, '');
    }

    /**
     * Generates the final pivot SQL query.
     * @param opts - Optional configuration object
     * @param opts.columnLimit - Maximum number of columns to generate for the pivot query
     * @returns Complete SQL query with CTEs for pivoting the data
     * @throws {ParameterError} If no index columns are provided
     */
    toSql(opts?: { columnLimit: number }): string {
        const indexColumns = normalizeIndexColumns(
            this.pivotConfiguration.indexColumn,
        );

        const {
            valuesColumns: displayColumns,
            groupByColumns,
            sortBy,
            sortOnlyColumns,
            sortOnlyDimensions,
            passthroughDimensions,
        } = this.pivotConfiguration;

        // Merge sort-only columns into valuesColumns for SQL generation.
        // These columns are needed for sort anchor CTEs but are excluded
        // from pivotDetails downstream so they don't appear as chart series.
        const valuesColumns = sortOnlyColumns?.length
            ? [...displayColumns, ...sortOnlyColumns]
            : displayColumns;

        // Validate that no groupBy column is also part of the index columns
        if (groupByColumns && groupByColumns.length > 0) {
            const indexRefs = new Set(indexColumns.map((c) => c.reference));
            const overlapping = groupByColumns
                .map((c) => c.reference)
                .filter((ref) => indexRefs.has(ref));
            if (overlapping.length > 0) {
                // Throw a clear parameter error listing the offending columns
                throw new ParameterError(
                    `Group column(s) cannot also be part of the index column(s): ${overlapping.join(
                        ', ',
                    )}`,
                );
            }
        }

        const baseSql = this.getBaseSql();

        const groupByQuery = this.getGroupByQuerySQL(
            indexColumns,
            valuesColumns,
            groupByColumns,
            sortOnlyDimensions,
            passthroughDimensions,
        );

        let finalSql: string;

        if (groupByColumns && groupByColumns.length > 0) {
            const { columnLimit } = opts ?? {};
            finalSql = this.getFullPivotSQL(
                baseSql,
                groupByQuery,
                indexColumns,
                valuesColumns,
                groupByColumns,
                sortBy,
                columnLimit,
                sortOnlyDimensions,
                passthroughDimensions,
            );
        } else {
            finalSql = this.getSimpleQuerySQL(baseSql, groupByQuery, sortBy);
        }

        return this.scriptPrelude
            ? `${this.scriptPrelude}\n${finalSql}`
            : finalSql;
    }
}
