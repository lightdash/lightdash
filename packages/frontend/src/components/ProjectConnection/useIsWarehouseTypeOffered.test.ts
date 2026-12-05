import { FeatureFlags, WarehouseTypes } from '@lightdash/common';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useIsWarehouseTypeOffered } from './useIsWarehouseTypeOffered';

const flag = vi.hoisted(() => ({
    data: undefined as { enabled: boolean } | undefined,
    isInitialLoading: false,
}));
const useServerFeatureFlag = vi.hoisted(() => vi.fn(() => flag));

vi.mock('../../hooks/useServerOrClientFeatureFlag', () => ({
    useServerFeatureFlag,
}));

const otherWarehouseTypes = Object.values(WarehouseTypes).filter(
    (type) => type !== WarehouseTypes.FABRIC,
);

describe('useIsWarehouseTypeOffered', () => {
    beforeEach(() => {
        flag.data = undefined;
        flag.isInitialLoading = false;
    });

    it('reads the Microsoft Fabric flag', () => {
        renderHook(() => useIsWarehouseTypeOffered());
        expect(useServerFeatureFlag).toHaveBeenCalledWith(
            FeatureFlags.MicrosoftFabricWarehouse,
        );
    });

    it.each([
        ['off', { enabled: false }],
        ['unresolved', undefined],
    ])('hides only Microsoft Fabric while the flag is %s', (_state, data) => {
        flag.data = data;
        const { result } = renderHook(() => useIsWarehouseTypeOffered());

        expect(
            result.current.isWarehouseTypeOffered(WarehouseTypes.FABRIC),
        ).toBe(false);
        otherWarehouseTypes.forEach((type) =>
            expect(result.current.isWarehouseTypeOffered(type)).toBe(true),
        );
    });

    it('offers Microsoft Fabric when the flag is on', () => {
        flag.data = { enabled: true };
        const { result } = renderHook(() => useIsWarehouseTypeOffered());

        expect(
            result.current.isWarehouseTypeOffered(WarehouseTypes.FABRIC),
        ).toBe(true);
    });
});
