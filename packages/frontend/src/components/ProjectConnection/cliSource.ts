import {
    DbtProjectType,
    type DbtNoneProjectConfig,
    validateProjectDbtSourceName,
    type ProjectDbtSourceSummary,
} from '@lightdash/common';
import { noneDefaultValues } from './DbtForms/defaultValues';

export const isCliSource = (
    source: Pick<ProjectDbtSourceSummary, 'isPrimary' | 'type'>,
): boolean => !source.isPrimary && source.type === DbtProjectType.NONE;

export const cliSourceConnection: DbtNoneProjectConfig = {
    type: noneDefaultValues.type,
};

export const cliDeployCommand = (name: string) => {
    const trimmed = name.trim();
    const shownName =
        validateProjectDbtSourceName(trimmed) === null ? trimmed : '<name>';
    return `lightdash deploy --source ${shownName}`;
};

export const CLI_DEPLOYED_EXPLORES_LABEL = 'Via CLI';

export const cliDeployedExploresCount = (exploreCount: number) =>
    exploreCount === 1 ? '1 explore' : `${exploreCount} explores`;
