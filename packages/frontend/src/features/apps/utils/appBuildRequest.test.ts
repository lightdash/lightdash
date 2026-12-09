import { describe, expect, it } from 'vitest';
import {
    resolveNewAppDesignUuid,
    toAppClarifyParams,
    toAppGeneratePayload,
    type AppBuildRequest,
} from './appBuildRequest';

const request = (
    overrides: Partial<AppBuildRequest> = {},
): AppBuildRequest => ({
    prompt: 'a dashboard that shows performance',
    template: 'dashboard',
    fileIds: ['file-1'],
    appUuid: 'app-1',
    charts: [{ uuid: 'chart-1', includeSampleData: true, linkLive: false }],
    dashboard: { uuid: 'dashboard-1', includeSampleData: false },
    externalConnections: [
        { externalConnectionUuid: 'conn-1', alias: 'warehouse' },
    ],
    spaceUuid: 'space-1',
    modelRequest: { claudeModel: 'sonnet' },
    designUuid: 'design-1',
    ...overrides,
});

describe('toAppGeneratePayload', () => {
    it('sends chart context separately from the prompt and excludes it from clarification', () => {
        const build = request({
            template: 'data_app_viz',
            vizContext: {
                fieldMapping: { value: 'orders_total' },
                sampleRows: [{ orders_total: '42' }],
            },
        });

        expect(toAppGeneratePayload('project-1', build, [])).toMatchObject({
            prompt: build.prompt,
            vizContext: build.vizContext,
        });
        expect(toAppClarifyParams(build)).not.toHaveProperty('vizContext');
        expect(toAppClarifyParams(build).prompt).toBe(build.prompt);
    });

    it('carries every snapshotted field onto the generate call', () => {
        expect(toAppGeneratePayload('project-1', request(), [])).toEqual({
            projectUuid: 'project-1',
            prompt: 'a dashboard that shows performance',
            template: 'dashboard',
            creationExperience: 'app_builder',
            fileIds: ['file-1'],
            appUuid: 'app-1',
            charts: [
                { uuid: 'chart-1', includeSampleData: true, linkLive: false },
            ],
            dashboard: { uuid: 'dashboard-1', includeSampleData: false },
            externalConnections: [
                { externalConnectionUuid: 'conn-1', alias: 'warehouse' },
            ],
            clarifications: undefined,
            spaceUuid: 'space-1',
            claudeModel: 'sonnet',
            designUuid: 'design-1',
        });
    });

    it('sends answers when the round produced any', () => {
        const clarifications = [{ question: 'Over time?', answer: 'monthly' }];

        expect(
            toAppGeneratePayload('project-1', request(), clarifications)
                .clarifications,
        ).toEqual(clarifications);
    });

    it('carries a snapshotted Codex model onto the generate call', () => {
        expect(
            toAppGeneratePayload(
                'project-1',
                request({ modelRequest: { codexModel: 'gpt-5.6-terra' } }),
                [],
            ),
        ).toMatchObject({ codexModel: 'gpt-5.6-terra' });
    });

    it('omits an empty round rather than sending an empty array', () => {
        expect(
            toAppGeneratePayload('project-1', request(), []).clarifications,
        ).toBeUndefined();
    });

    it('keeps an explicit opt-out of a theme distinct from no choice', () => {
        expect(
            toAppGeneratePayload('project-1', request({ designUuid: null }), [])
                .designUuid,
        ).toBeNull();
    });
});

describe('toAppClarifyParams', () => {
    it('asks the clarifier about the prompt and its attachments', () => {
        expect(toAppClarifyParams(request())).toEqual({
            prompt: 'a dashboard that shows performance',
            template: 'dashboard',
            charts: [
                { uuid: 'chart-1', includeSampleData: true, linkLive: false },
            ],
            dashboard: { uuid: 'dashboard-1', includeSampleData: false },
            fileIds: ['file-1'],
        });
    });

    it('never leaks build-only choices into the clarify request', () => {
        const params = toAppClarifyParams(request());

        expect(params).not.toHaveProperty('claudeModel');
        expect(params).not.toHaveProperty('codexModel');
        expect(params).not.toHaveProperty('modelRequest');
        expect(params).not.toHaveProperty('designUuid');
        expect(params).not.toHaveProperty('spaceUuid');
        expect(params).not.toHaveProperty('appUuid');
    });
});

describe('resolveNewAppDesignUuid', () => {
    it('leaves the theme to the backend when the theme list is unavailable', () => {
        expect(
            resolveNewAppDesignUuid({
                pickedThemeUuid: undefined,
                hasLoadedThemes: false,
                orgDefaultThemeUuid: null,
            }),
        ).toBeUndefined();
    });

    it('sends the organization default from a loaded theme list', () => {
        expect(
            resolveNewAppDesignUuid({
                pickedThemeUuid: undefined,
                hasLoadedThemes: true,
                orgDefaultThemeUuid: 'design-default',
            }),
        ).toBe('design-default');
    });

    it('sends no theme when the loaded list has no default', () => {
        expect(
            resolveNewAppDesignUuid({
                pickedThemeUuid: undefined,
                hasLoadedThemes: true,
                orgDefaultThemeUuid: null,
            }),
        ).toBeNull();
    });

    it("keeps the author's own pick, including an explicit no theme", () => {
        expect(
            resolveNewAppDesignUuid({
                pickedThemeUuid: null,
                hasLoadedThemes: true,
                orgDefaultThemeUuid: 'design-default',
            }),
        ).toBeNull();
        expect(
            resolveNewAppDesignUuid({
                pickedThemeUuid: 'design-2',
                hasLoadedThemes: false,
                orgDefaultThemeUuid: null,
            }),
        ).toBe('design-2');
    });
});
