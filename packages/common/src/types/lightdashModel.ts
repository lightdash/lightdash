/**
 * Types for Lightdash Model YAML files (dbt-free model definitions)
 * Based on schema: packages/common/src/schemas/json/model-as-code-1.0.json
 *
 * These types extend/reuse the existing dbt types to ensure coupling.
 * When new properties are added to ColumnMeta or ModelMeta, they automatically appear here.
 */

import type {
    DbtColumnLightdashAdditionalDimension,
    DbtColumnLightdashDimension,
    DbtColumnLightdashMetric,
    DbtExploreLightdashAdditionalDimension,
    DbtModelJoin,
    DbtModelLightdashConfig,
} from './dbt';
import type { RequiredFilter } from './filterGrammar';

/**
 * Dimension definition in Lightdash Model
 * Extends DbtColumnLightdashDimension with required fields
 */
export type LightdashModelDimension = DbtColumnLightdashDimension & {
    name: string; // Required in YAML (optional in dbt because it comes from column name)
    type: NonNullable<DbtColumnLightdashDimension['type']>; // Required in YAML
    sql: string; // Required in YAML - custom SQL expression for this dimension
    /**
     * The language `sql` is in, on a live source model: `lql` (the default)
     * or the integration's own, such as `hogql`, which only the vendor runs.
     */
    dialect?: string;
    metrics?: Record<string, LightdashModelMetric>;
    additional_dimensions?: Record<string, LightdashModelAdditionalDimension>;
};

/**
 * Additional dimension derived from a base dimension
 * Reuses the dbt type exactly (since additional_dimensions work the same way)
 */
export type LightdashModelAdditionalDimension =
    DbtColumnLightdashAdditionalDimension & {
        type: NonNullable<DbtColumnLightdashDimension['type']>; // Required in YAML
        sql: string; // Required in YAML
    };

/**
 * Metric definition in Lightdash Model: a dbt metric, plus the language
 * of its `sql` on a live source model (see `LightdashModelDimension`).
 */
export type LightdashModelMetric = DbtColumnLightdashMetric & {
    dialect?: string;
};

/**
 * Explore configuration in Lightdash Model
 */
export type LightdashModelExplore = {
    combine_joined_fields?: boolean;
    label?: string;
    description?: string;
    tags?: string | string[];
    /** @deprecated Use groups instead */
    group_label?: string;
    groups?: string[];
    joins?: DbtModelJoin[]; // Reuses DbtModelJoin directly
    required_filters?: RequiredFilter[];
    default_filters?: RequiredFilter[];
    /**
     * Explore-scoped custom dimensions.
     * These dimensions are only available within this specific explore
     * and can reference fields from any joined table.
     */
    additional_dimensions?: Record<
        string,
        DbtExploreLightdashAdditionalDimension
    >;
};

/**
 * Root Lightdash Model structure
 * Extends DbtModelLightdashConfig to inherit all model-level configuration
 *
 * Uses sql_from to specify the table/query source,
 * which maps directly to DbtModelLightdashConfig.sql_from
 */
export type LightdashModel = Omit<
    DbtModelLightdashConfig,
    'joins' | 'explores' | 'sql_from' | 'metrics'
> & {
    type: 'model' | 'model/v1beta' | 'model/v1';
    name: string;
    sql_from: string; // SQL query or table reference (e.g., 'schema.table' or 'SELECT ...'); with live_source, a catalog table
    /**
     * The live source the model reads instead of the warehouse, by its name
     * in the project, such as `google_analytics`. `sql_from` then names a
     * table in that live source's catalog.
     */
    live_source?: string;
    label?: string;
    description?: string;
    joins?: DbtModelJoin[]; // Reuses DbtModelJoin directly
    explores?: Record<string, LightdashModelExplore>; // Override to use RequiredFilter
    dimensions: LightdashModelDimension[]; // Required: array of dimensions with types
    /** Model-level metrics, each optionally in a live source's own language (see `LightdashModelDimension`). */
    metrics?: Record<
        string,
        NonNullable<DbtModelLightdashConfig['metrics']>[string] & {
            dialect?: string;
        }
    >;
};

export type LightdashModelWithSource = LightdashModel & {
    /** Path relative to the project directory, retained for source editing. */
    sourcePath: string;
};
