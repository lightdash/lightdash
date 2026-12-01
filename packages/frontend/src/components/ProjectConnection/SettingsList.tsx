import { ActionIcon, Text, UnstyledButton } from '@mantine/core';
import { IconChevronDown, IconPlus } from '@tabler/icons-react';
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
    isOpen?: boolean;
    onToggle?: () => void;
    toggleDisabled?: boolean;
    menu?: ReactNode;
};

/** Rows with aligned columns; each row opens its settings in place. */
export const SettingsList: FC<{
    relationHeader: string;
    statusHeader?: string;
    rows: SettingsListRow[];
    addLabel?: string;
    onAdd?: () => void;
    summary?: ReactNode;
}> = ({ relationHeader, statusHeader, rows, addLabel, onAdd, summary }) => {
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
                        <div className={classes.cell}>{row.relation}</div>
                        {statusHeader ? (
                            <div className={classes.cell}>{row.status}</div>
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
                            {row.editor}
                        </div>
                    ) : null}
                </Fragment>
            ))}
            {addLabel && onAdd ? (
                <UnstyledButton className={classes.add} onClick={onAdd}>
                    <MantineIcon icon={IconPlus} size={14} />
                    {addLabel}
                </UnstyledButton>
            ) : null}
            {summary ? <div className={classes.summary}>{summary}</div> : null}
        </div>
    );
};
