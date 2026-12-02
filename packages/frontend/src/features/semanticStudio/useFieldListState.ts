import { type Field } from './model';

/** What the field search matches, lowercased once per field. */
const haystacks = new WeakMap<Field, string>();
const haystackOf = (field: Field): string => {
    let haystack = haystacks.get(field);
    if (haystack === undefined) {
        haystack = [field.label, field.name, field.definition.value]
            .join('\n')
            .toLowerCase();
        haystacks.set(field, haystack);
    }
    return haystack;
};

/**
 * Every field, those not in use dimmed by the list, except an integration's
 * internal fields: they show only once in use.
 */
export const filterFields = (fields: Field[], query: string): Field[] => {
    const needle = query.trim().toLowerCase();
    return fields.filter((field) => {
        if (field.isInternal && !field.inUse) return false;
        return !needle || haystackOf(field).includes(needle);
    });
};
