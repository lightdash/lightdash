import { ParameterError } from '@lightdash/common';
import { URL } from 'url';
import {
    parseDatabricksUserOauthClientId,
    selectDatabricksBrowserOAuthClient,
} from '../../../utils/databricksUserOAuthClient';
import {
    getDatabricksOidcEndpointsFromHost,
    getDatabricksStrategyName,
} from './databricksStrategy';

/** What the login request stores for its callback to read back. */
export type DatabricksOAuthSession = {
    projectUuid?: string | undefined;
    serverHostName?: string | undefined;
    userOauthClientId?: string | undefined;
};

export type DatabricksOAuthFlow = {
    session: DatabricksOAuthSession;
    clientId: string;
    clientSecret: string | undefined;
    authorizationURL: string;
    tokenURL: string;
    issuer: string;
    strategyName: string;
};

type Dependencies = {
    instance: {
        clientId: string | undefined;
        clientSecret: string | undefined;
    };
    getProjectConfig: (projectUuid: string) => Promise<{
        serverHostName: string;
        userOauthClientId: string | null;
    }>;
    assertCanUseUnsavedClient: (
        projectUuid: string | undefined,
    ) => Promise<void>;
};

type Request =
    | { phase: 'login'; query: Record<string, unknown> }
    | {
          phase: 'callback';
          query: Record<string, unknown>;
          session: DatabricksOAuthSession | undefined;
      };

const asString = (value: unknown): string | undefined =>
    typeof value === 'string' && value !== '' ? value : undefined;

const hostFromIssuer = (issuer: string | undefined): string | undefined => {
    if (!issuer) return undefined;
    try {
        return new URL(issuer).host;
    } catch {
        return undefined;
    }
};

/**
 * Resolves the workspace and OAuth client for a "Sign in with Databricks"
 * request. Returns undefined when the request names no workspace, which
 * leaves the instance-wide strategy to handle it.
 *
 * The login request is the only place a caller chooses anything; the callback
 * only reads back what login stored in the session.
 */
export const resolveDatabricksOAuthFlow = async (
    request: Request,
    deps: Dependencies,
): Promise<DatabricksOAuthFlow | undefined> => {
    let projectUuid: string | undefined;
    let requestedClientId: string | null;
    let serverHostName: string | undefined;
    if (request.phase === 'login') {
        projectUuid = asString(request.query.projectUuid);
        requestedClientId = parseDatabricksUserOauthClientId(
            asString(request.query.userOauthClientId),
        );
        serverHostName = asString(request.query.serverHostName);
    } else {
        projectUuid = request.session?.projectUuid;
        requestedClientId = parseDatabricksUserOauthClientId(
            request.session?.userOauthClientId,
        );
        // Databricks sends `iss`; sessions from before a deploy have no host.
        serverHostName =
            request.session?.serverHostName ??
            hostFromIssuer(asString(request.query.iss));
    }

    let projectClientId: string | null = null;
    if (projectUuid) {
        const project = await deps.getProjectConfig(projectUuid);
        serverHostName = project.serverHostName;
        projectClientId = project.userOauthClientId;
    }

    if (!serverHostName) {
        if (requestedClientId) {
            throw new ParameterError(
                'A Databricks server host name is required to sign in with this OAuth client',
            );
        }
        return undefined;
    }

    const unsavedClientId =
        requestedClientId !== projectClientId ? requestedClientId : null;
    if (unsavedClientId && request.phase === 'login') {
        await deps.assertCanUseUnsavedClient(projectUuid);
    }

    const oidc = getDatabricksOidcEndpointsFromHost(serverHostName);
    const { clientId, clientSecret } = selectDatabricksBrowserOAuthClient({
        requestedClientId: unsavedClientId,
        projectClientId,
        instance: deps.instance,
    });
    return {
        session: {
            projectUuid,
            serverHostName: projectUuid ? undefined : oidc.host,
            userOauthClientId: unsavedClientId ?? undefined,
        },
        clientId,
        clientSecret,
        authorizationURL: oidc.authorizationURL,
        tokenURL: oidc.tokenURL,
        issuer: oidc.issuer,
        strategyName: getDatabricksStrategyName({
            host: oidc.host,
            clientId,
            clientSecret,
        }),
    };
};
