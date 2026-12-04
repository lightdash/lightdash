import { type PreAggregateMaterializationSummary } from '@lightdash/common';
import { Box, Text, Tooltip } from '@mantine/core';
import { IconBolt, IconFileCode, IconListDetails } from '@tabler/icons-react';
import { Fragment, useContext, type FC } from 'react';
import MantineIcon from '../../components/common/MantineIcon';
import {
    getPreAggregateStatus,
    PRE_AGGREGATE_STATUS,
} from '../../components/PreAggregateMaterializations/preAggregateStatus';
import { DraftMarksContext } from './draftMarks';
import { LineCounts } from './LineCounts';
import { CHANGE_KIND_LABELS, describeDrafter } from './modelCode';
import classes from './WorkbenchRail.module.css';

/** Says whose unpublished work a model has: this person's, someone else's, or both. */
const DraftMarker: FC<{ model: string; isMine: boolean }> = ({
    model,
    isMine,
}) => {
    const marks = useContext(DraftMarksContext);
    const others = marks.others.get(model) ?? [];
    if (!isMine && others.length === 0) {
        if (marks.inReview.has(model)) {
            return (
                <Tooltip label="Your changes to this model are in an open pull request. Not published yet.">
                    <Box className={classes.draftDot} data-mark="review" />
                </Tooltip>
            );
        }
        return marks.published.has(model) ? (
            <Tooltip label="You published changes to this model.">
                <Box className={classes.draftDot} data-mark="published" />
            </Tooltip>
        ) : null;
    }
    const kind = isMine ? marks.kinds.get(model) : undefined;
    const label = [
        isMine
            ? `${kind ? `${CHANGE_KIND_LABELS[kind]} in a draft` : 'Draft'} by you.`
            : null,
        ...others.map((drafter) => `${describeDrafter(drafter)}.`),
        'Not published yet.',
    ]
        .filter(Boolean)
        .join(' ');
    return (
        <Tooltip label={label} multiline maw={320}>
            <Box
                className={classes.draftDot}
                data-change={kind}
                data-others={!isMine || undefined}
            />
        </Tooltip>
    );
};

const sumLineCounts = (
    counts: Map<string, { additions: number; deletions: number }>,
) =>
    [...counts.values()].reduce(
        (total, { additions, deletions }) => ({
            additions: total.additions + additions,
            deletions: total.deletions + deletions,
        }),
        { additions: 0, deletions: 0 },
    );

/**
 * The Code view's rail: every model with YAML behind it, and any the draft adds.
 * Not virtualised; only native YAML projects get here, so add it if one reaches thousands of models.
 */
export const CodeRail: FC<{
    files: string[];
    /** The draft's overview, listed first; null with no draft. */
    overview: { isOpen: boolean; onOpen: () => void } | null;
    selected: string | null;
    /** Lines the draft adds to and removes from each file it changes. */
    lineCounts: Map<string, { additions: number; deletions: number }>;
    /** The pre-aggregate open in the file, so its row reads as selected and not the file's. */
    selectedPart: string | null;
    preAggregates: Map<string, PreAggregateMaterializationSummary[]>;
    onOpen: (file: string, part: string | null) => void;
}> = ({
    files,
    overview,
    selected,
    selectedPart,
    lineCounts,
    preAggregates,
    onOpen,
}) => (
    <Box className={classes.rail}>
        {/* Above the files and apart from them: it is the whole change, not one more file. */}
        {overview ? (
            <Box className={classes.railOverview}>
                <Box
                    component="button"
                    className={classes.fileRow}
                    data-selected={overview.isOpen}
                    onClick={overview.onOpen}
                >
                    <MantineIcon
                        icon={IconListDetails}
                        size={14}
                        color="dimmed"
                    />
                    <Text className={classes.treeLabel}>Overview</Text>
                    <LineCounts counts={sumLineCounts(lineCounts)} />
                </Box>
            </Box>
        ) : null}
        <Box className={classes.treeScroll}>
            {files.map((file) => (
                <Fragment key={file}>
                    <Box
                        component="button"
                        className={classes.fileRow}
                        data-selected={file === selected && !selectedPart}
                        onClick={() => onOpen(file, null)}
                    >
                        <MantineIcon
                            icon={IconFileCode}
                            size={14}
                            color="dimmed"
                        />
                        <Text
                            truncate
                            className={classes.treeLabel}
                            title={file}
                        >
                            {file}.yml
                        </Text>
                        <LineCounts counts={lineCounts.get(file) ?? null} />
                        {/* The counts already say the file is in your draft. */}
                        <DraftMarker model={file} isMine={false} />
                    </Box>
                    {/* A pre-aggregate lives in its model's file; its row jumps to where it is defined. */}
                    {(preAggregates.get(file) ?? []).map((summary) => {
                        const status =
                            PRE_AGGREGATE_STATUS[
                                getPreAggregateStatus(summary)
                            ];
                        return (
                            <Tooltip
                                key={summary.preAggregateDefinitionUuid}
                                label={`Pre-aggregate · ${status.label}`}
                                position="right"
                            >
                                <Box
                                    component="button"
                                    className={classes.fileRow}
                                    data-part
                                    data-selected={
                                        file === selected &&
                                        selectedPart ===
                                            summary.preAggregateName
                                    }
                                    onClick={() =>
                                        onOpen(file, summary.preAggregateName)
                                    }
                                >
                                    <MantineIcon
                                        icon={IconBolt}
                                        size={14}
                                        color="dimmed"
                                    />
                                    <Text
                                        truncate
                                        className={classes.treeLabel}
                                    >
                                        {summary.preAggregateName}
                                    </Text>
                                    <Box
                                        className={classes.statusDot}
                                        data-status={status.color ?? 'none'}
                                    />
                                </Box>
                            </Tooltip>
                        );
                    })}
                </Fragment>
            ))}
        </Box>
    </Box>
);
