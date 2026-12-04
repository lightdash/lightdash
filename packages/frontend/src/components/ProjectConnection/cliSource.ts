import {
    DbtProjectType,
    type DbtNoneProjectConfig,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { noneDefaultValues } from './DbtForms/defaultValues';

export const isCliSource = (
    source: Pick<ProjectDbtSourceSummary, 'isPrimary' | 'type'>,
): boolean => !source.isPrimary && source.type === DbtProjectType.NONE;

export const cliSourceConnection: DbtNoneProjectConfig = {
    type: noneDefaultValues.type,
};

export const cliDeployCommand = (name: string) =>
    `lightdash deploy --source ${name.trim() || '<name>'}`;

export const CLI_DEPLOYED_EXPLORES_LABEL = 'Deployed with the Lightdash CLI';

export const cliDeployedExploresCount = (exploreCount: number) =>
    exploreCount === 1 ? '1 explore' : `${exploreCount} explores`;
