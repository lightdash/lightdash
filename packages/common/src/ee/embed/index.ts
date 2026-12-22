import { z } from 'zod';
import type { EmbedContent, OssEmbed } from '../../types/auth';
import type {
    Dashboard,
    DashboardParameterControl,
} from '../../types/dashboard';
import { ForbiddenError } from '../../types/errors';
import type { OrganizationColorPalette } from '../../types/organization';
import type {
    ParametersValuesMap,
    ParameterValue,
} from '../../types/parameters';
import assertUnreachable from '../../utils/assertUnreachable';

/** @deprecated Use OssEmbed instead */
export type Embed = OssEmbed;

export type DecodedEmbed = Omit<Embed, 'encodedSecret'> & {
    encodedSecret: undefined;
    secret: string;
};

// tsoa can't differentiate between CreateEmbed and CreatedEmbedJwt so we opt for a more unique name
// At least one of dashboardUuids or chartUuids must be provided
export type CreateEmbedRequestBody = {
    dashboardUuids?: string[];
    chartUuids?: string[];
    appUuids?: string[];
};

export type UpdateEmbed = {
    dashboardUuids: string[];
    allowAllDashboards: boolean;
    // TODO: Make these required in Settings UI PR
    chartUuids?: string[];
    allowAllCharts?: boolean;
    allowAllApps?: boolean;
    appUuids?: string[];
};

export type GetEmbedDashboardRequest = {
    paletteUuid?: string;
};

export enum FilterInteractivityValues {
    some = 'some',
    all = 'all',
    none = 'none',
}

export const FilterInteractivityValuesSchema = z.enum([
    FilterInteractivityValues.some,
    FilterInteractivityValues.all,
    FilterInteractivityValues.none,
]);

export const DashboardFilterInteractivityOptionsSchema = z.object({
    enabled: z.union([z.boolean(), FilterInteractivityValuesSchema]),
    // Nullish because we have python clients that serialize None to null
    allowedFilters: z.array(z.string()).nullish(),
    hidden: z.boolean().optional(),
    // Lets embed viewers add their own temporary filters via the filter bar.
    // Only effective when filter interactivity is enabled.
    canAddFilters: z.boolean().optional(),
});

export type DashboardFilterInteractivityOptions = z.infer<
    typeof DashboardFilterInteractivityOptionsSchema
>;

const EmbedParameterValueSchema: z.ZodType<ParameterValue> = z.union([
    z.string(),
    z.number(),
    z.array(z.string()),
    z.array(z.number()),
]);

export const ParameterInteractivityOptionsSchema = z.object({
    enabled: z.boolean(),
    // Parameters the viewer may change. Nullish (all) because python clients serialize None to null
    allowedParameters: z.array(z.string()).nullish(),
    // Apply the parameters but don't show them to the viewer
    hidden: z.boolean().nullish(),
    // Values applied on render, over the dashboard's saved values. They apply even when
    // `enabled` is false; a viewer can change one only when it is allowed.
    values: z.record(z.string(), EmbedParameterValueSchema).nullish(),
});

export type ParameterInteractivityOptions = z.infer<
    typeof ParameterInteractivityOptionsSchema
>;

/** Legacy capability flags remain supported; new permissions must use embed scopes. */
export const InteractivityOptionsSchema = z.object({
    dashboardFiltersInteractivity:
        DashboardFilterInteractivityOptionsSchema.optional(),
    parameterInteractivity: ParameterInteractivityOptionsSchema.optional(),
    canExportCsv: z.boolean().optional(),
    // Dashboard-level "Export all" (CSV/XLSX ZIP of every tile). Off by
    // default and independent from the per-tile canExportCsv.
    canExportDashboardCsv: z.boolean().optional(),
    canExportImages: z.boolean().optional(),
    canExportPagePdf: z.boolean().optional(),
    canDateZoom: z.boolean().optional(),
    canExplore: z.boolean().optional(),
    canViewUnderlyingData: z.boolean().optional(),
    // Authorizes embed users to view data app tiles on the dashboard.
    // Off by default — without it, data app tiles render as a placeholder.
    // Setting it grants the embed JWT the broader CASL abilities a data app
    // needs (view:DataApp + view:Explore project-wide) so it can mint a
    // preview token, run its arbitrary metric queries, and use external
    // connections that an admin linked to the app. Mirrors canExplore: an
    // explicit decision to widen the embed beyond pre-built chart queries.
    canViewDataApps: z.boolean().optional(),
    // Pins tabs and the filter bar to the top while scrolling. Off by default.
    stickyHeader: z.boolean().optional(),
});

export type InteractivityOptions = z.infer<typeof InteractivityOptionsSchema>;

export type EmbedSelectedColorPalette = Pick<
    OrganizationColorPalette,
    'colors' | 'darkColors'
>;

export type EmbedDashboard = Dashboard &
    InteractivityOptions & {
        selectedPalette?: EmbedSelectedColorPalette | null;
    };

export const ChartInteractivityOptionsSchema = z.object({
    scopes: z.array(z.string()).optional(),
    canExportCsv: z.boolean().optional(),
    canExportImages: z.boolean().optional(),
    canViewUnderlyingData: z.boolean().optional(),
});

export type ChartInteractivityOptions = z.infer<
    typeof ChartInteractivityOptionsSchema
>;

export const EMBED_MAX_SOURCE_SPACE_UUIDS = 100;

export const EmbedSourceSpaceUuidsSchema = z
    .array(z.string().uuid())
    .max(EMBED_MAX_SOURCE_SPACE_UUIDS);

export const EMBED_MAX_WRITE_SPACE_UUIDS = 100;

export const EmbedWriteSpaceUuidsSchema = z
    .array(z.string().uuid())
    .min(1)
    .max(EMBED_MAX_WRITE_SPACE_UUIDS)
    .refine((uuids) => new Set(uuids).size === uuids.length, {
        message: 'writeSpaceUuids must not contain duplicates',
    });

export type EmbedWriteActions = {
    serviceAccountUserUuid?: string;
    userUuid?: string;
    /** @deprecated Use writeSpaceUuids. */
    spaceUuid?: string;
    /** Spaces the write actor may write to; the first is the default save target. */
    writeSpaceUuids?: string[];
    /** Extra spaces whose charts dashboards may reference; the write actor still needs view access. AI agent tokens may list only source spaces to read without writing. */
    sourceSpaceUuids?: string[];
    /** Use scopes instead of dashboard flags; AI additionally requires EmbedAiAgent. */
    permissionsMode?: 'default' | 'roles';
};

const EmbedWriteActionsObjectSchema = z.object({
    serviceAccountUserUuid: z.string().uuid().optional(),
    userUuid: z.string().uuid().optional(),
    spaceUuid: z.string().uuid().optional(),
    writeSpaceUuids: EmbedWriteSpaceUuidsSchema.optional(),
    sourceSpaceUuids: EmbedSourceSpaceUuidsSchema.optional(),
    permissionsMode: z.enum(['default', 'roles']).optional(),
});

export const EmbedWriteActionsSchema = EmbedWriteActionsObjectSchema.refine(
    ({ serviceAccountUserUuid, userUuid }) =>
        serviceAccountUserUuid !== undefined || userUuid !== undefined,
    {
        message:
            'Either serviceAccountUserUuid or userUuid is required for write actions',
    },
).refine(
    ({ spaceUuid, writeSpaceUuids }) =>
        spaceUuid === undefined || writeSpaceUuids === undefined,
    {
        message:
            'Use either writeSpaceUuids or the deprecated spaceUuid, not both',
    },
);

export type EmbedActor = EmbedWriteActions;

export const EmbedActorSchema: z.ZodType<EmbedActor> =
    EmbedWriteActionsSchema.strict();

export const normalizeEmbedJwt = (token: CreateEmbedJwt): CreateEmbedJwt => {
    if (token.actor !== undefined && token.writeActions !== undefined) {
        throw new ForbiddenError('Use either actor or writeActions, not both');
    }
    if (token.actor === undefined) return token;
    const { actor, ...rest } = token;
    return {
        ...rest,
        writeActions: EmbedActorSchema.parse(actor),
    };
};

/** Write spaces in token order; the first is the default save target. */
export const getEmbedWriteSpaceUuids = (
    writeActions:
        | Pick<EmbedWriteActions, 'spaceUuid' | 'writeSpaceUuids'>
        | undefined,
): string[] => {
    if (writeActions?.writeSpaceUuids !== undefined) {
        return writeActions.writeSpaceUuids;
    }
    return writeActions?.spaceUuid !== undefined
        ? [writeActions.spaceUuid]
        : [];
};

export const getEmbedDefaultWriteSpaceUuid = (
    writeActions:
        | Pick<EmbedWriteActions, 'spaceUuid' | 'writeSpaceUuids'>
        | undefined,
): string | undefined => getEmbedWriteSpaceUuids(writeActions)[0];

/** AI agent tokens that declare source spaces and no write spaces can only read. */
export const isEmbedReadOnlyAiAgentToken = (token: CreateEmbedJwt): boolean => {
    const { content, writeActions } = normalizeEmbedJwt(token);
    return (
        content.type === 'aiAgent' &&
        writeActions !== undefined &&
        getEmbedWriteSpaceUuids(writeActions).length === 0 &&
        writeActions.sourceSpaceUuids !== undefined
    );
};

/** Who owns the threads of an AI agent token: its shared owner id, else its viewer. */
export const getEmbedThreadOwnerIdentifier = (
    token: Pick<CreateEmbedJwt, 'content' | 'user'>,
): string | null =>
    (token.content.type === 'aiAgent' &&
        token.content.threadOwnershipIdentifier) ||
    token.user?.externalId ||
    null;

export type EmbedAiAgentActivity = 'full' | 'summary' | 'hidden';
export const EmbedAiAgentActivitySchema = z.enum(['full', 'summary', 'hidden']);

export const EmbedJwtSchema = z
    .object({
        userAttributes: z.record(z.string(), z.unknown()).optional(),
        usageAnalytics: z
            .object({ tenantAttribute: z.string() })
            .optional()
            .catch(undefined),
        user: z
            .object({
                externalId: z.string().nullish(),
                email: z.string().nullish(),
            })
            .optional(),
        content: z.union([
            z
                .object({
                    type: z.literal('dashboard'),
                    projectUuid: z.string().optional(),
                    dashboardUuid: z.string(),
                    isPreview: z.boolean().optional(),
                })
                .merge(InteractivityOptionsSchema),
            z
                .object({
                    type: z.literal('dashboard'),
                    projectUuid: z.string().optional(),
                    dashboardSlug: z.string(),
                    isPreview: z.boolean().optional(),
                })
                .merge(InteractivityOptionsSchema),
            z
                .object({
                    type: z.literal('chart'),
                    projectUuid: z.string().optional(),
                    contentId: z.string(),
                    isPreview: z.boolean().optional(),
                })
                .merge(ChartInteractivityOptionsSchema),
            z.object({
                type: z.literal('dataApp'),
                projectUuid: z.string().optional(),
                appUuid: z.string(),
                isPreview: z.boolean().optional(),
            }),
            z.object({
                type: z.literal('aiAgent'),
                projectUuid: z.string().optional(),
                agentUuid: z.string(),
                canExplore: z.boolean().optional(),
                canViewDebugInfo: z.boolean().optional(),
                agentActivity: EmbedAiAgentActivitySchema.optional(),
                threadOwnershipIdentifier: z.string().optional(),
            }),
            z.object({
                type: z.literal('metricsCatalog'),
                projectUuid: z.string().optional(),
                canExplore: z.boolean().optional(),
            }),
            z.object({
                type: z.literal('apiAccess'),
                projectUuid: z.string().optional(),
                serviceAccountUserUuid: z.string().uuid(),
            }),
        ]),
        actor: EmbedActorSchema.optional(),
        writeActions: EmbedWriteActionsSchema.optional(),
        iat: z.number().optional(),
        exp: z.number(),
    })
    .refine(
        ({ actor, writeActions }) =>
            actor === undefined || writeActions === undefined,
        {
            message: 'Use either actor or writeActions, not both',
        },
    )
    .describe(
        'Configuration file for generating a CSV file from a query with metrics and dimensions',
    );

export type EmbedJwt = z.infer<typeof EmbedJwtSchema>;

// Note: we can't extend zod types since tsoa doesn't support it
export type CommonEmbedJwtContent = {
    type: 'dashboard';
    projectUuid?: string;
    isPreview?: boolean;
    dashboardFiltersInteractivity?: {
        enabled: FilterInteractivityValues | boolean;
        allowedFilters?: string[] | null;
        // Should the filters be rendered hidden or visible in the UI
        hidden?: boolean;
        // Lets embed viewers add their own temporary filters via the filter bar.
        // Only effective when filter interactivity is enabled.
        canAddFilters?: boolean;
    };
    parameterInteractivity?: {
        enabled: boolean;
        // Parameters the viewer may change; omitted or null allows all
        allowedParameters?: string[] | null;
        // Apply the parameters but don't show them to the viewer
        hidden?: boolean | null;
        // Values applied on render, over the dashboard's saved values
        values?: ParametersValuesMap | null;
    };
    canExportCsv?: boolean;
    canExportDashboardCsv?: boolean;
    canExportImages?: boolean;
    canDateZoom?: boolean;
    canExportPagePdf?: boolean;
    canExplore?: boolean;
    canViewUnderlyingData?: boolean;
    canViewDataApps?: boolean;
    stickyHeader?: boolean;
};

type CommonChartEmbedJwtContent = {
    type: 'chart';
    projectUuid?: string;
    isPreview?: boolean;
    scopes?: string[];
    dashboardFiltersInteractivity?: undefined;
    parameterInteractivity?: undefined;
    canExportCsv?: boolean;
    canExportImages?: boolean;
    canViewUnderlyingData?: boolean;
};

type EmbedJwtContentDashboardUuid = CommonEmbedJwtContent & {
    dashboardUuid: string;
};

type EmbedJwtContentDashboardSlug = CommonEmbedJwtContent & {
    dashboardSlug: string;
};

export type EmbedJwtContentChart = CommonChartEmbedJwtContent & {
    contentId: string;
};

// A standalone data app embed: the JWT names a single app and self-authorizes
// it (no dashboard). v1 carries no interactivity flags — filters/export are out
// of scope. `dashboardFiltersInteractivity`/`parameterInteractivity` are typed
// as `undefined` so the shared `fromJwt` reads stay assignable (matches chart).
type CommonDataAppEmbedJwtContent = {
    type: 'dataApp';
    projectUuid?: string;
    isPreview?: boolean;
    dashboardFiltersInteractivity?: undefined;
    parameterInteractivity?: undefined;
};

export type EmbedJwtContentDataApp = CommonDataAppEmbedJwtContent & {
    appUuid: string;
};

export type EmbedJwtContentAiAgent = {
    type: 'aiAgent';
    projectUuid?: string;
    agentUuid: string;
    canExplore?: boolean;
    /** Shows agent debug information. Ignored in roles mode, where view:EmbedAiAgentDebug decides. */
    canViewDebugInfo?: boolean;
    /** Defaults to full. Hidden turns save the final reply. Tool and reasoning data still reach the browser. */
    agentActivity?: EmbedAiAgentActivity;
    /** Owns the threads started with this token instead of user.externalId. Tokens that share it share those threads. */
    threadOwnershipIdentifier?: string;
};

export type EmbedJwtContentMetricsCatalog = {
    type: 'metricsCatalog';
    projectUuid?: string;
    canExplore?: boolean;
};

export type EmbedJwtContentApiAccess = {
    type: 'apiAccess';
    projectUuid?: string;
    serviceAccountUserUuid: string;
};

export type CreateEmbedJwt = {
    content:
        | EmbedJwtContentDashboardUuid
        | EmbedJwtContentDashboardSlug
        | EmbedJwtContentChart
        | EmbedJwtContentDataApp
        | EmbedJwtContentAiAgent
        | EmbedJwtContentMetricsCatalog
        | EmbedJwtContentApiAccess;
    actor?: EmbedActor;
    writeActions?: EmbedWriteActions;
    userAttributes?: { [key: string]: string };
    /** Opt in to reporting one signed user attribute as a tenant identifier. */
    usageAnalytics?: { tenantAttribute: string };
    user?: {
        email?: string;
        /** Must be unique per viewer within the organization: it owns the embedded AI agent threads that viewer starts, unless the token sets content.threadOwnershipIdentifier. */
        externalId?: string;
    };
    expiresIn?: string;
    iat?: number;
    exp?: number;
};

export function isDashboardUuidContent(
    content: CreateEmbedJwt['content'],
): content is EmbedJwtContentDashboardUuid {
    return content.type === 'dashboard' && 'dashboardUuid' in content;
}

export function isDashboardSlugContent(
    content: CreateEmbedJwt['content'],
): content is EmbedJwtContentDashboardSlug {
    return content.type === 'dashboard' && 'dashboardSlug' in content;
}

export function isChartContent(
    content: CreateEmbedJwt['content'],
): content is EmbedJwtContentChart {
    return content.type === 'chart';
}

export function isAiAgentContent(
    content: CreateEmbedJwt['content'],
): content is EmbedJwtContentAiAgent {
    return content.type === 'aiAgent';
}

export function isDashboardContent(
    content: CreateEmbedJwt['content'] | EmbedContent,
): content is EmbedJwtContentDashboardUuid | EmbedJwtContentDashboardSlug {
    return content.type === 'dashboard';
}

export type EmbedUrl = {
    url: string;
};

// allows for backwards compatibility with old filter interactivity boolean values
export function getFilterInteractivityValue(
    enabled: DashboardFilterInteractivityOptions['enabled'],
) {
    if (typeof enabled === 'boolean') {
        return enabled
            ? FilterInteractivityValues.all
            : FilterInteractivityValues.none;
    }

    return enabled;
}

export function isFilterInteractivityEnabled(
    filterInteractivityOptions?: DashboardFilterInteractivityOptions,
) {
    if (!filterInteractivityOptions) return false;

    const filterInteractivityValue = getFilterInteractivityValue(
        filterInteractivityOptions.enabled,
    );

    switch (filterInteractivityValue) {
        case FilterInteractivityValues.some:
            return (
                filterInteractivityOptions.allowedFilters &&
                filterInteractivityOptions.allowedFilters.length > 0
            );
        case FilterInteractivityValues.all:
            return true;
        case FilterInteractivityValues.none:
            return false;
        default:
            return assertUnreachable(
                filterInteractivityValue,
                `Unknown FilterInteractivityValue ${filterInteractivityValue}`,
            );
    }
}

export function canAddDashboardFiltersInEmbed(
    filterInteractivityOptions?: DashboardFilterInteractivityOptions,
): boolean {
    return (
        !!isFilterInteractivityEnabled(filterInteractivityOptions) &&
        filterInteractivityOptions?.canAddFilters === true
    );
}

export function isParameterInteractivityEnabled(
    parameterInteractivityOptions?: ParameterInteractivityOptions,
): boolean {
    return parameterInteractivityOptions?.enabled ?? false;
}

/** Whether the embed viewer sees the parameters (they may still apply while hidden) */
export function isParameterInteractivityVisible(
    parameterInteractivityOptions?: ParameterInteractivityOptions,
): boolean {
    return (
        isParameterInteractivityEnabled(parameterInteractivityOptions) &&
        parameterInteractivityOptions?.hidden !== true
    );
}

/** Whether the embed viewer may change this parameter */
export function isParameterAllowedInEmbed(
    parameterInteractivityOptions: ParameterInteractivityOptions | undefined,
    parameterName: string,
): boolean {
    if (!isParameterInteractivityEnabled(parameterInteractivityOptions)) {
        return false;
    }
    // No list means every parameter
    return (
        parameterInteractivityOptions?.allowedParameters?.includes(
            parameterName,
        ) ?? true
    );
}

/** Whether an embed viewer is kept from a parameter control: it sets a parameter they may not change */
export function isParameterControlLockedInEmbed(
    parameterInteractivityOptions: ParameterInteractivityOptions | undefined,
    control: Pick<DashboardParameterControl, 'parameters'>,
): boolean {
    return Object.keys(control.parameters).some(
        (name) =>
            !isParameterAllowedInEmbed(parameterInteractivityOptions, name),
    );
}

/**
 * The parameters an embed request runs with: the token's values, then the
 * viewer's values for the parameters they may change.
 */
export function getEmbedParameterValues(
    parameterInteractivityOptions: ParameterInteractivityOptions | undefined,
    viewerParameters: ParametersValuesMap | undefined,
): ParametersValuesMap {
    const viewerValues = Object.entries(viewerParameters ?? {}).filter(
        ([name]) =>
            isParameterAllowedInEmbed(parameterInteractivityOptions, name),
    );
    return {
        ...parameterInteractivityOptions?.values,
        ...Object.fromEntries(viewerValues),
    };
}

/**
 * Whether an embed viewer's own per-tile parameter resolution can be trusted:
 * only when they may change every parameter.
 */
export function canEmbedViewerResolveTileParameters(
    parameterInteractivityOptions: ParameterInteractivityOptions | undefined,
): boolean {
    const allowed = parameterInteractivityOptions?.allowedParameters;
    return (
        isParameterInteractivityEnabled(parameterInteractivityOptions) &&
        (allowed === undefined || allowed === null)
    );
}

/**
 * The viewer's per-tile exclusions, trusted only when they may change every
 * parameter. Otherwise the server resolves each tile from the saved controls,
 * so a viewer can't drop a value the token fixes.
 */
export function getEmbedExcludedParameterKeys(
    parameterInteractivityOptions: ParameterInteractivityOptions | undefined,
    excludedParameterKeys: string[] | undefined,
): string[] | undefined {
    return canEmbedViewerResolveTileParameters(parameterInteractivityOptions)
        ? excludedParameterKeys
        : undefined;
}

type EmbedExportTileParameters = Record<
    string,
    { parameters: ParametersValuesMap; excludedParameterKeys: string[] }
>;

/**
 * The per-tile values an embed export renders with: as sent when the viewer
 * may change every parameter, else only the values they may change and no
 * exclusions, and nothing without parameter interactivity.
 */
export function getEmbedExportTileParameters(
    parameterInteractivityOptions: ParameterInteractivityOptions | undefined,
    tileParameters: EmbedExportTileParameters,
): EmbedExportTileParameters | undefined {
    if (!isParameterInteractivityEnabled(parameterInteractivityOptions))
        return undefined;
    if (canEmbedViewerResolveTileParameters(parameterInteractivityOptions))
        return tileParameters;
    return Object.fromEntries(
        Object.entries(tileParameters).map(([tileUuid, tile]) => [
            tileUuid,
            {
                parameters: Object.fromEntries(
                    Object.entries(tile.parameters).filter(([name]) =>
                        isParameterAllowedInEmbed(
                            parameterInteractivityOptions,
                            name,
                        ),
                    ),
                ),
                excludedParameterKeys: [],
            },
        ]),
    );
}
