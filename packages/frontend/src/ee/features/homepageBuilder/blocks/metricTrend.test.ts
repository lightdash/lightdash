import { isFavorableChange } from './metricTrend';

describe('isFavorableChange', () => {
    it('treats an increase as favourable by default', () => {
        expect(isFavorableChange(5, undefined)).toBe(true);
        expect(isFavorableChange(-5, false)).toBe(false);
    });

    it('treats an increase as unfavourable when colors are flipped', () => {
        expect(isFavorableChange(5, true)).toBe(false);
        expect(isFavorableChange(-5, true)).toBe(true);
    });

    it('treats no change as favourable either way', () => {
        expect(isFavorableChange(0, false)).toBe(true);
        expect(isFavorableChange(0, true)).toBe(true);
    });
});
