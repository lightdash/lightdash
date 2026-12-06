import { ConflictError } from '@lightdash/common';
import { type DeploySourcePresence } from '../models/ProjectModel/ProjectModel';

export const DEPLOY_SOURCE_REMOVED_MESSAGE =
    'The source of this deploy was removed while the deploy ran. The deploy was not saved and nothing in the project changed.';

export const assertDeploySourceStillPresent = (
    atStart: DeploySourcePresence,
    atPublication: DeploySourcePresence,
    message = DEPLOY_SOURCE_REMOVED_MESSAGE,
): void => {
    if (
        atPublication === 'missing' ||
        (atStart === 'first_source_with_dbt_connection' &&
            atPublication === 'first_source_without_dbt_connection')
    ) {
        throw new ConflictError(message);
    }
};
