import { describe, expect, it } from 'vitest';
import { stripTabTitle } from './documentTitleStore';

// The test build runs with DEV on, so tab titles carry the "(DEV) " prefix.
describe('stripTabTitle', () => {
    it("keeps only the page's own title", () => {
        expect(
            stripTabTitle('(DEV) Saved charts - Lightdash', 'Lightdash'),
        ).toBe('Saved charts');
    });

    it('follows a white-label app name', () => {
        expect(stripTabTitle('(DEV) Settings - Acme', 'Acme')).toBe('Settings');
    });

    it('keeps a dash that belongs to the page title', () => {
        expect(
            stripTabTitle('(DEV) Sales - EMEA - Lightdash', 'Lightdash'),
        ).toBe('Sales - EMEA');
    });

    it('is empty for a page that has no title of its own', () => {
        expect(stripTabTitle('(DEV) Lightdash', 'Lightdash')).toBe('');
        expect(stripTabTitle('(DEV) Loading…', null)).toBe('');
    });
});
