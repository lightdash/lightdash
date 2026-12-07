import {
    getExploreSourceUuid,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { type KeptJoiningExploreWithWarning } from './exploresJoiningFailedSources';

export type CarriedExplore = {
    name: string;
    sourceUuid: string | null;
};

export type PublishedSave = {
    carriedExplores: CarriedExplore[];
    keptJoiningExplores: KeptJoiningExploreWithWarning[];
};

export type SavedExplores = Partial<PublishedSave> & {
    cachedExploreUuids: string[];
    exploreNames?: string[];
};

export const carriedExploreSources = (
    carriedNames: readonly string[],
    savedRows: readonly { name: string; explore: Explore | ExploreError }[],
): CarriedExplore[] => {
    const rows = new Map(savedRows.map((row) => [row.name, row.explore]));
    return carriedNames.map((name) => {
        const explore = rows.get(name);
        return {
            name,
            sourceUuid: explore ? getExploreSourceUuid(explore) : null,
        };
    });
};
