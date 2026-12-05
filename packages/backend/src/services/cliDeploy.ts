import {
    getWarehouseLocation,
    ParameterError,
    WarehouseTypes,
    type CreateWarehouseCredentials,
    type DeployTarget,
    type Explore,
    type ExploreError,
} from '@lightdash/common';
import { type ProjectDbtSourcesModel } from '../models/ProjectDbtSourcesModel';
import { type ProjectModel } from '../models/ProjectModel/ProjectModel';
import { type WarehouseConnectionModel } from '../models/WarehouseConnectionModel/WarehouseConnectionModel';

export type CliDeploySelection = {
    sourceUuid: string | null;
    target: DeployTarget | null;
};

export const NO_CLI_DEPLOY_SELECTION: CliDeploySelection = {
    sourceUuid: null,
    target: null,
};

type CliDeployDestinationModels = {
    projectModel: Pick<
        ProjectModel,
        'getDbtSourceIdentity' | 'getPrimaryDbtSourceBinding'
    >;
    projectDbtSourcesModel: Pick<
        ProjectDbtSourcesModel,
        'getSourcesWithBindings'
    >;
};

type CliDeployModels = CliDeployDestinationModels & {
    projectModel: Pick<ProjectModel, 'getWarehouseCredentialsForBinding'>;
    warehouseConnectionModel: Pick<
        WarehouseConnectionModel,
        'getProject' | 'list' | 'getCredentials'
    >;
};

export type CliDeployDestination = {
    projectDbtSourceUuid: string;
    dbtSourceName: string;
    warehouseConnectionUuid: string | null;
    databaseOverride: string | null;
};

export const getCliDeployDestinations = async (
    models: CliDeployDestinationModels,
    projectUuid: string,
): Promise<{
    firstSourceUuid: string;
    destinations: ReadonlyMap<string, CliDeployDestination>;
}> => {
    const identity =
        await models.projectModel.getDbtSourceIdentity(projectUuid);
    const firstSource: CliDeployDestination = {
        projectDbtSourceUuid: identity.dbtSourceUuid,
        dbtSourceName: identity.dbtSourceName,
        warehouseConnectionUuid:
            await models.projectModel.getPrimaryDbtSourceBinding(projectUuid),
        databaseOverride: null,
    };
    const sources =
        await models.projectDbtSourcesModel.getSourcesWithBindings(projectUuid);
    return {
        firstSourceUuid: identity.dbtSourceUuid,
        destinations: new Map([
            [identity.dbtSourceUuid, firstSource],
            ...sources.map(
                (source) =>
                    [
                        source.projectDbtSourceUuid,
                        {
                            projectDbtSourceUuid: source.projectDbtSourceUuid,
                            dbtSourceName: source.name,
                            warehouseConnectionUuid:
                                source.warehouseConnectionUuid,
                            databaseOverride: source.warehouseLocation.database,
                        },
                    ] as const,
            ),
        ]),
    };
};

export const resolveCliDeployDestination = async (
    models: CliDeployDestinationModels,
    projectUuid: string,
    sourceUuid: string | null,
): Promise<CliDeployDestination> => {
    const { firstSourceUuid, destinations } = await getCliDeployDestinations(
        models,
        projectUuid,
    );
    const destination = destinations.get(sourceUuid ?? firstSourceUuid);
    if (!destination) {
        throw new ParameterError(
            'The selected dbt source does not belong to this project.',
        );
    }
    return destination;
};

const connectionCredentials = async (
    models: CliDeployModels,
    projectUuid: string,
    warehouseConnectionUuid: string | null,
): Promise<{ name: string; credentials: CreateWarehouseCredentials }> => {
    const project =
        await models.warehouseConnectionModel.getProject(projectUuid);
    const connection = (
        await models.warehouseConnectionModel.list(project)
    ).find((candidate) =>
        warehouseConnectionUuid === null
            ? candidate.isOriginal
            : candidate.warehouseConnectionUuid === warehouseConnectionUuid,
    );
    if (!connection) {
        throw new ParameterError('The deploy connection was not found.');
    }
    return {
        name: connection.name,
        credentials:
            warehouseConnectionUuid === null
                ? await models.projectModel.getWarehouseCredentialsForBinding(
                      projectUuid,
                      { kind: 'original' },
                  )
                : await models.warehouseConnectionModel.getCredentials(
                      project,
                      warehouseConnectionUuid,
                  ),
    };
};

const assertTargetMatchesConnection = (
    target: DeployTarget,
    connection: { name: string; credentials: CreateWarehouseCredentials },
    databaseOverride: string | null,
): void => {
    const location = getWarehouseLocation(connection.credentials);
    const connectionDatabase =
        databaseOverride ?? location.database ?? location.schema;
    const locationLabel =
        connection.credentials.type === WarehouseTypes.ATHENA
            ? 'catalog'
            : 'database';
    if (connectionDatabase !== target.database) {
        throw new ParameterError(
            `The dbt target compiles against ${locationLabel} ${target.database}, but the deploy goes to the connection "${connection.name}", which points at ${connectionDatabase}. Check the dbt target and the source's warehouse connection in project settings.`,
        );
    }
    if (
        connection.credentials.type === WarehouseTypes.ATHENA &&
        target.region !== undefined &&
        connection.credentials.region !== target.region
    ) {
        throw new ParameterError(
            `The dbt target compiles against region ${target.region}, but the deploy goes to the connection "${connection.name}", which points at ${connection.credentials.region}. Check the dbt target and the source's warehouse connection in project settings.`,
        );
    }
};

export const resolveCliDeploySource = async (
    models: CliDeployModels,
    projectUuid: string,
    selection: CliDeploySelection,
): Promise<string> => {
    const destination = await resolveCliDeployDestination(
        models,
        projectUuid,
        selection.sourceUuid,
    );
    if (selection.target !== null) {
        assertTargetMatchesConnection(
            selection.target,
            await connectionCredentials(
                models,
                projectUuid,
                destination.warehouseConnectionUuid,
            ),
            destination.databaseOverride,
        );
    }
    return destination.projectDbtSourceUuid;
};

const withoutClientBinding = <T extends object>(value: T): T => {
    const {
        connectionUuid: _connectionUuid,
        warehouseConnectionUuid: _warehouseConnectionUuid,
        ...rest
    } = value as T & {
        connectionUuid?: unknown;
        warehouseConnectionUuid?: unknown;
    };
    return rest as T;
};

export const withoutClientBindings = (
    explore: Explore | ExploreError,
): Explore | ExploreError => {
    const stripped = withoutClientBinding(explore);
    return stripped.tables
        ? {
              ...stripped,
              tables: Object.fromEntries(
                  Object.entries(stripped.tables).map(([name, table]) => [
                      name,
                      withoutClientBinding(table),
                  ]),
              ),
          }
        : stripped;
};

export const stampCliDeployExplore = (
    explore: Explore | ExploreError,
    {
        dbtSourceUuid,
        dbtSourceName,
    }: {
        dbtSourceUuid: string;
        dbtSourceName: string;
    },
): Explore | ExploreError => {
    const source = { dbtSourceUuid, dbtSourceName };
    const stamped = explore.tables
        ? {
              ...explore,
              tables: Object.fromEntries(
                  Object.entries(explore.tables).map(([name, table]) => [
                      name,
                      name === explore.baseTable
                          ? { ...table, ...source }
                          : { ...table },
                  ]),
              ),
          }
        : { ...explore, dbtSourceUuid };
    return stamped.dbtModelIdentity
        ? {
              ...stamped,
              dbtModelIdentity: {
                  ...stamped.dbtModelIdentity,
                  sourceUuid: dbtSourceUuid,
                  sourceName: dbtSourceName,
              },
          }
        : stamped;
};
