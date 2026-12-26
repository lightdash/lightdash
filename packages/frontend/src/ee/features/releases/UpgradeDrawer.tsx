import {
    type PrivateRelease,
    type PrivateReleasesResults,
} from '@lightdash/common';
import {
    Anchor,
    Badge,
    Code,
    Divider,
    Drawer,
    Group,
    Stack,
    Text,
} from '@mantine/core';
import { IconArrowRight } from '@tabler/icons-react';
import { CopyActionIcon } from '../../../components/common/CopyActionIcon';
import MantineIcon from '../../../components/common/MantineIcon';
import { compareReleases } from './compareReleases';
import { formatReleaseVersion } from './formatReleaseVersion';
import { ReleaseChanges } from './ReleaseChanges';
import classes from './UpgradeDrawer.module.css';

function VerificationDetails({ release }: { release: PrivateRelease }) {
    return (
        <details className={classes.verification}>
            <summary>Verify this release</summary>
            <Stack gap="xs" mt="sm">
                {formatReleaseVersion(release.version) !== release.version && (
                    <Code className={classes.identifier}>
                        {release.version}
                    </Code>
                )}
                <Group justify="space-between">
                    <Text size="sm" fw={500}>
                        Digest
                    </Text>
                    <CopyActionIcon
                        value={release.digest}
                        copyLabel="Copy digest"
                    />
                </Group>
                <Code block className={classes.identifier}>
                    {release.digest}
                </Code>
                <Anchor
                    href={`${import.meta.env.BASE_URL}lightdash.pub`}
                    download="lightdash.pub"
                    size="sm"
                >
                    Download public key
                </Anchor>
                <Text size="xs" c="dimmed">
                    Confirm the key’s SHA-256 fingerprint with Support before
                    using it to verify a release.
                </Text>
            </Stack>
        </details>
    );
}

export function UpgradeDrawer({
    feed,
    target,
    onClose,
}: {
    feed: PrivateReleasesResults;
    target: PrivateRelease;
    onClose: () => void;
}) {
    const comparison = compareReleases(
        feed.releases,
        feed.installedVersion,
        target,
    );
    const changes = comparison?.changes ?? target.changes;
    const risky = changes?.filter((change) => change.risk === 'flagged').length;
    const unknown = changes?.filter(
        (change) => change.risk === 'unknown',
    ).length;
    return (
        <Drawer
            opened
            onClose={onClose}
            position="right"
            size="md"
            title={comparison ? 'Compare versions' : 'Release details'}
            closeButtonProps={{ 'aria-label': 'Close release panel' }}
        >
            <Stack gap="md">
                <Stack gap="xs">
                    <Group gap="xs">
                        {comparison && (
                            <>
                                <Code
                                    className={classes.identifier}
                                    title={comparison.fromVersion}
                                >
                                    {formatReleaseVersion(
                                        comparison.fromVersion,
                                    )}
                                </Code>
                                <MantineIcon
                                    icon={IconArrowRight}
                                    color="dimmed"
                                />
                            </>
                        )}
                        <Code
                            className={classes.identifier}
                            title={target.version}
                        >
                            {formatReleaseVersion(target.version)}
                        </Code>
                    </Group>
                    {comparison &&
                        comparison.fromVersion !== feed.installedVersion && (
                            <Text size="xs" c="dimmed">
                                Only changes in this range are included.
                            </Text>
                        )}
                    {changes && changes.length > 0 && (
                        <Group gap="xs">
                            <Text size="sm">
                                {changes.length}{' '}
                                {changes.length === 1 ? 'change' : 'changes'}
                            </Text>
                            {!!risky && (
                                <Badge color="orange" variant="light">
                                    {risky} risky
                                </Badge>
                            )}
                            {!!unknown && (
                                <Text size="xs" c="dimmed">
                                    {unknown} unassessed
                                </Text>
                            )}
                        </Group>
                    )}
                </Stack>
                <Divider />
                <ReleaseChanges changes={changes} />
                <VerificationDetails release={target} />
            </Stack>
        </Drawer>
    );
}
