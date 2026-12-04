import {
    assertUnreachable,
    getDocumentUrl,
    getPageContentRef,
    isTabularThreadFileName,
    type AiPromptContextItem,
} from '@lightdash/common';
import { IconWindowMaximize, type Icon } from '@tabler/icons-react';
import { type FC, type MouseEvent } from 'react';
import { TableIcon } from '../../../../../components/common/ContentIcons';
import { dataAppHref } from '../../../../../features/apps/utils/appUrls';
import { elementRefChipLabel } from '../../../../../features/apps/utils/elementRefs';
import useIsEmbedded from '../../../../providers/Embed/useIsEmbedded';
import { useEmbedAiAgentDashboardOpener } from '../../hooks/useEmbedAiAgentDashboardOpener';
import { useIsAiAgentNavigationDisabled } from '../../hooks/useIsAiAgentNavigationDisabled';
import { ContentReferenceLink } from '../ChatElements/ContentReferenceLink';
import {
    getComposerChartContextItemLabel,
    getDataAppContextItemLabel,
    getPromptContextItemHref,
    getSqlChartContextItemLabel,
    getThemeContextItemLabel,
} from '../ChatElements/contentReferenceUtils';
import { ThreadImageReference } from '../ChatElements/ThreadImageReference';
import {
    isPlainLeftClick,
    useDataAppPreviewLink,
} from '../ChatElements/useDataAppPreviewLink';
import { useAiThreadChartEdit } from '../ThreadChartEditor/useAiThreadChartEdit';
import { PinnedReviewEntityCard } from './PinnedReviewEntityCard';

// The sent thread message the chip belongs to; lets a data app chip open the
// in-thread preview panel. Null on pre-send surfaces (no message yet).
export type PinnedContextPreviewScope = {
    messageUuid: string;
    threadUuid: string;
    agentUuid: string;
};

type Props = {
    item: AiPromptContextItem;
    projectUuid: string;
    previewScope: PinnedContextPreviewScope | null;
};

type ItemMeta = {
    kind:
        | 'thread'
        | 'file'
        | 'repository'
        | 'external_source'
        | 'thread_file'
        | 'data_app_element'
        | 'composer_node';
    label: string;
    href: string | null;
    icon?: Icon;
};

const getItemMeta = (
    item: Extract<
        AiPromptContextItem,
        {
            type:
                | 'thread'
                | 'file'
                | 'repository'
                | 'external_source'
                | 'thread_file'
                | 'data_app_element'
                | 'composer_node';
        }
    >,
): ItemMeta => {
    switch (item.type) {
        // A pinned thread can live in another project, so there is no
        // reliable in-project URL to offer.
        case 'thread':
            return {
                kind: 'thread',
                label: item.displayName ?? 'Conversation',
                href: null,
            };
        case 'file':
            return { kind: 'file', label: item.path, href: null };
        case 'repository':
            return { kind: 'repository', label: item.fullName, href: null };
        case 'external_source':
            return {
                kind: 'external_source',
                label: item.displayName,
                href: null,
            };
        // No download route by design; the file is read through the agent.
        case 'thread_file':
            return {
                kind: 'thread_file',
                label: item.fileName,
                href: null,
                icon: isTabularThreadFileName(item.fileName)
                    ? TableIcon
                    : undefined,
            };
        // The app's source is not browsable from the thread, so no link.
        case 'data_app_element':
            return {
                kind: 'data_app_element',
                label: elementRefChipLabel(item),
                href: null,
            };
        // The node lives in a thread artifact, so no link.
        case 'composer_node':
            return { kind: 'composer_node', label: item.title, href: null };
        default:
            return assertUnreachable(item, 'Unknown AiPromptContextItem type');
    }
};

// Opens the in-place chart editor when the host provides one; the href keeps
// modified clicks (new tab) working.
const PinnedChartCard: FC<{
    item: Extract<AiPromptContextItem, { type: 'chart' }>;
    projectUuid: string;
}> = ({ item, projectUuid }) => {
    const openChartEditor = useAiThreadChartEdit();
    const isEmbed = useIsEmbedded();
    const handleClick = openChartEditor
        ? (e: MouseEvent<HTMLAnchorElement>) => {
              if (!isPlainLeftClick(e)) return;
              e.preventDefault();
              openChartEditor(item.chartUuid);
          }
        : undefined;

    // The full app is unreachable from an embed, so the chip is a static
    // reference there.
    if (isEmbed) {
        return (
            <ContentReferenceLink
                kind="chart"
                chartKind={item.chartKind ?? undefined}
                showArrow={false}
            >
                {item.displayName ?? 'Chart'}
            </ContentReferenceLink>
        );
    }

    return (
        <ContentReferenceLink
            kind="chart"
            chartKind={item.chartKind ?? undefined}
            rel="noreferrer"
            to={`/projects/${projectUuid}/saved/${item.chartUuid}`}
            target="_blank"
            onClick={handleClick}
            showArrow
            trailingIcon={handleClick ? IconWindowMaximize : undefined}
        >
            {item.displayName ?? 'Chart'}
        </ContentReferenceLink>
    );
};

const PinnedDashboardCard: FC<{
    item: Extract<AiPromptContextItem, { type: 'dashboard' }>;
    projectUuid: string;
}> = ({ item, projectUuid }) => {
    const openEmbedDashboard = useEmbedAiAgentDashboardOpener(projectUuid);
    const navigationDisabled = useIsAiAgentNavigationDisabled();
    const label = item.displayName ?? 'Dashboard';

    if (navigationDisabled) {
        return (
            <ContentReferenceLink kind="dashboard" showArrow={false}>
                {label}
            </ContentReferenceLink>
        );
    }

    if (openEmbedDashboard) {
        return (
            <ContentReferenceLink
                kind="dashboard"
                onClick={() => openEmbedDashboard(item.dashboardUuid, null)}
                showArrow
            >
                {label}
            </ContentReferenceLink>
        );
    }

    return (
        <ContentReferenceLink
            kind="dashboard"
            rel="noreferrer"
            to={`/projects/${projectUuid}/dashboards/${item.dashboardUuid}`}
            target="_blank"
            showArrow
        >
            {label}
        </ContentReferenceLink>
    );
};

const PinnedDataAppCard: FC<{
    item: Extract<AiPromptContextItem, { type: 'data_app' }>;
    projectUuid: string;
    previewScope: PinnedContextPreviewScope | null;
}> = ({ item, projectUuid, previewScope }) => {
    const { isActive, onClick } = useDataAppPreviewLink(
        item.appUuid,
        previewScope ? { ...previewScope, projectUuid } : null,
    );

    return (
        <ContentReferenceLink
            kind="data_app"
            rel="noreferrer"
            to={dataAppHref(projectUuid, item.appUuid)}
            target="_blank"
            onClick={onClick}
            data-app-active={isActive || undefined}
            showArrow
        >
            {getDataAppContextItemLabel(item)}
        </ContentReferenceLink>
    );
};

export const PinnedContextCard: FC<Props> = ({
    item,
    projectUuid,
    previewScope,
}) => {
    switch (item.type) {
        case 'chart':
            return <PinnedChartCard item={item} projectUuid={projectUuid} />;
        case 'dashboard':
            return (
                <PinnedDashboardCard item={item} projectUuid={projectUuid} />
            );
        case 'thread':
        case 'file':
        case 'repository':
        case 'external_source':
        case 'thread_file':
        case 'data_app_element':
        case 'composer_node': {
            const meta = getItemMeta(item);
            return (
                <ContentReferenceLink
                    kind={meta.kind}
                    icon={meta.icon}
                    rel="noreferrer"
                    to={meta.href ?? undefined}
                    target={meta.href ? '_blank' : undefined}
                    showArrow={meta.href !== null}
                >
                    {meta.label}
                </ContentReferenceLink>
            );
        }
        case 'thread_image':
            return <ThreadImageReference item={item} />;
        case 'data_app':
            return (
                <PinnedDataAppCard
                    item={item}
                    projectUuid={projectUuid}
                    previewScope={previewScope}
                />
            );
        case 'document':
            return (
                <ContentReferenceLink
                    kind="document"
                    rel="noreferrer"
                    to={getDocumentUrl(
                        projectUuid,
                        item.documentUuid,
                        item.documentSlug ?? undefined,
                    )}
                    target="_blank"
                >
                    {item.displayName ?? item.documentSlug ?? 'Document'}
                </ContentReferenceLink>
            );
        case 'sql_chart': {
            const href = getPromptContextItemHref(item, projectUuid);
            return (
                <ContentReferenceLink
                    kind="sql_chart"
                    rel="noreferrer"
                    to={href ?? undefined}
                    target={href ? '_blank' : undefined}
                    showArrow={href !== null}
                >
                    {getSqlChartContextItemLabel(item)}
                </ContentReferenceLink>
            );
        }
        case 'composer_chart':
            return (
                <ContentReferenceLink kind="composer_chart" showArrow={false}>
                    {getComposerChartContextItemLabel(item)}
                </ContentReferenceLink>
            );
        case 'pull_request':
        case 'proposed_change':
        case 'review_finding':
        case 'preview_environment':
            return <PinnedReviewEntityCard item={item} />;
        // System-only: written by the thread restore, rendered as a build card.
        case 'data_app_restore':
            return null;
        case 'page':
            return (
                <ContentReferenceLink
                    kind={getPageContentRef(item.path)?.type ?? 'page'}
                    showArrow={false}
                >
                    {item.title || item.path}
                </ContentReferenceLink>
            );
        case 'semantic_model':
            return (
                <ContentReferenceLink kind="semantic_model" showArrow={false}>
                    {item.fieldName
                        ? `${item.modelName} / ${item.fieldName.replace(`${item.modelName}_`, '')}`
                        : item.modelName}
                </ContentReferenceLink>
            );
        case 'design':
            return (
                <ContentReferenceLink kind="design" showArrow={false}>
                    {getThemeContextItemLabel(item)}
                </ContentReferenceLink>
            );
        case 'skill':
            return (
                <ContentReferenceLink kind="skill" showArrow={false}>
                    {`/${item.name}`}
                </ContentReferenceLink>
            );
        default:
            return assertUnreachable(item, 'Unknown AiPromptContextItem type');
    }
};
