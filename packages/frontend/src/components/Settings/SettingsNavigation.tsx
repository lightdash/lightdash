import { Box, Highlight, Stack, Text, Title, Tooltip } from '@mantine/core';
import { IconArrowUpRight } from '@tabler/icons-react';
import { useEffect, useRef, useState, type FC } from 'react';
import { matchPath, useLocation } from 'react-router';
import { AiAgentIcon } from '../../ee/features/aiCopilot/components/AiAgentIcon';
import {
    type SettingsNavigationItem,
    type SettingsNavigationSection,
} from '../../hooks/settings/types';
import { BetaBadge } from '../common/BetaBadge';
import MantineIcon from '../common/MantineIcon';
import RouterNavLink from '../common/RouterNavLink';

/** Marks an entry that now opens a page outside settings. */
const MovedMark: FC<{ to: string }> = ({ to }) => (
    <Tooltip label={`Moved to ${to}`} withinPortal position="right">
        <MantineIcon
            icon={IconArrowUpRight}
            color="dimmed"
            size={14}
            aria-label={`Moved to ${to}`}
        />
    </Tooltip>
);

const groupPathsOf = (items: SettingsNavigationItem[]): string[] =>
    items.flatMap((item) =>
        item.children.length > 0
            ? [item.to, ...groupPathsOf(item.children)]
            : [],
    );

type SettingsNavigationProps = {
    sections: SettingsNavigationSection[];
    searchQuery: string;
};

const SettingsNavigation: FC<SettingsNavigationProps> = ({
    sections,
    searchQuery,
}) => {
    const location = useLocation();
    const isFiltering = searchQuery.trim().length > 0;
    const rootRef = useRef<HTMLDivElement>(null);

    const groupsOnPath = groupPathsOf(
        sections.flatMap(({ items }) => items),
    ).filter((path) => !!matchPath({ path, end: false }, location.pathname));
    const groupsOnPathKey = groupsOnPath.join('|');
    const [openGroups, setOpenGroups] = useState(() => new Set(groupsOnPath));
    // Landing on a page opens its groups; ones opened by hand stay open.
    const [seenGroupsKey, setSeenGroupsKey] = useState(groupsOnPathKey);
    if (seenGroupsKey !== groupsOnPathKey) {
        setSeenGroupsKey(groupsOnPathKey);
        setOpenGroups((open) => new Set([...open, ...groupsOnPath]));
    }

    // Entries arrive as their gates resolve, so a hard load scrolls once they do.
    const itemCount = sections.reduce(
        (count, { items }) => count + items.length,
        0,
    );
    useEffect(() => {
        const scrollToCurrent = () => {
            const matches = rootRef.current?.querySelectorAll<HTMLElement>(
                'a[aria-current="page"]',
            );
            // The last match is the page itself; earlier ones are its groups.
            const current = matches?.[matches.length - 1];
            const pane = current?.closest<HTMLElement>(
                '.mantine-ScrollArea-viewport',
            );
            if (!current || !pane) return;
            const link = current.getBoundingClientRect();
            const view = pane.getBoundingClientRect();
            // Leave it alone when it is already in view, as after a sidebar click.
            if (link.top >= view.top && link.bottom <= view.bottom) return;
            // Centre it in the sidebar without scrolling the page around it.
            pane.scrollTop +=
                link.top - view.top - (view.height - link.height) / 2;
        };
        scrollToCurrent();
        // Again once a group that just opened has finished expanding.
        const timeout = setTimeout(scrollToCurrent, 250);
        return () => clearTimeout(timeout);
    }, [location.pathname, groupsOnPathKey, itemCount]);

    const renderItem = (item: SettingsNavigationItem) => {
        const leftSection = item.aiAgentIcon ? (
            <AiAgentIcon muted size={14} />
        ) : (
            <MantineIcon icon={item.icon} />
        );
        const label = isFiltering ? (
            <Highlight span inherit highlight={searchQuery}>
                {item.label}
            </Highlight>
        ) : (
            item.label
        );

        if (item.children.length === 0) {
            return (
                <RouterNavLink
                    key={item.to}
                    label={label}
                    to={item.to}
                    exact={item.exact}
                    onClick={item.onClick}
                    leftSection={leftSection}
                    rightSection={
                        item.movedTo ? (
                            <MovedMark to={item.movedTo} />
                        ) : item.isBeta ? (
                            <BetaBadge />
                        ) : undefined
                    }
                    // Navigation anchors for scope walkthroughs (data-tour-via):
                    //   data-tour-nav="validator" data-tour-hint="Open the Validator"
                    //   data-tour-nav="recently-deleted" data-tour-hint="Open Recently deleted"
                    data-tour-nav={item.tourNav}
                />
            );
        }

        return (
            <RouterNavLink
                key={item.to}
                label={label}
                to={item.to}
                exact={item.exact}
                onClick={item.onClick}
                leftSection={leftSection}
                opened={isFiltering || openGroups.has(item.to)}
                onChange={(opened) =>
                    setOpenGroups((open) => {
                        const next = new Set(open);
                        if (opened) next.add(item.to);
                        else next.delete(item.to);
                        return next;
                    })
                }
            >
                {item.children.map(renderItem)}
            </RouterNavLink>
        );
    };

    return (
        <Stack ref={rootRef} gap="lg">
            {sections.map((section) => (
                <Box key={section.id}>
                    <Box mb="xs">
                        <Title order={6}>{section.title}</Title>
                        {section.subtitle !== null && (
                            <Text fz="sm" fw={600} mt={2}>
                                {section.subtitle}
                            </Text>
                        )}
                    </Box>
                    {section.items.map(renderItem)}
                </Box>
            ))}
        </Stack>
    );
};

export default SettingsNavigation;
