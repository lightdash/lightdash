import { type FieldId, type QueryNodeId } from '@lightdash/common';

/**
 * A join of another fetch's rows onto the rows the local step reads, as
 * SQL joins them: `left` keeps rows without a match, with the joined
 * fields empty; `inner` drops them.
 */
export type LiveJoin = {
    reads: QueryNodeId;
    /** The base rows' field equal to the joined rows' field. */
    on: { left: FieldId; right: FieldId };
    type: 'left' | 'inner';
};
