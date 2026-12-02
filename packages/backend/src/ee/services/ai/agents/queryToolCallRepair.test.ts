import {
    createQueryToolCallRepair,
    repairQueryToolCall,
} from './queryToolCallRepair';

describe('query tool-call repair', () => {
    it('does not invent missing query containers', async () => {
        const repaired = await repairQueryToolCall({
            toolCall: {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'runQuery',
                input: JSON.stringify({
                    queryConfig: {
                        metrics: ['orders_count'],
                        filters: { type: 'and', dimensions: [] },
                    },
                }),
            },
            tools: {} as never,
            inputSchema: async () => ({
                type: 'object',
                required: ['queryConfig'],
                properties: {
                    queryConfig: {
                        type: 'object',
                        required: ['metrics', 'parameters', 'filters'],
                        properties: {
                            metrics: {
                                type: 'array',
                                items: { type: 'string' },
                            },
                            parameters: {
                                anyOf: [{ type: 'object' }, { type: 'null' }],
                            },
                            filters: {
                                type: 'object',
                                required: [
                                    'type',
                                    'dimensions',
                                    'metrics',
                                    'tableCalculations',
                                ],
                                properties: {
                                    type: { type: 'string' },
                                    dimensions: { type: 'array' },
                                    metrics: { type: 'array' },
                                    tableCalculations: { type: 'array' },
                                },
                            },
                        },
                    },
                },
            }),
            instructions: undefined,
            system: undefined,
            messages: [],
            error: new Error('invalid') as never,
        });
        expect(repaired).toBeNull();
    });

    it('turns a model null placeholder into schema-valid null', async () => {
        const repaired = await repairQueryToolCall({
            toolCall: {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName: 'generateVisualization',
                input: JSON.stringify({ mergeConfig: 'None' }),
            },
            tools: {} as never,
            inputSchema: async () => ({
                type: 'object',
                properties: {
                    mergeConfig: {
                        anyOf: [{ type: 'object' }, { type: 'null' }],
                    },
                },
            }),
            instructions: undefined,
            system: undefined,
            messages: [],
            error: new Error('invalid') as never,
        });
        expect(JSON.parse(repaired?.input ?? '')).toEqual({
            mergeConfig: null,
        });
    });

    it('does not repair unrelated tools', async () => {
        await expect(
            repairQueryToolCall({
                toolCall: {
                    type: 'tool-call',
                    toolCallId: 'call-1',
                    toolName: 'editDbtProject',
                    input: '{}',
                },
                tools: {} as never,
                inputSchema: async () => ({ type: 'object' }),
                instructions: undefined,
                system: undefined,
                messages: [],
                error: new Error('invalid') as never,
            }),
        ).resolves.toBeNull();
    });
});

describe('query tool-call repair with a question', () => {
    const repair = createQueryToolCallRepair({
        question: 'What was the total in 2024?',
    });
    const call = (toolName: string, input: object) =>
        repair({
            toolCall: {
                type: 'tool-call',
                toolCallId: 'call-1',
                toolName,
                input: JSON.stringify(input),
            },
            tools: {} as never,
            inputSchema: async () => ({ type: 'object' }),
            instructions: undefined,
            system: undefined,
            messages: [],
            error: new Error('invalid') as never,
        });
    const queryConfig = (filters: unknown) => ({
        exploreName: 'orders',
        metrics: ['orders_total'],
        dimensions: [],
        filters,
    });
    it('fills a missing runQuery title from the question without touching the query', async () => {
        const input = { queryConfig: queryConfig(null), chartConfig: null };
        const repaired = JSON.parse((await call('runQuery', input))!.input);
        expect(repaired).toEqual({
            ...input,
            title: 'What was the total in 2024?',
            description: '',
        });
    });

    it('does not fill titles for visualizations', async () => {
        expect(
            await call('generateVisualization', {
                queryConfig: queryConfig(null),
                chartConfig: null,
            }),
        ).toBeNull();
    });
});
