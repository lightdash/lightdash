import { CartesianSeriesType, type Series } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    buildCartesianEditorState,
    cartesianEditorActions,
    cartesianEditorReducer,
} from './cartesianEditorSlice';

const line = (field: string, connectNulls?: boolean): Series => ({
    type: CartesianSeriesType.LINE,
    encode: { xRef: { field: 'date' }, yRef: { field } },
    ...(connectNulls !== undefined && { connectNulls }),
});

describe('cartesianEditorSlice connectNullsApply', () => {
    it('sets the chart-wide value and clears what each series had set', () => {
        const seeded = buildCartesianEditorState({
            layout: { xField: 'date', yField: ['revenue', 'orders'] },
            eChartsConfig: {
                series: [line('revenue', false), line('orders', true)],
            },
        });

        const next = cartesianEditorReducer(
            seeded,
            cartesianEditorActions.connectNullsApply(false),
        );

        expect(next?.dirtyLayout?.connectNulls).toBe(false);
        expect(next?.dirtyEchartsConfig?.series).toEqual([
            line('revenue'),
            line('orders'),
        ]);
    });
});
