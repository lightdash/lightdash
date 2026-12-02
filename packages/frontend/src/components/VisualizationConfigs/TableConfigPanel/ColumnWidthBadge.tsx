import { ActionIcon, Text, Tooltip } from '@mantine/core';
import { IconX } from '@tabler/icons-react';
import { type FC } from 'react';
import { PolymorphicGroupButton } from '../../common/PolymorphicGroupButton';
import styles from './ColumnWidthBadge.module.css';

type Props = {
    width: number;
    resetLabel: string;
    onReset: () => void;
};

const ColumnWidthBadge: FC<Props> = ({ width, resetLabel, onReset }) => (
    <Tooltip position="top" label={resetLabel}>
        <PolymorphicGroupButton
            component="div"
            gap={2}
            wrap="nowrap"
            bg="ldGray.1"
            className={styles.badge}
            onClick={onReset}
        >
            <Text size="xs" c="dimmed">
                {Math.round(width)}px
            </Text>
            <ActionIcon size="xs" variant="transparent" aria-label={resetLabel}>
                <IconX size={12} />
            </ActionIcon>
        </PolymorphicGroupButton>
    </Tooltip>
);

export default ColumnWidthBadge;
