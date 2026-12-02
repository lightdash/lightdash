import { Button, Skeleton, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import { Fragment, useEffect, useRef, type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';
import classes from './SettingsList.module.css';

export type SettingsListRow = {
    key: string;
    label: string;
    icon: ReactNode;
    name: ReactNode;
    sub?: ReactNode;
    relation: ReactNode;
    notice?: ReactNode;
    editor?: ReactNode;
    details?: ReactNode;
    isEditing?: boolean;
    onEdit?: () => void;
};

const RowBody: FC<{ row: SettingsListRow }> = ({ row }) => {
    if (row.isEditing && row.editor !== undefined) return <>{row.editor}</>;
    if (row.details === undefined) return <>{row.editor}</>;
    return <>{row.details}</>;
};

export const SettingsList: FC<{
    relationHeader: string;
    rows: SettingsListRow[];
    addLabel?: string;
    onAdd?: () => void;
    addDisabled?: boolean;
    addDisabledReason?: string | null;
    summary?: ReactNode;
    newRow?: { label: string; icon?: ReactNode; editor: ReactNode };
    failed?: ReactNode;
    linkedKey?: string;
}> = ({
    relationHeader,
    rows,
    addLabel,
    onAdd,
    addDisabled = false,
    addDisabledReason,
    summary,
    newRow,
    failed,
    linkedKey,
}) => {
    const listRef = useRef<HTMLDivElement>(null);
    const scrolledTo = useRef<string | undefined>(undefined);
    const hasLinkedRow = rows.some((row) => row.key === linkedKey);
    useEffect(() => {
        if (!linkedKey || !hasLinkedRow || scrolledTo.current === linkedKey) {
            return;
        }
        scrolledTo.current = linkedKey;
        const linkedRow = Array.from(
            listRef.current?.querySelectorAll<HTMLElement>('[data-row-key]') ??
                [],
        ).find((element) => element.dataset.rowKey === linkedKey);
        linkedRow?.scrollIntoView?.({ block: 'start' });
    }, [linkedKey, hasLinkedRow]);
    return (
        <div className={classes.list} ref={listRef}>
            <div className={`${classes.grid} ${classes.header}`} aria-hidden>
                <span />
                <span>Name</span>
                <span>{relationHeader}</span>
                <span />
            </div>
            {rows.map((row) => {
                const hasBody =
                    row.details !== undefined || row.editor !== undefined;
                return (
                    <div
                        key={row.key}
                        className={classes.item}
                        data-row-key={row.key}
                        role="region"
                        aria-label={`Settings for ${row.label}`}
                    >
                        <div className={`${classes.grid} ${classes.row}`}>
                            <span className={classes.icon}>{row.icon}</span>
                            <div className={classes.nameCell}>
                                {row.name}
                                {row.sub ? (
                                    <Text
                                        className={classes.sub}
                                        c="dimmed"
                                        truncate
                                    >
                                        {row.sub}
                                    </Text>
                                ) : null}
                            </div>
                            <div
                                className={`${classes.cell} ${classes.relation}`}
                            >
                                {row.relation}
                            </div>
                            <div className={classes.actions}>
                                {row.onEdit && !row.isEditing ? (
                                    <Button
                                        variant="subtle"
                                        color="gray"
                                        size="compact-sm"
                                        onClick={row.onEdit}
                                    >
                                        Edit
                                    </Button>
                                ) : null}
                            </div>
                        </div>
                        {row.notice ? (
                            <div className={classes.notice}>{row.notice}</div>
                        ) : null}
                        {hasBody ? (
                            <div className={classes.body}>
                                <RowBody row={row} />
                            </div>
                        ) : null}
                    </div>
                );
            })}
            {failed}
            {newRow ? (
                <div className={classes.item}>
                    <div
                        className={`${classes.grid} ${classes.row}`}
                        aria-hidden
                    >
                        <span className={classes.icon}>{newRow.icon}</span>
                        <div className={classes.nameCell}>
                            <Text fw={600} size="sm" truncate>
                                {newRow.label}
                            </Text>
                        </div>
                    </div>
                    <div
                        className={classes.body}
                        role="region"
                        aria-label={newRow.label}
                    >
                        {newRow.editor}
                    </div>
                </div>
            ) : null}
            {addLabel && onAdd && !newRow ? (
                <Tooltip
                    w={300}
                    disabled={!addDisabled || !addDisabledReason}
                    label={addDisabledReason}
                >
                    <div>
                        <UnstyledButton
                            className={classes.add}
                            onClick={onAdd}
                            disabled={addDisabled}
                        >
                            <MantineIcon icon={IconPlus} size={14} />
                            {addLabel}
                        </UnstyledButton>
                    </div>
                </Tooltip>
            ) : null}
            {summary ? <div className={classes.summary}>{summary}</div> : null}
        </div>
    );
};

export const SettingsListSkeleton: FC<{
    relationHeader: string;
    rows?: number;
}> = ({ relationHeader, rows = 2 }) => (
    <div className={classes.list} aria-busy="true" aria-label="Loading">
        <div className={`${classes.grid} ${classes.header}`} aria-hidden>
            <span />
            <span>Name</span>
            <span>{relationHeader}</span>
            <span />
        </div>
        {Array.from({ length: rows }, (_, index) => (
            <div key={index} className={classes.item}>
                <div className={`${classes.grid} ${classes.row}`}>
                    <Skeleton h={22} w={22} radius="sm" />
                    <div className={classes.nameCell}>
                        <Skeleton h={12} w="40%" radius="sm" />
                    </div>
                    <div className={`${classes.cell} ${classes.relation}`}>
                        <Skeleton h={12} w="70%" radius="sm" />
                    </div>
                    <span />
                </div>
                <div className={classes.body}>
                    <Skeleton h={10} w="50%" radius="sm" mb={8} />
                    <Skeleton h={10} w="35%" radius="sm" />
                </div>
            </div>
        ))}
    </div>
);

export const DetailsList: FC<{
    items: { label: string; value: ReactNode }[];
}> = ({ items }) => (
    <dl className={classes.detailsList}>
        {items.map((item) => (
            <Fragment key={item.label}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
            </Fragment>
        ))}
    </dl>
);
