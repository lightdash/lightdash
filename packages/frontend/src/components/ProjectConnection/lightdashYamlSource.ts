import { DbtProjectType, type DbtProjectConfig } from '@lightdash/common';

export const asLightdashYamlSource = <T extends Partial<DbtProjectConfig>>(
    dbt: T,
): T => {
    if (
        dbt.type !== DbtProjectType.GITHUB &&
        dbt.type !== DbtProjectType.BITBUCKET
    )
        return dbt;
    return {
        ...dbt,
        semanticLayer: 'lightdash',
        target: undefined,
        selector: undefined,
        environment: undefined,
        ...(dbt.type === DbtProjectType.BITBUCKET
            ? { host_domain: 'bitbucket.org' }
            : {}),
    };
};
