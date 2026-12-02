import { Skeleton, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { IconPlus } from '@tabler/icons-react';
import {
    Fragment,
    useEffect,
    useId,
    useRef,
    type FC,
    type ReactNode,
    type RefObject,
} from 'react';
import MantineIcon from '../common/MantineIcon';
import classes from './SettingsList.module.css';

export type SettingsListRow = {
    key: string;
    label: string;
    icon: ReactNode;
    summary?: ReactNode;
    status?: ReactNode;
    meta?: ReactNode;
    notice?: ReactNode;
    detail: ReactNode;
    rail?: ReactNode;
};

const NEW_ROW_KEY = '__new__';

const FILL_MIN_WIDTH = 620;
const FILL_MIN_HEIGHT = 360;
const FILL_BOTTOM_GAP = 24;

const useFillViewport = (ref: RefObject<HTMLDivElement | null>) => {
    useEffect(() => {
        const element = ref.current;
        if (!element) return undefined;
        const update = () => {
            if (element.clientWidth < FILL_MIN_WIDTH) {
                element.style.removeProperty('--fill-height');
                delete element.dataset.fill;
                return;
            }
            const top = element.getBoundingClientRect().top;
            const height = Math.max(
                FILL_MIN_HEIGHT,
                window.innerHeight - Math.max(top, 0) - FILL_BOTTOM_GAP,
            );
            element.style.setProperty('--fill-height', `${height}px`);
            element.dataset.fill = 'true';
        };
        update();
        window.addEventListener('resize', update);
        const observer =
            typeof ResizeObserver === 'undefined'
                ? undefined
                : new ResizeObserver(update);
        observer?.observe(element);
        return () => {
            window.removeEventListener('resize', update);
            observer?.disconnect();
        };
    }, [ref]);
};

export const SettingsList: FC<{
    label: string;
    rows: SettingsListRow[];
    selectedKey: string | undefined;
    onSelect: (key: string) => void;
    addLabel?: string;
    onAdd?: () => void;
    addDisabled?: boolean;
    addDisabledReason?: string | null;
    summary?: ReactNode;
    newRow?: { label: string; draftLabel?: string; editor: ReactNode };
    failed?: ReactNode;
    scrollOnMount?: boolean;
}> = ({
    label,
    rows,
    selectedKey,
    onSelect,
    addLabel,
    onAdd,
    addDisabled = false,
    addDisabledReason,
    summary,
    newRow,
    failed,
    scrollOnMount = false,
}) => {
    const id = useId();
    const rootRef = useRef<HTMLDivElement>(null);
    useFillViewport(rootRef);
    const scrolled = useRef(false);
    const hasRows = rows.length > 0;
    useEffect(() => {
        if (!scrollOnMount || !hasRows || scrolled.current) return;
        scrolled.current = true;
        rootRef.current?.scrollIntoView?.({ block: 'start' });
    }, [scrollOnMount, hasRows]);

    const activeKey = newRow ? NEW_ROW_KEY : selectedKey;
    const selectedRow = newRow
        ? undefined
        : rows.find((row) => row.key === activeKey);
    const panelLabel = newRow
        ? newRow.label
        : selectedRow
          ? `Settings for ${selectedRow.label}`
          : undefined;

    return (
        <div className={classes.root} ref={rootRef}>
            <div className={classes.layout}>
                <div className={classes.list}>
                    <div
                        role="tablist"
                        aria-label={label}
                        aria-orientation="vertical"
                        className={classes.tabs}
                    >
                        {rows.map((row) => {
                            const isSelected = row.key === activeKey;
                            const describedBy = `${id}-${row.key}-about`;
                            return (
                                <UnstyledButton
                                    key={row.key}
                                    id={`${id}-${row.key}`}
                                    role="tab"
                                    aria-label={row.label}
                                    aria-describedby={
                                        row.summary || row.status
                                            ? describedBy
                                            : undefined
                                    }
                                    aria-selected={isSelected}
                                    data-selected={isSelected || undefined}
                                    data-row-key={row.key}
                                    className={classes.item}
                                    onClick={() => onSelect(row.key)}
                                >
                                    <span className={classes.icon}>
                                        {row.icon}
                                    </span>
                                    <span className={classes.itemText}>
                                        <Text
                                            component="span"
                                            fw={600}
                                            size="sm"
                                            truncate
                                        >
                                            {row.label}
                                        </Text>
                                        <span
                                            id={describedBy}
                                            className={classes.about}
                                        >
                                            {row.status ? (
                                                <span
                                                    className={classes.status}
                                                >
                                                    {row.status}
                                                </span>
                                            ) : null}
                                            {row.summary ? (
                                                <Text
                                                    component="span"
                                                    size="xs"
                                                    c="dimmed"
                                                    truncate
                                                >
                                                    {row.summary}
                                                </Text>
                                            ) : null}
                                        </span>
                                    </span>
                                </UnstyledButton>
                            );
                        })}
                        {newRow ? (
                            <UnstyledButton
                                id={`${id}-${NEW_ROW_KEY}`}
                                role="tab"
                                aria-label={newRow.draftLabel || newRow.label}
                                aria-selected
                                data-selected
                                className={classes.item}
                            >
                                <span className={classes.newIcon}>
                                    <MantineIcon icon={IconPlus} size={12} />
                                </span>
                                <span className={classes.itemText}>
                                    <Text
                                        component="span"
                                        fw={600}
                                        size="sm"
                                        c={
                                            newRow.draftLabel
                                                ? undefined
                                                : 'dimmed'
                                        }
                                        truncate
                                    >
                                        {newRow.draftLabel || newRow.label}
                                    </Text>
                                    {newRow.draftLabel ? (
                                        <Text
                                            component="span"
                                            size="xs"
                                            c="dimmed"
                                        >
                                            {newRow.label}
                                        </Text>
                                    ) : null}
                                </span>
                            </UnstyledButton>
                        ) : null}
                    </div>
                    {failed}
                    {addLabel && onAdd && !newRow ? (
                        <Tooltip
                            w={300}
                            multiline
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
                </div>
                <div
                    role={panelLabel ? 'tabpanel' : undefined}
                    aria-label={panelLabel}
                    className={classes.panel}
                >
                    <div
                        className={classes.panelBody}
                        data-with-rail={
                            !newRow && selectedRow?.rail ? true : undefined
                        }
                    >
                        <div className={classes.main}>
                            {selectedRow?.meta ? (
                                <div className={classes.meta}>
                                    {selectedRow.meta}
                                </div>
                            ) : null}
                            {selectedRow?.notice ? (
                                <div className={classes.notice}>
                                    {selectedRow.notice}
                                </div>
                            ) : null}
                            {newRow ? newRow.editor : selectedRow?.detail}
                        </div>
                        {!newRow && selectedRow?.rail ? (
                            <aside
                                className={classes.rail}
                                aria-label={`About ${selectedRow.label}`}
                            >
                                {selectedRow.rail}
                            </aside>
                        ) : null}
                    </div>
                </div>
            </div>
            {summary ? <div className={classes.summary}>{summary}</div> : null}
        </div>
    );
};

export const SettingsListSkeleton: FC<{ rows?: number }> = ({ rows = 2 }) => {
    const rootRef = useRef<HTMLDivElement>(null);
    useFillViewport(rootRef);
    return (
        <div
            className={classes.root}
            ref={rootRef}
            aria-busy="true"
            aria-label="Loading"
        >
            <div className={classes.layout}>
                <div className={classes.list}>
                    {Array.from({ length: rows }, (_, index) => (
                        <div key={index} className={classes.item}>
                            <Skeleton h={22} w={22} radius="sm" />
                            <span className={classes.itemText}>
                                <Skeleton h={12} w="70%" radius="sm" mb={6} />
                                <Skeleton h={10} w="50%" radius="sm" />
                            </span>
                        </div>
                    ))}
                </div>
                <div className={classes.panel}>
                    <Skeleton h={12} w="40%" radius="sm" mb={12} />
                    <Skeleton h={32} radius="sm" mb={12} />
                    <Skeleton h={32} radius="sm" />
                </div>
            </div>
        </div>
    );
};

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
