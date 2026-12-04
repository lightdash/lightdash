/* eslint-disable class-methods-use-this */
import { SchemaCompatLayer } from '@mastra/schema-compat';
import {
    groupBy,
    intersection,
    map,
    truncate,
    uniq,
    uniqBy,
} from 'es-toolkit/compat';
import { z } from 'zod';
import { type ZodType as ZodTypeV3 } from 'zod/v3';

const OPTIONAL_TYPES_TO_PROCESS = [
    'ZodObject',
    'ZodArray',
    'ZodUnion',
    'ZodNever',
    'ZodUndefined',
    'ZodTuple',
] as const;

const isTag = (field: z.ZodType): boolean =>
    field instanceof z.ZodLiteral ||
    (field instanceof z.ZodUnion &&
        field.options.every((option) => option instanceof z.ZodLiteral));

/** Sent keys an option declares, matching literal tags first. */
const scoreOption = (option: unknown, input: unknown): number => {
    if (option instanceof z.ZodUnion) {
        return Math.max(
            ...option.options.map((inner) => scoreOption(inner, input)),
        );
    }
    if (
        !(option instanceof z.ZodObject) ||
        typeof input !== 'object' ||
        input === null
    ) {
        return 0;
    }
    return Object.entries<z.ZodType>(option.shape).reduce(
        (score, [key, field]) => {
            if (!Object.hasOwn(input, key)) return score;
            const isSentTag =
                isTag(field) &&
                field.safeParse(Reflect.get(input, key)).success;
            return score + (isSentTag ? 100 : 1);
        },
        0,
    );
};

/** False when the option refuses the value as a whole, such as an array for a record. */
const failsInside = (issues: z.core.$ZodIssue[]): boolean =>
    issues.some(
        ({ code, path }) =>
            path.length > 0 ||
            code === 'unrecognized_keys' ||
            code === 'invalid_union',
    );

type UnionIssue = Pick<z.core.$ZodIssueInvalidUnion, 'input' | 'errors'>;

/** The issues of each option the caller may have meant: several when the sent keys fit them equally. */
const getMeantOptions = (
    union: z.ZodUnion,
    { input, errors }: UnionIssue,
): z.core.$ZodIssue[][] => {
    if (union instanceof z.ZodDiscriminatedUnion) {
        const isTagIssue = ({ path }: z.core.$ZodIssue) =>
            path[0] === union.def.discriminator;
        return [
            errors.find((issues) => !issues.some(isTagIssue)) ??
                errors.flat().filter(isTagIssue),
        ];
    }
    const scored = errors
        .map((issues, index) => ({
            issues,
            option: union.options[index],
            score: scoreOption(union.options[index], input),
        }))
        .filter(({ issues }) => failsInside(issues));
    if (scored.length === 0) return [uniqBy(errors.flat(), 'message')];
    const topScore = Math.max(...scored.map(({ score }) => score));
    return scored
        .filter(({ score }) => score === topScore)
        .flatMap(({ issues, option }) => {
            const [issue] = issues;
            return option instanceof z.ZodUnion &&
                issue.code === 'invalid_union'
                ? getMeantOptions(option, { input, errors: issue.errors })
                : [issues];
        });
};

type KeyError = { key: string; message: string };

const toKeyErrors = (issue: z.core.$ZodIssue): KeyError[] =>
    issue.code === 'unrecognized_keys'
        ? issue.keys.map((key) => ({
              key: z.core.toDotPath([...issue.path, key]),
              message: 'Unrecognized key',
          }))
        : [{ key: z.core.toDotPath(issue.path), message: issue.message }];

const MAX_LISTED = 20;
const MAX_ERROR_LENGTH = 1000;

const joinListed = (items: string[], separator: string): string =>
    items.length > MAX_LISTED
        ? [
              ...items.slice(0, MAX_LISTED),
              `${items.length - MAX_LISTED} more`,
          ].join(separator)
        : items.join(separator);

const describeKeyErrors = (keyErrors: KeyError[]): string =>
    joinListed(
        Object.entries(groupBy(keyErrors, 'key')).map(([key, group]) => {
            const message = joinListed(uniq(map(group, 'message')), ', ');
            return key ? `${key}: ${message}` : message;
        }),
        '; ',
    );

/** MCP clients see one message per union, so it has to name the wrong keys. */
const describeUnionError = (
    union: z.ZodUnion,
    issue: UnionIssue,
): string | undefined => {
    const options = getMeantOptions(union, issue).map((issues) =>
        issues.flatMap(toKeyErrors),
    );
    const keysByOption = options.map((option) => uniq(map(option, 'key')));
    // A key every option refuses is wrong whichever one was meant.
    const wrongKeys = new Set(intersection(...keysByOption));
    const text =
        options.length === 1 || wrongKeys.size > 0
            ? describeKeyErrors(
                  options.flat().filter(({ key }) => wrongKeys.has(key)),
              )
            : `Several shapes fit. Give valid keys for one: ${joinListed(
                  keysByOption.map((keys) => `(${joinListed(keys, ', ')})`),
                  ' or ',
              )}`;
    return truncate(text, { length: MAX_ERROR_LENGTH }) || undefined;
};

export class McpSchemaCompatLayer extends SchemaCompatLayer {
    constructor() {
        // We don't need a real model for MCP, just pass dummy info
        super({
            modelId: 'mcp-lightdash',
            provider: 'lightdash',
            supportsStructuredOutputs: true,
        });
    }

    getSchemaTarget() {
        return 'jsonSchema7' as const;
    }

    shouldApply() {
        // Always apply this compatibility layer when explicitly used
        return true;
    }

    processZodType(value: z.ZodType): z.ZodType;
    processZodType(value: ZodTypeV3): ZodTypeV3;
    processZodType(value: z.ZodType | ZodTypeV3): z.ZodType | ZodTypeV3;
    processZodType(value: z.ZodType | ZodTypeV3): z.ZodType | ZodTypeV3 {
        if (!(value instanceof z.ZodType)) {
            throw new Error('MCP schema compatibility requires Zod 4');
        }

        return this.processZod4Type(value);
    }

    private processZod4Type(v: z.ZodType): z.ZodType {
        // Handle nullable types (e.g., z.string().nullable()) map them to optional but default to null
        if (v instanceof z.ZodNullable) {
            const nullableInner = v.unwrap() as z.ZodType;
            let innerType = this.processZod4Type(nullableInner);
            const description = v.description ?? nullableInner.description;

            // fix for `.default(...).nullable()`
            if (!this.isDefault(innerType)) {
                innerType = innerType.optional();
            }

            // Accept an explicit null too: descriptions advertise nullable
            // fields as "or null", so MCP clients send null as often as they
            // omit the key. Coerce it to undefined before validation and let
            // the transform below restore null on output.
            const normalized = z
                .preprocess(
                    (val) => (val === null ? undefined : val),
                    description ? innerType.describe(description) : innerType,
                )
                .transform((val) => (val === undefined ? null : val));

            return description ? normalized.describe(description) : normalized;
        }

        // Coerce in place: a preprocess wrapper types the input as unknown,
        // which drops the field from the published JSON Schema's required list
        if (v instanceof z.ZodNumber) {
            const coerced = v.clone({ ...v.def, coerce: true });
            return v.description ? coerced.describe(v.description) : coerced;
        }

        // Identical to @mastra/schema-compat/src/provider-compats/anthropic.ts
        if (this.isOptional(v)) {
            return this.defaultZodOptionalHandler(v, OPTIONAL_TYPES_TO_PROCESS);
        }
        if (this.isObj(v)) {
            return this.defaultZodObjectHandler(v);
        }
        if (this.isArr(v)) {
            return this.defaultZodArrayHandler(v, []);
        }
        if (this.isUnion(v)) {
            const union = z.union(
                v.options.map((option) =>
                    this.processZod4Type(option as z.ZodType),
                ),
                { error: (issue) => describeUnionError(v, issue) },
            );
            return v.description ? union.describe(v.description) : union;
        }
        if (this.isString(v)) {
            return v;
        }

        if (
            v instanceof z.ZodNever ||
            v instanceof z.ZodTuple ||
            v instanceof z.ZodUndefined
        ) {
            throw new Error(
                `${this.getModel().modelId} does not support zod type: ${v.constructor.name}`,
            );
        }

        return v;
    }
}

const mcpSchemaCompatLayer = new McpSchemaCompatLayer();

export type McpCompatibleInputSchema<
    TInput extends z.ZodObject<z.ZodRawShape>,
> = z.ZodObject<TInput['shape']>;

export const createMcpCompatibleInputSchema = <
    TInput extends z.ZodObject<z.ZodRawShape>,
>(
    inputSchema: TInput,
): McpCompatibleInputSchema<TInput> =>
    mcpSchemaCompatLayer.processZodType(
        inputSchema,
    ) as McpCompatibleInputSchema<TInput>;

export const createMcpCompatibleInputShape = <
    TInput extends z.ZodObject<z.ZodRawShape>,
>(
    inputSchema: TInput,
): TInput['shape'] => createMcpCompatibleInputSchema(inputSchema).shape;
