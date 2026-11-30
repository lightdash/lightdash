import { Box } from '@mantine/core';
import { type FC } from 'react';
import styles from './SentDesignMark.module.css';

/** A Design Mode mark on a sent message: quieter than the one waiting in the composer. */
export const SentDesignMark: FC<{ number: number; label: string }> = ({
    number,
    label,
}) => (
    <Box className={styles.chip} title={label}>
        <span className={styles.number}>{number}</span>
        <span className={styles.label}>{label}</span>
    </Box>
);
