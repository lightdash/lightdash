import { words } from 'es-toolkit/compat';
import type {
    AdditionalMetric,
    currencies,
    DefaultTimeDimension,
    LightdashProjectConfig,
} from '..';
import { type WeekDay } from '../utils/timeFrames';
import { type AnyType } from './any';
import { CompileError } from './errors';
import { type MetricFilterRule } from './filter';
import type { TimeFrames } from './timeFrames';

export enum Compact {
    AUTO = 'auto',
    THOUSANDS = 'thousands',
    MILLIONS = 'millions',
    BILLIONS = 'billions',
    TRILLIONS = 'trillions',
    KILOBYTES = 'kilobytes',
    MEGABYTES = 'megabytes',
    GIGABYTES = 'gigabytes',
    TERABYTES = 'terabytes',
    PETABYTES = 'petabytes',
    KIBIBYTES = 'kibibytes',
    MEBIBYTES = 'mebibytes',
    GIBIBYTES = 'gibibytes',
    TEBIBYTES = 'tebibytes',
    PEBIBYTES = 'pebibytes',
}

const CompactAlias = [
    'K',
    'thousand',
    'M',
    'million',
    'B',
    'billion',
    'T',
    'trillion',
    'KB',
    'kilobyte',
    'MB',
    'megabyte',
    'GB',
    'gigabyte',
    'TB',
    'terabyte',
    'PB',
    'petabyte',
    'KiB',
    'kibibyte',
    'MiB',
    'mebibyte',
    'GiB',
    'gibibyte',
    'TiB',
    'tebibyte',
    'PiB',
    'pebibyte',
] as const;

export enum NumberSeparator {
    DEFAULT = 'default', // Default separator
    COMMA_PERIOD = 'commaPeriod', // 100,000.00
    SPACE_PERIOD = 'spacePeriod', // 100 000.00
    PERIOD_COMMA = 'periodComma', // 100.000,00
    NO_SEPARATOR_PERIOD = 'noSeparatorPeriod', // 100000.00
    APOSTROPHE_PERIOD = 'apostrophePeriod', // 100'000.00
}
type CompactConfig = {
    compact: Compact;
    alias: Array<(typeof CompactAlias)[number]>;
    orderOfMagnitude: number;
    convertFn: (value: number) => number;
    label: string;
    suffix: string;
};

export type CompactOrAlias = Compact | (typeof CompactAlias)[number];

export const CompactConfigMap: Record<Compact, CompactConfig> = {
    [Compact.AUTO]: {
        compact: Compact.AUTO,
        alias: [],
        orderOfMagnitude: 0,
        convertFn: (value: number) => value,
        label: 'Auto (K, M, B, T)',
        suffix: '',
    },
    [Compact.THOUSANDS]: {
        compact: Compact.THOUSANDS,
        alias: ['K', 'thousand'],
        orderOfMagnitude: 3,
        convertFn: (value: number) => value / 1000,
        label: 'thousands (K)',
        suffix: 'K',
    },
    [Compact.MILLIONS]: {
        compact: Compact.MILLIONS,
        alias: ['M', 'million'],
        orderOfMagnitude: 6,
        convertFn: (value: number) => value / 1000000,
        label: 'millions (M)',
        suffix: 'M',
    },
    [Compact.BILLIONS]: {
        compact: Compact.BILLIONS,
        alias: ['B', 'billion'],
        orderOfMagnitude: 9,
        convertFn: (value: number) => value / 1000000000,
        label: 'billions (B)',
        suffix: 'B',
    },
    [Compact.TRILLIONS]: {
        compact: Compact.TRILLIONS,
        alias: ['T', 'trillion'],
        orderOfMagnitude: 12,
        convertFn: (value: number) => value / 1000000000000,
        label: 'trillions (T)',
        suffix: 'T',
    },
    [Compact.KILOBYTES]: {
        compact: Compact.KILOBYTES,
        alias: ['KB', 'kilobyte'],
        orderOfMagnitude: 3,
        convertFn: (value: number) => value / 1000,
        label: 'kilobytes (KB)',
        suffix: 'KB',
    },
    [Compact.MEGABYTES]: {
        compact: Compact.MEGABYTES,
        alias: ['MB', 'megabyte'],
        orderOfMagnitude: 6,
        convertFn: (value: number) => value / 1000000,
        label: 'megabytes (MB)',
        suffix: 'MB',
    },
    [Compact.GIGABYTES]: {
        compact: Compact.GIGABYTES,
        alias: ['GB', 'gigabyte'],
        orderOfMagnitude: 9,
        convertFn: (value: number) => value / 1000000000,
        label: 'gigabytes (GB)',
        suffix: 'GB',
    },
    [Compact.TERABYTES]: {
        compact: Compact.TERABYTES,
        alias: ['TB', 'terabyte'],
        orderOfMagnitude: 12,
        convertFn: (value: number) => value / 1000000000000,
        label: 'terabytes (TB)',
        suffix: 'TB',
    },
    [Compact.PETABYTES]: {
        compact: Compact.PETABYTES,
        alias: ['PB', 'petabyte'],
        orderOfMagnitude: 15,
        convertFn: (value: number) => value / 1000000000000000,
        label: 'petabytes (PB)',
        suffix: 'PB',
    },
    [Compact.KIBIBYTES]: {
        compact: Compact.KIBIBYTES,
        alias: ['KiB', 'kibibyte'],
        orderOfMagnitude: -1,
        convertFn: (value: number) => value / 1024,
        label: 'kibibytes (KiB)',
        suffix: 'KiB',
    },
    [Compact.MEBIBYTES]: {
        compact: Compact.MEBIBYTES,
        alias: ['MiB', 'mebibyte'],
        orderOfMagnitude: -1,
        convertFn: (value: number) => value / 1048576,
        label: 'mebibytes (MiB)',
        suffix: 'MiB',
    },
    [Compact.GIBIBYTES]: {
        compact: Compact.GIBIBYTES,
        alias: ['GiB', 'gibibyte'],
        orderOfMagnitude: -1,
        convertFn: (value: number) => value / 1073741824,
        label: 'gibibytes (GiB)',
        suffix: 'GiB',
    },
    [Compact.TEBIBYTES]: {
        compact: Compact.TEBIBYTES,
        alias: ['TiB', 'tebibyte'],
        orderOfMagnitude: -1,
        convertFn: (value: number) => value / 1099511627776,
        label: 'tebibytes (TiB)',
        suffix: 'TiB',
    },
    [Compact.PEBIBYTES]: {
        compact: Compact.PEBIBYTES,
        alias: ['PiB', 'pebibyte'],
        orderOfMagnitude: -1,
        convertFn: (value: number) => value / 1125899906842624,
        label: 'pebibytes (PiB)',
        suffix: 'PiB',
    },
};

export function findCompactConfig(
    compactOrAlias: CompactOrAlias,
): CompactConfig | undefined {
    return Object.values(CompactConfigMap).find(
        ({ compact, alias }) =>
            compact === compactOrAlias ||
            alias.includes(compactOrAlias as AnyType),
    );
}

export enum BinType {
    FIXED_NUMBER = 'fixed_number',
    FIXED_WIDTH = 'fixed_width',
    CUSTOM_RANGE = 'custom_range',
    CUSTOM_GROUP = 'custom_group',
}

export type BinRange = {
    /** Start value for this bin range (undefined for the first range) */
    from: number | undefined;
    /** End value for this bin range (undefined for the last range) */
    to: number | undefined;
};

export enum GroupValueMatchType {
    EXACT = 'exact',
    STARTS_WITH = 'startsWith',
    ENDS_WITH = 'endsWith',
    INCLUDES = 'includes',
}

export type GroupValueRule = {
    matchType: GroupValueMatchType;
    value: string;
};

export type BinGroup = {
    /** Display name for this group (e.g. "North America") */
    name: string;
    /** Rules that match values into this group */
    values: GroupValueRule[];
};

export enum CustomDimensionType {
    BIN = 'bin',
    SQL = 'sql',
}

export interface BaseCustomDimension {
    /** Unique identifier for the custom dimension */
    id: string;
    /** Display name for the custom dimension */
    name: string;
    /** Table this custom dimension belongs to */
    table: string;
    /** Type of custom dimension (bin or sql) */
    type: CustomDimensionType;
}

interface BaseCustomBinDimension extends BaseCustomDimension {
    type: CustomDimensionType.BIN;
    /** Field ID of the parent dimension to bin */
    dimensionId: FieldId;
}

export interface FixedNumberBinDimension extends BaseCustomBinDimension {
    binType: BinType.FIXED_NUMBER;
    binNumber: number;
}

export interface FixedWidthBinDimension extends BaseCustomBinDimension {
    binType: BinType.FIXED_WIDTH;
    binWidth: number;
}

export interface CustomRangeBinDimension extends BaseCustomBinDimension {
    binType: BinType.CUSTOM_RANGE;
    customRange: BinRange[];
}

export interface CustomGroupBinDimension extends BaseCustomBinDimension {
    binType: BinType.CUSTOM_GROUP;
    customGroups: BinGroup[];
}

export type CustomBinDimension =
    | FixedNumberBinDimension
    | FixedWidthBinDimension
    | CustomRangeBinDimension
    | CustomGroupBinDimension;

export interface CustomSqlDimension extends BaseCustomDimension {
    type: CustomDimensionType.SQL;
    /** SQL expression for the custom dimension */
    sql: string;
    /** Data type of the dimension result */
    dimensionType: DimensionType;
}

export type CustomDimension = CustomBinDimension | CustomSqlDimension;

export const isCustomDimension = (value: AnyType): value is CustomDimension =>
    value !== undefined &&
    Object.values(CustomDimensionType).includes(value.type);

export const isCustomBinDimension = (
    value: AnyType,
): value is CustomBinDimension =>
    value !== undefined &&
    isCustomDimension(value) &&
    value.type === CustomDimensionType.BIN;

export const isCustomSqlDimension = (
    value: AnyType,
): value is CustomSqlDimension =>
    value !== undefined &&
    isCustomDimension(value) &&
    value.type === CustomDimensionType.SQL;

export type CompiledCustomSqlDimension = CustomSqlDimension & {
    compiledSql: string;
    tablesReferences: Array<string>;
    parameterReferences?: string[];
};

export type CompiledCustomDimension =
    | CustomBinDimension
    | CompiledCustomSqlDimension;

export const isCompiledCustomSqlDimension = (
    value: AnyType,
): value is CompiledCustomSqlDimension =>
    isCustomSqlDimension(value) && 'compiledSql' in value;

export type ItemsMap = Record<
    string,
    Field | TableCalculation | CustomDimension | Metric
>;
export type Item = ItemsMap[string];

export interface CustomFormat {
    /** Format type */
    type: CustomFormatType;
    /** Number of decimal places */
    round?: number | undefined;
    /** Number separator style */
    separator?: NumberSeparator;
    /** Currency code (e.g., USD, GBP, EUR) */
    currency?: (typeof currencies)[number] | undefined;
    /** Compact format for large numbers (K, M, B, T) or byte units */
    compact?: CompactOrAlias | undefined;
    /** Prefix to prepend to formatted values */
    prefix?: string | undefined;
    /** Suffix to append to formatted values */
    suffix?: string | undefined;
    /** Time interval for date formatting */
    timeInterval?: TimeFrames;
    /** Custom format string */
    custom?: string | undefined;
}

export enum CustomFormatType {
    DEFAULT = 'default',
    PERCENT = 'percent',
    CURRENCY = 'currency',
    NUMBER = 'number',
    ID = 'id',
    DATE = 'date',
    TIMESTAMP = 'timestamp',
    BYTES_SI = 'bytes_si',
    BYTES_IEC = 'bytes_iec',
    CUSTOM = 'custom',
}

export enum TableCalculationType {
    NUMBER = 'number',
    STRING = 'string',
    DATE = 'date',
    TIMESTAMP = 'timestamp',
    BOOLEAN = 'boolean',
}

export enum WindowFunctionType {
    ROW_NUMBER = 'row_number',
    PERCENT_RANK = 'percent_rank',
    CUME_DIST = 'cume_dist',
    RANK = 'rank',
    SUM = 'sum',
    AVG = 'avg',
    COUNT = 'count',
    MIN = 'min',
    MAX = 'max',
}

export const nullaryWindowFunctions: WindowFunctionType[] = [
    WindowFunctionType.ROW_NUMBER,
    WindowFunctionType.PERCENT_RANK,
    WindowFunctionType.CUME_DIST,
    WindowFunctionType.RANK,
];

export const unaryWindowFunctions: WindowFunctionType[] = [
    WindowFunctionType.SUM,
    WindowFunctionType.AVG,
    WindowFunctionType.COUNT,
    WindowFunctionType.MIN,
    WindowFunctionType.MAX,
];

export enum FrameType {
    ROWS = 'rows',
    RANGE = 'range',
}

export enum FrameBoundaryType {
    UNBOUNDED_PRECEDING = 'unbounded_preceding',
    PRECEDING = 'preceding',
    CURRENT_ROW = 'current_row',
    FOLLOWING = 'following',
    UNBOUNDED_FOLLOWING = 'unbounded_following',
}

export type FrameBoundary = {
    /** Boundary type */
    type: FrameBoundaryType;
    /** Offset for PRECEDING/FOLLOWING */
    offset?: number;
};

export type FrameClause = {
    /** Type of frame (ROWS or RANGE) */
    frameType: FrameType;
    /** Start boundary of the frame */
    start?: FrameBoundary;
    /** End boundary of the frame */
    end: FrameBoundary;
};

export enum TableCalculationTemplateType {
    PERCENT_CHANGE_FROM_PREVIOUS = 'percent_change_from_previous',
    DIFFERENCE_FROM_PREVIOUS = 'difference_from_previous',
    PERCENT_OF_PREVIOUS_VALUE = 'percent_of_previous_value',
    PERCENT_OF_COLUMN_TOTAL = 'percent_of_column_total',
    RANK_IN_COLUMN = 'rank_in_column',
    RUNNING_TOTAL = 'running_total',
    WINDOW_FUNCTION = 'window_function',
}

export type TableCalculationTemplate =
    | {
          /** Type of template calculation */
          type: TableCalculationTemplateType.DIFFERENCE_FROM_PREVIOUS;
          /** Field ID to apply the template to */
          fieldId: string;
          /** Fields to order by for window functions */
          orderBy: {
              fieldId: string;
              order: 'asc' | 'desc' | null;
          }[];
          partitionBy?: string[];
      }
    | {
          /** Type of template calculation */
          type: TableCalculationTemplateType.PERCENT_CHANGE_FROM_PREVIOUS;
          /** Field ID to apply the template to */
          fieldId: string;
          /** Fields to order by for window functions */
          orderBy: {
              fieldId: string;
              order: 'asc' | 'desc' | null;
          }[];
          partitionBy?: string[];
      }
    | {
          /** Type of template calculation */
          type: TableCalculationTemplateType.PERCENT_OF_PREVIOUS_VALUE;
          /** Field ID to apply the template to */
          fieldId: string;
          /** Fields to order by for window functions */
          orderBy: {
              fieldId: string;
              order: 'asc' | 'desc' | null;
          }[];
          partitionBy?: string[];
      }
    | {
          /** Type of template calculation */
          type: TableCalculationTemplateType.PERCENT_OF_COLUMN_TOTAL;
          /** Field ID to apply the template to */
          fieldId: string;
          /** Fields to partition by */
          partitionBy?: string[];
      }
    | {
          /** Type of template calculation */
          type: TableCalculationTemplateType.RANK_IN_COLUMN;
          /** Field ID to apply the template to */
          fieldId: string;
      }
    | {
          /** Type of template calculation */
          type: TableCalculationTemplateType.RUNNING_TOTAL;
          /** Field ID to apply the template to */
          fieldId: string;
          // undefined = legacy: follows the results-table sort at query time; [] = explicitly unordered.
          // Never normalize undefined to [] — it changes the SQL of every pre-existing running total.
          /** Fields to order by for the running total */
          orderBy?: {
              fieldId: string;
              order: 'asc' | 'desc' | null;
          }[];
      }
    | {
          /** Type of template calculation */
          type: TableCalculationTemplateType.WINDOW_FUNCTION;
          /** Window function type */
          windowFunction: WindowFunctionType;
          /** Field ID to apply the template to */
          fieldId: string | null;
          /** Fields to order by for window functions */
          orderBy: {
              fieldId: string;
              order: 'asc' | 'desc' | null;
          }[];
          /** Fields to partition by for window functions */
          partitionBy: string[];
          /** Frame clause for window functions */
          frame?: FrameClause;
      };

export enum TableCalculationTotalMode {
    /** Apply the calculation to the aggregated totals row (default) — right for ratios */
    FORMULA = 'formula',
    /** Sum the calculation's row-level values — right for row-level transformations */
    SUM_OF_ROWS = 'sum_of_rows',
    /** Show no total for this calculation */
    NONE = 'none',
}

export type TableCalculationBase = {
    /** Display order index */
    index?: number;
    /** Internal name of the table calculation */
    name: string;
    /** Display name shown in the UI */
    displayName: string;
    /** Formatting options for the calculation */
    format?: CustomFormat;
    /** Data type of the calculation result */
    type?: TableCalculationType;
    /** How column totals are computed for this calculation */
    totalMode?: TableCalculationTotalMode;
};

export type SqlTableCalculation = TableCalculationBase & {
    /** SQL expression for the calculation (can reference fields with ${table.field}) */
    sql: string;
};

export type TemplateTableCalculation = TableCalculationBase & {
    /** Template-based calculation (alternative to sql) */
    template: TableCalculationTemplate;
};

export type FormulaTableCalculation = TableCalculationBase & {
    /** Spreadsheet-like formula compiled to SQL at query time */
    formula: string;
};

export type TableCalculation =
    | SqlTableCalculation
    | TemplateTableCalculation
    | FormulaTableCalculation;

export type TableCalculationMetadata = {
    oldName: string;
    name: string;
};

export enum FieldType {
    METRIC = 'metric',
    DIMENSION = 'dimension',
}

// This type check is a little fragile because it's based on
// 'displayName'. Ideally these would all have fieldTypes.
export const isTableCalculation = (
    item: ItemsMap[string] | AdditionalMetric | Pick<Field, 'table' | 'name'>,
): item is TableCalculation =>
    item
        ? !isCustomDimension(item) &&
          (!!('sql' in item && item.sql) ||
              !!('template' in item && item.template) ||
              !!('formula' in item && item.formula)) &&
          !('description' in item) &&
          !('tableName' in item) &&
          'displayName' in item
        : false;

export const isSqlTableCalculation = (
    calc: TableCalculation,
): calc is SqlTableCalculation =>
    !!calc && 'sql' in calc && !!calc.sql && calc.sql.length > 0;

export const isTemplateTableCalculation = (
    calc: TableCalculation,
): calc is TemplateTableCalculation =>
    !!calc && 'template' in calc && !!calc.template;

export const isFormulaTableCalculation = (
    calc: TableCalculation,
): calc is FormulaTableCalculation =>
    !!calc && 'formula' in calc && !!calc.formula && calc.formula.length > 0;

export type CompiledTableCalculation = TableCalculation & {
    compiledSql: string;
    dependsOn: string[]; // Names of other table calculations this depends on
};

export type FieldUrl = {
    url: string;
    label: string;
};

// Every dimension and metric is a field
export interface Field {
    fieldType: FieldType;
    type: string; // Discriminator field
    name: string; // Field names are unique within a table
    label: string; // Friendly name
    table: string; // Table names are unique within the project
    tableLabel: string; // Table friendly name
    sql: string; // Templated sql
    description?: string;
    source?: Source | undefined;
    hidden: boolean;
    // @deprecated Use format expression instead
    compact?: CompactOrAlias;
    // @deprecated Use format expression instead
    round?: number;
    format?: Format | string; // Format type is deprecated, use format expression(string) instead
    /**
     * Number separator style for grouping/decimal characters. Composes with
     * `format` (including ECMA-376 expressions) and `formatOptions` — it only
     * controls the separator characters, not the format shape.
     */
    separator?: NumberSeparator;
    /**
     * @deprecated Use groups property instead.
     */
    groupLabel?: string;
    groups?: string[];
    urls?: FieldUrl[];
    index?: number;
    tags?: string[];
    parameterReferences?: string[];
}

export const isField = (field: AnyType): field is Field =>
    field ? !!field.fieldType : false;

// Field ids are unique across the project
export type FieldId = string;

export const convertFieldRefToFieldId = (
    fieldRef: string,
    fallbackTableName?: string,
) => {
    const parts = fieldRef.split('.');
    if (parts.length !== 2) {
        if (fallbackTableName) {
            return `${fallbackTableName}_${fieldRef}`;
        }
        throw new CompileError(
            `Table calculation contains an invalid reference: ${fieldRef}. References must be of the format "table.field"`,
            {},
        );
    }
    const [tableName, fieldName] = parts;

    return `${tableName}_${fieldName}`;
};

export type Source = {
    path: string;
    range: {
        start: SourcePosition;
        end: SourcePosition;
    };
    highlight?: {
        start: SourcePosition;
        end: SourcePosition;
    };
    content: string;
};
type SourcePosition = {
    line: number;
    character: number;
};

export enum DimensionType {
    STRING = 'string',
    NUMBER = 'number',
    TIMESTAMP = 'timestamp',
    DATE = 'date',
    BOOLEAN = 'boolean',
}

/**
 * Whether a TIMESTAMP column stores an instant ('aware') or a bare wall clock
 * ('naive'). Absent means unknown — never assume 'aware' for a missing value.
 */
export type TimestampDomain = 'aware' | 'naive';

export const isTimestampDomain = (value: unknown): value is TimestampDomain =>
    value === 'aware' || value === 'naive';

export type FilterAutocompleteValue = {
    value: string;
    label?: string;
};

export type FilterAutocompleteConfig = {
    values?: FilterAutocompleteValue[];
    fetchFromWarehouse: boolean;
    labelDimension?: string;
    optionsFromDimension?: {
        model: string;
        dimension: string;
        labelDimension?: string;
    };
};

/**
 * The label source follows the value source: when values come from another
 * model, only that lookup's own label dimension is in scope.
 */
export const getFilterAutocompleteLabelDimension = (
    filterAutocomplete: FilterAutocompleteConfig | undefined,
): string | undefined =>
    filterAutocomplete?.optionsFromDimension
        ? filterAutocomplete.optionsFromDimension.labelDimension
        : filterAutocomplete?.labelDimension;

/**
 * There is nothing to autocomplete: warehouse fetching is off and no curated
 * values are provided, so filter inputs fall back to plain manual entry.
 */
export const isFilterAutocompleteManualOnly = (
    filterAutocomplete: FilterAutocompleteConfig | undefined,
): boolean =>
    filterAutocomplete !== undefined &&
    !filterAutocomplete.fetchFromWarehouse &&
    (filterAutocomplete.values?.length ?? 0) === 0;

/**
 * Whether a dimension's curated `filter_autocomplete` values can answer a value
 * search without querying the warehouse. Mirrors the Explore filter UI
 * (`useFieldValues`): always use curated values when the warehouse fetch is
 * turned off; otherwise only as the fast path for an empty ("list all") search.
 */
export const shouldUseStaticFilterAutocomplete = (
    filterAutocomplete: FilterAutocompleteConfig | undefined,
    search: string,
): boolean => {
    if (!filterAutocomplete) return false;
    const hasValues = (filterAutocomplete.values?.length ?? 0) > 0;
    return (
        !filterAutocomplete.fetchFromWarehouse ||
        (hasValues && search.trim().length === 0)
    );
};

export const searchFilterAutocompleteValues = (
    values: FilterAutocompleteValue[],
    search: string,
): FilterAutocompleteValue[] => {
    const normalizedSearch = search.trim().toLowerCase();
    const matched =
        normalizedSearch.length === 0
            ? values
            : values.filter(
                  ({ value, label }) =>
                      value.toLowerCase().includes(normalizedSearch) ||
                      (label?.toLowerCase().includes(normalizedSearch) ??
                          false),
              );
    const seen = new Set<string>();
    return matched
        .filter(({ value }) => {
            if (seen.has(value)) return false;
            seen.add(value);
            return true;
        })
        .sort((a, b) => a.value.localeCompare(b.value));
};

export const filterStaticFilterAutocompleteValues = (
    values: FilterAutocompleteValue[],
    search: string,
): string[] =>
    searchFilterAutocompleteValues(values, search).map(({ value }) => value);

export interface Dimension extends Field {
    filterStartOfWeek?: WeekDay;
    fieldType: FieldType.DIMENSION;
    type: DimensionType;
    /**
     * @deprecated Use groups property instead.
     */
    group?: string;
    requiredAttributes?: Record<string, string | string[]>;
    anyAttributes?: Record<string, string | string[]>;
    timeInterval?: TimeFrames;
    /** Overridden display label for this dimension's grain (project
     *  `granularity_labels`); undefined when no override — callers fall back
     *  to `timeFrameConfigs[timeInterval].getLabel()`. */
    timeIntervalLabel?: string;
    timeIntervalBaseDimensionName?: string;
    timeIntervalBaseDimensionType?: DimensionType;
    customTimeInterval?: string;
    isAdditionalDimension?: boolean;
    skipTimezoneConversion?: boolean;
    timestampDomain?: TimestampDomain;
    colors?: Record<string, string>;
    isIntervalBase?: boolean;
    aiHint?: string | string[];
    formatOptions?: CustomFormat;
    caseSensitive?: boolean; // When false, string filters on this dimension will be case insensitive. Default is true
    image?: {
        url: string;
        width?: number;
        height?: number;
        fit?: string;
    };
    richText?: string; // The markdown/HTML template with LiquidJS variables
    filterAutocomplete?: FilterAutocompleteConfig;
    spotlight?: {
        filterBy?: boolean;
        segmentBy?: boolean;
    };
}

/**
 * Error information stored on a field when compilation fails but
 * partial compilation mode is enabled.
 */
export type FieldCompilationError = {
    message: string;
};

type CompiledProperties = {
    compiledSql: string; // sql string with resolved template variables
    tablesReferences: Array<string> | undefined;
    tablesRequiredAttributes?: Record<
        string,
        Record<string, string | string[]>
    >;
    tablesAnyAttributes?: Record<string, Record<string, string | string[]>>;
    /**
     * When partial compilation mode is enabled, fields that fail to compile
     * will have this property set instead of causing the entire explore to fail.
     */
    compilationError?: FieldCompilationError;
    compiledValueSql?: string; // raw value expression before aggregation (for sum_distinct CTE)
    compiledDistinctKeys?: string[]; // compiled SQL for distinct keys (sum_distinct only)
    compiledSemiAdditive?: CompiledMetricSemiAdditive;
    compiledLevelOfDetail?: CompiledMetricLevelOfDetail;
    // Metric-only: compile-time SQL for each metric filter that uses a relative
    // date operator (inThePast/inTheNext/...). The query builder re-evaluates
    // these boundaries at query time by swapping the stored predicate for a
    // freshly rendered one, so the window is no longer frozen to compile time.
    compiledRelativeDateFilters?: CompiledMetricRelativeDateFilter[];
    // Metric-only: compile-time SQL for each metric filter with an absolute
    // operator targeting a TIMESTAMP dimension. Baked without any data
    // timezone or timestamp-domain context, so the query builder re-renders
    // the predicate with the query-time domain context and swaps it in when
    // the target is classified.
    compiledTimestampFilters?: CompiledMetricTimestampFilter[];
};

export type CompiledMetricRelativeDateFilter = {
    id: string; // metric filter rule id, maps back to Metric.filters
    fieldId: string; // resolved dimension id the filter targets
    compiledSql: string; // compile-time predicate, used as the query-time swap anchor
};

export type CompiledMetricTimestampFilter = CompiledMetricRelativeDateFilter;
export type CompiledDimension = Dimension & CompiledProperties;
export type CompiledMetric = Metric & CompiledProperties;

/**
 * Type guard to check if a compiled field has a compilation error.
 */
export const hasFieldCompilationError = (
    field: CompiledDimension | CompiledMetric,
): boolean => field.compilationError !== undefined;

export type CompiledField = CompiledDimension | CompiledMetric;

export const isDimension = (
    field: ItemsMap[string] | AdditionalMetric | undefined, // NOTE: `ItemsMap converts AdditionalMetric to Metric
): field is Dimension =>
    isField(field) && field.fieldType === FieldType.DIMENSION;

export const isCompiledDimension = (
    field: ItemsMap[string] | AdditionalMetric | undefined,
): field is CompiledDimension => isDimension(field) && 'compiledSql' in field;

export const isTimeBasedDimension = (
    item: ItemsMap[string] | AdditionalMetric | undefined,
): item is Dimension =>
    isDimension(item) &&
    (item.type === DimensionType.DATE || item.type === DimensionType.TIMESTAMP);

export interface FilterableDimension extends Dimension {
    type:
        | DimensionType.STRING
        | DimensionType.NUMBER
        | DimensionType.DATE
        | DimensionType.TIMESTAMP
        | DimensionType.BOOLEAN;
}

export type FieldRef = string;
export const getFieldRef = (field: Pick<Field, 'table' | 'name'>): FieldRef =>
    `${field.table}.${field.name}`;

export const getFieldLabel = (field: Field): string =>
    `${field.tableLabel} ${field.label}`;

export enum MetricType {
    PERCENTILE = 'percentile',
    AVERAGE = 'average',
    COUNT = 'count',
    COUNT_DISTINCT = 'count_distinct',
    SUM = 'sum',
    SUM_DISTINCT = 'sum_distinct',
    AVERAGE_DISTINCT = 'average_distinct',
    MIN = 'min',
    MAX = 'max',
    PERCENT_OF_PREVIOUS = 'percent_of_previous',
    PERCENT_OF_TOTAL = 'percent_of_total',
    RUNNING_TOTAL = 'running_total',
    NUMBER = 'number',
    MEDIAN = 'median',
    STRING = 'string',
    DATE = 'date',
    TIMESTAMP = 'timestamp',
    BOOLEAN = 'boolean',
}

export enum Format {
    KM = 'km',
    MI = 'mi',
    SI = 'si',
    USD = 'usd',
    GBP = 'gbp',
    EUR = 'eur',
    JPY = 'jpy',
    DKK = 'dkk',
    ID = 'id',
    PERCENT = 'percent',
}

export const isFormat = (value: string | undefined): value is Format =>
    !!value && Object.values(Format).includes(value as Format);

export const parseMetricType = (metricType: string): MetricType => {
    switch (metricType) {
        case 'percentile':
            return MetricType.PERCENTILE;
        case 'median':
            return MetricType.MEDIAN;
        case 'average':
            return MetricType.AVERAGE;
        case 'count':
            return MetricType.COUNT;
        case 'count_distinct':
            return MetricType.COUNT_DISTINCT;
        case 'sum':
            return MetricType.SUM;
        case 'sum_distinct':
            return MetricType.SUM_DISTINCT;
        case 'average_distinct':
            return MetricType.AVERAGE_DISTINCT;
        case 'min':
            return MetricType.MIN;
        case 'max':
            return MetricType.MAX;
        case 'number':
            return MetricType.NUMBER;
        case 'string':
            return MetricType.STRING;
        case 'date':
            return MetricType.DATE;
        case 'timestamp':
            return MetricType.TIMESTAMP;
        case 'boolean':
            return MetricType.BOOLEAN;
        case 'percent_of_previous':
            return MetricType.PERCENT_OF_PREVIOUS;
        case 'percent_of_total':
            return MetricType.PERCENT_OF_TOTAL;
        case 'running_total':
            return MetricType.RUNNING_TOTAL;
        default:
            throw new Error(
                `Cannot parse dbt metric with type '${metricType}'`,
            );
    }
};

const NonAggregateMetricTypes = [
    MetricType.STRING,
    MetricType.NUMBER,
    MetricType.DATE,
    MetricType.TIMESTAMP,
    MetricType.BOOLEAN,
];

export const PostCalculationMetricTypes = [
    MetricType.PERCENT_OF_PREVIOUS,
    MetricType.PERCENT_OF_TOTAL,
    MetricType.RUNNING_TOTAL,
];

export const isMetric = (
    field: ItemsMap[string] | AdditionalMetric | undefined,
): field is Metric =>
    field
        ? 'fieldType' in field && field.fieldType === FieldType.METRIC
        : false;

export const isNonAggregateMetric = (field: Field): boolean =>
    isMetric(field) && NonAggregateMetricTypes.includes(field.type);

export const AggregateMetricTypes = [
    MetricType.SUM,
    MetricType.COUNT,
    MetricType.COUNT_DISTINCT,
    MetricType.AVERAGE,
    MetricType.MIN,
    MetricType.MAX,
    MetricType.MEDIAN,
    MetricType.PERCENTILE,
] as const;

export const isAggregateMetricType = (type: MetricType): boolean =>
    (AggregateMetricTypes as readonly MetricType[]).includes(type);

export const isNonAggregateMetricType = (type: MetricType): boolean =>
    NonAggregateMetricTypes.includes(type);

export const isPostCalculationMetricType = (type: MetricType): boolean =>
    PostCalculationMetricTypes.includes(type);

export const isPostCalculationMetric = (field: Field): boolean =>
    isMetric(field) && isPostCalculationMetricType(field.type);

export const isCompiledMetric = (
    field: ItemsMap[string] | AdditionalMetric | undefined,
): field is CompiledMetric => isMetric(field) && 'compiledSql' in field;

export enum SemiAdditivePosition {
    FIRST = 'first',
    LAST = 'last',
}

// Aggregates only the rows at the first or last value of a time dimension.
export type MetricSemiAdditive = {
    timeDimension: string; // dimension reference
    position: SemiAdditivePosition;
    groupBy?: string[]; // dimension references; picks the first or last row per entity
};

export enum LevelOfDetailType {
    FIXED = 'fixed',
    INCLUDE = 'include',
    EXCLUDE = 'exclude',
}

export const LEVEL_OF_DETAIL_AGGREGATES = [
    'sum',
    'average',
    'min',
    'max',
    'count',
    'median',
] as const;
export type LevelOfDetailAggregate =
    (typeof LEVEL_OF_DETAIL_AGGREGATES)[number];

// Aggregates the metric at its own grain instead of the query's grain.
export type MetricLevelOfDetail = {
    type: LevelOfDetailType;
    dimensions: string[]; // dimension references
    aggregate?: LevelOfDetailAggregate; // re-aggregation to the query grain
};

type CompiledGrainDimension = { fieldId: string; sql: string };

export type CompiledMetricSemiAdditive = {
    timeDimension: CompiledGrainDimension;
    position: SemiAdditivePosition;
    groupBy: CompiledGrainDimension[];
};

export type CompiledMetricLevelOfDetail = {
    type: LevelOfDetailType;
    dimensions: CompiledGrainDimension[];
    aggregate: LevelOfDetailAggregate;
};

// Metric types that support `semi_additive` and `level_of_detail`.
export const GRAIN_METRIC_BASE_TYPES = [
    MetricType.SUM,
    MetricType.COUNT,
    MetricType.COUNT_DISTINCT,
    MetricType.AVERAGE,
    MetricType.MIN,
    MetricType.MAX,
    MetricType.MEDIAN,
    MetricType.PERCENTILE,
];

export const isGrainMetricBaseType = (type: MetricType): boolean =>
    GRAIN_METRIC_BASE_TYPES.includes(type);

export const getDefaultLevelOfDetailAggregate = (
    type: MetricType,
): LevelOfDetailAggregate => {
    switch (type) {
        case MetricType.SUM:
        case MetricType.COUNT:
        case MetricType.COUNT_DISTINCT:
            return 'sum';
        case MetricType.MIN:
            return 'min';
        case MetricType.MAX:
            return 'max';
        default:
            return 'average';
    }
};

// Checks whether the query builder computes the metric at the metric's own grain.
export const isGrainMetric = (
    metric: Pick<Metric, 'semiAdditive' | 'levelOfDetail'>,
): boolean =>
    metric.semiAdditive !== undefined || metric.levelOfDetail !== undefined;

export interface Metric extends Field {
    fieldType: FieldType.METRIC;
    type: MetricType;
    showUnderlyingValues?: string[];
    filters?: MetricFilterRule[];
    percentile?: number;
    distinctKeys?: string[]; // dimension references for sum_distinct deduplication key
    semiAdditive?: MetricSemiAdditive;
    levelOfDetail?: MetricLevelOfDetail;
    formatOptions?: CustomFormat;
    dimensionReference?: string; // field id of the dimension this metric is based on
    // Temporal base of a MIN/MAX metric over a single DATE/TIMESTAMP dimension,
    // set at compile time so the formatter and query builder can tell a calendar
    // DATE aggregation from a TIMESTAMP instant. Undefined for arbitrary-SQL metrics.
    baseDimensionType?: DimensionType;
    baseDimensionTimeInterval?: TimeFrames;
    requiredAttributes?: Record<string, string | string[]>; // Required attributes for the dimension this metric is based on
    anyAttributes?: Record<string, string | string[]>; // Any of these attributes must match (OR logic)
    defaultTimeDimension?: DefaultTimeDimension; // Default time dimension for the metric when the user has not specified a time dimension
    spotlight?: {
        visibility: LightdashProjectConfig['spotlight']['default_visibility'];
        categories?: string[]; // yaml_reference
        filterBy?: string[]; // dimension IDs allowlist
        segmentBy?: string[]; // dimension IDs allowlist
        defaultSegment?: string; // dimension name pre-selected in Segment by
        defaultFilter?: MetricFilterRule; // parsed single default filter
        owner?: string; // metric owner email
    };
    drivers?: string[]; // metrics that drive this metric (same-table: 'name', cross-table: 'table.name')
    aiHint?: string | string[];
    richText?: string; // The markdown/HTML template with LiquidJS variables
}

// The base-type metadata a MIN/MAX metric carries when it aggregates a single
// DATE/TIMESTAMP dimension. Returns an empty object for any other metric type or
// a non-temporal base, so callers can spread it unconditionally. See the
// baseDimensionType field on Metric for why this is denormalized at compile time.
export const getMinMaxBaseDimensionMetadata = (
    metricType: MetricType,
    base: { type: DimensionType; timeInterval?: TimeFrames } | undefined,
): Pick<Metric, 'baseDimensionType' | 'baseDimensionTimeInterval'> => {
    const isMinMax =
        metricType === MetricType.MIN || metricType === MetricType.MAX;
    const isTemporalBase =
        base?.type === DimensionType.DATE ||
        base?.type === DimensionType.TIMESTAMP;
    if (!isMinMax || !base || !isTemporalBase) return {};
    return {
        baseDimensionType: base.type,
        baseDimensionTimeInterval: base.timeInterval,
    };
};

export const isFilterableDimension = (
    dimension: Dimension | undefined,
): dimension is FilterableDimension =>
    !!dimension &&
    [
        DimensionType.STRING,
        DimensionType.NUMBER,
        DimensionType.DATE,
        DimensionType.TIMESTAMP,
        DimensionType.BOOLEAN,
    ].includes(dimension.type);

export type DashboardFilterableField =
    | FilterableDimension
    | Metric
    | CustomSqlDimension;

// TODO: FilterableField === FilterableItem, we should remove one of them, as well as one of the type guards
export type FilterableField =
    | TableCalculation
    | Metric
    | FilterableDimension
    | CustomSqlDimension;
export const isFilterableField = (
    field: Dimension | ItemsMap[string],
): field is FilterableField =>
    (isDimension(field) && isFilterableDimension(field)) ||
    isCustomSqlDimension(field) ||
    isMetric(field) ||
    isTableCalculation(field);

export type FilterableItem = FilterableField;
export const isFilterableItem = (
    item: ItemsMap[string] | TableCalculation,
): item is FilterableItem =>
    isDimension(item) ? isFilterableDimension(item) : true;

export const defaultSql = (columnName: string): string =>
    // eslint-disable-next-line no-useless-escape
    `\$\{TABLE\}.${columnName}`;
export const capitalize = (word: string): string =>
    word ? `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}` : '';

export const friendlyName = (text: string): string => {
    if (text === '') {
        return '';
    }

    // Use words() with a safe custom pattern
    // Pattern explanation (avoids backtracking):
    // - [A-Z][a-z]+: Uppercase letter followed by 1+ lowercase (avoids * quantifier)
    // - [a-z]+: One or more lowercase letters
    // - [0-9]+[a-z]+: Digits followed by letters (keeps them together like "1field")
    // - [0-9]+: Just digits
    // - [A-Z]+: Multiple uppercase letters
    const safePattern = /[A-Z][a-z]+|[a-z]+|[0-9]+[a-z]+|[0-9]+|[A-Z]+/g;
    const extractedWords = words(text, safePattern);

    if (extractedWords.length === 0) {
        return '';
    }

    // Join words with spaces and convert to sentence case
    // (only first letter capitalized, rest lowercase)
    const joined = extractedWords.join(' ').toLowerCase();
    return joined.charAt(0).toUpperCase() + joined.slice(1);
};

export const isSummable = (item: Item | undefined) => {
    if (!item) {
        return false;
    }

    if (isTableCalculation(item)) {
        return false;
    }
    if (isCustomDimension(item)) {
        return false;
    }
    // Result rows of semi-additive and level of detail metrics aren't additive.
    if (isMetric(item) && isGrainMetric(item)) {
        return false;
    }
    const numericTypes: string[] = [MetricType.COUNT, MetricType.SUM];
    const isNumberDimension =
        isDimension(item) && item.type === DimensionType.NUMBER;
    const isNumbericType =
        numericTypes.includes(item.type) || isNumberDimension;
    const isPercent = item.format === 'percent';
    const isDatePart = isDimension(item) && item.timeInterval;
    return isNumbericType && !isPercent && !isDatePart;
};

const SIByteCompacts: Compact[] = [
    Compact.KILOBYTES,
    Compact.MEGABYTES,
    Compact.GIGABYTES,
    Compact.TERABYTES,
    Compact.PETABYTES,
];

export const IECByteCompacts: Compact[] = [
    Compact.KIBIBYTES,
    Compact.MEBIBYTES,
    Compact.GIBIBYTES,
    Compact.TEBIBYTES,
    Compact.PEBIBYTES,
];

export function getCompactOptionsForFormatType(
    type: CustomFormatType,
): Compact[] {
    if (type === CustomFormatType.BYTES_IEC) return IECByteCompacts;
    if (type === CustomFormatType.BYTES_SI) return SIByteCompacts;
    const numericCompacts = [
        Compact.THOUSANDS,
        Compact.MILLIONS,
        Compact.BILLIONS,
        Compact.TRILLIONS,
    ];

    if (
        type === CustomFormatType.NUMBER ||
        type === CustomFormatType.CURRENCY
    ) {
        return [Compact.AUTO, ...numericCompacts];
    }

    return numericCompacts;
}
