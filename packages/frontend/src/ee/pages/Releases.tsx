import {
    type PrivateRelease,
    type PrivateReleasesResults,
} from '@lightdash/common';
import {
    ActionIcon,
    Badge,
    Button,
    Code,
    Group,
    Popover,
    Skeleton,
    Stack,
    Table,
    Text,
    UnstyledButton,
    VisuallyHidden,
} from '@mantine/core';
import {
    IconChevronDown,
    IconChevronRight,
    IconChevronUp,
    IconHelpCircle,
} from '@tabler/icons-react';
import { useState } from 'react';
import Callout from '../../components/common/Callout';
import MantineIcon from '../../components/common/MantineIcon';
import { SettingsCard } from '../../components/common/Settings/SettingsCard';
import { SettingsPage } from '../../components/common/Settings/SettingsPage';
import {
    canCompareRelease,
    getNewerReleases,
} from '../features/releases/compareReleases';
import { formatReleaseVersion } from '../features/releases/formatReleaseVersion';
import { ReleaseChanges } from '../features/releases/ReleaseChanges';
import { UpgradeDrawer } from '../features/releases/UpgradeDrawer';
import { useReleases } from '../features/releases/useReleases';
import classes from './Releases.module.css';

const RECENT_COUNT = 3;

function ReleaseRisk({ changes }: Pick<PrivateRelease, 'changes'>) {
    if (changes?.some((change) => change.risk === 'flagged')) {
        return (
            <Group gap={4} wrap="nowrap">
                <Badge variant="light" color="orange">
                    Risky
                </Badge>
                <Popover width={260} withArrow shadow="sm">
                    <Popover.Target>
                        <ActionIcon
                            className={classes.action}
                            variant="subtle"
                            color="gray"
                            size="xs"
                            aria-label="Why is this release risky?"
                        >
                            <MantineIcon icon={IconHelpCircle} />
                        </ActionIcon>
                    </Popover.Target>
                    <Popover.Dropdown>
                        <Text size="sm">
                            This release may include a database migration or a
                            breaking change. Review the flagged commits before
                            upgrading.
                        </Text>
                    </Popover.Dropdown>
                </Popover>
            </Group>
        );
    }
    return null;
}

function VersionLabel({ version }: { version: string }) {
    return (
        <Text className={classes.version} title={version} size="xs" fw={500}>
            {formatReleaseVersion(version)}
        </Text>
    );
}

function VersionBadges({
    latest,
    cloud,
    current,
}: {
    latest: boolean;
    cloud: boolean;
    current: boolean;
}) {
    return (
        <Group gap={4}>
            {latest && <Badge variant="light">Latest</Badge>}
            {cloud && (
                <Badge variant="light" color="blue">
                    Cloud
                </Badge>
            )}
            {current && (
                <Badge variant="light" color="teal">
                    Current
                </Badge>
            )}
        </Group>
    );
}

function ReleaseRow({
    release,
    latest,
    current,
    canCompare,
    cloud,
    onDetails,
}: {
    release: PrivateRelease;
    latest: boolean;
    current: boolean;
    canCompare: boolean;
    cloud: boolean;
    onDetails: () => void;
}) {
    const [expanded, setExpanded] = useState(false);
    const { version, publishedAt, changes } = release;
    return (
        <>
            <Table.Tr className={classes.row}>
                <Table.Td>
                    <UnstyledButton
                        className={classes.toggle}
                        aria-expanded={expanded}
                        aria-label={`Changes in ${version}`}
                        onClick={() => setExpanded(!expanded)}
                    >
                        <Group gap="xs" wrap="nowrap">
                            <MantineIcon
                                icon={
                                    expanded
                                        ? IconChevronDown
                                        : IconChevronRight
                                }
                                color="dimmed"
                            />
                            <Stack gap={4}>
                                <VersionLabel version={version} />
                                <Text size="xs" c="dimmed">
                                    {new Date(publishedAt).toLocaleDateString(
                                        undefined,
                                        { dateStyle: 'medium' },
                                    )}
                                    {changes !== null &&
                                        ` · ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`}
                                </Text>
                            </Stack>
                        </Group>
                    </UnstyledButton>
                </Table.Td>
                <Table.Td>
                    <VersionBadges
                        latest={latest}
                        cloud={cloud}
                        current={current}
                    />
                </Table.Td>
                <Table.Td>
                    <ReleaseRisk changes={changes} />
                </Table.Td>
                <Table.Td ta="right">
                    <Button
                        className={classes.compare}
                        size="xs"
                        variant="subtle"
                        onClick={onDetails}
                    >
                        {canCompare ? 'Compare versions' : 'View details'}
                    </Button>
                </Table.Td>
            </Table.Tr>
            {expanded && (
                <Table.Tr className={classes.details}>
                    <Table.Td colSpan={4} px="xl" py="sm">
                        <ReleaseChanges changes={changes} />
                    </Table.Td>
                </Table.Tr>
            )}
        </>
    );
}

function ReleaseTable({ feed }: { feed: PrivateReleasesResults }) {
    const [showAll, setShowAll] = useState(false);
    const [target, setTarget] = useState<PrivateRelease | null>(null);
    const { releases, installedVersion, cloudVersion } = feed;
    const newer = getNewerReleases(releases, installedVersion);
    const current = releases.find((r) => r.version === installedVersion);
    const hiddenCount = newer.length - RECENT_COUNT;

    const row = (release: PrivateRelease, index: number) => (
        <ReleaseRow
            key={release.version}
            release={release}
            latest={release === releases[0]}
            current={release === current}
            canCompare={
                release !== current &&
                canCompareRelease(newer, installedVersion, index)
            }
            cloud={release.version === cloudVersion}
            onDetails={() => setTarget(release)}
        />
    );

    if (!releases.length) {
        return (
            <Text c="dimmed" size="sm">
                No releases available yet.
            </Text>
        );
    }
    return (
        <Stack gap="sm">
            <SettingsCard p={0} className={classes.table}>
                <Table
                    horizontalSpacing="md"
                    verticalSpacing="sm"
                    aria-label="Releases"
                >
                    <Table.Thead>
                        <Table.Tr>
                            <Table.Th>Version</Table.Th>
                            <Table.Th>Status</Table.Th>
                            <Table.Th>Risk</Table.Th>
                            <Table.Th>
                                <VisuallyHidden>Actions</VisuallyHidden>
                            </Table.Th>
                        </Table.Tr>
                    </Table.Thead>
                    <Table.Tbody>
                        {(showAll ? newer : newer.slice(0, RECENT_COUNT)).map(
                            row,
                        )}
                        {hiddenCount > 0 && (
                            <Table.Tr>
                                <Table.Td colSpan={4} ta="center" py="xs">
                                    <Button
                                        size="xs"
                                        variant="subtle"
                                        aria-expanded={showAll}
                                        onClick={() => setShowAll(!showAll)}
                                        leftSection={
                                            <MantineIcon
                                                icon={
                                                    showAll
                                                        ? IconChevronUp
                                                        : IconChevronDown
                                                }
                                            />
                                        }
                                    >
                                        {showAll
                                            ? 'Show fewer versions'
                                            : `See more versions (${hiddenCount})`}
                                    </Button>
                                </Table.Td>
                            </Table.Tr>
                        )}
                        {current && row(current, newer.length)}
                        {!current && installedVersion && (
                            <Table.Tr>
                                <Table.Td>
                                    <VersionLabel version={installedVersion} />
                                </Table.Td>
                                <Table.Td>
                                    <VersionBadges
                                        current
                                        latest={false}
                                        cloud={
                                            installedVersion === cloudVersion
                                        }
                                    />
                                </Table.Td>
                                <Table.Td />
                                <Table.Td />
                            </Table.Tr>
                        )}
                    </Table.Tbody>
                </Table>
            </SettingsCard>
            <Text size="xs" c="dimmed">
                {!newer.length && 'No newer versions available. '}
                Last updated {new Date(feed.updatedAt).toLocaleString()}
            </Text>
            {target && (
                <UpgradeDrawer
                    feed={feed}
                    target={target}
                    onClose={() => setTarget(null)}
                />
            )}
        </Stack>
    );
}

export default function Releases() {
    const { data, isLoading, isError, refetch, isFetching } = useReleases();
    return (
        <SettingsPage
            title="Releases"
            description={
                data?.installedVersion &&
                !isError && (
                    <>
                        Current version{' '}
                        <Code
                            className={classes.identifier}
                            title={data.installedVersion}
                        >
                            {formatReleaseVersion(data.installedVersion)}
                        </Code>
                    </>
                )
            }
        >
            {isLoading ? (
                <Skeleton h={140} radius="md" />
            ) : isError || !data ? (
                <Callout
                    variant="warning"
                    title="Release information unavailable"
                >
                    <Stack gap="sm" align="flex-start">
                        Check your private release access and try again.
                        <Button
                            size="xs"
                            variant="default"
                            loading={isFetching}
                            onClick={() => void refetch()}
                        >
                            Try again
                        </Button>
                    </Stack>
                </Callout>
            ) : (
                <ReleaseTable feed={data} />
            )}
        </SettingsPage>
    );
}
