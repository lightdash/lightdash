import { type FieldId, type QueryNodeId } from '@lightdash/common';
import type { LiveRows } from './pipeline';

/**
 * A join of another fetch's rows onto the rows the composer step reads, as
 * SQL joins them: `left` keeps rows without a match, with the joined
 * fields empty; `inner` drops them.
 */
export type LiveJoin = {
    reads: QueryNodeId;
    /** The base rows' field equal to the joined rows' field. */
    on: { left: FieldId; right: FieldId };
    type: 'left' | 'inner';
};

/** A join key as the rows hold it, or null when it can't match anything. */
const toKey = (value: unknown): string | null =>
    value === null || value === undefined ? null : String(value);

/**
 * Joins rows by key equality: each base row pairs with every joined row
 * whose key equals its own. Keys compare as text, so an id the vendor
 * sends as a number matches the same id sent as a string.
 */
export const joinLiveRows = (
    base: LiveRows,
    joins: { join: LiveJoin; rows: LiveRows }[],
): LiveRows =>
    joins.reduce<LiveRows>((left, { join, rows: right }) => {
        const index = new Map<string, Record<string, unknown>[]>();
        right.rows.forEach((row) => {
            const key = toKey(row[join.on.right]);
            if (key === null) return;
            const matches = index.get(key);
            if (matches) matches.push(row);
            else index.set(key, [row]);
        });
        const empty = Object.fromEntries(
            Object.keys(right.columns).map((fieldId) => [fieldId, null]),
        );
        return {
            rows: left.rows.flatMap((row) => {
                const key = toKey(row[join.on.left]);
                const matches = key === null ? [] : (index.get(key) ?? []);
                if (matches.length === 0) {
                    return join.type === 'left' ? [{ ...row, ...empty }] : [];
                }
                return matches.map((match) => ({ ...row, ...match }));
            }),
            columns: { ...left.columns, ...right.columns },
        };
    }, base);
