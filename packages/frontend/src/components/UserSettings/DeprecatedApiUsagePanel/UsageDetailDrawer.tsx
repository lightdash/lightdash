import {
    type DeprecatedApiUsageCredential,
    type DeprecatedApiUsageCredentialCall,
    type DeprecatedApiUsageFilters,
    type DeprecatedApiUsageFixKind,
    type DeprecatedApiUsagePeriod,
} from '@lightdash/common';
import {
    Box,
    Button,
    Code,
    CopyButton,
    Drawer,
    Group,
    Paper,
    SimpleGrid,
    Stack,
    Tabs,
    Text,
    ThemeIcon,
} from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
    IconCheck,
    IconChevronDown,
    IconChevronUp,
    IconCircleCheck,
    IconCopy,
    IconSparkles,
    IconTerminal2,
    type Icon as TablerIcon,
} from '@tabler/icons-react';
import { clsx } from 'clsx';
import { useMemo, type FC, type ReactNode } from 'react';
import {
    useDeprecatedApiUsageCredentialFixes,
    useInfiniteDeprecatedApiUsageCredentialCalls,
} from '../../../hooks/useDeprecatedApiUsage';
import { useInfiniteScroll } from '../../../hooks/useInfiniteScroll';
import {
    ContentTable,
    useContentTable,
    type ContentTableColumnDef,
} from '../../common/ContentTable';
import { CopyActionIcon } from '../../common/CopyActionIcon';
import EmptyStateLoader from '../../common/EmptyStateLoader';
import InlineErrorState from '../../common/InlineErrorState';
import MantineIcon from '../../common/MantineIcon';
import classes from './DeprecatedApiUsagePanel.module.css';
import { buildFixes } from './fixes';
import { type DeprecatedApiUsageFix } from './types';
import {
    CallCount,
    CredentialIdentity,
    EndpointName,
    LastSeen,
    OwnerCell,
    RemovalDate,
    TrendText,
} from './UsageCells';
import { getClientLabel, getEndpointId, PAGE_SIZE } from './utils';

/** The CLI is released with the server, so the matching version is the server's. */
const getCliUpgradeCommand = (serverVersion: string | null): string =>
    `npm install -g @lightdash/cli@${serverVersion ?? 'latest'}`;

const FIX_TITLES: Record<DeprecatedApiUsageFixKind, string> = {
    cli: 'Upgrade the CLI',
    sdk: 'Upgrade the SDK in your app',
    script: 'Update your scripts',
    builtIn: 'Nothing to change',
};

const FIX_ICONS: Record<DeprecatedApiUsageFixKind, TablerIcon> = {
    cli: IconTerminal2,
    sdk: IconSparkles,
    script: IconSparkles,
    builtIn: IconCircleCheck,
};

const FIX_NOTES: Record<DeprecatedApiUsageFixKind, string> = {
    cli: "The CLI makes these calls, so there is no code to change. Upgrade it to this instance's version wherever this credential runs it; in CI, update the version the workflow installs.",
    sdk: "The SDK makes these calls from the app that embeds it. Paste this prompt into a coding agent in that app's repository.",
    script: 'These calls usually come from custom scripts or CI/CD jobs that call the API directly. Paste this prompt into a coding agent in the repository that holds them.',
    builtIn:
        'These calls come from the web app, scheduled deliveries or another built-in client. Keep this instance and its apps up to date and they stop.',
};

type DetailProps = {
    /** The list's filters, so the drawer shows the calls the row counts. */
    filters: DeprecatedApiUsageFilters;
    period: DeprecatedApiUsagePeriod;
    now: Date;
    /** Version of this instance; null while it is not known. */
    serverVersion: string | null;
};

const Fact: FC<{ label: string; children: ReactNode }> = ({
    label,
    children,
}) => (
    <Group gap="md" wrap="nowrap" align="baseline">
        <Text fz="xs" c="dimmed" flex="0 0 auto">
            {label}
        </Text>
        <Box flex={1} miw={0}>
            {children}
        </Box>
    </Group>
);

const StatTile: FC<{ label: string; children: ReactNode }> = ({
    label,
    children,
}) => (
    <Paper p="sm">
        <Stack gap="xxs">
            <Text fz="xs" c="dimmed" truncate>
                {label}
            </Text>
            {children}
        </Stack>
    </Paper>
);

const CopyPromptButton: FC<{ prompt: string; isPrimary: boolean }> = ({
    prompt,
    isPrimary,
}) => (
    <CopyButton value={prompt} timeout={2000}>
        {({ copied, copy }) => (
            <Button
                size="xs"
                flex="0 0 auto"
                variant={isPrimary ? 'filled' : 'default'}
                color={copied ? 'teal' : undefined}
                leftSection={
                    <MantineIcon icon={copied ? IconCheck : IconCopy} />
                }
                onClick={copy}
            >
                {copied ? 'Copied' : 'Copy prompt'}
            </Button>
        )}
    </CopyButton>
);

/** The prompt shows its first lines until it is opened, then fills its card. */
const PromptPreview: FC<{
    prompt: string;
    isExpanded: boolean;
    onToggle: () => void;
}> = ({ prompt, isExpanded, onToggle }) => (
    <>
        <Code
            block
            className={clsx(
                classes.prompt,
                isExpanded ? classes.promptExpanded : classes.promptCollapsed,
            )}
        >
            {prompt}
        </Code>
        <Group justify="space-between" wrap="nowrap">
            <Button
                size="compact-xs"
                variant="subtle"
                aria-expanded={isExpanded}
                rightSection={
                    <MantineIcon
                        icon={isExpanded ? IconChevronUp : IconChevronDown}
                    />
                }
                onClick={onToggle}
            >
                {isExpanded ? 'Show less' : 'Show full prompt'}
            </Button>
            <Text fz="xs" c="dimmed">
                {prompt.split('\n').length} lines
            </Text>
        </Group>
    </>
);

const FixBlock: FC<{
    fix: DeprecatedApiUsageFix;
    isPrimary: boolean;
    serverVersion: string | null;
}> = ({ fix, isPrimary, serverVersion }) => {
    const [isExpanded, { toggle }] = useDisclosure(false);
    const hasPrompt = 'prompt' in fix;
    return (
        <Paper
            className={clsx(
                classes.fixCard,
                hasPrompt && isExpanded && classes.fixCardExpanded,
            )}
        >
            <Group
                justify="space-between"
                wrap="nowrap"
                gap="md"
                className={clsx(
                    classes.fixHeader,
                    hasPrompt && classes.fixHeaderAgent,
                )}
            >
                <Group gap="sm" wrap="nowrap" miw={0}>
                    <ThemeIcon
                        variant="light"
                        size="lg"
                        color={hasPrompt ? 'indigo' : 'gray'}
                    >
                        <MantineIcon icon={FIX_ICONS[fix.kind]} />
                    </ThemeIcon>
                    <Stack gap={0} miw={0}>
                        <Text fz="sm" fw={500}>
                            {FIX_TITLES[fix.kind]}
                        </Text>
                        <Text fz="xs" c="dimmed" truncate>
                            {fix.clients.join(', ')} ·{' '}
                            {fix.callCount.toLocaleString()} calls
                        </Text>
                    </Stack>
                </Group>
                {hasPrompt && (
                    <CopyPromptButton
                        prompt={fix.prompt}
                        isPrimary={isPrimary}
                    />
                )}
            </Group>
            <Stack gap="sm" className={classes.fixBody}>
                <Text fz="xs" c="dimmed">
                    {FIX_NOTES[fix.kind]}
                </Text>
                {fix.kind === 'cli' && (
                    <Group gap="xs" wrap="nowrap">
                        <Code flex={1}>
                            {getCliUpgradeCommand(serverVersion)}
                        </Code>
                        <CopyActionIcon
                            value={getCliUpgradeCommand(serverVersion)}
                            size="sm"
                            copyLabel="Copy command"
                        />
                    </Group>
                )}
                {hasPrompt && (
                    <PromptPreview
                        prompt={fix.prompt}
                        isExpanded={isExpanded}
                        onToggle={toggle}
                    />
                )}
            </Stack>
        </Paper>
    );
};

const getProjectLabel = (call: DeprecatedApiUsageCredentialCall): string => {
    if (call.projectName) return call.projectName;
    return call.projectUuid ? 'Unknown project' : 'No project';
};

type CredentialProps = DetailProps & {
    credential: DeprecatedApiUsageCredential;
};

const CredentialFixes: FC<CredentialProps> = ({
    credential,
    period,
    now,
    serverVersion,
}) => {
    const { data, isError, refetch } = useDeprecatedApiUsageCredentialFixes({
        credentialId: credential.credentialId,
        period,
    });
    const fixes = useMemo(
        () =>
            data
                ? buildFixes(data, {
                      apiHost: window.location.origin,
                      period,
                      now,
                  })
                : [],
        [data, period, now],
    );
    if (isError) {
        return (
            <InlineErrorState
                message="Could not load how to fix these calls."
                onRetry={() => void refetch()}
            />
        );
    }
    if (!data) return <EmptyStateLoader />;
    const primaryFix = fixes.find((fix) => 'prompt' in fix);
    return (
        <>
            {fixes.map((fix) => (
                <FixBlock
                    key={fix.kind}
                    fix={fix}
                    isPrimary={fix === primaryFix}
                    serverVersion={serverVersion}
                />
            ))}
        </>
    );
};

const getCallId = (call: DeprecatedApiUsageCredentialCall): string =>
    [
        getEndpointId(call.endpoint),
        call.projectUuid,
        call.client.requestMethod,
        call.client.clientVersion,
        call.client.userAgent,
    ].join('|');

const RIGHT_ALIGNED = { ta: 'right' };

const CredentialCalls: FC<CredentialProps> = ({
    credential,
    filters,
    period,
    now,
}) => {
    const {
        data,
        isError,
        isLoading,
        isFetching,
        hasNextPage,
        fetchNextPage,
        refetch,
    } = useInfiniteDeprecatedApiUsageCredentialCalls({
        credentialId: credential.credentialId,
        period,
        filters,
        pageSize: PAGE_SIZE,
    });
    const rows = useMemo(
        () => data?.pages.flatMap((page) => page.data) ?? [],
        [data],
    );
    const totalResults =
        data?.pages[0]?.pagination?.totalResults ?? rows.length;
    const { containerRef, onScroll } = useInfiniteScroll({
        fetchNextPage,
        isFetching,
        hasMore: hasNextPage ?? false,
    });

    const columns = useMemo<
        ContentTableColumnDef<DeprecatedApiUsageCredentialCall>[]
    >(
        () => [
            {
                id: 'endpoint',
                header: 'Endpoint',
                size: 320,
                Cell: ({ row: { original } }) => (
                    <Stack gap="xxs" miw={0}>
                        <EndpointName endpoint={original.endpoint} />
                        <Group gap="sm" wrap="nowrap">
                            <RemovalDate
                                removeOn={original.endpoint.removeOn}
                                now={now}
                            />
                            <Text fz="xs" c="dimmed" truncate>
                                {getProjectLabel(original)} ·{' '}
                                {getClientLabel(original.client)}
                            </Text>
                        </Group>
                    </Stack>
                ),
            },
            {
                id: 'calls',
                header: 'Calls',
                size: 90,
                mantineTableHeadCellProps: RIGHT_ALIGNED,
                mantineTableBodyCellProps: RIGHT_ALIGNED,
                Cell: ({ row: { original } }) => (
                    <CallCount
                        current={original.callCount}
                        previous={original.previousPeriodCallCount}
                    />
                ),
            },
            {
                id: 'lastSeen',
                header: 'Last called',
                size: 130,
                mantineTableHeadCellProps: RIGHT_ALIGNED,
                mantineTableBodyCellProps: RIGHT_ALIGNED,
                Cell: ({ row: { original } }) => (
                    <LastSeen date={original.lastSeenAt} now={now} />
                ),
            },
        ],
        [now],
    );

    const table = useContentTable({
        columns,
        data: rows,
        getRowId: getCallId,
        enableColumnResizing: false,
        enablePagination: false,
        enableSorting: false,
        enableTopToolbar: false,
        state: { isLoading, showProgressBars: isFetching },
        emptyState: { entityName: 'endpoints' },
        mantineTableContainerProps: { ref: containerRef, onScroll },
        renderBottomToolbar: () =>
            rows.length > 0 ? (
                <Group justify="center" px="md" py="sm">
                    <Text fz="xs" c="dimmed">
                        {hasNextPage
                            ? `Scroll for more rows (${rows.length.toLocaleString()} of ${totalResults.toLocaleString()} loaded)`
                            : `All ${totalResults.toLocaleString()} rows loaded`}
                    </Text>
                </Group>
            ) : null,
    });

    if (isError) {
        return (
            <InlineErrorState
                message="Could not load the endpoints this credential called."
                onRetry={() => void refetch()}
            />
        );
    }
    return <ContentTable table={table} />;
};

const CredentialDetail: FC<CredentialProps> = (props) => {
    const { credential, period, now } = props;
    return (
        <Stack gap="lg" flex={1} mih={0}>
            <Fact label="Owner">
                <OwnerCell credential={credential} />
            </Fact>
            <SimpleGrid cols={3} spacing="sm">
                <StatTile label={`Calls, last ${period} days`}>
                    <Group gap="xs" align="baseline" wrap="nowrap">
                        <Text fz="lg" fw={600}>
                            {credential.callCount.toLocaleString()}
                        </Text>
                        <TrendText
                            current={credential.callCount}
                            previous={credential.previousPeriodCallCount}
                        />
                    </Group>
                </StatTile>
                <StatTile label="Deprecated endpoints">
                    <Text fz="lg" fw={600}>
                        {credential.endpointCount.toLocaleString()}
                    </Text>
                </StatTile>
                <StatTile label="Last called">
                    <LastSeen
                        date={credential.lastSeenAt}
                        now={now}
                        fz="lg"
                        fw={600}
                    />
                </StatTile>
            </SimpleGrid>
            <Tabs
                defaultValue="fix"
                keepMounted={false}
                className={classes.tabs}
            >
                <Tabs.List>
                    <Tabs.Tab value="fix">How to fix</Tabs.Tab>
                    <Tabs.Tab value="endpoints">Endpoints</Tabs.Tab>
                </Tabs.List>
                <Tabs.Panel value="fix" className={classes.tabPanel}>
                    <CredentialFixes {...props} />
                </Tabs.Panel>
                <Tabs.Panel value="endpoints" className={classes.tabPanel}>
                    <CredentialCalls {...props} />
                </Tabs.Panel>
            </Tabs>
        </Stack>
    );
};

type Props = DetailProps & {
    credential: DeprecatedApiUsageCredential | null;
    opened: boolean;
    onClose: () => void;
};

const UsageDetailDrawer: FC<Props> = ({
    credential,
    opened,
    onClose,
    ...detailProps
}) => (
    <Drawer
        opened={opened}
        onClose={onClose}
        position="right"
        size="lg"
        title={
            credential ? (
                <CredentialIdentity credential={credential} />
            ) : (
                'Credential'
            )
        }
        classNames={{
            content: classes.drawerContent,
            body: classes.drawerBody,
        }}
    >
        {credential && (
            <CredentialDetail
                key={credential.credentialId}
                credential={credential}
                {...detailProps}
            />
        )}
    </Drawer>
);

export default UsageDetailDrawer;
