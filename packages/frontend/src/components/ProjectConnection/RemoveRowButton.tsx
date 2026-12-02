import { ActionIcon, Tooltip } from '@mantine/core';
import { IconTrash } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../common/MantineIcon';
import classes from './RemoveRowButton.module.css';

export const RemoveRowButton: FC<{
    label: string;
    onClick: () => void;
    disabledReason?: string | null;
}> = ({ label, onClick, disabledReason = null }) => (
    <Tooltip
        label={disabledReason ?? label}
        w={disabledReason ? 260 : undefined}
        multiline={!!disabledReason}
        withinPortal
    >
        <ActionIcon
            variant="subtle"
            color="gray"
            className={classes.remove}
            aria-label={label}
            onClick={disabledReason ? undefined : onClick}
            aria-disabled={disabledReason ? true : undefined}
            data-disabled={disabledReason ? true : undefined}
        >
            <MantineIcon icon={IconTrash} />
        </ActionIcon>
    </Tooltip>
);
