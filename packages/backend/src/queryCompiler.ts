import {
    AdditionalMetric,
    assertUnreachable,
    CompiledDimension,
    CompiledMetric,
    CompiledMetricQuery,
    CompiledTableCalculation,
    CompileError,
    convertAdditionalMetric,
    convertFieldRefToFieldId,
    DependencyNode,
    detectCircularDependencies,
    Explore,
    ExploreCompiler,
    FieldType,
    getDimensionMapFromTables,
    getFilterRules,
    getItemId,
    getItemMap,
    getReservedParameterNames,
    isCustomBinDimension,
    isCustomSqlDimension,
    isFormulaTableCalculation,
    isPeriodOverPeriodAdditionalMetric,
    isPostCalculationMetricType,
    isSqlTableCalculation,
    isTemplateTableCalculation,
    lightdashVariablePattern,
    markBracesAsData,
    MetricQuery,
    MetricType,
    PivotConfiguration,
    quoteFieldReference,
    resolveAdditionalMetricsSql,
    TableCalculation,
    TableCalculationTemplate,
    TimeFrames,
    type Metric,
    type WarehouseSqlBuilder,
} from '@lightdash/common';
import {
    compile as compileFormula,
    extractColumnRefs,
    parse as parseFormula,
} from '@lightdash/formula';
import { mapAdapterToFormulaDialect } from './formulaDialectMapper';
import { compileTableCalculationFromTemplate } from './tableCalculationTemplateQueryCompiler';
import {
    getDimensionFromId,
    withValuesMarkedAsData,
} from './utils/QueryBuilder/utils';

const formatFormulaError = (displayName: string, error: unknown): string => {
    const message = error instanceof Error ? error.message : String(error);
    return displayName
        ? `Error in formula "${displayName}": ${message}`
        : `Formula error: ${message}`;
};

const getTableCalculationReferences = (sql: string): string[] => {
    const matches = sql.match(lightdashVariablePattern) || [];
    return matches.map((match) => match.slice(2, -1)); // Remove ${ and }
};

const getTemplateFieldReferences = (
    template: TableCalculationTemplate,
): string[] => [
    ...('fieldId' in template && template.fieldId !== null
        ? [template.fieldId]
        : []),
    ...('orderBy' in template
        ? (template.orderBy ?? []).map(({ fieldId }) => fieldId)
        : []),
    ...('partitionBy' in template && template.partitionBy
        ? template.partitionBy
        : []),
];

const buildTableCalculationDependencyGraph = (
    tableCalculations: TableCalculation[],
): DependencyNode[] =>
    tableCalculations.map((calc) => {
        if (isSqlTableCalculation(calc)) {
            return {
                name: calc.name,
                dependencies: getTableCalculationReferences(calc.sql),
            };
        }

        if (isTemplateTableCalculation(calc)) {
            return {
                name: calc.name,
                dependencies: getTemplateFieldReferences(calc.template),
            };
        }

        if (isFormulaTableCalculation(calc)) {
            try {
                const ast = parseFormula(calc.formula);
                return {
                    name: calc.name,
                    dependencies: extractColumnRefs(ast),
                };
            } catch (e) {
                throw new CompileError(
                    formatFormulaError(calc.displayName, e),
                    {},
                );
            }
        }

        throw new CompileError(
            `Table calculation has no SQL, template, or formula`,
            {},
        );
    });

const compileTableCalculation = (
    tableCalculation: TableCalculation,
    validFieldIds: string[],
    quoteChar: string,
    dependencyGraph: DependencyNode[],
    warehouseSqlBuilder: WarehouseSqlBuilder,
    sortFields: MetricQuery['sorts'],
    customBinDimensionIds: Set<string>,
): CompiledTableCalculation => {
    // Find dependencies for this table calculation
    const tableDep = dependencyGraph.find(
        (dep) => dep.name === tableCalculation.name,
    );
    const tableCalcDependencies = tableDep
        ? tableDep.dependencies.filter((dep) =>
              dependencyGraph.some((d) => d.name === dep),
          )
        : [];

    if (isSqlTableCalculation(tableCalculation)) {
        const compiledSql = tableCalculation.sql.replace(
            lightdashVariablePattern,
            (_, p1) => {
                if (dependencyGraph.some((dep) => dep.name === p1)) {
                    return `${quoteChar}${p1}${quoteChar}`;
                }
                if (validFieldIds.includes(p1)) {
                    return `${quoteChar}${p1}${quoteChar}`;
                }
                const fieldId = convertFieldRefToFieldId(p1);
                if (validFieldIds.includes(fieldId)) {
                    return `${quoteChar}${fieldId}${quoteChar}`;
                }
                throw new CompileError(
                    `Table calculation contains a reference "${p1}" to a field or table calculation that isn't included in the query.`,
                    {},
                );
            },
        );
        return {
            ...tableCalculation,
            compiledSql,
            dependsOn: tableCalcDependencies,
        };
    }

    if (isTemplateTableCalculation(tableCalculation)) {
        const compiledSql = compileTableCalculationFromTemplate(
            tableCalculation.template,
            warehouseSqlBuilder,
            sortFields,
            customBinDimensionIds,
        );
        return {
            ...tableCalculation,
            compiledSql,
            dependsOn: tableCalcDependencies,
        };
    }

    if (isFormulaTableCalculation(tableCalculation)) {
        try {
            const dialect = mapAdapterToFormulaDialect(
                warehouseSqlBuilder.getAdapterType(),
            );
            const columns: Record<string, string> = {};
            for (const fieldId of validFieldIds) {
                columns[fieldId] = fieldId;
            }
            for (const dep of dependencyGraph) {
                if (dep.name !== tableCalculation.name) {
                    columns[dep.name] = dep.name;
                }
            }
            // Filter out sorts on table calculations: a formula table calc
            // and its siblings are projected in the same SELECT, so ordering
            // by a sibling alias inside its OVER clause self-references
            // within that SELECT and every warehouse rejects it.
            const validFieldIdsForSort = new Set(validFieldIds);
            const defaultOrderBy = sortFields
                .filter((s) => validFieldIdsForSort.has(s.fieldId))
                .map((s) => ({
                    column: customBinDimensionIds.has(s.fieldId)
                        ? `${s.fieldId}_order`
                        : s.fieldId,
                    direction: (s.descending ? 'DESC' : 'ASC') as
                        | 'ASC'
                        | 'DESC',
                }));
            // Table calcs land in a post-aggregation SELECT alongside non-
            // aggregate dimension columns, so bare SQL aggregates would be
            // rejected by the warehouse. Wrapping as `AGG(x) OVER ()` turns
            // them into window aggregates — legal in that context and
            // preserving Sheets-like whole-result-set semantics.
            const compiledSql = compileFormula(tableCalculation.formula, {
                dialect,
                columns,
                renderAggregate: (inner) => `${inner} OVER ()`,
                defaultOrderBy,
            });
            return {
                ...tableCalculation,
                compiledSql,
                dependsOn: tableCalcDependencies,
            };
        } catch (e) {
            if (e instanceof CompileError) throw e;
            throw new CompileError(
                formatFormulaError(tableCalculation.displayName, e),
                {},
            );
        }
    }

    throw new CompileError(
        `Table calculation has no SQL, template, or formula`,
        {},
    );
};

// Caller-created identifiers are later rendered inside quoted SQL identifiers.
// Reject every dialect's field quote chars, backslash and template syntax before rendering.
const forbiddenIdentifierChars = /["`\\\0]|[{$]\{|\{%/;

const assertSafeGeneratedIdentifier = (
    value: string,
    description: string,
): void => {
    if (forbiddenIdentifierChars.test(value)) {
        throw new CompileError(
            `The ${description} "${value}" cannot contain quote or backslash characters, or template syntax.`,
        );
    }
};

const assertKnownTemplateReference = (
    reference: string,
    validFieldIds: string[],
    dependencyGraph: DependencyNode[],
): void => {
    assertSafeGeneratedIdentifier(
        reference,
        'table calculation template reference',
    );

    if (
        validFieldIds.includes(reference) ||
        dependencyGraph.some((dep) => dep.name === reference)
    ) {
        return;
    }

    throw new CompileError(
        `Table calculation contains a reference "${reference}" to a field or table calculation that isn't included in the query.`,
        {},
    );
};

const assertKnownTemplateReferences = (
    template: TableCalculationTemplate,
    validFieldIds: string[],
    dependencyGraph: DependencyNode[],
): void => {
    getTemplateFieldReferences(template).forEach((reference) =>
        assertKnownTemplateReference(reference, validFieldIds, dependencyGraph),
    );
};

const assertNoCircularTableCalculations = (graph: DependencyNode[]): void => {
    try {
        detectCircularDependencies(graph, 'table calculations');
    } catch (e) {
        throw new CompileError(e instanceof Error ? e.message : String(e), {});
    }
};

const compileTableCalculations = (
    tableCalculations: TableCalculation[],
    validFieldIds: string[],
    quoteChar: string,
    warehouseSqlBuilder: WarehouseSqlBuilder,
    sortFields: MetricQuery['sorts'],
    customBinDimensionIds: Set<string>,
): CompiledTableCalculation[] => {
    if (tableCalculations.length === 0) {
        return [];
    }

    tableCalculations.forEach((tableCalculation) =>
        assertSafeGeneratedIdentifier(
            tableCalculation.name,
            'table calculation name',
        ),
    );

    const dependencyGraph =
        buildTableCalculationDependencyGraph(tableCalculations);
    assertNoCircularTableCalculations(dependencyGraph);

    const compiledTableCalculations: CompiledTableCalculation[] = [];

    for (const tableCalculation of tableCalculations) {
        if (validFieldIds.includes(tableCalculation.name)) {
            throw new CompileError(
                `Table calculation has a name that already exists in the query: ${tableCalculation.name}`,
                {},
            );
        }
        if (isTemplateTableCalculation(tableCalculation)) {
            assertKnownTemplateReferences(
                tableCalculation.template,
                validFieldIds,
                dependencyGraph,
            );
        }

        const compiled = compileTableCalculation(
            tableCalculation,
            validFieldIds,
            quoteChar,
            dependencyGraph,
            warehouseSqlBuilder,
            sortFields,
            customBinDimensionIds,
        );
        compiledTableCalculations.push(
            isFormulaTableCalculation(tableCalculation)
                ? {
                      ...compiled,
                      compiledSql: markBracesAsData(compiled.compiledSql),
                  }
                : compiled,
        );
    }

    return compiledTableCalculations;
};

const getTableCalculationFieldIds = (metricQuery: MetricQuery): string[] => [
    ...metricQuery.dimensions,
    ...metricQuery.metrics,
    ...(metricQuery.additionalMetrics ?? [])
        .filter(isPeriodOverPeriodAdditionalMetric)
        .map(getItemId),
];

const getCustomBinDimensionIds = (metricQuery: MetricQuery): Set<string> =>
    new Set(
        (metricQuery.customDimensions || [])
            .filter(isCustomBinDimension)
            .map(getItemId),
    );

const getDependenciesIgnoringParseErrors = (
    tableCalculation: TableCalculation,
): string[] => {
    try {
        return buildTableCalculationDependencyGraph([tableCalculation])[0]
            .dependencies;
    } catch {
        return [];
    }
};

const getReachableNodes = (
    startName: string,
    graph: DependencyNode[],
): DependencyNode[] => {
    const reachable = new Map<string, DependencyNode>();
    const visit = (name: string) => {
        const node = graph.find((n) => n.name === name);
        if (!node || reachable.has(name)) return;
        reachable.set(name, node);
        node.dependencies.forEach(visit);
    };
    visit(startName);
    return [...reachable.values()];
};

// Compiles `formula` as the calculation `editedName` (null for a new one), ignoring
// its saved version. Siblings are referenceable by name; their bodies are not compiled.
export const compileFormulaTableCalculation = ({
    formula,
    editedName,
    metricQuery,
    warehouseSqlBuilder,
}: {
    formula: string;
    editedName: string | null;
    metricQuery: MetricQuery;
    warehouseSqlBuilder: WarehouseSqlBuilder;
}): CompiledTableCalculation => {
    const name = editedName ?? '__formula_validation__';
    const candidate: TableCalculation = { name, displayName: '', formula };
    assertSafeGeneratedIdentifier(name, 'table calculation name');

    const fieldIds = getTableCalculationFieldIds(metricQuery);
    // A reference that names a selected field resolves to the field, not a calc.
    const dependencyGraph: DependencyNode[] = [
        ...metricQuery.tableCalculations
            .filter((calc) => calc.name !== name)
            .map((calc) => ({
                name: calc.name,
                dependencies: getDependenciesIgnoringParseErrors(calc),
            })),
        ...buildTableCalculationDependencyGraph([candidate]),
    ].map((node) => ({
        ...node,
        dependencies: node.dependencies.filter(
            (dependency) => !fieldIds.includes(dependency),
        ),
    }));
    assertNoCircularTableCalculations(getReachableNodes(name, dependencyGraph));

    return compileTableCalculation(
        candidate,
        fieldIds,
        warehouseSqlBuilder.getFieldQuoteChar(),
        dependencyGraph,
        warehouseSqlBuilder,
        metricQuery.sorts,
        getCustomBinDimensionIds(metricQuery),
    );
};

type CompileAdditionalMetricArgs = {
    additionalMetric: AdditionalMetric;
    explore: Pick<Explore, 'tables' | 'targetDatabase'>;
    warehouseSqlBuilder: WarehouseSqlBuilder;
    availableParameters: string[];
    isLiveParameter: (name: string) => boolean;
};
const compileAdditionalMetric = ({
    additionalMetric,
    explore,
    warehouseSqlBuilder,
    availableParameters,
    isLiveParameter,
}: CompileAdditionalMetricArgs): CompiledMetric => {
    const table = explore.tables[additionalMetric.table];
    if (table === undefined) {
        throw new CompileError(
            `Custom metric "${additionalMetric.name}" references a table that doesn't exist "${additionalMetric.table}"`,
            {},
        );
    }
    const exploreCompiler = new ExploreCompiler(
        withValuesMarkedAsData(warehouseSqlBuilder, isLiveParameter),
    );

    const metric = convertAdditionalMetric({ additionalMetric, table });
    const compiledMetric = exploreCompiler.compileMetricSql(
        metric,
        explore.tables,
        availableParameters,
    );
    // Compiled SQL comes from the compiler only, never from the request, and
    // custom metrics can't be semi-additive or level of detail metrics.
    const {
        compiledValueSql: _compiledValueSql,
        compiledDistinctKeys: _compiledDistinctKeys,
        compiledSemiAdditive: _compiledSemiAdditive,
        compiledLevelOfDetail: _compiledLevelOfDetail,
        semiAdditive: _semiAdditive,
        levelOfDetail: _levelOfDetail,
        ...requestMetric
    }: Metric & Partial<CompiledMetric> = metric;
    return {
        ...requestMetric,
        compiledSql: compiledMetric.sql,
        tablesReferences: Array.from(compiledMetric.tablesReferences),
        ...(compiledMetric.compiledDistinctKeys
            ? {
                  compiledValueSql: compiledMetric.valueSql,
                  compiledDistinctKeys: compiledMetric.compiledDistinctKeys,
              }
            : {}),
        ...(compiledMetric.compiledRelativeDateFilters
            ? {
                  compiledRelativeDateFilters:
                      compiledMetric.compiledRelativeDateFilters,
              }
            : {}),
        ...(compiledMetric.compiledTimestampFilters
            ? {
                  compiledTimestampFilters:
                      compiledMetric.compiledTimestampFilters,
              }
            : {}),
    };
};

export function compilePostCalculationMetric({
    warehouseSqlBuilder,
    type,
    sql,
    pivotConfiguration,
    orderByClause,
}: {
    warehouseSqlBuilder: WarehouseSqlBuilder;
    type: MetricType;
    sql: string;
    pivotConfiguration?: PivotConfiguration;
    orderByClause?: string;
}): string {
    const floatType = warehouseSqlBuilder.getFloatingType();
    if (!isPostCalculationMetricType(type)) {
        throw new CompileError(
            `Unexpected metric type '${type}' when compiling PostCalculation metric`,
        );
    }

    const groupByColumns = pivotConfiguration?.groupByColumns ?? [];
    const fieldQuoteChar = warehouseSqlBuilder.getFieldQuoteChar();
    const adapterType = warehouseSqlBuilder.getAdapterType();
    const quoteReference = (reference: string) =>
        quoteFieldReference(reference, fieldQuoteChar, adapterType);
    const partitionByClause: string | undefined =
        groupByColumns.length > 0
            ? `PARTITION BY ${groupByColumns
                  .map(({ reference }) => quoteReference(reference))
                  .join(', ')}`
            : undefined;

    const finalOrderByClause = orderByClause ?? `ORDER BY (SELECT NULL)`;

    if (type === MetricType.RUNNING_TOTAL) {
        return `SUM(${sql}) OVER (${
            partitionByClause ?? ' '
        }${finalOrderByClause} ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)`;
    }

    if (type === MetricType.PERCENT_OF_PREVIOUS) {
        return (
            `(CAST(${sql} AS ${floatType}) / ` +
            `CAST(NULLIF(LAG(${sql}) OVER(${
                partitionByClause ?? ' '
            }${finalOrderByClause}), 0) AS ${floatType})) - 1`
        );
    }

    if (type === MetricType.PERCENT_OF_TOTAL) {
        // Only emit a row-total partition when the data is actually pivoted
        // (groupByColumns non-empty). For a regular table view (row dims, no
        // pivot) we want the grand total — partitioning by the row dim there
        // would make every row equal 100% of itself.
        const rawIndexColumn = pivotConfiguration?.indexColumn;
        let indexColumns: { reference: string }[] = [];
        if (rawIndexColumn) {
            indexColumns = Array.isArray(rawIndexColumn)
                ? rawIndexColumn
                : [rawIndexColumn];
        }
        const isPivoted = groupByColumns.length > 0;
        const indexPartitionByClause: string | undefined =
            isPivoted && indexColumns.length > 0
                ? `PARTITION BY ${indexColumns
                      .map(({ reference }) => quoteReference(reference))
                      .join(', ')}`
                : undefined;
        return (
            `(CAST(${sql} AS ${floatType}) / ` +
            `CAST(NULLIF(SUM(${sql}) OVER(${
                indexPartitionByClause ?? ''
            }), 0) AS ${floatType}))`
        );
    }

    throw new CompileError(
        `No PostCalculation metric implementation for type ${type}`,
    );
}

type CompileMetricQueryArgs = {
    explore: Pick<Explore, 'targetDatabase' | 'tables' | 'parameters'>;
    metricQuery: MetricQuery;
    warehouseSqlBuilder: WarehouseSqlBuilder;
    availableParameters: string[];
    isLiveParameter?: (name: string) => boolean;
};

const assertSafeSortFieldId = (fieldId: string): void => {
    assertSafeGeneratedIdentifier(fieldId, 'sort field');
};

// Charts saved as JSON can hold any value where the types promise a number or a keyword.
const assertSafeUnquotedValues = ({
    limit,
    customDimensions,
    additionalMetrics,
    tableCalculations,
}: MetricQuery): void => {
    const windows = tableCalculations.flatMap((calculation) =>
        isTemplateTableCalculation(calculation) ? [calculation.template] : [],
    );
    const frames = windows.flatMap((template) =>
        'frame' in template && template.frame ? [template.frame] : [],
    );
    const numbers = [
        limit,
        ...(customDimensions || []).flatMap((dimension) => [
            'binWidth' in dimension ? dimension.binWidth : undefined,
            ...('customRange' in dimension
                ? (dimension.customRange || []).flatMap(({ from, to }) => [
                      from,
                      to,
                  ])
                : []),
        ]),
        ...(additionalMetrics || []).map(({ percentile }) => percentile),
        ...frames.flatMap(({ start, end }) => [start?.offset, end.offset]),
    ];
    const keywords = [
        ...frames.map(({ frameType }) => frameType),
        ...windows.flatMap((template) =>
            'orderBy' in template
                ? (template.orderBy ?? []).map(({ order }) => order)
                : [],
        ),
    ];
    const granularities = (additionalMetrics || []).flatMap(
        ({ granularity }) => granularity ?? [],
    );
    if (
        granularities.some(
            (value) => !Object.values(TimeFrames).includes(value),
        )
    ) {
        throw new CompileError('Unknown period comparison granularity.');
    }
    if (
        numbers.some(
            (value) => value !== undefined && !Number.isFinite(Number(value)),
        ) ||
        keywords.some(
            (value) => value && !/^(asc|desc|rows|range)$/i.test(value),
        )
    ) {
        throw new CompileError(
            'Limits, bins, percentiles and window frames must be numbers, and sort orders must be "asc" or "desc".',
        );
    }
};

export const compileMetricQuery = ({
    explore,
    metricQuery,
    warehouseSqlBuilder,
    availableParameters,
    isLiveParameter = () => false,
}: CompileMetricQueryArgs): CompiledMetricQuery => {
    assertSafeUnquotedValues(metricQuery);
    metricQuery.sorts.forEach((sort) => assertSafeSortFieldId(sort.fieldId));
    (metricQuery.customDimensions || []).forEach((customDimension) =>
        assertSafeGeneratedIdentifier(
            customDimension.id,
            'custom dimension id',
        ),
    );
    (metricQuery.additionalMetrics || []).forEach((additionalMetric) =>
        assertSafeGeneratedIdentifier(
            additionalMetric.name,
            'additional metric name',
        ),
    );

    const fieldQuoteChar = warehouseSqlBuilder.getFieldQuoteChar();

    // Reserved parameters are always referenceable in custom SQL; include them once here.
    const availableParametersWithReserved = [
        ...availableParameters,
        ...getReservedParameterNames(),
    ];

    const validFieldIds = getTableCalculationFieldIds(metricQuery);

    const compiler = new ExploreCompiler(warehouseSqlBuilder);
    const compiledCustomDimensions = (metricQuery.customDimensions || []).map(
        (customDimension) =>
            compiler.compileCustomDimension(
                customDimension,
                explore.tables,
                availableParametersWithReserved,
            ),
    );
    const metricTables = { ...explore.tables };
    compiledCustomDimensions.forEach((dimension) => {
        if (!isCustomSqlDimension(dimension)) return;
        const table = metricTables[dimension.table];
        // Model fields retain precedence, including in existing copied SQL.
        if (!table || table.dimensions[dimension.id]) return;
        const metricDimension: CompiledDimension = {
            ...dimension,
            name: dimension.id,
            label: dimension.name,
            type: dimension.dimensionType,
            fieldType: FieldType.DIMENSION,
            tableLabel: table.label,
            hidden: false,
        };
        metricTables[dimension.table] = {
            ...table,
            dimensions: {
                ...table.dimensions,
                [dimension.id]: metricDimension,
            },
        };
    });

    const compiledAdditionalMetrics = resolveAdditionalMetricsSql(
        metricQuery.additionalMetrics || [],
        explore.tables,
    ).map((additionalMetric) =>
        compileAdditionalMetric({
            additionalMetric,
            explore: { ...explore, tables: metricTables },
            warehouseSqlBuilder,
            availableParameters: availableParametersWithReserved,
            isLiveParameter,
        }),
    );

    const customBinDimensionIds = getCustomBinDimensionIds(metricQuery);

    const compiledTableCalculations = compileTableCalculations(
        metricQuery.tableCalculations,
        validFieldIds,
        fieldQuoteChar,
        warehouseSqlBuilder,
        metricQuery.sorts,
        customBinDimensionIds,
    );

    return {
        ...metricQuery,
        compiledTableCalculations,
        compiledAdditionalMetrics,
        compiledCustomDimensions,
    };
};

export const validateMetricQueryFields = (
    args: CompileMetricQueryArgs & { explore: Explore },
): void => {
    const query = compileMetricQuery(args);
    const fields = getItemMap(
        args.explore,
        query.compiledAdditionalMetrics,
        query.compiledTableCalculations,
        query.compiledCustomDimensions,
    );
    const ids = [
        ...query.dimensions,
        ...query.metrics,
        ...query.sorts.map(({ fieldId }) => fieldId),
        ...getFilterRules(query.filters).map(({ target }) => target.fieldId),
        ...query.compiledCustomDimensions
            .filter(isCustomBinDimension)
            .map(({ dimensionId }) => dimensionId),
        ...query.compiledCustomDimensions.map(getItemId),
        ...query.compiledAdditionalMetrics.map(getItemId),
        ...query.compiledTableCalculations.map(getItemId),
    ];
    const dimensions = getDimensionMapFromTables(args.explore.tables);
    ids.forEach((id) => {
        try {
            const field =
                fields[id] ??
                getDimensionFromId({
                    dimId: id,
                    dimensions,
                    adapterType: args.warehouseSqlBuilder.getAdapterType(),
                    startOfWeek: args.warehouseSqlBuilder.getStartOfWeek(),
                });
            if ('compilationError' in field && field.compilationError)
                throw new CompileError(
                    'The query references a field that is no longer accessible',
                );
        } catch {
            throw new CompileError(
                'The query references a field that is no longer accessible',
            );
        }
    });
};
