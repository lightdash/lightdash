import {
    friendlyName,
    InlineErrorType,
    isSummaryExploreError,
    type SummaryExplore,
    ExploreType,
} from '@lightdash/common';
import {
    Anchor,
    Badge,
    Box,
    Highlight,
    Group,
    HoverCard,
    NavLink,
    Paper,
    Stack,
    Tooltip,
} from '@mantine/core';
import { useToggle } from '@mantine/hooks';
import { IconAlertTriangle, IconInfoCircle } from '@tabler/icons-react';
import React from 'react';
import useIsEmbedded from '../../../ee/providers/Embed/useIsEmbedded';
import { getExploreIcon } from '../../../features/externalSources/utils/exploreIcons';
import { type ListedExplore } from '../../../hooks/useExplores';
import ConnectionBadge from '../../common/ConnectionBadge';
import MantineIcon from '../../common/MantineIcon';
import { TableItemDetailPreview } from '../ExploreTree/TableTree/ItemDetailPreview';
import WarningsHoverCardContent from '../WarningsHoverCardContent';

/**
 * Walkthrough result for create:VirtualView: the new table in the explore
 * list, where the docs say it appears.
 */
const virtualViewTourProps = {
    'data-tour-scope': 'create:VirtualView',
    'data-tour-step': '1',
    'data-tour-route': '/projects/:projectUuid/tables',
    'data-tour-label': 'The virtual view is a table now',
    'data-tour-docs': 'semantic-layer/virtual-views.mdx#intro:1',
    'data-tour-return': 'none',
    'data-tour-resultdocs':
        'semantic-layer/virtual-views.mdx#create-a-virtual-view:p2:1-2',
};

const getPreAggregateSource = (explore: SummaryExplore) =>
    'preAggregateSource' in explore ? explore.preAggregateSource : undefined;

type ExploreNavLinkProps = {
    explore: ListedExplore;
    connectionName: string | null;
    query?: string;
    /** The person is looking at their own unpublished version of this table. Never true in an embed, which has no development view. */
    isInDevelopment: boolean;
    onClick: () => void;
};

const ExploreNavLink: React.FC<ExploreNavLinkProps> = ({
    explore,
    connectionName,
    query,
    isInDevelopment,
    onClick,
}: ExploreNavLinkProps) => {
    const [isHover, toggleHover] = useToggle();
    const isEmbedded = useIsEmbedded();

    const isError = isSummaryExploreError(explore);
    const warnings =
        !isError && 'warnings' in explore ? (explore.warnings ?? []) : [];
    const hasWarnings = warnings.length > 0;
    const needsHoverCard = isError || hasWarnings;

    // Error-specific values
    const showNoDimensionsIcon =
        isError &&
        explore.errors.every(
            (error) => error.type === InlineErrorType.NO_DIMENSIONS_FOUND,
        );
    const preAggregateSource = getPreAggregateSource(explore);
    const displayLabel =
        explore.type === 'pre_aggregate' && preAggregateSource
            ? friendlyName(preAggregateSource.preAggregateName)
            : explore.label;
    const listLabel = explore.listLabel ?? displayLabel;
    const displayDescription =
        explore.type === 'pre_aggregate' && preAggregateSource
            ? `Pre-aggregate for ${preAggregateSource.sourceExploreName}`
            : explore.description;

    const normalizedQuery = query?.trim().toLowerCase() ?? '';
    const showUnderlyingName =
        normalizedQuery !== '' &&
        explore.name !== displayLabel &&
        explore.name.toLowerCase().includes(normalizedQuery) &&
        !displayLabel.toLowerCase().includes(normalizedQuery);

    // Determine rightSection
    let rightSection;
    if (isError) {
        rightSection =
            showNoDimensionsIcon && !isEmbedded ? (
                <Anchor
                    role="button"
                    href="https://docs.lightdash.com/guides/how-to-create-dimensions"
                    target="_blank"
                    rel="noreferrer"
                >
                    <MantineIcon
                        icon={IconInfoCircle}
                        color="ldGray.7"
                        size="lg"
                    />
                </Anchor>
            ) : (
                <MantineIcon
                    icon={IconAlertTriangle}
                    size="lg"
                    color="yellow.9"
                />
            );
    } else if (hasWarnings) {
        rightSection = (
            <MantineIcon icon={IconAlertTriangle} size="lg" color="yellow.9" />
        );
    } else if (isInDevelopment) {
        rightSection = (
            <Tooltip label="Your changes: only you see this version">
                <Badge color="orange" size="xs">
                    Dev
                </Badge>
            </Tooltip>
        );
    }

    const navLink = (
        <NavLink
            // Anchor for scope walkthroughs (data-tour-via): a table to open
            data-tour-anchor="explore-table"
            data-tour-hint="Open a table"
            data-tour-hint-named="Open {value}"
            data-tour-value={displayLabel}
            {...(explore.type === ExploreType.VIRTUAL
                ? virtualViewTourProps
                : {})}
            role="listitem"
            disabled={isError}
            leftSection={
                <Paper radius="sm" bg="ldGray.0" p={0} withBorder={false}>
                    <MantineIcon
                        icon={getExploreIcon(explore)}
                        size="md"
                        color="ldGray.7"
                        stroke={1.5}
                    />
                </Paper>
            }
            onClick={isError ? undefined : onClick}
            onMouseEnter={needsHoverCard ? undefined : () => toggleHover(true)}
            onMouseLeave={needsHoverCard ? undefined : () => toggleHover(false)}
            label={
                isError ? (
                    <Stack gap={2}>
                        <Highlight
                            truncate
                            fz="sm"
                            fw={500}
                            highlight={query ?? ''}
                        >
                            {listLabel}
                        </Highlight>
                        {showUnderlyingName && (
                            <Highlight
                                truncate
                                fz="xs"
                                c="dimmed"
                                highlight={query ?? ''}
                            >
                                {explore.name}
                            </Highlight>
                        )}
                    </Stack>
                ) : (
                    <TableItemDetailPreview
                        label={listLabel}
                        description={displayDescription}
                        showPreview={needsHoverCard ? false : isHover}
                        closePreview={() => toggleHover(false)}
                        offset={0}
                    >
                        <Stack gap={2}>
                            <Group gap="xs" wrap="nowrap">
                                <Highlight
                                    truncate
                                    fz="sm"
                                    fw={500}
                                    c="ldDark.8"
                                    highlight={query ?? ''}
                                >
                                    {listLabel}
                                </Highlight>
                                <ConnectionBadge name={connectionName} />
                            </Group>
                            {showUnderlyingName && (
                                <Highlight
                                    truncate
                                    fz="xs"
                                    c="dimmed"
                                    highlight={query ?? ''}
                                >
                                    {explore.name}
                                </Highlight>
                            )}
                        </Stack>
                    </TableItemDetailPreview>
                )
            }
            rightSection={rightSection}
        />
    );

    if (!needsHoverCard) {
        return navLink;
    }

    return (
        <HoverCard position="right" withArrow>
            <HoverCard.Target>
                <Box>{navLink}</Box>
            </HoverCard.Target>
            <HoverCard.Dropdown maw={400} p="xs">
                {isError ? (
                    <WarningsHoverCardContent
                        type="errors"
                        warnings={explore.errors}
                    />
                ) : (
                    <WarningsHoverCardContent
                        type="warnings"
                        warnings={warnings}
                    />
                )}
            </HoverCard.Dropdown>
        </HoverCard>
    );
};

export default ExploreNavLink;
