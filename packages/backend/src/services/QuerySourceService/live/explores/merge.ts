import { isEqual } from 'es-toolkit/compat';
import { parse, stringify } from 'yaml';

type YamlObject = Record<string, unknown>;

const isObject = (value: unknown): value is YamlObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** A list of entries keyed by name, such as a model's dimensions or metrics. */
const isNamedList = (value: unknown): value is YamlObject[] =>
    Array.isArray(value) &&
    value.every((item) => isObject(item) && typeof item.name === 'string');

type Merge = (
    stored: YamlObject,
    before: YamlObject,
    after: YamlObject,
) => YamlObject;

const mergeNamedLists = (
    stored: YamlObject[],
    before: YamlObject[],
    after: YamlObject[],
    mergeItem: Merge,
): YamlObject[] => {
    const was = new Map(before.map((item) => [item.name, item]));
    const now = new Map(after.map((item) => [item.name, item]));
    const kept = stored.flatMap((item) => {
        const itemBefore = was.get(item.name);
        const itemAfter = now.get(item.name);
        if (isEqual(itemBefore, itemAfter)) return [item];
        if (itemAfter === undefined) return [];
        return [itemBefore ? mergeItem(item, itemBefore, itemAfter) : item];
    });
    const storedNames = new Set(stored.map(({ name }) => name));
    // Only entries new in `after`, each after the entry it follows there: one the YAML dropped by hand stays dropped
    return after.reduce<YamlObject[]>((merged, item, index) => {
        if (storedNames.has(item.name) || was.has(item.name)) return merged;
        const previous = after
            .slice(0, index)
            .reverse()
            .find(({ name }) => merged.some((each) => each.name === name));
        const at = previous
            ? merged.findIndex(({ name }) => name === previous.name) + 1
            : 0;
        return [...merged.slice(0, at), item, ...merged.slice(at)];
    }, kept);
};

const mergeObjects: Merge = (stored, before, after) => {
    const merged = { ...stored };
    new Set([...Object.keys(before), ...Object.keys(after)]).forEach((key) => {
        const valueBefore = before[key];
        const valueAfter = after[key];
        if (isEqual(valueBefore, valueAfter)) return;
        const valueStored = stored[key];
        const values = [valueStored, valueBefore, valueAfter];
        if (
            values.every((value) => value === undefined || isNamedList(value))
        ) {
            const [listStored, listBefore, listAfter] = values.map((value) =>
                isNamedList(value) ? value : [],
            );
            merged[key] = mergeNamedLists(
                listStored,
                listBefore,
                listAfter,
                mergeObjects,
            );
        } else if (
            isObject(valueBefore) &&
            isObject(valueAfter) &&
            isObject(valueStored)
        ) {
            merged[key] = mergeObjects(valueStored, valueBefore, valueAfter);
        } else if (valueAfter === undefined) {
            delete merged[key];
        } else {
            merged[key] = valueAfter;
        }
    });
    return merged;
};

/**
 * Applies to a live model's saved YAML what an edit changed in its generated
 * YAML, from `before` to `after`, and keeps the rest of the saved YAML as it
 * is. Entries of a named list, such as dimensions, merge by name, and a key
 * the edit didn't change keeps its saved value. Comments are not kept.
 */
export const mergeLiveModelYaml = ({
    stored,
    before,
    after,
}: {
    stored: string;
    before: string;
    after: string;
}): string => {
    const merged = mergeObjects(parse(stored), parse(before), parse(after));
    return isEqual(merged, parse(stored))
        ? stored
        : stringify(merged, { lineWidth: 0 });
};
