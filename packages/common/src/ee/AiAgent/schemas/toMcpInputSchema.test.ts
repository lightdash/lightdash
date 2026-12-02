import { z } from 'zod';
import { toJsonSchema } from '../../../utils/zodJsonSchema';
import { getMcpInputAdaptations, toMcpInputSchema } from './toMcpInputSchema';
import { toolFindFieldsArgsSchema } from './tools/toolFindFieldsArgs';
import { toolRunMetricQueryArgsSchema } from './tools/toolRunMetricQueryArgs';
import { toolSearchFieldValuesArgsSchema } from './tools/toolSearchFieldValuesArgs';

// What tools/list advertises: the SDK rebuilds the top level from the shape.
const advertised = (schema: z.ZodObject<z.ZodRawShape>) =>
    toJsonSchema(z.object(toMcpInputSchema(schema).shape), { io: 'input' });

const issues = (schema: z.ZodType, input: unknown) =>
    schema
        .safeParse(input)
        .error?.issues.map(
            ({ path, message }) => `${path.join('.')}: ${message}`,
        );

const currentMonthExcludingToday = {
    fieldId: 'orders_order_date',
    fieldType: 'date',
    fieldFilterType: 'date',
    operator: 'inTheCurrent',
    values: [1],
    settings: { completed: false, unitOfTime: 'months', excludeToday: true },
};

describe('toMcpInputSchema', () => {
    describe('a required nullable key', () => {
        const served = toMcpInputSchema(
            z.object({ bio: z.string().nullable().describe('Bio, or null') }),
        );

        test('may be omitted, and the handler gets null', () => {
            expect(served.parse({})).toEqual({ bio: null });
        });

        test('still accepts an explicit null', () => {
            expect(served.parse({ bio: null })).toEqual({ bio: null });
            expect(served.parse({ bio: 'hi' })).toEqual({ bio: 'hi' });
        });

        test('is advertised as optional', () => {
            expect(
                advertised(z.object({ bio: z.string().nullable() })),
            ).toEqual(
                expect.objectContaining({
                    properties: { bio: { type: 'string' } },
                }),
            );
        });
    });

    describe('numbers', () => {
        const served = toMcpInputSchema(
            z.object({
                count: z.number().int().min(1),
                limit: z.union([z.literal('all'), z.number().int()]),
            }),
        );

        test('are coerced from strings and keep their checks', () => {
            expect(served.parse({ count: '2', limit: '5' })).toEqual({
                count: 2,
                limit: 5,
            });
            expect(issues(served, { count: '0', limit: 'all' })).toEqual([
                'count: Too small: expected number to be >=1',
            ]);
        });

        test('stay required, including inside unions', () => {
            expect(advertised(served)).toMatchObject({
                required: ['count', 'limit'],
            });
        });
    });

    test('advertises no $ref, even for schemas with registry ids', () => {
        const Unit = z.enum(['day', 'week']).meta({ id: 'McpTestUnit' });
        const Range = z
            .object({ unit: Unit.describe('Range unit') })
            .meta({ id: 'McpTestRange' });
        const schema = z.object({
            first: Range,
            second: Range,
            byUnit: z.record(Unit, z.string()),
        });

        expect(JSON.stringify(toJsonSchema(schema, { io: 'input' }))).toContain(
            '"$ref"',
        );
        expect(JSON.stringify(advertised(schema))).not.toContain('"$ref"');
        expect(advertised(schema)).toMatchObject({
            properties: {
                first: {
                    properties: {
                        unit: {
                            enum: ['day', 'week'],
                            description: 'Range unit',
                        },
                    },
                },
            },
        });
        expect(
            JSON.stringify(advertised(toolRunMetricQueryArgsSchema)),
        ).not.toContain('"$ref"');
    });

    test('keeps object refinements', () => {
        const served = toMcpInputSchema(
            z.object({
                range: z
                    .object({ from: z.number(), to: z.number() })
                    .refine(({ from, to }) => from <= to, 'from must be <= to'),
            }),
        );
        expect(issues(served, { range: { from: 2, to: 1 } })).toEqual([
            'range: from must be <= to',
        ]);
    });

    test.each([
        ['run_metric_query', toolRunMetricQueryArgsSchema],
        ['search_field_values', toolSearchFieldValuesArgsSchema],
    ])('enforces the date filter rules of %s', (_name, schema) => {
        const served = toMcpInputSchema(schema);
        const rule = served.shape.filters.safeParse({
            type: 'and',
            dimensions: [currentMonthExcludingToday],
        });
        expect(rule.error?.issues.map(({ message }) => message)).toEqual([
            'excludeToday requires toDate',
        ]);
        expect(
            served.shape.filters.safeParse({
                type: 'and',
                dimensions: [
                    {
                        ...currentMonthExcludingToday,
                        settings: {
                            ...currentMonthExcludingToday.settings,
                            toDate: true,
                        },
                    },
                ],
            }).success,
        ).toBe(true);
    });

    test('keeps discriminated unions, so errors name the bad field', () => {
        const served = toMcpInputSchema(
            z.object({
                shape: z.discriminatedUnion('kind', [
                    z.object({ kind: z.literal('circle'), radius: z.number() }),
                    z.object({ kind: z.literal('square'), side: z.number() }),
                ]),
            }),
        );
        expect(
            issues(served, { shape: { kind: 'square', side: 'wide' } }),
        ).toEqual(['shape.side: Invalid input: expected number, received NaN']);
        expect(advertised(served).properties?.shape).toHaveProperty('oneOf');
    });

    test('keeps null for .default(x).nullable()', () => {
        const served = toMcpInputSchema(
            z.object({ mode: z.string().default('auto').nullable() }),
        );
        expect(served.parse({ mode: null })).toEqual({ mode: null });
        expect(served.parse({})).toEqual({ mode: 'auto' });
    });

    test('lets nullable keys be omitted inside optional objects and records', () => {
        const inner = z.object({ note: z.string().nullable() });
        const served = toMcpInputSchema(
            z.object({
                options: inner.optional(),
                byName: z.record(z.string(), inner),
            }),
        );
        expect(served.parse({ options: {}, byName: { a: {} } })).toEqual({
            options: { note: null },
            byName: { a: { note: null } },
        });
    });

    test('walks lazy, pipe and default nodes', () => {
        type Node = { value: number | null; children: Node[] };
        const node: z.ZodType<Node> = z.lazy(() =>
            z.object({ value: z.number().nullable(), children: z.array(node) }),
        );
        const served = toMcpInputSchema(
            z.object({
                tree: node,
                piped: z.object({ n: z.number() }).pipe(z.any()),
                defaulted: z.object({ n: z.number() }).default({ n: 1 }),
            }),
        );
        expect(
            served.parse({
                tree: { children: [{ value: '3', children: [] }] },
                piped: { n: '4' },
                defaulted: { n: '5' },
            }),
        ).toEqual({
            tree: { value: null, children: [{ value: 3, children: [] }] },
            piped: { n: 4 },
            defaulted: { n: 5 },
        });
    });

    test('keeps a nullable key that is already optional as is', () => {
        expect(
            advertised(
                z.object({
                    a: z.string().nullable().optional(),
                    b: z.string().nullable().default(null),
                }),
            ).properties,
        ).toEqual({
            a: { type: ['string', 'null'] },
            b: { type: ['string', 'null'], default: null },
        });
    });

    test('parses real tool arguments the way the old layer did', () => {
        expect(
            toMcpInputSchema(toolFindFieldsArgsSchema).parse({
                table: 'orders',
                fieldSearchQueries: [{ label: 'revenue' }],
                page: '2',
            }),
        ).toEqual({
            table: 'orders',
            fieldSearchQueries: [{ label: 'revenue' }],
            page: 2,
        });
    });
});

describe('getMcpInputAdaptations', () => {
    const schema = z.object({
        count: z.number(),
        note: z.string().nullable(),
    });

    test.each([
        [{ count: 1, note: null }, []],
        [{ count: '1', note: null }, ['numberCoerced']],
        [{ count: 1 }, ['nullableKeyOmitted']],
        [{ count: '1' }, ['numberCoerced', 'nullableKeyOmitted']],
        [{ note: null }, []],
    ])('%j needed %j', async (args, expected) => {
        await expect(getMcpInputAdaptations(schema, args)).resolves.toEqual(
            expected,
        );
    });
});
