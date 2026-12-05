import {
    getDimensions,
    getItemId,
    getMetrics,
    type Explore,
} from '@lightdash/common';
import { type PgWireField, type PgWireTable } from './types';

const describe = (field: {
    label: string;
    description?: string;
}): string | null => field.description?.trim() || field.label || null;

/** An explore as a table: its visible dimensions and metrics are the columns, by field id. */
export const toPgWireTable = (explore: Explore): PgWireTable => {
    const fields: PgWireField[] = [
        ...getDimensions(explore)
            .filter((d) => !d.hidden)
            .map((d) => ({
                fieldId: getItemId(d),
                table: d.table,
                name: d.name,
                kind: 'dimension' as const,
                type: d.type,
                description: describe(d),
                timeInterval:
                    d.timeInterval && d.timeIntervalBaseDimensionName
                        ? {
                              frame: d.timeInterval,
                              baseDimensionName:
                                  d.timeIntervalBaseDimensionName,
                          }
                        : null,
            })),
        ...getMetrics(explore)
            .filter((m) => !m.hidden)
            .map((m) => ({
                fieldId: getItemId(m),
                table: m.table,
                name: m.name,
                kind: 'metric' as const,
                type: m.type,
                description: describe(m),
                timeInterval: null,
            })),
    ];
    return {
        name: explore.name,
        targetDatabase: explore.targetDatabase,
        fields,
        description:
            explore.tables[explore.baseTable]?.description?.trim() ||
            explore.label ||
            null,
    };
};
