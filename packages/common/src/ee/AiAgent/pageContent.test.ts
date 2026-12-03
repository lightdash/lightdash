import { describe, expect, it } from 'vitest';
import {
    findPageContentItem,
    getPageContentRef,
    withoutPagesListedAsContent,
} from './pageContent';
import { type AiPromptContextItemInput } from './requestTypes';

const dashboard: AiPromptContextItemInput = {
    type: 'dashboard',
    dashboardUuid: 'dash-1',
    dashboardSlug: 'weekly-revenue',
};
const chart: AiPromptContextItemInput = {
    type: 'chart',
    chartUuid: 'chart-1',
    chartSlug: 'orders-by-week',
};
const pageOf = (path: string): AiPromptContextItemInput => ({
    type: 'page',
    path,
    title: 'Some title',
    summary: null,
});

describe('getPageContentRef', () => {
    it('names the dashboard a dashboard page shows, whatever tab or mode it is in', () => {
        expect(
            getPageContentRef('/projects/p1/dashboards/dash-1/view/tabs/t1'),
        ).toEqual({ type: 'dashboard', uuidOrSlug: 'dash-1' });
    });

    it('names the chart a saved chart page shows, ignoring the query string', () => {
        expect(
            getPageContentRef('/projects/p1/saved/chart-1?fromDash=1'),
        ).toEqual({
            type: 'chart',
            uuidOrSlug: 'chart-1',
        });
    });

    it('finds nothing on pages that list content or show something else', () => {
        expect(getPageContentRef('/projects/p1/dashboards')).toBeNull();
        expect(getPageContentRef('/projects/p1/saved')).toBeNull();
        expect(getPageContentRef('/generalSettings')).toBeNull();
    });
});

describe('findPageContentItem', () => {
    it('matches the attached dashboard by uuid or by slug', () => {
        expect(
            findPageContentItem('/projects/p1/dashboards/dash-1', [dashboard]),
        ).toBe(dashboard);
        expect(
            findPageContentItem('/projects/p1/dashboards/weekly-revenue', [
                dashboard,
            ]),
        ).toBe(dashboard);
    });

    it('does not mistake a chart for the dashboard on screen', () => {
        expect(
            findPageContentItem('/projects/p1/dashboards/chart-1', [chart]),
        ).toBeNull();
    });
});

describe('withoutPagesListedAsContent', () => {
    it('lists a dashboard that is also the open page once', () => {
        const page = pageOf('/projects/p1/dashboards/dash-1');
        expect(withoutPagesListedAsContent([dashboard, page])).toEqual([
            dashboard,
        ]);
    });

    it('keeps the page when the pinned content is something else', () => {
        const page = pageOf('/projects/p1/dashboards/other');
        expect(withoutPagesListedAsContent([dashboard, chart, page])).toEqual([
            dashboard,
            chart,
            page,
        ]);
    });
});
