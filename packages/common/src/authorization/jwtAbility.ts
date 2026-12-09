import { subject, type AbilityBuilder } from '@casl/ability';
import { flow } from 'es-toolkit/compat';
import { isChartContent, isDashboardContent, type CreateEmbedJwt } from '../ee';
import type { EmbedContent, OssEmbed } from '../types/auth';
import assertUnreachable from '../utils/assertUnreachable';
import type { CaslSubjectNames, MemberAbility } from './types';

type EmbeddedAbilityBuilderPayload = {
    embedUser: CreateEmbedJwt;
    content: EmbedContent;
    embed: OssEmbed;
    builder: Pick<AbilityBuilder<MemberAbility>, 'can' | 'build'>;
    externalId: string;
};

type EmbeddedAbilityBuilder = (
    options: EmbeddedAbilityBuilderPayload,
) => EmbeddedAbilityBuilderPayload;

const canViewEmbedScope = (
    resource: CaslSubjectNames,
    builder: EmbeddedAbilityBuilderPayload['builder'],
    embed: OssEmbed,
): boolean =>
    builder.build().can(
        'view',
        subject(resource, {
            organizationUuid: embed.organization.organizationUuid,
            projectUuid: embed.projectUuid,
        }),
    );

const dashboardAbilities: EmbeddedAbilityBuilder = ({
    embedUser,
    content,
    embed,
    externalId,
    builder,
}) => {
    const { organization } = embed;
    const { can } = builder;
    const useJwtPermissions =
        embedUser.writeActions?.permissionsMode !== 'roles';

    can('view', 'Dashboard', {
        dashboardUuid: content.dashboardUuid,
        organizationUuid: organization.organizationUuid,
    });

    if (
        embedUser.content.type === 'dashboard' &&
        ((useJwtPermissions && embedUser.content.canDateZoom) ||
            canViewEmbedScope('EmbedDateZoom', builder, embed))
    ) {
        can('view', 'Dashboard', {
            dateZoom: true,
            organizationUuid: organization.organizationUuid,
        });
    }

    can('view', 'SavedChart', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });

    can('view', 'Project', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });

    // Data app access permits metric queries and admin-linked external connections.
    // Queries remain filtered by the JWT's user attributes via getFilteredExplore.
    if (
        embedUser.content.type === 'dashboard' &&
        ((useJwtPermissions && embedUser.content.canViewDataApps) ||
            canViewEmbedScope('EmbedDataApps', builder, embed))
    ) {
        can('view', 'Explore', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });

        can('view', 'DataApp', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });
    }

    return { embedUser, content, embed, builder, externalId };
};

const chartAbilities: EmbeddedAbilityBuilder = ({
    embedUser,
    content,
    embed,
    externalId,
    builder,
}) => {
    const { organization } = embed;
    const { can } = builder;

    can('view', 'SavedChart', {
        access: {
            $elemMatch: {
                chartUuid: content.chartUuids[0],
            },
        },
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });

    can('view', 'Explore', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
        exploreNames: { $all: content.explores },
    });

    can('view', 'Project', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
        exploreNames: { $all: content.explores },
    });

    return { embedUser, content, embed, builder, externalId };
};

const dataAppAbilities: EmbeddedAbilityBuilder = ({
    embedUser,
    content,
    embed,
    externalId,
    builder,
}) => {
    const { organization } = embed;
    const { can } = builder;

    can('view', 'Project', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });

    // A standalone data app runs arbitrary metric queries against any explore
    // in the project. The Explore grant MUST be unconstrained (no exploreNames)
    // — a scoped grant would 403 queries the app legitimately needs. Rows are
    // still filtered at query time by the JWT's user attributes. The app may
    // also use admin-linked external connections, matching canViewDataApps.
    can('view', 'Explore', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });

    // Only the saved charts the app links, resolved when the token is read.
    if (content.chartUuids.length > 0) {
        can('view', 'SavedChart', {
            access: {
                $elemMatch: { chartUuid: { $in: content.chartUuids } },
            },
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });
    }

    // Scope to the named app (defense in depth): the preview-token mint checks
    // view:DataApp with metadata.appUuid, so this grant authorizes ONLY this
    // app — a JWT for app A cannot pass the check for app B.
    can('view', 'DataApp', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
        'metadata.appUuid': content.appUuid,
    });

    return { embedUser, content, embed, builder, externalId };
};

const aiAgentAbilities: EmbeddedAbilityBuilder = ({
    embedUser,
    content,
    embed,
    externalId,
    builder,
}) => {
    const { organization } = embed;
    const { can } = builder;

    can('view', 'Project', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });

    if (
        embedUser.content.type === 'aiAgent' &&
        (embedUser.content.canExplore ||
            canViewEmbedScope('EmbedExplore', builder, embed))
    ) {
        can('view', 'Explore', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });
    }

    if (
        embedUser.content.type === 'aiAgent' &&
        embedUser.writeActions?.permissionsMode !== 'roles' &&
        embedUser.content.canViewDebugInfo === true
    ) {
        can('view', 'EmbedAiAgentDebug', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });
    }

    if (canViewEmbedScope('EmbedCsvExport', builder, embed)) {
        can('view', 'JobStatus', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
            createdByUserUuid: externalId,
        });
    }

    return { embedUser, content, embed, builder, externalId };
};

const metricsCatalogAbilities: EmbeddedAbilityBuilder = ({
    embedUser,
    content,
    embed,
    externalId,
    builder,
}) => {
    const { organization } = embed;
    const { can } = builder;

    can('view', 'Project', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });
    can('view', 'Tags', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });
    can('view', 'SpotlightTableConfig', {
        organizationUuid: organization.organizationUuid,
        projectUuid: embed.projectUuid,
    });

    if (
        embedUser.content.type === 'metricsCatalog' &&
        (embedUser.content.canExplore ||
            canViewEmbedScope('EmbedExplore', builder, embed))
    ) {
        can('view', 'Explore', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });

        // Unsaved explore results export like a chart in edit mode.
        if (canViewEmbedScope('EmbedImageExport', builder, embed)) {
            can('export', 'SavedChart', {
                organizationUuid: organization.organizationUuid,
                type: 'images',
            });
        }
        if (canViewEmbedScope('EmbedCsvExport', builder, embed)) {
            can('export', 'SavedChart', {
                organizationUuid: organization.organizationUuid,
                type: 'csv',
            });
            can('view', 'JobStatus', {
                organizationUuid: organization.organizationUuid,
                projectUuid: embed.projectUuid,
                createdByUserUuid: externalId,
            });
        }
    }

    return { embedUser, content, embed, builder, externalId };
};

const exploreAbilities: EmbeddedAbilityBuilder = ({
    embedUser,
    content,
    embed,
    externalId,
    builder,
}) => {
    const { content: permissions } = embedUser;
    const { organization } = embed;
    const { can } = builder;
    const useJwtPermissions =
        !isDashboardContent(permissions) ||
        embedUser.writeActions?.permissionsMode !== 'roles';

    const canExplore =
        (useJwtPermissions &&
            'canExplore' in permissions &&
            permissions.canExplore) ||
        canViewEmbedScope('EmbedExplore', builder, embed);
    const canViewUnderlyingData =
        (useJwtPermissions &&
            'canViewUnderlyingData' in permissions &&
            permissions.canViewUnderlyingData) ||
        canViewEmbedScope('EmbedUnderlyingData', builder, embed);

    if (canExplore || canViewUnderlyingData) {
        can('view', 'UnderlyingData', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });
    }

    if (canExplore) {
        can('view', 'Explore', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
        });
    }

    return { embedUser, content, embed, externalId, builder };
};

const exportAbilities: EmbeddedAbilityBuilder = ({
    embedUser,
    content,
    embed,
    externalId,
    builder,
}) => {
    const { content: permissions } = embedUser;
    const { organization } = embed;
    const { can } = builder;
    const useJwtPermissions =
        !isDashboardContent(permissions) ||
        embedUser.writeActions?.permissionsMode !== 'roles';

    if (!isDashboardContent(permissions) && !isChartContent(permissions)) {
        return { embedUser, content, embed, externalId, builder };
    }

    const subjectType: 'Dashboard' | 'SavedChart' =
        content.type === 'dashboard' ? 'Dashboard' : 'SavedChart';

    const canExportImages =
        (useJwtPermissions && permissions.canExportImages) ||
        canViewEmbedScope('EmbedImageExport', builder, embed);
    if (canExportImages && subjectType === 'SavedChart') {
        can('export', 'SavedChart', {
            organizationUuid: organization.organizationUuid,
            type: 'images',
        });
    }

    // Common abilities for both dashboard and chart
    if (
        (useJwtPermissions && permissions.canExportCsv) ||
        canViewEmbedScope('EmbedCsvExport', builder, embed)
    ) {
        can('export', subjectType, {
            organizationUuid: organization.organizationUuid,
            type: 'csv',
        });
        can('view', 'JobStatus', {
            organizationUuid: organization.organizationUuid,
            projectUuid: embed.projectUuid,
            createdByUserUuid: externalId,
        });
    }
    // Dashboard specific abilities
    if (isDashboardContent(embedUser.content)) {
        if (canExportImages) {
            can('export', 'Dashboard', {
                organizationUuid: organization.organizationUuid,
                type: 'images',
                'metadata.dashboardUuid': content.dashboardUuid,
            });
            can('view', 'JobStatus', {
                organizationUuid: organization.organizationUuid,
                projectUuid: embed.projectUuid,
                createdByUserUuid: externalId,
            });
        }

        if (
            // Unset means enabled, matching the embed dashboard's default.
            (useJwtPermissions &&
                embedUser.content.canExportPagePdf !== false) ||
            canViewEmbedScope('EmbedPagePdfExport', builder, embed)
        ) {
            can('export', 'Dashboard', {
                organizationUuid: organization.organizationUuid,
                type: 'pdf',
                'metadata.dashboardUuid': content.dashboardUuid,
            });
            can('view', 'JobStatus', {
                organizationUuid: organization.organizationUuid,
                projectUuid: embed.projectUuid,
                createdByUserUuid: externalId,
            });
        }

        // Dashboard-level "Export all", scoped to the token's dashboard; the
        // JobStatus grant lets the embed poll the async export job it created.
        if (
            (useJwtPermissions && embedUser.content.canExportDashboardCsv) ||
            canViewEmbedScope('EmbedDashboardCsvExport', builder, embed)
        ) {
            can('manage', 'ExportCsv', {
                organizationUuid: organization.organizationUuid,
                projectUuid: embed.projectUuid,
                'metadata.dashboardUuid': content.dashboardUuid,
            });
            can('view', 'JobStatus', {
                organizationUuid: organization.organizationUuid,
                projectUuid: embed.projectUuid,
                createdByUserUuid: externalId,
            });
        }
    }

    return { embedUser, content, embed, externalId, builder };
};

const dashboardTypeAbilities = [
    dashboardAbilities,
    exportAbilities,
    exploreAbilities,
];

const chartTypeAbilities = [chartAbilities, exportAbilities, exploreAbilities];

const dataAppTypeAbilities = [dataAppAbilities];

const aiAgentTypeAbilities = [aiAgentAbilities];

const metricsCatalogTypeAbilities = [metricsCatalogAbilities];

const getEmbeddedAbilitiesForType = (
    type: EmbedContent['type'],
): EmbeddedAbilityBuilder[] => {
    switch (type) {
        case 'chart':
            return chartTypeAbilities;
        case 'dataApp':
            return dataAppTypeAbilities;
        case 'aiAgent':
            return aiAgentTypeAbilities;
        case 'metricsCatalog':
            return metricsCatalogTypeAbilities;
        case 'apiAccess':
            return [];
        case 'dashboard':
            return dashboardTypeAbilities;
        default:
            return assertUnreachable(
                type,
                `Unknown embed content type: ${type}`,
            );
    }
};

export function applyEmbeddedAbility(
    embedUser: CreateEmbedJwt,
    content: EmbedContent,
    embed: OssEmbed,
    externalId: string,
    builder: AbilityBuilder<MemberAbility>,
) {
    if (!content) {
        throw new Error('Content is required');
    }

    const applyAbilities = flow(getEmbeddedAbilitiesForType(content.type));

    applyAbilities({
        embedUser,
        content,
        embed,
        externalId,
        builder,
    });
}
