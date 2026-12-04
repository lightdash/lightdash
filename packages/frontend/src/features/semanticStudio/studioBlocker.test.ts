import { describe, expect, it } from 'vitest';
import { deploysWithCli, showsBlockedNotice } from './studioBlocker';

describe('deploysWithCli', () => {
    it('offers the CLI only where a deploy would land for this person', () => {
        expect(deploysWithCli(null)).toBe(true);
        expect(deploysWithCli('models_from_outside')).toBe(true);
        expect(deploysWithCli('no_access')).toBe(false);
        expect(deploysWithCli('preview_project')).toBe(false);
        expect(deploysWithCli('unsupported_connection')).toBe(false);
        expect(deploysWithCli('no_repository_access')).toBe(false);
        expect(deploysWithCli('github_app_missing')).toBe(false);
    });
});

describe('showsBlockedNotice', () => {
    it("leaves the project's read-only notice off a live source's explore", () => {
        expect(
            showsBlockedNotice({
                blocker: 'unsupported_connection',
                isLiveExplore: false,
            }),
        ).toBe(true);
        expect(
            showsBlockedNotice({
                blocker: 'unsupported_connection',
                isLiveExplore: true,
            }),
        ).toBe(false);
        expect(
            showsBlockedNotice({ blocker: null, isLiveExplore: false }),
        ).toBe(false);
    });
});
