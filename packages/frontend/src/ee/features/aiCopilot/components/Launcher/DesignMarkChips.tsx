import { Box } from '@mantine/core';
import { type FC } from 'react';
import { ComposerChip } from '../ChatElements/ComposerChip';
import styles from './DesignMarkChips.module.css';
import { type LauncherDesignMark } from './launcherDesignBridge';

type Props = {
    marks: LauncherDesignMark[];
    onRemove: (number: number) => void;
    /** A chip is pointed at, or no longer is. */
    onHighlight: (number: number | null) => void;
};

/** What was marked on the page with Design Mode, waiting to go out with the next prompt. */
export const DesignMarkChips: FC<Props> = ({
    marks,
    onRemove,
    onHighlight,
}) => (
    <Box className={styles.chips}>
        {marks.map((mark) => (
            <Box
                key={mark.number}
                className={styles.chip}
                onMouseEnter={() => onHighlight(mark.number)}
                onMouseLeave={() => onHighlight(null)}
            >
                <ComposerChip
                    icon={
                        <Box
                            component="span"
                            className={styles.number}
                            __vars={{ '--mark-color': mark.color }}
                        >
                            {mark.number}
                        </Box>
                    }
                    label={mark.label}
                    remove={{
                        label: `Remove mark ${mark.number}, ${mark.label}`,
                        onClick: () => {
                            onHighlight(null);
                            onRemove(mark.number);
                        },
                    }}
                    disabled={false}
                />
            </Box>
        ))}
    </Box>
);
