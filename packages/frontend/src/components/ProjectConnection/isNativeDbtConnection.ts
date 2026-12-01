import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';

/** A git project whose models are written in Lightdash YAML, with no dbt step. */
export const isNativeDbtConnection = (
    dbt: Partial<DbtProjectConfig> | undefined,
): boolean =>
    (dbt?.type === DbtProjectType.GITHUB ||
        dbt?.type === DbtProjectType.BITBUCKET) &&
    'semanticLayer' in dbt &&
    dbt.semanticLayer === 'lightdash';
