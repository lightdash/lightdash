import { type Ability } from '@casl/ability';
import {
    ForbiddenError,
    NotFoundError,
    ProjectType,
    type ExternalConnection,
    type ExternalConnectionKind,
} from '@lightdash/common';
import type { CaslAuditWrapper } from '../../../logging/caslAuditWrapper';
import { type ExternalConnectionModel } from '../../models/ExternalConnectionModel';
import {
    getConnectionKind,
    getConnectionSubject,
} from './externalConnectionAuthz';

type ConnectionAbility = CaslAuditWrapper<Ability>;

/** Live sources need `manage:LiveSource`; data app connections `manage:ExternalConnection`. */
export const assertCanManageConnection = (
    ability: ConnectionAbility,
    projectUuid: string,
    organizationUuid: string,
    kind: ExternalConnectionKind,
): void => {
    if (
        ability.cannot(
            'manage',
            getConnectionSubject(kind, { organizationUuid, projectUuid }),
        )
    ) {
        throw new ForbiddenError(
            kind === 'live_source'
                ? 'You do not have permission to manage live sources'
                : 'You do not have permission to manage external connections',
        );
    }
};

/**
 * Data app connections are viewable when linking is on. Live sources
 * have no view scope: reading one's settings takes `manage:LiveSource`,
 * and querying it takes access to its explores (`getLiveSource`).
 */
export const assertCanViewConnection = (
    ability: ConnectionAbility,
    connection: Pick<
        ExternalConnection,
        | 'organizationUuid'
        | 'projectUuid'
        | 'allowDataAppBuilderLinking'
        | 'kind'
        | 'apiSource'
    >,
    errorMessage = 'You do not have permission to view this external connection',
): void => {
    const kind = getConnectionKind(connection);
    if (
        ability.cannot(
            kind === 'live_source' ? 'manage' : 'view',
            getConnectionSubject(kind, connection),
        )
    ) {
        throw new ForbiddenError(errorMessage);
    }
};

/** A connection of the project, or a 404. */
export const loadProjectConnection = async (
    model: Pick<ExternalConnectionModel, 'findByUuid'>,
    projectUuid: string,
    connectionUuid: string,
): Promise<ExternalConnection> => {
    const connection = await model.findByUuid(connectionUuid);
    if (!connection || connection.projectUuid !== projectUuid) {
        throw new NotFoundError('External connection not found');
    }
    return connection;
};

/** The kind and integration every connection event carries. */
export const connectionKindProperties = (
    connection: Pick<ExternalConnection, 'kind' | 'apiSource'>,
) => ({
    connectionKind: connection.kind ?? 'data_app',
    integration: connection.apiSource?.connector ?? null,
});

/**
 * Preview creators receive project-admin access, so reusing a stored secret in
 * update or testConnection could widen policy on a copied upstream credential.
 * Require re-entering the secret in preview projects.
 */
export const assertCanReuseStoredSecret = async (
    model: Pick<ExternalConnectionModel, 'findProjectAbilityContext'>,
    projectUuid: string,
): Promise<void> => {
    const project = await model.findProjectAbilityContext(projectUuid);
    if (project?.projectType === ProjectType.PREVIEW) {
        throw new ForbiddenError(
            'Re-enter the secret to update or test a connection in a preview project',
        );
    }
};
