import { ConflictError } from '@lightdash/common';

export const defaultDeployAdvice =
    'To fix it, make sure each dbt project has a distinct name in its dbt_project.yml, and that the repository you are deploying from is added as a dbt source in the project settings. If the sources show no dbt project name yet, refresh the project in Lightdash, then deploy again.';

export const modelSourcesDeployAdvice =
    'This project has no dbt connection of its own, so each deploy must match one of its sources. To fix it, add the repository you deploy from as a source in the project settings: Lightdash then compiles it, and you do not need to deploy it. To keep deploying it with the Lightdash CLI, add a source that the Lightdash CLI deploys in the project settings, then deploy with --source <source name>. If the sources show no dbt project name yet, refresh the project in Lightdash, then deploy again.';

export const withCliSourcesDeployAdvice = (
    advice: string,
    cliSourceNames: readonly string[],
): string =>
    cliSourceNames.length === 0
        ? advice
        : `${advice}

To deploy to a source that the Lightdash CLI deploys, run "lightdash deploy --source <source name>". Sources that the Lightdash CLI deploys: ${cliSourceNames.join(', ')}.`;

export const cliDeployConflictError = (
    reason: string,
    sourceNames: readonly string[],
    advice: string = defaultDeployAdvice,
): ConflictError =>
    new ConflictError(`This deploy was not saved and nothing in the project changed.
The project has several dbt sources and Lightdash could not tell which one these explores belong to: ${reason}.

${advice}

Sources in this project: ${sourceNames.join(', ')}.`);

export const cliDeployCollisionReason = (
    collisions: { exploreName: string; sourceName: string }[],
): string =>
    `the upload would replace explores owned by another source: ${collisions
        .sort((a, b) => a.exploreName.localeCompare(b.exploreName))
        .map(
            ({ exploreName, sourceName }) =>
                `${exploreName} (source ${sourceName})`,
        )
        .join(', ')}`;
