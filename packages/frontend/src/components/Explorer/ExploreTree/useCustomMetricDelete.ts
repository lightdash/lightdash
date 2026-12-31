import { isAdditionalMetric } from '@lightdash/common';
import useTracking from '../../../providers/Tracking/useTracking';
import { EventName } from '../../../types/Events';
import { useCustomMetricTarget } from '../CustomMetricModal/hooks/useCustomMetricTarget';
import { type NodeItem } from './TableTree/Tree/types';

type Args = {
    item: NodeItem;
    fieldId: string;
    isHover: boolean;
    mergeSourceId: string | undefined;
};

/**
 * Inline delete affordance for custom metric rows in the explore sidebar
 * (pinned Selected section and tree). Deleting is the same action as the
 * overflow menu's "Delete custom metric" item.
 */
export const useCustomMetricDelete = ({
    item,
    fieldId,
    isHover,
    mergeSourceId,
}: Args) => {
    const target = useCustomMetricTarget(mergeSourceId);
    const { track } = useTracking();

    const showDeleteAction = isHover && isAdditionalMetric(item);

    const handleDeleteClick = (e: React.MouseEvent<HTMLButtonElement>) => {
        e.stopPropagation();
        track({ name: EventName.REMOVE_CUSTOM_METRIC_CLICKED });
        target?.removeMetric(fieldId);
    };

    return { showDeleteAction, handleDeleteClick };
};
