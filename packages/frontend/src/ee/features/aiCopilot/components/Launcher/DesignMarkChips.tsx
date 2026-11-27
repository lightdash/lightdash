import { ActionIcon, Box, Tooltip } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../../../components/common/MantineIcon';
import { ComposerChip } from '../ChatElements/ComposerChip';
import styles from './DesignMarkChips.module.css';
import { type LauncherDesignMark } from './launcherDesignBridge';

type Props = {
    marks: LauncherDesignMark[];
    onClear: () => void;
};

/** What was marked on the page with Design Mode, waiting to go out with the next prompt. */
export const DesignMarkChips: FC<Props> = ({ marks, onClear }) => (
    <Box className={styles.chips}>
        {marks.map((mark) => (
            <ComposerChip
                key={mark.number}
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
                // Marks leave together: one cannot be taken out of a picture.
                remove={null}
                disabled={false}
            />
        ))}
        <Tooltip label="Remove the marks" position="top" openDelay={300}>
            <ActionIcon
                size="xs"
                c="dimmed"
                onClick={onClear}
                aria-label="Remove the marks"
            >
                <MantineIcon icon={IconX} size={12} />
            </ActionIcon>
        </Tooltip>
    </Box>
);
