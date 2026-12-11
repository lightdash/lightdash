import {
    US_STATE_CODE_LIST,
    WORLD_ISO2_CODE_LIST,
    WORLD_ISO3_CODE_LIST,
} from './areaMapCodes.generated';

/**
 * Join keys for the built-in area-map shapes.
 * The geometries stay in the frontend's public GeoJSON (fetched when a map
 * draws). Only these keys are copied here, so the recommender can run without
 * shipping that file. Regenerate them when the GeoJSON changes.
 */
export const WORLD_ISO3_CODES: ReadonlySet<string> = new Set(
    WORLD_ISO3_CODE_LIST,
);

/** Two-letter codes from the world GeoJSON property `ISO3166-1-Alpha-2`. */
export const WORLD_ISO2_CODES: ReadonlySet<string> = new Set(
    WORLD_ISO2_CODE_LIST,
);

/** US shape property `code`. */
export const US_STATE_CODES: ReadonlySet<string> = new Set(US_STATE_CODE_LIST);
