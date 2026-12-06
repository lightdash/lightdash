import {
    getItemId,
    isMetric,
    type Explore,
    type LiveSqlColumn,
    type LiveSqlTable,
} from '@lightdash/common';
import { getLqlFields } from './lql/fields';
import { isSqlLiveExplore } from './sqlRunner';

/**
 * A live explore as the `live.<table>` SQL reads, with the columns it
 * resolves: every visible field by its field id, and by its plain name when
 * no other field of the explore shares it.
 */
export const toLiveSqlTable = (explore: Explore): LiveSqlTable | null => {
    if (!isSqlLiveExplore(explore) || !explore.apiSource) return null;
    const { byName, byId } = getLqlFields(explore);
    const columns = [...byId.values()].map((field): LiveSqlColumn => ({
        fieldId: getItemId(field),
        name:
            byName.get(field.name.toLowerCase())?.length === 1
                ? field.name
                : null,
        label: field.label,
        kind: isMetric(field) ? 'metric' : 'dimension',
        type: field.type,
        description: field.description ?? null,
    }));
    return {
        name: explore.name,
        label: explore.label,
        description: explore.tables[explore.baseTable]?.description ?? null,
        integration: explore.apiSource.integration,
        columns,
    };
};
