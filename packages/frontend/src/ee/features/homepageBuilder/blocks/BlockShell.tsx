import { Box } from '@mantine/core';
import { type Icon } from '@tabler/icons-react';
import { type FC, type PropsWithChildren, type ReactNode } from 'react';
import MantineIcon from '../../../../components/common/MantineIcon';
import classes from './blockStyles.module.css';

export const MiniPill: FC<PropsWithChildren> = ({ children }) => (
    <span className={classes.miniPill}>{children}</span>
);

type BlockHeaderProps = {
    icon: Icon;
    title: string;
    pill?: string;
    /** Centre the header — used when the block's content is centred too, so
     * header and content read as one unit. */
    centered?: boolean;
    /** Right-aligned header controls (e.g. an admin-only action). */
    actions?: ReactNode;
    /** Editor only: makes the title editable in place. */
    onTitleChange?: (title: string) => void;
    /** Editor only: what an empty editable title falls back to. */
    titlePlaceholder?: string;
};

export const BlockHeader: FC<BlockHeaderProps> = ({
    icon,
    title,
    pill,
    centered = false,
    actions,
    onTitleChange,
    titlePlaceholder = 'Add a title',
}) => (
    <Box
        className={`${classes.sectionHeader}${
            centered ? ` ${classes.sectionHeaderCentered}` : ''
        }`}
        mb={10}
    >
        <MantineIcon icon={icon} size={14} color="dimmed" />
        {onTitleChange ? (
            <input
                className={`${classes.sectionTitle} ${classes.inlineTitle}`}
                aria-label="Block title"
                placeholder={titlePlaceholder}
                value={title}
                size={Math.max(title.length, titlePlaceholder.length, 11)}
                onChange={(e) => onTitleChange(e.currentTarget.value)}
            />
        ) : (
            <span className={classes.sectionTitle}>{title}</span>
        )}
        {pill ? <MiniPill>{pill}</MiniPill> : null}
        {actions ? (
            <span className={classes.sectionHeaderActions}>{actions}</span>
        ) : null}
    </Box>
);

export const IconSquare: FC<{ icon: Icon }> = ({ icon }) => (
    <div className={classes.iconSquare}>
        <MantineIcon icon={icon} size={16} />
    </div>
);
