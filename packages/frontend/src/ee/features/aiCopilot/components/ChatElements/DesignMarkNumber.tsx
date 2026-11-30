import { Box } from '@mantine/core';
import { type FC } from 'react';
import styles from './DesignMarkNumber.module.css';

/** The number of a Design Mode mark, as its pin shows it on the page. */
export const DesignMarkNumber: FC<{ number: number }> = ({ number }) => (
    <Box component="span" className={styles.number}>
        {number}
    </Box>
);
