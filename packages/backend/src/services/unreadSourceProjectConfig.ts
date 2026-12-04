import { DbtProjectType } from '@lightdash/common';
import {
    isCliDeployedSource,
    type CliDeployedSourceCandidate,
} from './cliDeployedSource';

const hasNoProjectConfigToRead = (
    source: CliDeployedSourceCandidate,
): boolean =>
    isCliDeployedSource(source) ||
    (source.isPrimary &&
        source.dbtConnection?.type === DbtProjectType.MANIFEST);

export const keepsSourceWithUnreadProjectConfig = (
    sources: readonly CliDeployedSourceCandidate[],
): boolean =>
    sources.some((source) => !isCliDeployedSource(source)) &&
    (!sources.some((source) => source.isPrimary) ||
        sources.some(hasNoProjectConfigToRead));
