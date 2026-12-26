import {
    Compact,
    CompactOrAlias,
    currencies,
    CustomFormat,
    CustomFormatType,
    findCompactConfig,
    GenerateTableCalculationRequest,
    getCompactOptionsForFormatType,
    NumberSeparator,
    TableCalculationFieldContext,
} from '@lightdash/common';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import {
    emitAiUsage,
    languageModelUsageToTokens,
} from '../../../../analytics/aiUsage';
import { GeneratorModelOptions } from '../models/types';
import { getGeneratorTelemetry } from '../utils/aiCallTelemetry';

// `.nullish().default(null)` would drop the key from `required`, which strict
// OpenAI structured output rejects.
export const nullWhenOmitted = <T extends z.ZodType>(schema: T) =>
    z.preprocess((value) => value ?? null, schema.nullable());

export const CustomFormatSchema = z.object({
    type: z
        .enum([
            CustomFormatType.DEFAULT,
            CustomFormatType.PERCENT,
            CustomFormatType.CURRENCY,
            CustomFormatType.NUMBER,
            CustomFormatType.BYTES_SI,
            CustomFormatType.BYTES_IEC,
            CustomFormatType.CUSTOM,
        ])
        .describe(
            `The display format type (available types: ${Object.values(
                CustomFormatType,
            ).join(', ')})`,
        ),
    round: nullWhenOmitted(z.number()).describe(
        'Number of decimal places to round to',
    ),
    separator: nullWhenOmitted(z.string()).describe(
        `Number separator style (available separators: ${Object.values(
            NumberSeparator,
        ).join(', ')})`,
    ),
    currency: nullWhenOmitted(z.string()).describe(
        `Currency code (available currencies: ${currencies.join(
            ', ',
        )}) when type is currency`,
    ),
    compact: nullWhenOmitted(z.string()).describe(
        `Compact notation (available compacts: ${Object.values(Compact).join(
            ', ',
        )})`,
    ),
    prefix: nullWhenOmitted(z.string()).describe(
        'Text to prepend to the value',
    ),
    suffix: nullWhenOmitted(z.string()).describe('Text to append to the value'),
    custom: nullWhenOmitted(z.string()).describe(
        'Custom format string when type is custom, following customformats.com syntax (e.g., "#,##0.00" for numbers, "0.00%" for percentages)',
    ),
});

/**
 * Sanitizes and validates AI-generated CustomFormat to ensure it follows the rules
 */
export function sanitizeCustomFormat(
    format: z.infer<typeof CustomFormatSchema> | undefined,
): CustomFormat | undefined {
    if (!format || !format.type) return undefined;

    const { type } = format;

    // Validate separator
    const validSeparator =
        format.separator &&
        Object.values(NumberSeparator).includes(
            format.separator as NumberSeparator,
        )
            ? (format.separator as NumberSeparator)
            : undefined;

    // Validate compact based on format type
    let validCompact: Compact | undefined;
    if (format.compact) {
        const compactConfig = findCompactConfig(
            format.compact as CompactOrAlias,
        );
        if (compactConfig) {
            const allowedCompacts = getCompactOptionsForFormatType(type);
            if (allowedCompacts.includes(compactConfig.compact)) {
                validCompact = compactConfig.compact;
            }
        }
    }

    // Validate currency
    const validCurrency =
        format.currency &&
        currencies.includes(format.currency as (typeof currencies)[number])
            ? (format.currency as (typeof currencies)[number])
            : undefined;

    switch (type) {
        case CustomFormatType.DEFAULT:
            return { type };

        case CustomFormatType.CUSTOM:
            return {
                type,
                custom: format.custom ?? undefined,
            };

        case CustomFormatType.PERCENT:
            return {
                type,
                round: format.round ?? undefined,
                separator: validSeparator,
            };

        case CustomFormatType.CURRENCY:
            return {
                type,
                currency: validCurrency,
                round: format.round ?? undefined,
                separator: validSeparator,
                compact: validCompact,
            };

        case CustomFormatType.NUMBER:
            return {
                type,
                round: format.round ?? undefined,
                separator: validSeparator,
                compact: validCompact,
                prefix: format.prefix ?? undefined,
                suffix: format.suffix ?? undefined,
            };

        case CustomFormatType.BYTES_SI:
        case CustomFormatType.BYTES_IEC:
            return {
                type,
                round: format.round ?? undefined,
                separator: validSeparator,
                compact: validCompact,
            };

        default:
            return { type: CustomFormatType.DEFAULT };
    }
}

const TableCalculationSchema = z.object({
    sql: z
        .string()
        .min(1, 'SQL expression must not be empty')
        .describe(
            'A SQL expression using ${table.field} syntax to reference fields',
        ),
    displayName: z
        .string()
        .min(1, 'Display name must not be empty')
        .max(100, 'Display name must be 100 characters or less')
        .describe('A human-readable name for the table calculation'),
    type: z
        .enum(['number', 'string', 'date', 'timestamp', 'boolean'])
        .describe(
            'The result type of the calculation: number for numeric calculations, string for text, date/timestamp for date operations, boolean for true/false',
        ),
    format: nullWhenOmitted(CustomFormatSchema).describe(
        'Display formatting options for the calculated value',
    ),
});

export type GeneratedTableCalculation = z.infer<typeof TableCalculationSchema>;

export type TableCalculationContext = Omit<
    GenerateTableCalculationRequest,
    'exploreName'
> & {
    warehouseType: string;
};

/**
 * Build a field reference for the ${table.field} syntax
 */
function getFieldReference(f: TableCalculationFieldContext): string {
    return `${f.table}.${f.name}`;
}

/**
 * Build a field reference guide for the prompt
 */
function buildFieldReferenceGuide(
    fieldsContext: TableCalculationFieldContext[],
): string {
    if (fieldsContext.length === 0) return 'No fields available.';

    const dimensions = fieldsContext.filter((f) => f.fieldType === 'dimension');
    const metrics = fieldsContext.filter((f) => f.fieldType === 'metric');
    const tableCalcs = fieldsContext.filter(
        (f) => f.fieldType === 'table_calculation',
    );

    const sections: string[] = [];

    if (dimensions.length > 0) {
        sections.push('DIMENSIONS (grouping fields):');
        sections.push(
            dimensions
                .map(
                    (f) =>
                        `  \${${getFieldReference(f)}} - "${f.label}" (${
                            f.type
                        })${f.description ? ` - ${f.description}` : ''}`,
                )
                .join('\n'),
        );
    }

    if (metrics.length > 0) {
        sections.push('\nMETRICS (aggregated values):');
        sections.push(
            metrics
                .map(
                    (f) =>
                        `  \${${getFieldReference(f)}} - "${f.label}" (${
                            f.type
                        })${f.description ? ` - ${f.description}` : ''}`,
                )
                .join('\n'),
        );
    }

    if (tableCalcs.length > 0) {
        sections.push('\nEXISTING TABLE CALCULATIONS:');
        sections.push(
            tableCalcs
                .map(
                    (f) =>
                        `  \${${getFieldReference(f)}} - "${f.label}"${
                            f.description ? ` - ${f.description}` : ''
                        }`,
                )
                .join('\n'),
        );
    }

    return sections.join('\n');
}

export async function generateTableCalculation(
    modelOptions: GeneratorModelOptions,
    context: TableCalculationContext,
): Promise<GeneratedTableCalculation> {
    const fieldReferenceGuide = buildFieldReferenceGuide(context.fieldsContext);

    const telemetry = getGeneratorTelemetry(
        modelOptions,
        'generateTableCalculation',
        'table-calc',
    );
    const result = await generateText({
        model: modelOptions.model,
        ...modelOptions.callOptions,
        providerOptions: modelOptions.providerOptions,
        ...telemetry,
        output: Output.object({ schema: TableCalculationSchema }),
        allowSystemInMessages: true,
        messages: [
            {
                role: 'system',
                content: `You are a SQL expert helping users create table calculations for a data visualization tool.

                    Table calculations are SQL expressions that operate on the results of a query (after aggregation).
                    They allow row-by-row calculations on the result set.

                    SYNTAX RULES:
                    - Reference fields using \${table_name.field_name} syntax (e.g., \${orders.total_revenue})

                    COMMON PATTERNS WITH SQL TEMPLATES:

                    1. PERCENT CHANGE FROM PREVIOUS - Shows percent change compared to the previous row:
                    (
                      \${table.column_to_compare} /
                        LAG(\${table.column_to_compare}) OVER (
                          ORDER BY \${table.column_to_order_by}
                        )
                    ) - 1
                    Note: Use format type "percent" for this calculation.

                    2. PERCENT OF PREVIOUS VALUE - Shows current value as a percentage of the previous row:
                    \${table.column_to_compare} /
                      LAG(\${table.column_to_compare}) OVER (
                        ORDER BY \${table.column_to_order_by}
                      )
                    Note: Use format type "percent" for this calculation.

                    3. PERCENT OF COLUMN TOTAL - Shows each value as a percentage of the column sum:
                    \${table.column_for_percent} / SUM(\${table.column_for_percent}) OVER()
                    Note: Use format type "percent" for this calculation.

                    4. PERCENT OF GROUP/PIVOT TOTAL - Shows each value as a percentage within its group:
                    \${table.column_for_percent} /
                      SUM(\${table.column_for_percent}) OVER (
                        PARTITION BY \${table.column_to_group_by}
                      )
                    Note: Use format type "percent" for this calculation.

                    5. RANK IN COLUMN - Assigns a rank to each row based on a value:
                    ROW_NUMBER() OVER (
                      ORDER BY \${table.column_to_rank} DESC
                    )
                    Note: Use DESC for biggest values first (rank=1), ASC for smallest first.

                    6. RUNNING TOTAL - Cumulative sum up to the current row:
                    SUM(\${table.column_to_sum}) OVER (
                      ORDER BY \${table.column_to_order_by}
                      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                    )

                    7. ROLLING WINDOW - Aggregate over a sliding window of N previous rows:
                    SUM(\${table.column_to_sum}) OVER (
                      ORDER BY \${table.column_to_order_by}
                      ROWS BETWEEN N PRECEDING AND CURRENT ROW
                    )
                    Note: Replace N with the number of previous rows (e.g., 3 for a 4-row window including current).

                    DISPLAY NAME:
                    - Create a concise, descriptive name that explains what the calculation does

                    FORMAT (display formatting):
                    Choose the appropriate format.type and only include the allowed options for that type:
                    
                    - "default": No additional options needed
                    - "percent": Options: round, separator
                    - "currency": Options: currency (required), round, separator, compact
                    - "number": Options: round, separator, compact, prefix, suffix
                    - "bytes_si": Options: round, separator, compact
                    - "bytes_iec": Options: round, separator, compact
                    - "custom": Only the custom field (format string from customformats.com)
                    
                    Available enum values:
                    - separator: ${Object.values(NumberSeparator).join(', ')}
                    - compact (for number/currency): ${[
                        Compact.THOUSANDS,
                        Compact.MILLIONS,
                        Compact.BILLIONS,
                        Compact.TRILLIONS,
                    ].join(', ')}
                    - compact (for bytes_si): ${[
                        Compact.KILOBYTES,
                        Compact.MEGABYTES,
                        Compact.GIGABYTES,
                        Compact.TERABYTES,
                        Compact.PETABYTES,
                    ].join(', ')}
                    - compact (for bytes_iec): ${[
                        Compact.KIBIBYTES,
                        Compact.MEBIBYTES,
                        Compact.GIBIBYTES,
                        Compact.TEBIBYTES,
                        Compact.PEBIBYTES,
                    ].join(', ')}
                    
                    IMPORTANT format rules:
                    - prefix/suffix are ONLY available for "number" type
                    - currency is ONLY for "currency" type
                    - compact values depend on format type

                    RESULT TYPE:
                    - Choose the appropriate result type based on what the calculation returns:
                    - "number" for numeric results (percentages, counts, sums, averages, etc.)
                    - "string" for text results (concatenations, case statements returning text)
                    - "date" for date-only results
                    - "timestamp" for datetime results
                    - "boolean" for true/false results

                    IMPORTANT:
                    - Generate SQL that is valid for the specified warehouse type
                    - Only use fields that are provided in the available fields list
                    - Use the exact field names shown (with the \${} syntax)`,
            },
            {
                role: 'user',
                content: `Create a table calculation based on this request: "${
                    context.prompt
                }"

                    Warehouse: ${context.warehouseType}
                    Data source: "${context.tableName}"

                    Available fields to reference:
                    ${fieldReferenceGuide}

                    ${
                        context.currentSql
                            ? `Current SQL (user wants to improve/modify this):\n${context.currentSql}\n`
                            : ''
                    }${
                        context.existingTableCalculations?.length
                            ? `Note: These table calculation names are already taken: ${context.existingTableCalculations.join(
                                  ', ',
                              )}`
                            : ''
                    }`,
            },
        ],
    });

    emitAiUsage(telemetry, languageModelUsageToTokens(result.usage));

    return result.output;
}
