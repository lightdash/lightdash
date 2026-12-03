import { type Explore } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { isModelDimensionId } from './isModelDimensionId';

const explore = {
    tables: {
        orders: {
            dimensions: {
                status: { name: 'status', table: 'orders' },
            },
        },
        customers: {
            dimensions: {
                first_name: { name: 'first_name', table: 'customers' },
            },
        },
    },
} as unknown as Explore;

describe('isModelDimensionId', () => {
    it('blocks a label matching a dimension short name on the same table', () => {
        expect(isModelDimensionId(explore, 'orders', 'status')).toBe(true);
    });

    it('blocks a label whose id equals a model dimension full id', () => {
        expect(isModelDimensionId(explore, 'orders', 'orders_status')).toBe(
            true,
        );
        expect(
            isModelDimensionId(explore, 'orders', 'customers_first_name'),
        ).toBe(true);
    });

    it('allows an id no model dimension uses', () => {
        expect(isModelDimensionId(explore, 'orders', 'order_status_2')).toBe(
            false,
        );
    });
});
