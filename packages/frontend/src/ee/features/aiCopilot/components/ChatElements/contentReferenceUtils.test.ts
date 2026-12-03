import { ChartKind } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import {
    buildContentReferenceSegments,
    getDataAppContextItemLabel,
    getPromptContextItemHref,
    getPromptContextItemKey,
} from './contentReferenceUtils';

describe('contentReferenceUtils', () => {
    it('leaves a typed word alone when it is the name of an attached model', () => {
        const result = buildContentReferenceSegments('add viewed orders then', [
            { type: 'semantic_model', modelName: 'orders', fieldName: null },
        ]);
        expect(result.segments).toEqual([
            { type: 'text', text: 'add viewed orders then' },
        ]);
        expect(result.matchedKeys.size).toBe(0);
    });

    it('leaves a typed word alone when it is the title of the attached page', () => {
        const result = buildContentReferenceSegments('open the Charts list', [
            {
                type: 'page',
                path: '/projects/p1/saved',
                title: 'Charts',
                summary: null,
            },
        ]);
        expect(result.segments).toEqual([
            { type: 'text', text: 'open the Charts list' },
        ]);
        expect(result.matchedKeys.size).toBe(0);
    });

    it('tells two attached pages apart by their path', () => {
        const keys = ['/projects/p1/saved', '/projects/p1/dashboards'].map(
            (path) =>
                getPromptContextItemKey({
                    type: 'page',
                    path,
                    title: 'Page',
                    summary: null,
                }),
        );
        expect(new Set(keys).size).toBe(2);
    });

    it('turns mentioned content labels into ordered reference segments', () => {
        const result = buildContentReferenceSegments(
            'Table Calculations Tests Dashboard & [Fanout] Inflated vs Safe [Fanout] One-to-One Addresses use these as inspo',
            [
                {
                    type: 'dashboard',
                    dashboardUuid: 'dashboard-1',
                    dashboardSlug: 'table-calculations-tests-dashboard',
                    displayName: 'Table Calculations Tests Dashboard',
                    pinnedVersionUuid: null,
                    runtimeOverrides: null,
                },
                {
                    type: 'chart',
                    chartUuid: 'chart-1',
                    chartSlug: 'fanout-inflated-vs-safe',
                    displayName: '[Fanout] Inflated vs Safe',
                    pinnedVersionUuid: null,
                    runtimeOverrides: null,
                    chartKind: ChartKind.VERTICAL_BAR,
                },
                {
                    type: 'chart',
                    chartUuid: 'chart-2',
                    chartSlug: 'fanout-one-to-one-addresses',
                    displayName: '[Fanout] One-to-One Addresses',
                    pinnedVersionUuid: null,
                    runtimeOverrides: null,
                    chartKind: ChartKind.VERTICAL_BAR,
                },
            ],
        );

        expect(result.segments).toEqual([
            expect.objectContaining({
                type: 'reference',
                key: 'dashboard:dashboard-1',
                label: 'Table Calculations Tests Dashboard',
            }),
            { type: 'text', text: ' & ' },
            expect.objectContaining({
                type: 'reference',
                key: 'chart:chart-1',
                label: '[Fanout] Inflated vs Safe',
            }),
            { type: 'text', text: ' ' },
            expect.objectContaining({
                type: 'reference',
                key: 'chart:chart-2',
                label: '[Fanout] One-to-One Addresses',
            }),
            { type: 'text', text: ' use these as inspo' },
        ]);
        expect([...result.matchedKeys]).toEqual([
            'dashboard:dashboard-1',
            'chart:chart-1',
            'chart:chart-2',
        ]);
    });

    it('renders a reference chip for every occurrence of a repeated tag', () => {
        const result = buildContentReferenceSegments(
            'test charliedowler/Slugger charliedowler/Slugger charliedowler/Slugger',
            [{ type: 'repository', fullName: 'charliedowler/Slugger' }],
        );

        const references = result.segments.filter(
            (segment) => segment.type === 'reference',
        );
        expect(references).toHaveLength(3);
        expect(
            references.every(
                (segment) =>
                    segment.type === 'reference' &&
                    segment.label === 'charliedowler/Slugger',
            ),
        ).toBe(true);
        // The key is still recorded once for pinned-card accounting.
        expect([...result.matchedKeys]).toEqual([
            'repository:charliedowler/Slugger',
        ]);
    });

    it('matches a same-named file and repository to separate occurrences', () => {
        const result = buildContentReferenceSegments(
            'compare file hello/world with repo hello/world',
            [
                { type: 'file', path: 'hello/world' },
                { type: 'repository', fullName: 'hello/world' },
            ],
        );

        const references = result.segments.filter(
            (segment) => segment.type === 'reference',
        );
        // Two occurrences, two distinct references — the first goes to the file,
        // the second to the repository (not the file twice).
        expect(references.map((s) => s.type === 'reference' && s.key)).toEqual([
            'file:hello/world',
            'repository:hello/world',
        ]);
        expect([...result.matchedKeys]).toEqual([
            'file:hello/world',
            'repository:hello/world',
        ]);
    });

    it('does not match a label inside a larger word', () => {
        const result = buildContentReferenceSegments(
            'please reorders the list',
            [{ type: 'file', path: 'orders' }],
        );

        // `orders` lives inside `reorders` — it is not a real reference, so no
        // chip should be rendered and the key should not be recorded.
        const references = result.segments.filter(
            (segment) => segment.type === 'reference',
        );
        expect(references).toHaveLength(0);
        expect([...result.matchedKeys]).toEqual([]);
    });

    it('still matches a path-like label next to sentence punctuation', () => {
        const result = buildContentReferenceSegments(
            'see (acme/dbt) and models/orders.sql, then stop',
            [
                { type: 'repository', fullName: 'acme/dbt' },
                { type: 'file', path: 'models/orders.sql' },
            ],
        );

        // Brackets and a trailing comma are token boundaries, not word
        // characters, so the references are still recognised.
        const references = result.segments.filter(
            (segment) => segment.type === 'reference',
        );
        expect(references.map((s) => s.type === 'reference' && s.key)).toEqual([
            'repository:acme/dbt',
            'file:models/orders.sql',
        ]);
    });

    it('renders an attached external source as a stable reference', () => {
        const result = buildContentReferenceSegments(
            'compare Databricks finance with warehouse revenue',
            [
                {
                    type: 'external_source',
                    sourceUuid: 'source-1',
                    sourceType: null,
                    displayName: 'Databricks finance',
                    tables: [],
                },
            ],
        );

        expect(result.segments).toEqual([
            { type: 'text', text: 'compare ' },
            expect.objectContaining({
                type: 'reference',
                key: 'external_source:source-1',
                label: 'Databricks finance',
            }),
            { type: 'text', text: ' with warehouse revenue' },
        ]);
    });

    it('matches a standalone whole-word label (the irreducible text-match case)', () => {
        const result = buildContentReferenceSegments(
            'the orders table tracks orders by day',
            [{ type: 'file', path: 'orders' }],
        );

        // Documents a known limitation: a coincidental standalone word equal to
        // a label still matches, because the stored message carries no mention
        // offsets. Mitigated in practice by labels being path-like.
        const references = result.segments.filter(
            (segment) => segment.type === 'reference',
        );
        expect(references).toHaveLength(2);
    });

    it('never inlines an element reference, even when its wire string appears in the text', () => {
        const message = 'make [h1 "FORMULA 1" @src/App.jsx:14] bigger';
        const item = {
            type: 'data_app_element' as const,
            appUuid: 'app-1',
            version: 3,
            tag: 'h1',
            text: 'FORMULA 1',
            loc: 'src/App.jsx:14',
            appSlug: 'f1-standings',
            displayName: 'F1 standings',
        };
        const result = buildContentReferenceSegments(message, [item]);

        expect(result.segments).toEqual([{ type: 'text', text: message }]);
        expect(result.matchedKeys.size).toBe(0);
        expect(getPromptContextItemKey(item)).toBe(
            'data_app_element:app-1:3:[h1 "FORMULA 1" @src/App.jsx:14]',
        );
    });

    it('resolves key, chip label with pinned version, and href for a data app', () => {
        const item = {
            type: 'data_app' as const,
            appUuid: 'app-1',
            appSlug: 'f1-standings',
            displayName: 'F1 standings',
            pinnedVersion: 3,
            isPersonal: false,
        };

        expect(getPromptContextItemKey(item)).toBe('data_app:app-1');
        expect(getDataAppContextItemLabel(item)).toBe('F1 standings v3');
        expect(
            getDataAppContextItemLabel({ ...item, pinnedVersion: null }),
        ).toBe('F1 standings');
        expect(getPromptContextItemHref(item, 'project-1')).toBe(
            '/projects/project-1/apps/app-1/view',
        );
    });

    it.each([
        ['q3-review', '/projects/project-1/documents/q3-review'],
        [null, '/projects/project-1/documents/doc-1'],
    ])(
        'links a pinned Document by slug %j when known',
        (documentSlug, href) => {
            expect(
                getPromptContextItemHref(
                    {
                        type: 'document',
                        documentUuid: 'doc-1',
                        documentSlug,
                        pinnedVersionUuid: null,
                        displayName: 'Q3 review',
                    },
                    'project-1',
                ),
            ).toBe(href);
        },
    );
});
