import { Button, Tooltip } from '@mantine/core';
import { IconRotate2 } from '@tabler/icons-react';
import { type FC } from 'react';
import MantineIcon from '../../../../../components/common/MantineIcon';
import {
    selectHaveFiltersChanged,
    useDashboardSelector,
    useHasDashboardTemporaryFilters,
} from '../../../../../features/dashboard/store';
import useDashboardContext from '../../../../../providers/Dashboard/useDashboardContext';
import { useUiStrings } from '../../../../providers/Embed/useUiStrings';
import classes from './EmbedDashboardFilters.module.css';

// Resets every filter once they changed, for viewers who cannot add filters
// (with "Add filter", the button carries its own reset)
export const EmbedResetFiltersButton: FC = () => {
    const getUiString = useUiStrings();
    const hasTemporaryFilters = useHasDashboardTemporaryFilters();
    const haveFiltersChanged =
        useDashboardSelector(selectHaveFiltersChanged) || hasTemporaryFilters;
    const setHaveFiltersChanged = useDashboardContext(
        (c) => c.setHaveFiltersChanged,
    );
    const resetDashboardFilters = useDashboardContext(
        (c) => c.resetDashboardFilters,
    );
    if (!haveFiltersChanged) return null;
    return (
        // TODO: create a common component for this
        <Tooltip label={getUiString('filters.resetAll')}>
            <Button
                data-dashboard-filter-control
                aria-label={getUiString('filters.resetAll')}
                size="xs"
                variant="default"
                color="gray"
                onClick={() => {
                    setHaveFiltersChanged(false);
                    resetDashboardFilters();
                }}
                classNames={{ root: classes.resetButton }}
            >
                <MantineIcon icon={IconRotate2} />
            </Button>
        </Tooltip>
    );
};
