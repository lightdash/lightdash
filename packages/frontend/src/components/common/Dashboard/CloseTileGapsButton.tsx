import { ActionIcon, Tooltip } from '@mantine/core';
import { IconLayoutAlignTop } from '@tabler/icons-react';
import { memo } from 'react';
import {
    dashboardEditActions,
    selectCanCloseTileGaps,
    useDashboardDispatch,
    useDashboardSelector,
} from '../../../features/dashboard/store';
import MantineIcon from '../MantineIcon';

export const CloseTileGapsButton = memo(() => {
    const dispatch = useDashboardDispatch();
    const canCloseGaps = useDashboardSelector(selectCanCloseTileGaps);
    const closeGaps = () => dispatch(dashboardEditActions.closeTileGaps());

    return (
        <Tooltip label={canCloseGaps ? 'Close gaps' : 'No gaps to close'}>
            <ActionIcon
                size="md"
                aria-label="Close gaps"
                disabled={!canCloseGaps}
                onClick={closeGaps}
            >
                <MantineIcon icon={IconLayoutAlignTop} />
            </ActionIcon>
        </Tooltip>
    );
});
CloseTileGapsButton.displayName = 'CloseTileGapsButton';
