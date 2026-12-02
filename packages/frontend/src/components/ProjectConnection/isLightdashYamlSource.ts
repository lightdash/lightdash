import { type ProjectDbtSourceSummary } from '@lightdash/common';

export const isLightdashYamlSource = (
    source: Pick<ProjectDbtSourceSummary, 'isPrimary' | 'semanticLayer'>,
    primaryIsLightdashYaml: boolean,
): boolean =>
    source.semanticLayer === 'lightdash' ||
    (source.isPrimary && primaryIsLightdashYaml);
