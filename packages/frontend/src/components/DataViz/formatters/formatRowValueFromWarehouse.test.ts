import { DimensionType } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { formatRowValueFromWarehouse } from './formatRowValueFromWarehouse';

describe('formatRowValueFromWarehouse', () => {
    it('renders date columns without a time component', () => {
        expect(
            formatRowValueFromWarehouse(
                '2024-05-25T00:00:00.000Z',
                DimensionType.DATE,
            ),
        ).toBe('2024-05-25');
        expect(
            formatRowValueFromWarehouse(
                new Date('2024-05-25T00:00:00.000Z'),
                DimensionType.DATE,
            ),
        ).toBe('2024-05-25');
        expect(
            formatRowValueFromWarehouse('2024-05-25', DimensionType.DATE),
        ).toBe('2024-05-25');
    });

    it('keeps timestamp and untyped columns unchanged', () => {
        expect(
            formatRowValueFromWarehouse(
                '2024-05-25T13:45:10.000Z',
                DimensionType.TIMESTAMP,
            ),
        ).toBe('2024-05-25T13:45:10.000Z');
        expect(formatRowValueFromWarehouse('2024-05-25T00:00:00.000Z')).toBe(
            '2024-05-25T00:00:00.000Z',
        );
    });

    it('falls back to the raw value when a date column is unparseable', () => {
        expect(
            formatRowValueFromWarehouse('not a date', DimensionType.DATE),
        ).toBe('not a date');
    });

    it('keeps the null and undefined placeholders', () => {
        expect(formatRowValueFromWarehouse(null, DimensionType.DATE)).toBe('∅');
        expect(formatRowValueFromWarehouse(undefined, DimensionType.DATE)).toBe(
            '-',
        );
    });
});
