import { type PrivateReleaseChange } from '@lightdash/common';
import {
    Badge,
    CopyButton,
    Pagination,
    Stack,
    Text,
    Title,
    Tooltip,
    UnstyledButton,
} from '@mantine/core';
import { useState } from 'react';
import classes from './ReleaseChanges.module.css';

const PAGE_SIZE = 20;
const prefix = /^(feat|fix)(?:\([^)]+\))?:\s*(?=\S)/i;

function ChangeList({ changes }: { changes: PrivateReleaseChange[] }) {
    const [page, setPage] = useState(1);
    return (
        <Stack gap={4}>
            {changes
                .slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
                .map(({ commit, pr, risk, title }) => (
                    <div key={commit} className={classes.change}>
                        <CopyButton value={commit}>
                            {({ copy, copied }) => (
                                <Tooltip
                                    label={
                                        copied
                                            ? 'Commit SHA copied'
                                            : `${title} · ${commit}`
                                    }
                                    multiline
                                    maw={360}
                                    events={{
                                        hover: true,
                                        focus: true,
                                        touch: true,
                                    }}
                                >
                                    <UnstyledButton
                                        className={classes.pr}
                                        aria-label={`Copy commit SHA for #${pr}`}
                                        onClick={copy}
                                    >
                                        #{pr}
                                    </UnstyledButton>
                                </Tooltip>
                            )}
                        </CopyButton>
                        <Text size="sm">{title.replace(prefix, '')}</Text>
                        {risk === 'flagged' && (
                            <Badge
                                className={classes.risk}
                                size="sm"
                                variant="light"
                                color="orange"
                            >
                                Risky
                            </Badge>
                        )}
                    </div>
                ))}
            {changes.length > PAGE_SIZE && (
                <Pagination
                    size="sm"
                    value={page}
                    onChange={setPage}
                    total={Math.ceil(changes.length / PAGE_SIZE)}
                />
            )}
        </Stack>
    );
}

export function ReleaseChanges({
    changes,
}: {
    changes: PrivateReleaseChange[] | null;
}) {
    if (changes === null)
        return <Text size="sm">Changes for this release are unavailable.</Text>;
    if (changes.length === 0)
        return <Text size="sm">No changes recorded.</Text>;

    const groups: Record<string, PrivateReleaseChange[]> = {
        Features: [],
        'Bug fixes': [],
        'Other changes': [],
    };
    for (const change of changes) {
        const type = prefix.exec(change.title)?.[1].toLowerCase();
        if (type === 'feat') groups.Features.push(change);
        else if (type === 'fix') groups['Bug fixes'].push(change);
        else groups['Other changes'].push(change);
    }

    return (
        <Stack gap="sm">
            {Object.entries(groups).map(
                ([heading, entries]) =>
                    entries.length > 0 && (
                        <Stack key={heading} gap={4}>
                            <Title order={6}>{heading}</Title>
                            <ChangeList changes={entries} />
                        </Stack>
                    ),
            )}
        </Stack>
    );
}
