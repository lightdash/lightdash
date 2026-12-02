import {
    ActionIcon,
    Button,
    Skeleton,
    Text,
    Tooltip,
    UnstyledButton,
} from '@mantine/core';
import { IconChevronDown, IconPencil, IconPlus } from '@tabler/icons-react';
import { Fragment, type FC, type ReactNode } from 'react';
import MantineIcon from '../common/MantineIcon';
import classes from './SettingsList.module.css';

export type SettingsListRow = {
    key: string;
    label: string;
    icon: ReactNode;
    name: ReactNode;
    sub?: ReactNode;
    relation: ReactNode;
    status?: ReactNode;
    notice?: ReactNode;
    editor?: ReactNode;
    details?: ReactNode;
    isEditing?: boolean;
    onEdit?: () => void;
    isOpen?: boolean;
    onToggle?: () => void;
    toggleDisabled?: boolean;
    menu?: ReactNode;
};

export const SettingsList: FC<{
    relationHeader: string;
    statusHeader?: string;
    rows: SettingsListRow[];
    addLabel?: string;
    onAdd?: () => void;
    addDisabled?: boolean;
    addDisabledReason?: string | null;
    summary?: ReactNode;
    newRow?: { label: string; icon?: ReactNode; editor: ReactNode };
    failed?: ReactNode;
}> = ({
    relationHeader,
    statusHeader,
    rows,
    addLabel,
    onAdd,
    addDisabled = false,
    addDisabledReason,
    summary,
    newRow,
    failed,
}) => {
    const grid = `${classes.grid} ${statusHeader ? classes.withStatus : ''}`;
    return (
        <div className={classes.list}>
            <div className={`${grid} ${classes.header}`} aria-hidden>
                <span />
                <span>Name</span>
                <span>{relationHeader}</span>
                {statusHeader ? <span>{statusHeader}</span> : null}
                <span />
            </div>
            {rows.map((row) => (
                <Fragment key={row.key}>
                    <div
                        className={`${grid} ${classes.row}`}
                        data-open={row.isOpen || undefined}
                        data-clickable={
                            (row.editor !== undefined &&
                                !!row.onToggle &&
                                !row.toggleDisabled) ||
                            undefined
                        }
                        onClick={(event) => {
                            if (
                                row.editor === undefined ||
                                !row.onToggle ||
                                row.toggleDisabled
                            )
                                return;
                            const target = event.target as HTMLElement;
                            if (
                                target.closest(
                                    'a, button, input, [role="radio"], [role="menuitem"]',
                                )
                            )
                                return;
                            row.onToggle();
                        }}
                    >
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
                        <div className={`${classes.cell} ${classes.relation}`}>
                            {row.relation}
                        </div>
                        {statusHeader ? (
                            <div
                                className={`${classes.cell} ${classes.status}`}
                            >
                                {row.status}
                            </div>
                        ) : null}
                        <div className={classes.actions}>
                            {row.menu}
                            {row.editor !== undefined && row.onToggle ? (
                                <ActionIcon
                                    variant="subtle"
                                    color="gray"
                                    aria-label={`Settings for ${row.label}`}
                                    aria-expanded={!!row.isOpen}
                                    disabled={row.toggleDisabled}
                                    onClick={row.onToggle}
                                >
                                    <MantineIcon
                                        icon={IconChevronDown}
                                        className={
                                            row.isOpen
                                                ? classes.chevronOpen
                                                : undefined
                                        }
                                    />
                                </ActionIcon>
                            ) : null}
                        </div>
                    </div>
                    {row.notice ? (
                        <div className={classes.notice}>{row.notice}</div>
                    ) : null}
                    {row.isOpen && row.editor ? (
                        <div
                            className={classes.editor}
                            role="region"
                            aria-label={`Settings for ${row.label}`}
                        >
                            {row.details && !row.isEditing ? (
                                <div className={classes.details}>
                                    <div>{row.details}</div>
                                    {row.onEdit ? (
                                        <Button
                                            variant="default"
                                            size="xs"
                                            leftSection={
                                                <MantineIcon
                                                    icon={IconPencil}
                                                />
                                            }
                                            onClick={row.onEdit}
                                        >
                                            Edit
                                        </Button>
                                    ) : null}
                                </div>
                            ) : (
                                row.editor
                            )}
                        </div>
                    ) : null}
                </Fragment>
            ))}
            {failed}
            {newRow ? (
                <>
                    <div
                        className={`${grid} ${classes.row}`}
                        data-open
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
                        className={classes.editor}
                        role="region"
                        aria-label={newRow.label}
                    >
                        {newRow.editor}
                    </div>
                </>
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
            <div key={index} className={`${classes.grid} ${classes.row}`}>
                <Skeleton h={22} w={22} radius="sm" />
                <div className={classes.nameCell}>
                    <Skeleton h={12} w="40%" radius="sm" mb={6} />
                    <Skeleton h={10} w="60%" radius="sm" />
                </div>
                <div className={`${classes.cell} ${classes.relation}`}>
                    <Skeleton h={12} w="70%" radius="sm" />
                </div>
                <span />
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
