import { FeatureFlags, WarehouseTypes } from '@lightdash/common';
import { useCallback } from 'react';
import { useServerFeatureFlag } from '../../hooks/useServerOrClientFeatureFlag';

/**
 * Whether a warehouse type can be picked for a new connection. Only gates the
 * pickers: saved connections of any type still render and stay editable.
 */
export const useIsWarehouseTypeOffered = () => {
    const fabricFlag = useServerFeatureFlag(
        FeatureFlags.MicrosoftFabricWarehouse,
    );
    const isFabricEnabled = fabricFlag.data?.enabled === true;

    const isWarehouseTypeOffered = useCallback(
        (warehouseType: WarehouseTypes) =>
            warehouseType !== WarehouseTypes.FABRIC || isFabricEnabled,
        [isFabricEnabled],
    );

    return { isWarehouseTypeOffered, isLoading: fabricFlag.isInitialLoading };
};
