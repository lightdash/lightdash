import { z } from 'zod';
import assertUnreachable from '../../../utils/assertUnreachable';

/** Arguments the served schema accepts beyond the source schema. */
export type McpInputAdaptation = 'numberCoerced' | 'nullableKeyOmitted';

export const MCP_INPUT_ADAPTATIONS: readonly McpInputAdaptation[] = [
    'numberCoerced',
    'nullableKeyOmitted',
];

type Walk = (schema: z.ZodType, keyAcceptsUndefined: boolean) => z.ZodType;

type ZodDef = z.core.$ZodTypes['_zod']['def'];

const defOf = (schema: z.core.$ZodType): ZodDef =>
    (schema as z.ZodType).def as ZodDef;

// A copy from an explicit def has no parent link and no registry id, so it
// serializes inline instead of as a $ref.
const rebuild = (schema: z.ZodType, def: ZodDef): z.ZodType => {
    const copy = schema.clone(def);
    const { id: _id, ...meta } = z.globalRegistry.get(schema) ?? {};
    if (Object.keys(meta).length > 0) z.globalRegistry.add(copy, meta);
    return copy;
};

const copyLeaf = (schema: z.ZodType): z.ZodType =>
    rebuild(schema, { ...defOf(schema) });

// Omitted and null both reach the handler as null.
const optionalNullable = (nullable: z.ZodType, inner: z.ZodType): z.ZodType => {
    const description = nullable.description ?? inner.description;
    const optionalInner = description
        ? inner.optional().describe(description)
        : inner.optional();
    const normalized = z
        .preprocess(
            (value) => (value === null ? undefined : value),
            optionalInner,
        )
        .transform((value) => (value === undefined ? null : value));
    return description ? normalized.describe(description) : normalized;
};

const walkNode = (
    schema: z.ZodType,
    keyAcceptsUndefined: boolean,
    adaptations: ReadonlySet<McpInputAdaptation>,
    walk: Walk,
): z.ZodType => {
    const def = defOf(schema);
    const child = (node: z.core.$ZodType, accepts = false) =>
        walk(node as z.ZodType, accepts);
    switch (def.type) {
        case 'object':
            return rebuild(schema, {
                ...def,
                shape: Object.fromEntries(
                    Object.entries(def.shape).map(([key, value]) => [
                        key,
                        child(value),
                    ]),
                ),
                catchall: def.catchall && child(def.catchall),
            });
        case 'nullable': {
            const inner = child(def.innerType);
            return keyAcceptsUndefined ||
                inner.safeParse(undefined).success ||
                !adaptations.has('nullableKeyOmitted')
                ? rebuild(schema, { ...def, innerType: inner })
                : optionalNullable(schema, inner);
        }
        case 'optional':
        case 'default':
        case 'prefault':
            return rebuild(schema, {
                ...def,
                innerType: child(def.innerType, true),
            });
        case 'readonly':
            return rebuild(schema, {
                ...def,
                innerType: child(def.innerType, keyAcceptsUndefined),
            });
        case 'nonoptional':
        case 'catch':
        case 'success':
            return rebuild(schema, { ...def, innerType: child(def.innerType) });
        case 'number':
            return adaptations.has('numberCoerced')
                ? rebuild(schema, { ...def, coerce: true })
                : copyLeaf(schema);
        case 'array':
            return rebuild(schema, { ...def, element: child(def.element) });
        case 'record':
            return rebuild(schema, {
                ...def,
                keyType: child(def.keyType) as z.core.$ZodRecordKey,
                valueType: child(def.valueType),
            });
        case 'union':
            return rebuild(schema, {
                ...def,
                options: def.options.map((option) => child(option)),
            });
        case 'intersection':
            return rebuild(schema, {
                ...def,
                left: child(def.left),
                right: child(def.right),
            });
        case 'tuple':
            return rebuild(schema, {
                ...def,
                items: def.items.map((item) => child(item)),
                rest: def.rest && child(def.rest),
            });
        case 'pipe':
            // Clients see, and are first checked against, the input side; a
            // preprocess input is a transform, so its output side counts.
            return defOf(def.in).type === 'transform'
                ? rebuild(schema, {
                      ...def,
                      out: child(def.out, keyAcceptsUndefined),
                  })
                : rebuild(schema, {
                      ...def,
                      in: child(def.in, keyAcceptsUndefined),
                  });
        case 'lazy': {
            const { getter } = def;
            return rebuild(schema, {
                ...def,
                getter: () => child(getter(), keyAcceptsUndefined),
            });
        }
        case 'string':
        case 'bigint':
        case 'boolean':
        case 'date':
        case 'symbol':
        case 'undefined':
        case 'null':
        case 'any':
        case 'unknown':
        case 'never':
        case 'void':
        case 'map':
        case 'set':
        case 'literal':
        case 'enum':
        case 'function':
        case 'promise':
        case 'template_literal':
        case 'custom':
        case 'transform':
        case 'nan':
        case 'file':
            return copyLeaf(schema);
        default:
            return assertUnreachable(def, 'Unknown Zod schema type');
    }
};

/**
 * The schema the MCP server registers for a tool input. It differs from the
 * source only in that a required nullable key may be omitted, a number may
 * arrive as a string, and the advertised JSON has no $ref. Checks,
 * discriminators and error maps are kept. Leaving an adaptation out builds
 * the schema without it, to tell which calls depend on it.
 */
export const toMcpInputSchema = <TInput extends z.ZodObject<z.ZodRawShape>>(
    schema: TInput,
    adaptations: readonly McpInputAdaptation[] = MCP_INPUT_ADAPTATIONS,
): TInput => {
    const enabled = new Set(adaptations);
    // One result per node and position keeps shared nodes shared and lazy
    // cycles finite.
    const seen = {
        required: new Map<z.ZodType, z.ZodType>(),
        acceptsUndefined: new Map<z.ZodType, z.ZodType>(),
    };
    const walk: Walk = (node, keyAcceptsUndefined) => {
        const cache = keyAcceptsUndefined
            ? seen.acceptsUndefined
            : seen.required;
        const cached = cache.get(node);
        if (cached) return cached;
        const result = walkNode(node, keyAcceptsUndefined, enabled, walk);
        cache.set(node, result);
        return result;
    };
    // Output types are unchanged; only accepted inputs widen.
    return walk(schema, false) as TInput;
};

const variants = new WeakMap<
    z.ZodObject<z.ZodRawShape>,
    Map<string, z.ZodObject<z.ZodRawShape>>
>();

const getVariant = (
    schema: z.ZodObject<z.ZodRawShape>,
    adaptations: readonly McpInputAdaptation[],
): z.ZodObject<z.ZodRawShape> => {
    const bySchema =
        variants.get(schema) ?? new Map<string, z.ZodObject<z.ZodRawShape>>();
    variants.set(schema, bySchema);
    const key = adaptations.join(',');
    const cached = bySchema.get(key);
    if (cached) return cached;
    const variant = toMcpInputSchema(schema, adaptations);
    bySchema.set(key, variant);
    return variant;
};

/** The adaptations an accepted call needed: without one, its arguments fail. */
export const getMcpInputAdaptations = async (
    schema: z.ZodObject<z.ZodRawShape>,
    args: unknown,
): Promise<McpInputAdaptation[]> => {
    const served = await getVariant(
        schema,
        MCP_INPUT_ADAPTATIONS,
    ).safeParseAsync(args);
    if (!served.success) return [];
    const needed = await Promise.all(
        MCP_INPUT_ADAPTATIONS.map(async (adaptation) => {
            const without = getVariant(
                schema,
                MCP_INPUT_ADAPTATIONS.filter((other) => other !== adaptation),
            );
            const result = await without.safeParseAsync(args);
            return result.success ? null : adaptation;
        }),
    );
    return needed.filter(
        (adaptation): adaptation is McpInputAdaptation => adaptation !== null,
    );
};
