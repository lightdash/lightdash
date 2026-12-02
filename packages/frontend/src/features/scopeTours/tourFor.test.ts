import { describe, expect, it } from 'vitest';
import { APP_SIDEBAR_ITEMS } from '../../components/AppSidebar/appSidebarNavigation';
import { SCOPE_TOURS } from './generated';
import { lessonScopesFor, stepsForLeftNavigation, tourFor } from './tourFor';

describe('tourFor', () => {
    it('answers a generated tour by its scope name', () => {
        const [scope] = Object.keys(SCOPE_TOURS);
        expect(tourFor(scope)).toBe(SCOPE_TOURS[scope]);
    });
    it('answers nothing for names that only exist on Object.prototype', () => {
        expect(tourFor('constructor')).toBeUndefined();
        expect(tourFor('toString')).toBeUndefined();
        expect(tourFor('hasOwnProperty')).toBeUndefined();
        expect(tourFor('__proto__')).toBeUndefined();
    });
    it('answers nothing for an empty or missing name', () => {
        expect(tourFor('')).toBeUndefined();
        expect(tourFor(null)).toBeUndefined();
        expect(tourFor(undefined)).toBeUndefined();
    });
});

describe('lessonScopesFor', () => {
    it('answers every scope a covering lesson teaches, from either name', () => {
        expect(lessonScopesFor('manage:ContentVerification')).toEqual([
            'manage:ContentVerification',
            'view:ContentVerification',
        ]);
        expect(lessonScopesFor('view:ContentVerification')).toEqual([
            'manage:ContentVerification',
            'view:ContentVerification',
        ]);
    });
    it('answers a lesson that covers nothing, or an unknown name, with itself', () => {
        expect(lessonScopesFor('view:Dashboard')).toEqual(['view:Dashboard']);
        expect(lessonScopesFor('view:Nothing')).toEqual(['view:Nothing']);
    });
});

describe('stepsForLeftNavigation', () => {
    const steps = tourFor('view:Dashboard')?.steps ?? [];
    const adapted = stepsForLeftNavigation(steps);

    it('never asks the learner to open a menu the sidebar does not have', () => {
        const asked = adapted.flatMap((step) => [step.target, ...step.via]);
        expect(asked).not.toContain('[data-tour-nav="browse"]');
        expect(asked).not.toContain('[data-tour-nav="new"]');
    });

    it('skips the Project settings menu item, since Settings opens it directly', () => {
        const deleted = stepsForLeftNavigation(
            tourFor('manage:DeletedContent')?.steps ?? [],
        );
        const asked = deleted.flatMap((step) => [step.target, ...step.via]);
        expect(asked).toContain('[data-tour-nav="settings"]');
        expect(asked).not.toContain('[data-tour-nav="project-settings"]');
    });

    it('opens the account menu on the way to Settings', () => {
        const deleted = stepsForLeftNavigation(
            tourFor('manage:DeletedContent')?.steps ?? [],
        );
        const settingsStep = deleted.find(
            (step) => step.target === '[data-tour-nav="settings"]',
        );
        expect(settingsStep?.detour?.map((hop) => hop.target)).toContain(
            '[data-tour-nav="account"]',
        );
        const laterStep = deleted.find((step) =>
            step.via.includes('[data-tour-nav="settings"]'),
        );
        expect(
            laterStep?.via[
                laterStep.via.indexOf('[data-tour-nav="settings"]') - 1
            ],
        ).toBe('[data-tour-nav="account"]');
    });

    it('only points at navigation the sidebar has, in every lesson', () => {
        // Sidebar rows, the account menu and its Settings entry, and the
        // project pages listed on the Settings page itself.
        const reachable = new Set([
            ...Object.values(APP_SIDEBAR_ITEMS).map((item) => item.tourNav),
            'account',
            'settings',
            'recently-deleted',
            'validator',
        ]);
        const unreachable = Object.entries(SCOPE_TOURS).flatMap(
            ([scope, tour]) =>
                stepsForLeftNavigation(tour.steps)
                    .flatMap((step) => [step.target ?? '', ...step.via])
                    .flatMap(
                        (selector) =>
                            /^\[data-tour-nav="([^"]+)"\]$/.exec(
                                selector,
                            )?.[1] ?? [],
                    )
                    .filter((nav) => !reachable.has(nav))
                    .map((nav) => `${scope}: ${nav}`),
        );
        expect([...new Set(unreachable)]).toEqual([]);
    });

    it.each([
        ['manage:Dashboard', 'create-dashboard', 'all-dashboards'],
        ['manage:Document', 'create-document', 'all-documents'],
        ['create:DataApp', 'create-data-app', 'all-apps'],
    ])(
        'starts %s from the create button on its list page',
        (scope, createAnchor, listNav) => {
            const create = stepsForLeftNavigation(
                tourFor(scope)?.steps ?? [],
            ).find(
                (step) =>
                    step.target === `[data-tour-anchor="${createAnchor}"]`,
            );
            expect(create?.detour?.map((hop) => hop.target)).toEqual([
                `[data-tour-nav="${listNav}"]`,
            ]);
        },
    );

    it.each([
        ['view:Space', 'all-spaces'],
        ['view:PinnedItems', 'home'],
    ])(
        'acts on the sidebar row when %s acts on a navbar control',
        (scope, sidebarNav) => {
            const targets = stepsForLeftNavigation(
                tourFor(scope)?.steps ?? [],
            ).map((step) => step.target);
            expect(targets).toContain(`[data-tour-nav="${sidebarNav}"]`);
            expect(targets).not.toContain(
                `[data-tour-scope="${scope}"][data-tour-step="2"]`,
            );
        },
    );

    it('keeps the destination the menu led to', () => {
        expect(adapted.map((step) => step.target)).toContain(
            '[data-tour-nav="all-dashboards"]',
        );
    });

    it('leaves a lesson that never used those menus as it was', () => {
        const untouched = steps.filter(
            (step) => !step.target?.includes('data-tour-nav'),
        );
        expect(
            stepsForLeftNavigation(untouched).map((step) => step.title),
        ).toEqual(untouched.map((step) => step.title));
    });
});
