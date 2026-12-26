import { z } from 'zod';
import { type ChartAsCode } from '../../types/coder';
import { ChartType } from '../../types/savedCharts';
import { AsCodeInternalization } from './abstract';
import { mergeExisting } from './merge';

const chartAsCodeSchema = z.object({
    name: z.string(),
    description: z
        .string()
        .nullable()
        .optional()
        .transform((str) => str ?? undefined),

    chartConfig: z.union([
        // cartesian chart schema
        z.object({
            type: z.literal(ChartType.CARTESIAN),
            config: z
                .object({
                    eChartsConfig: z
                        .object({
                            xAxis: z
                                .array(
                                    z.object({
                                        name: z.string().optional(),
                                    }),
                                )
                                .optional(),
                            yAxis: z
                                .array(
                                    z.object({
                                        name: z.string().optional(),
                                    }),
                                )
                                .optional(),
                            // chartConfig.config?.eChartsConfig.series[0].markLine?.data[0].name
                            series: z
                                .array(
                                    z.object({
                                        name: z.string().optional(),
                                        markLine: z
                                            .object({
                                                data: z
                                                    .array(
                                                        z.object({
                                                            name: z
                                                                .string()
                                                                .optional(),
                                                        }),
                                                    )
                                                    .optional(),
                                            })
                                            .optional(),
                                    }),
                                )
                                .optional(),
                            trendLines: z
                                .array(
                                    z.object({
                                        name: z.string().optional(),
                                    }),
                                )
                                .optional(),
                        })
                        .optional(),
                })
                .nullable()
                .optional()
                .transform((value) => value ?? undefined),
        }),

        // pie chart schema
        z.object({
            type: z.literal(ChartType.PIE),
            config: z
                .object({
                    groupLabelOverrides: z
                        .record(z.string(), z.string())
                        .optional(),
                })
                .nullable()
                .optional()
                .transform((value) => value ?? undefined),
        }),

        // funnel chart schema
        z.object({
            type: z.literal(ChartType.FUNNEL),
            config: z
                .object({
                    labelOverrides: z.record(z.string(), z.string()).optional(),
                })
                .nullable()
                .optional()
                .transform((value) => value ?? undefined),
        }),

        // big number chart schema
        z.object({
            type: z.literal(ChartType.BIG_NUMBER),
            config: z
                .object({
                    label: z.string().optional(),
                    comparisonLabel: z.string().optional(),
                    comparisonField: z.string().optional(),
                })
                .nullable()
                .optional()
                .transform((value) => value ?? undefined),
        }),

        // table chart schema
        z.object({
            type: z.literal(ChartType.TABLE),
            config: z
                .object({
                    columns: z
                        .record(
                            z.string(),
                            z.object({
                                name: z.string().optional(),
                            }),
                        )
                        .transform((columns) =>
                            Object.fromEntries(
                                Object.entries(columns).filter(
                                    ([, column]) => column.name !== undefined,
                                ),
                            ),
                        )
                        .optional(),
                })
                .nullable()
                .optional()
                .transform((value) => value ?? undefined),
        }),

        // custom chart schema
        z.object({
            type: z.literal(ChartType.CUSTOM),
            config: z
                .object({
                    spec: z.record(z.string(), z.unknown()).optional(),
                })
                .nullable()
                .optional()
                .transform((value) => value ?? undefined),
        }),
    ]),
});

export class ChartAsCodeInternalization extends AsCodeInternalization<
    { type: 'chart'; content: ChartAsCode },
    typeof chartAsCodeSchema
> {
    constructor(protected schema = chartAsCodeSchema) {
        super();
    }

    public getLanguageMap(chartAsCode: ChartAsCode) {
        const languageMapSchema = this.schema.partial().strip();
        type ChartAsCodeLanguageMapEntry = z.infer<typeof languageMapSchema>;

        const parsedChartAsCode = languageMapSchema.safeParse(chartAsCode);
        const languageMapEntry: ChartAsCodeLanguageMapEntry =
            parsedChartAsCode.success
                ? parsedChartAsCode.data
                : chartAsCodeSchema
                      .pick({ name: true, description: true })
                      .strip()
                      .parse(chartAsCode);

        return {
            chart: {
                [chartAsCode.slug]: languageMapEntry,
            },
        };
    }

    // eslint-disable-next-line class-methods-use-this
    public merge(
        internalizationMap: ReturnType<this['getLanguageMap']>['chart'][string],
        content: ChartAsCode,
    ) {
        return mergeExisting(content, internalizationMap);
    }
}

export type ChartAsCodeLanguageMap = ReturnType<
    ChartAsCodeInternalization['getLanguageMap']
>;
