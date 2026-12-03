import { startsBelowHeight } from './dashboardBlockHeight';

// One grid row is 65px
describe('startsBelowHeight', () => {
    it('keeps a tile that starts inside the height, even when it runs past it', () => {
        expect(startsBelowHeight({ y: 6 }, 560)).toBe(false);
    });

    it('holds back a tile that starts at or below the height', () => {
        expect(startsBelowHeight({ y: 12 }, 560)).toBe(true);
        expect(startsBelowHeight({ y: 8 }, 520)).toBe(true);
    });
});
