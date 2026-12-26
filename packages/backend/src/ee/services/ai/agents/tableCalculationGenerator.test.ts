import { NoObjectGeneratedError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { type GeneratorModelOptions } from '../models/types';
import { generateFormulaTableCalculation } from './formulaTableCalculationGenerator';
import { generateTableCalculation } from './tableCalculationGenerator';

const FORMAT_FIELDS = [
    'type',
    'round',
    'separator',
    'currency',
    'compact',
    'prefix',
    'suffix',
    'custom',
];

const modelAnswering = (answer: Record<string, unknown>) =>
    new MockLanguageModelV4({
        doGenerate: async () => ({
            content: [{ type: 'text', text: JSON.stringify(answer) }],
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: {
                inputTokens: {
                    total: 1,
                    noCache: 1,
                    cacheRead: 0,
                    cacheWrite: 0,
                },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
            warnings: [],
        }),
    });

const optionsFor = (model: MockLanguageModelV4): GeneratorModelOptions => ({
    model,
    keyManagement: null,
});

const context = {
    prompt: 'share of total',
    tableName: 'orders',
    fieldsContext: [],
    existingTableCalculations: [],
};

const generators = [
    {
        name: 'formula',
        answer: { formula: 'orders_revenue / SUM(orders_revenue)' },
        generate: (model: MockLanguageModelV4) =>
            generateFormulaTableCalculation(optionsFor(model), {
                ...context,
                mode: 'prompt',
            }),
    },
    {
        name: 'sql',
        answer: { sql: '${orders.revenue} / SUM(${orders.revenue}) OVER()' },
        generate: (model: MockLanguageModelV4) =>
            generateTableCalculation(optionsFor(model), {
                ...context,
                warehouseType: 'postgres',
            }),
    },
];

describe.each(generators)('$name generator format', ({ answer, generate }) => {
    const base = { ...answer, displayName: 'Share', type: 'number' };

    it('reads omitted format fields as null', async () => {
        const result = await generate(
            modelAnswering({
                ...base,
                format: { type: 'percent', round: 2, separator: 'default' },
            }),
        );

        expect(result.format).toEqual({
            type: 'percent',
            round: 2,
            separator: 'default',
            currency: null,
            compact: null,
            prefix: null,
            suffix: null,
            custom: null,
        });
    });

    it('reads an omitted format as null', async () => {
        const result = await generate(modelAnswering(base));

        expect(result.format).toBeNull();
    });

    it('still rejects a format field of the wrong type', async () => {
        await expect(
            generate(
                modelAnswering({
                    ...base,
                    format: { type: 'percent', round: 'two' },
                }),
            ),
        ).rejects.toThrow(NoObjectGeneratedError);
    });

    it('sends every format field as required, for strict providers', async () => {
        const model = modelAnswering(base);
        await generate(model);

        expect(model.doGenerateCalls[0].responseFormat).toMatchObject({
            type: 'json',
            schema: {
                required: expect.arrayContaining(['format']),
                properties: {
                    format: {
                        anyOf: [{ required: FORMAT_FIELDS }, { type: 'null' }],
                    },
                },
            },
        });
    });
});
