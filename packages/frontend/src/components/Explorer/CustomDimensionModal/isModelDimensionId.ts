import { getItemId, type Explore } from '@lightdash/common';

// Filters and charts match fields by id, so a custom dimension must not take any model dimension's id.
export const isModelDimensionId = (
    explore: Explore,
    table: string,
    id: string,
): boolean =>
    !!explore.tables[table]?.dimensions[id] ||
    Object.values(explore.tables).some((t) =>
        Object.values(t.dimensions).some((d) => getItemId(d) === id),
    );
