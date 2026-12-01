import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';

export const isNativeDbtConnection = (
    dbt: Partial<DbtProjectConfig> | undefined,
): boolean =>
    (dbt?.type === DbtProjectType.GITHUB ||
        dbt?.type === DbtProjectType.BITBUCKET) &&
    'semanticLayer' in dbt &&
    dbt.semanticLayer === 'lightdash';
