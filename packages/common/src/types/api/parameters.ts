import type { KnexPaginatedData } from '../knex-paginate';
import type { LightdashProjectParameter } from '../lightdashProjectConfig';
import type { ParameterDefinitions, ParameterValue } from '../parameters';

export type ApiGetProjectParametersResults = ParameterDefinitions;

// Resolved `default_from_dimension` values by parameter name; null when the lookup was empty, failed or denied
export type ApiGetParameterDataDefaultsResults = Record<
    string,
    ParameterValue | null
>;

export type ProjectParameterSummary = {
    name: string;
    config: LightdashProjectParameter;
    source: 'config' | 'model';
    modelName?: string;
};

export type ApiGetProjectParametersListResults = KnexPaginatedData<
    ProjectParameterSummary[]
>;
