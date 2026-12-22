import { Ability, subject } from '@casl/ability';
import {
    ApiError,
    ApiHealthResults,
    ApiResponse,
    AuthorizationError,
    ForbiddenError,
    LightdashError,
    ProjectType,
    SpaceMemberRole,
    type LightdashUserWithAbilityRules,
    type PossibleAbilities,
    type Project,
} from '@lightdash/common';
import fetch, { BodyInit, type Response } from 'node-fetch';
import { Readable } from 'stream';
import { URL } from 'url';
import { gzipSync } from 'zlib';
import {
    ConnectionServerError,
    connectionServerError,
} from '../../agentConnections/serverError';
import { getConfig } from '../../config';
import {
    getAgentConnectionSelection,
    resolveCredential,
} from '../../credentials';
import { CLI_VERSION, getUpdateInstructions } from '../../env';
import GlobalState from '../../globalState';
import * as styles from '../../styles';
import { buildCredentialHeaders } from '../utils';

type LightdashApiProps = {
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' | 'PUT';
    url: string;
    body: BodyInit | undefined;
    signal?: AbortSignal;
    safeToRetry?: boolean;
};

type LightdashRawApiProps = LightdashApiProps & {
    lifecycle?: import('../../agentConnections/lifecycle').LifecycleOperation;
    headers?: Record<string, string>;
    /** Return redirects instead of following them with credentials. */
    redirect?: 'manual';
};

const MIN_GZIP_SIZE = 1024;
let gzipEnabled = false;

export const setGzipEnabled = (enabled: boolean) => {
    gzipEnabled = enabled;
};

/**
 * Optional per-request deadline. Unset (the default) keeps today's behaviour:
 * a request waits as long as the server takes. Set by hosts that run the CLI
 * unattended, such as the Learn sandbox, so a stalled server surfaces as an
 * error instead of a hang.
 */
const getRequestTimeoutMs = (): number | undefined => {
    const raw = process.env.LIGHTDASH_API_TIMEOUT_MS;
    if (!raw) return undefined;
    const value = Number.parseInt(raw, 10);
    return Number.isFinite(value) && value > 0 ? value : undefined;
};

const fetchWithTimeout = async (
    fullUrl: string,
    init: {
        method: string;
        headers: Record<string, string>;
        body?: BodyInit;
        signal?: AbortSignal;
        redirect?: 'error' | 'manual';
    },
): Promise<Response> => {
    const timeoutMs = getRequestTimeoutMs();
    if (timeoutMs === undefined) return fetch(fullUrl, init);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        return await fetch(fullUrl, {
            ...init,
            signal: init.signal
                ? AbortSignal.any([init.signal, controller.signal])
                : controller.signal,
        });
    } catch (error) {
        if (
            controller.signal.aborted &&
            (error as { name?: string }).name === 'AbortError'
        ) {
            throw new Error(
                `Request to ${fullUrl} timed out after ${timeoutMs}ms`,
            );
        }
        throw error;
    } finally {
        clearTimeout(timer);
    }
};

const connectionResponses = new WeakSet<Response>();

export const lightdashRawApi = async ({
    method,
    url,
    body,
    headers: requestHeaders = {},
    signal,
    safeToRetry = false,
    lifecycle,
    redirect,
}: LightdashRawApiProps): Promise<Response> => {
    const config = await (getAgentConnectionSelection() === null
        ? getConfig()
        : getConfig({ readOnly: true }));
    if (lifecycle && getAgentConnectionSelection() === null)
        throw new Error('An agent connection selection is required.');
    if (getAgentConnectionSelection() !== null) {
        if (
            Object.keys(requestHeaders).some((header) =>
                ['authorization', 'cookie'].includes(header.toLowerCase()),
            )
        )
            throw new Error(
                'Agent connection requests cannot override Authorization or include Cookie headers.',
            );
        if (!config.context?.serverUrl)
            throw new Error(
                'No instance is configured for this agent connection.',
            );
        const { agentConnectionApiUrl } =
            await import('../../agentConnections/apiUrl');
        const destination = agentConnectionApiUrl(
            config.context.serverUrl,
            url,
        );
        const { assertAgentRequestAllowed } =
            await import('../../agentConnections/requestPolicy');
        const requestPath = new URL(destination).pathname.slice(
            new URL(config.context.serverUrl).pathname.replace(/\/$/, '')
                .length,
        );
        assertAgentRequestAllowed(method, requestPath);
        if (requestPath === '/api/v2/content') {
            const allowedQueryKeys = new Set([
                'projectUuids',
                'contentTypes',
                'page',
                'pageSize',
            ]);
            const query = new URL(destination).search.slice(1);
            if (
                query
                    .split('&')
                    .some(
                        (parameter) =>
                            !allowedQueryKeys.has(parameter.split('=', 1)[0]),
                    )
            )
                throw new Error(
                    'This query is not available with an agent connection. No request was sent.',
                );
        }
        if (
            requestPath.startsWith('/api/v2/user/agent-connections/') &&
            !lifecycle
        )
            throw new Error('Invalid connection lifecycle request.');
        if (lifecycle) {
            const statusPath = `/api/v2/user/agent-connections/${lifecycle.grantUuid}/status`;
            const revokePath = `/api/v2/user/agent-connections/${lifecycle.grantUuid}`;
            const validRoute =
                lifecycle.kind === 'revoke'
                    ? method === 'DELETE' && url === revokePath
                    : method === 'GET' &&
                      (url === statusPath ||
                          /^\/api\/v2\/projects\/[a-f0-9-]+\/ai-access\/me$/.test(
                              url,
                          ));
            if (!validRoute || body !== undefined)
                throw new Error('Invalid connection lifecycle request.');
        }
        let credential = await resolveCredential(config, null, null, lifecycle);
        let retried = false;
        const send = async () => {
            if (credential.kind !== 'agent_connection')
                throw new Error(
                    'The selected request requires an agent connection credential.',
                );
            if (!lifecycle) {
                const { approvedProjects } = credential.slot.lastReported;
                const pathProject = requestPath.match(
                    /^\/api\/v[12]\/(?:ee\/)?projects\/([^/]+)/,
                )?.[1];
                const queryProjects = new URL(destination).searchParams
                    .getAll('projectUuids')
                    .flatMap((value) => value.split(','));
                const projects = pathProject
                    ? [pathProject, ...queryProjects]
                    : queryProjects;
                if (
                    (requestPath === '/api/v2/content' &&
                        projects.length === 0) ||
                    projects.some(
                        (projectUuid) =>
                            !approvedProjects.some(
                                (project) =>
                                    project.projectUuid === projectUuid,
                            ),
                    )
                )
                    throw new Error(
                        'This project is not approved for the selected agent connection. No request was sent.',
                    );
            }
            try {
                return await fetchWithTimeout(destination, {
                    method,
                    headers: {
                        ...buildCredentialHeaders(
                            credential,
                            config.context?.proxyAuthorization ?? null,
                        ),
                        ...requestHeaders,
                    },
                    body,
                    signal,
                    redirect: 'error',
                });
            } catch {
                if (lifecycle) {
                    const { AgentConnectionRequestError } =
                        await import('../../agentConnections/lifecycle');
                    throw new AgentConnectionRequestError('unreachable');
                }
                throw new Error(
                    retried
                        ? 'The agent connection request failed. No further retry was attempted.'
                        : 'The agent connection request failed. No request was retried.',
                );
            }
        };
        let response = await send();
        if (
            response.status === 401 &&
            safeToRetry &&
            method === 'GET' &&
            body === undefined &&
            credential.kind === 'agent_connection'
        ) {
            if (response.body instanceof Readable) response.body.destroy();
            credential = await resolveCredential(
                config,
                null,
                credential.slot.tokens.generation,
                lifecycle,
            );
            retried = true;
            response = await send();
        }
        if (!response.ok && lifecycle) {
            const { AgentConnectionRequestError } =
                await import('../../agentConnections/lifecycle');
            throw new AgentConnectionRequestError(
                response.status >= 500 ? 'unreachable' : 'rejected',
            );
        }
        if (response.status === 401)
            throw new Error(
                `Agent connection ${getAgentConnectionSelection()} could not authenticate. No personal credential was used.`,
            );
        if (!response.ok)
            throw connectionServerError(
                response.status,
                await response.json().catch(() => null),
            );
        connectionResponses.add(response);
        return response;
    }
    if (!config.context?.serverUrl) {
        throw new AuthorizationError(
            `Not logged in. Run 'lightdash login --help'`,
        );
    }
    const fullUrl = new URL(url, config.context.serverUrl).href;
    let credential = await resolveCredential(config);
    const send = () =>
        fetchWithTimeout(fullUrl, {
            method,
            headers: {
                ...buildCredentialHeaders(
                    credential,
                    config.context?.proxyAuthorization ?? null,
                ),
                ...requestHeaders,
            },
            body,
            signal,
            redirect,
        });
    GlobalState.debug(`> Making HTTP ${method} request to: ${fullUrl}`);

    let response = await send();
    if (
        response.status === 401 &&
        safeToRetry &&
        method === 'GET' &&
        body === undefined &&
        credential.kind === 'personal_oauth'
    ) {
        if (response.body instanceof Readable) response.body.destroy();
        credential = await resolveCredential(
            config,
            null,
            credential.login.tokens.generation,
        );
        response = await send();
    }
    GlobalState.debug(`> HTTP request returned status: ${response.status}`);

    const isRedirect = response.status >= 300 && response.status < 400;
    if (!response.ok && !(redirect === 'manual' && isRedirect)) {
        const contentType = response.headers.get('content-type');
        if (contentType?.includes('application/json')) {
            const data = await response.json();
            throw new LightdashError(data.error);
        }
        const responseText = await response.text();
        throw new Error(
            `Received non-JSON response from server (status ${response.status}): ${responseText}`,
        );
    }

    return response;
};

export const readRawApiJson = async (response: Response): Promise<unknown> => {
    const connection =
        connectionResponses.has(response) ||
        getAgentConnectionSelection() !== null;
    try {
        const value: unknown = await response.json();
        if (
            connection &&
            typeof value === 'object' &&
            value !== null &&
            'status' in value &&
            value.status === 'error'
        )
            throw connectionServerError(response.status, value);
        return value;
    } catch (error) {
        if (connection) {
            if (error instanceof ConnectionServerError) throw error;
            throw connectionServerError(response.status, null);
        }
        throw error;
    }
};

const readApiResults = async <T extends ApiResponse['results']>(
    response: Response,
): Promise<T> => {
    const connection = getAgentConnectionSelection() !== null;
    let data: ApiResponse | ApiError;
    try {
        data = await response.json();
    } catch (error) {
        if (connection) throw connectionServerError(response.status, null);
        throw error;
    }
    if (
        connection &&
        (typeof data !== 'object' || data === null || data.status !== 'ok')
    )
        throw connectionServerError(response.status, data);
    GlobalState.debug(`> HTTP request returned status: ${data.status}`);
    switch (data.status) {
        case 'ok':
            return data.results as T;
        case 'error':
            throw new LightdashError(data.error);
        default:
            throw new Error(data);
    }
};

export const lightdashApi = async <T extends ApiResponse['results']>({
    method,
    url,
    body,
    signal,
    safeToRetry,
}: LightdashApiProps): Promise<T> => {
    if (safeToRetry && method === 'GET' && body === undefined) {
        return readApiResults<T>(
            await lightdashRawApi({ method, url, body, signal, safeToRetry }),
        );
    }
    const headers: Record<string, string> = {};

    let requestBody: BodyInit | undefined = body;
    if (
        gzipEnabled &&
        body &&
        typeof body === 'string' &&
        Buffer.byteLength(body) > MIN_GZIP_SIZE
    ) {
        try {
            const uncompressedSize = Buffer.byteLength(body);
            const compressed = gzipSync(body);
            GlobalState.debug(
                `> Compressed request body: ${uncompressedSize} bytes → ${compressed.byteLength} bytes (${Math.round((1 - compressed.byteLength / uncompressedSize) * 100)}% reduction)`,
            );
            requestBody = compressed;
            headers['Content-Encoding'] = 'gzip';
        } catch (err) {
            GlobalState.debug(
                `> Gzip compression failed, sending uncompressed: ${err}`,
            );
        }
    }

    if (getAgentConnectionSelection() !== null)
        return readApiResults<T>(
            await lightdashRawApi({
                method,
                url,
                body: requestBody,
                headers,
                signal,
            }),
        );

    return lightdashRawApi({
        method,
        url,
        body: requestBody,
        headers,
        signal,
    })
        .then((r) => r.json())
        .then((d: ApiResponse | ApiError) => {
            GlobalState.debug(`> HTTP request returned status: ${d.status}`);

            switch (d.status) {
                case 'ok':
                    return d.results as T;
                case 'error':
                    throw new LightdashError(d.error);
                default:
                    throw new Error(d);
            }
        })
        .catch((err) => {
            // ApiErrorResponse
            throw err;
        });
};

export const getUserContext =
    async (): Promise<LightdashUserWithAbilityRules> =>
        lightdashApi<LightdashUserWithAbilityRules>({
            method: 'GET',
            url: `/api/v1/user`,
            body: undefined,
            safeToRetry: true,
        });

export type ContentAsCodeUploadPermissions = {
    charts: boolean;
    dashboards: boolean;
    virtualViews: boolean;
    alerts: boolean;
    scheduledDeliveries: boolean;
    googleSheets: boolean;
    dataApps: boolean;
    externalConnections: boolean;
    liveSources: boolean;
};

export const getContentAsCodeUploadPermissions = async (
    projectUuid: string,
): Promise<ContentAsCodeUploadPermissions> => {
    const [user, project] = await Promise.all([
        getUserContext(),
        lightdashApi<Project>({
            method: 'GET',
            url: `/api/v1/projects/${projectUuid}`,
            body: undefined,
        }),
    ]);
    const ability = new Ability<PossibleAbilities>(user.abilityRules);

    const contentAsCodeSubject = subject('ContentAsCode', {
        organizationUuid: project.organizationUuid,
        projectUuid: project.projectUuid,
        upstreamProjectUuid: project.upstreamProjectUuid,
        type: project.type,
        createdByUserUuid: project.createdByUserUuid,
    });

    if (
        ability.cannot('create', contentAsCodeSubject) &&
        ability.cannot('manage', contentAsCodeSubject)
    ) {
        throw new ForbiddenError(
            `You don't have permission to upload content as code to project "${project.name}". The create:ContentAsCode or manage:ContentAsCode permission is required.`,
        );
    }

    const baseSubject = {
        organizationUuid: project.organizationUuid,
        projectUuid: project.projectUuid,
    };
    const accessibleResourceSubject = {
        ...baseSubject,
        upstreamProjectUuid: project.upstreamProjectUuid,
        type: project.type,
        createdByUserUuid: project.createdByUserUuid,
        inheritsFromOrgOrProject: true,
        access: [
            {
                userUuid: user.userUuid,
                role: SpaceMemberRole.ADMIN,
            },
        ],
    };
    const dataAppSubject = subject('DataApp', {
        ...baseSubject,
        upstreamProjectUuid: project.upstreamProjectUuid,
        projectType: project.type,
        projectCreatedByUserUuid: project.createdByUserUuid,
        inheritsFromOrgOrProject: true,
        access: [
            {
                userUuid: user.userUuid,
                role: SpaceMemberRole.ADMIN,
            },
        ],
    });
    const canManageScheduledDeliveries = ability.can(
        'manage',
        subject('ScheduledDeliveries', {
            ...baseSubject,
            userUuid: user.userUuid,
        }),
    );
    const canCreateScheduledDeliveries = ability.can(
        'create',
        subject('ScheduledDeliveries', { ...baseSubject }),
    );

    return {
        charts: ability.can(
            'manage',
            subject('SavedChart', { ...accessibleResourceSubject }),
        ),
        dashboards: ability.can(
            'manage',
            subject('Dashboard', { ...accessibleResourceSubject }),
        ),
        virtualViews: ability.can(
            'create',
            subject('VirtualView', { ...baseSubject }),
        ),
        alerts: canManageScheduledDeliveries || canCreateScheduledDeliveries,
        scheduledDeliveries:
            canManageScheduledDeliveries || canCreateScheduledDeliveries,
        googleSheets:
            (canManageScheduledDeliveries || canCreateScheduledDeliveries) &&
            ability.can('manage', subject('GoogleSheets', { ...baseSubject })),
        dataApps:
            ability.can('create', dataAppSubject) ||
            ability.can('manage', dataAppSubject),
        externalConnections: ability.can(
            'manage',
            subject('ExternalConnection', { ...baseSubject }),
        ),
        liveSources: ability.can(
            'manage',
            subject('LiveSource', { ...baseSubject }),
        ),
    };
};

export const checkProjectCreationPermission = async (
    upstreamProjectUuid: string | undefined,
    projectType: ProjectType,
): Promise<void> => {
    try {
        const user = await getUserContext();

        // Build CASL ability from user's ability rules (same as backend)
        const ability = new Ability<PossibleAbilities>(user.abilityRules);

        if (!user.organizationUuid) {
            throw new ForbiddenError(
                `You don't have permission to create projects. Please ensure you're a member of an organization.`,
            );
        }

        // Replicates logic from ProjectService.validateProjectCreationPermissions
        switch (projectType) {
            case ProjectType.DEFAULT:
                if (
                    ability.can(
                        'create',
                        subject('Project', {
                            organizationUuid: user.organizationUuid,
                            type: ProjectType.DEFAULT,
                        }),
                    )
                ) {
                    return;
                }
                throw new ForbiddenError(
                    `You don't have permission to create projects in this organization.\n` +
                        `This typically requires the 'admin' or 'developer' role.\n` +
                        `Contact your organization admin to request access.`,
                );

            case ProjectType.TRAINING:
                throw new ForbiddenError(
                    `Training projects are created from the app by an organization admin, not from the CLI.`,
                );

            case ProjectType.PREVIEW:
                if (upstreamProjectUuid) {
                    if (
                        // checks if user has permission to access upstream project
                        ability.cannot(
                            'view',
                            subject('Project', {
                                organizationUuid: user.organizationUuid,
                                projectUuid: upstreamProjectUuid,
                            }),
                        )
                    ) {
                        throw new ForbiddenError(
                            `Unable to create preview project: you don't have permission to access the upstream project.\n` +
                                `You need 'view' access to the project you're trying to preview from.\n` +
                                `Contact your admin to request access.`,
                        );
                    }

                    if (
                        // checks if user has permission to create project from an upstream project on a project level
                        ability.can(
                            'create',
                            subject('Project', {
                                upstreamProjectUuid,
                                type: ProjectType.PREVIEW,
                            }),
                        )
                    ) {
                        return;
                    }
                }

                if (
                    // checks if user has permission to create project on an organization level
                    ability.can(
                        'create',
                        subject('Project', {
                            organizationUuid: user.organizationUuid,
                            type: ProjectType.PREVIEW,
                        }),
                    )
                ) {
                    return;
                }

                if (!upstreamProjectUuid) {
                    throw new ForbiddenError(
                        `No source project is selected. If your role allows creating previews from specific projects, that permission only applies when a source project is selected.\n` +
                            `Run 'lightdash config set-project' to select a source project and try again.\n` +
                            `If that doesn't help, contact your organization admin to request access to preview projects.`,
                    );
                }

                throw new ForbiddenError(
                    `You don't have permission to create preview projects in this organization.\n` +
                        `This typically requires the 'developer' or 'admin' role.\n` +
                        `Contact your organization admin to request access.`,
                );

            default:
                throw new Error(`Unknown project type: ${projectType}`);
        }
    } catch (err) {
        if (
            err instanceof ForbiddenError ||
            err instanceof AuthorizationError
        ) {
            throw err;
        }
        GlobalState.debug(`Failed to check permissions: ${err}`);
        // If we can't check permissions, we'll let the API call fail with proper error
    }
};

export const checkLightdashVersion = async (): Promise<void> => {
    try {
        const health = await lightdashApi<ApiHealthResults>({
            method: 'GET',
            url: `/api/v1/health?skipMigrationCheck=true`,
            body: undefined,
            safeToRetry: true,
        });

        if (
            getAgentConnectionSelection() !== null &&
            (typeof health?.version !== 'string' ||
                !/^\d+\.\d+\.\d+(?:-[a-z0-9.-]+)?(?:\+[a-z0-9.-]+)?$/i.test(
                    health.version,
                ))
        )
            throw new Error('The server returned invalid version data.');

        const cliMajor = CLI_VERSION.split('.')[0];
        const serverMajor = health.version.split('.')[0];
        if (cliMajor !== serverMajor) {
            if (getAgentConnectionSelection() !== null) {
                console.error(
                    'The CLI and server use different major versions. Use a CLI version that matches your server.',
                );
                return;
            }
            const config = await (getAgentConnectionSelection() === null
                ? getConfig()
                : getConfig({ readOnly: true }));
            console.error(
                `${styles.title(
                    'Warning',
                )}: CLI (${CLI_VERSION}) is running a different version than Lightdash (${
                    health.version
                }) on ${
                    config.context?.serverUrl
                }.\n         Some commands may fail, consider upgrading your CLI by ${styles.secondary(
                    getUpdateInstructions(health.version),
                )}`,
            );
        }
    } catch (err) {
        if (getAgentConnectionSelection() !== null) throw err;
        GlobalState.debug(`> Health check failed: ${err}`);
    }
};
