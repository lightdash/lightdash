import {
    getDimensions,
    getItemId,
    getMetrics,
    type CompiledDimension,
    type CompiledMetric,
    type Explore,
} from '@lightdash/common';
import { LqlUnsupportedError } from './tree';

export type LqlField = CompiledDimension | CompiledMetric;

/** A live table's visible fields by the names SQL may call them, lower-cased. */
export type LqlFields = {
    byName: Map<string, LqlField[]>;
    byId: Map<string, LqlField>;
};

export const getLqlFields = (explore: Explore): LqlFields => {
    const fields = [...getDimensions(explore), ...getMetrics(explore)].filter(
        ({ hidden }) => !hidden,
    );
    const byName = new Map<string, LqlField[]>();
    fields.forEach((field) => {
        const name = field.name.toLowerCase();
        byName.set(name, [...(byName.get(name) ?? []), field]);
    });
    return {
        byName,
        byId: new Map(
            fields.map((field): [string, LqlField] => [
                getItemId(field).toLowerCase(),
                field,
            ]),
        ),
    };
};

/**
 * The field a column name reads: its plain column name first, then its
 * field id, so `clicks` and `search_console_performance_clicks` read the
 * same field. Undefined when no field has the name; refuses a name that
 * fields of several joined tables share.
 */
export const findLqlField = (
    { byName, byId }: LqlFields,
    name: string,
): LqlField | undefined => {
    const lower = name.toLowerCase();
    const named = byName.get(lower) ?? [];
    if (named.length > 1) {
        throw new LqlUnsupportedError(
            `"${name}" names ${named.map(getItemId).join(', ')}. Select the one you mean by its field id`,
        );
    }
    return named[0] ?? byId.get(lower);
};
