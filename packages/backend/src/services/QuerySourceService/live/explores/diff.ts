import {
    getItemId,
    type LightdashModel,
    type LiveSourceStoredModelFile,
    type LiveSourceTouchedField,
} from '@lightdash/common';
import { parseLightdashModel } from '@lightdash/common/lightdash/loader';
import { isEqual, omit } from 'es-toolkit/compat';
import { parse } from 'yaml';

/** A touched field before its saved content is looked up. */
export type LiveSourceTouchedFieldId = Omit<LiveSourceTouchedField, 'usage'>;

/** One model file whose YAML changed, or whose saved YAML reads columns the catalog no longer has. */
export type LiveSourceModelFileDiff = {
    model: string;
    exploreName: string;
    /** The catalog table the model reads (`sql_from`); null when its YAML doesn't parse. */
    table: string | null;
    /** Saved YAML, which a Refresh keeps as it is. */
    saved: boolean;
    contentBefore: string | null;
    contentAfter: string | null;
    fields: LiveSourceTouchedFieldId[];
};

const COLUMN_SQL = /^\$\{TABLE\}\.([A-Za-z0-9_]+)$/;

/** The catalog column a field reads, when it reads one: `${TABLE}.<key>`. */
const readColumn = (sql: unknown): string | null =>
    typeof sql === 'string' ? (COLUMN_SQL.exec(sql.trim())?.[1] ?? null) : null;

/** What a field shows rather than computes: changing it moves no number. */
const DESCRIPTIVE = ['label', 'description', 'ai_hint', 'groups'];

type ModelField = {
    name: string;
    label: string;
    /** Its definition without what it only shows, to tell a redefinition from a relabel. */
    definition: unknown;
    /** The catalog column it reads, when it reads one. */
    column: string | null;
    /** The date a time interval's dimension reads. */
    base?: string;
};

const parseModel = (yaml: string, model: string): LightdashModel | null => {
    try {
        return parseLightdashModel(parse(yaml), `${model}.yml`);
    } catch {
        return null;
    }
};

/**
 * Every field a model gives its explore, by field name: its metrics, its
 * dimensions, and the dimension of each time interval a date has, named as
 * Lightdash names it, `<date>_<interval>`.
 */
const getModelFields = (
    model: LightdashModel | null,
): Map<string, ModelField> =>
    new Map(
        [
            ...(model?.dimensions ?? []).flatMap((dimension): ModelField[] => {
                const label = dimension.label ?? dimension.name;
                const definition = omit(dimension, DESCRIPTIVE);
                const column = readColumn(dimension.sql);
                const intervals = Array.isArray(dimension.time_intervals)
                    ? dimension.time_intervals
                    : [];
                return [
                    { name: dimension.name, label, definition, column },
                    ...intervals.map((interval) => ({
                        name: `${dimension.name}_${interval.toLowerCase()}`,
                        label: `${label} ${interval.toLowerCase()}`,
                        definition: { ...definition, interval },
                        column,
                        base: dimension.name,
                    })),
                ];
            }),
            ...Object.entries(model?.metrics ?? {}).map(
                ([name, metric]): ModelField => ({
                    name,
                    label: metric.label ?? name,
                    definition: omit(metric, DESCRIPTIVE),
                    column: readColumn(metric.sql),
                }),
            ),
        ].map((field) => [field.name, field]),
    );

const toTouched = (
    exploreName: string,
    field: ModelField,
    kind: LiveSourceTouchedField['kind'],
): LiveSourceTouchedFieldId => ({
    fieldId: getItemId({ table: exploreName, name: field.name }),
    name: field.name,
    label: field.label,
    column: field.column,
    kind,
});

/**
 * The fields saved content may read that a model's new YAML removes or
 * redefines, then those it keeps whose catalog column is newly missing.
 * A new label or description moves no number, so it touches nothing.
 */
const findTouchedFields = (
    exploreName: string,
    before: LiveSourceStoredModelFile | undefined,
    after: LiveSourceStoredModelFile | undefined,
): LiveSourceTouchedFieldId[] => {
    if (!before) return [];
    const previous = getModelFields(parseModel(before.yaml, before.model));
    const next = after
        ? getModelFields(parseModel(after.yaml, after.model))
        : new Map<string, ModelField>();
    const changed = [...previous.values()].flatMap((field) => {
        const kept = next.get(field.name);
        if (!kept) return [toTouched(exploreName, field, 'removed')];
        return isEqual(kept.definition, field.definition)
            ? []
            : [toTouched(exploreName, kept, 'changed')];
    });
    const wasMissing = new Set(before.missingUpstream);
    const missing = (after?.missingUpstream ?? [])
        .filter((name) => !wasMissing.has(name))
        .flatMap((name) =>
            // A date's time intervals read its column too
            [...next.values()]
                .filter((field) => field.name === name || field.base === name)
                .map((field) =>
                    toTouched(exploreName, field, 'missing_upstream'),
                ),
        );
    const seen = new Set(changed.map(({ name }) => name));
    return [...changed, ...missing.filter(({ name }) => !seen.has(name))];
};

/**
 * The model files that differ between two sets of a live source's files,
 * by model: a file only after is added, one only before is deleted. A
 * file whose YAML is the same is listed only when fields it keeps lost
 * their catalog column, as saved YAML does when a Refresh drops one.
 */
export const diffLiveSourceModelFiles = (
    before: LiveSourceStoredModelFile[],
    after: LiveSourceStoredModelFile[],
): LiveSourceModelFileDiff[] => {
    const previous = new Map(before.map((file) => [file.model, file]));
    const next = new Map(after.map((file) => [file.model, file]));
    const models = [...new Set([...previous.keys(), ...next.keys()])];
    return models.flatMap((model): LiveSourceModelFileDiff[] => {
        const old = previous.get(model);
        const current = next.get(model);
        const exploreName = (current ?? old)?.exploreName ?? model;
        const fields = findTouchedFields(exploreName, old, current);
        const contentBefore = old?.yaml ?? null;
        const contentAfter = current?.yaml ?? null;
        if (contentBefore === contentAfter && fields.length === 0) {
            return [];
        }
        const saved = Boolean(current?.stored ?? old?.stored);
        const file = current ?? old;
        const table = file
            ? (parseModel(file.yaml, file.model)?.sql_from ?? null)
            : null;
        return [
            {
                model,
                exploreName,
                table,
                saved,
                contentBefore,
                contentAfter,
                fields,
            },
        ];
    });
};
