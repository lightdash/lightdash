import { toolPageOutputSchema } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { toPageToolOutput } from './pageTools';

const page = {
    path: '/projects/p1/dashboards/d1',
    title: 'Sales overview',
    outline: '- button "Add filter"',
};

describe('toPageToolOutput', () => {
    it('gives the model the page the browser reported', () => {
        const output = toPageToolOutput({
            status: 'success',
            error: null,
            page,
        });

        expect(toolPageOutputSchema.safeParse(output).success).toBe(true);
        expect(output.metadata.status).toBe('success');
        expect(output.structuredContent).toEqual(page);
        expect(output.result).toContain('- button "Add filter"');
        expect(output.result).toContain('/projects/p1/dashboards/d1');
    });

    it('reports where a navigation landed without the content of the page', () => {
        const output = toPageToolOutput({
            status: 'success',
            error: null,
            page: { ...page, outline: null },
        });

        expect(toolPageOutputSchema.safeParse(output).success).toBe(true);
        expect(output.result).toBe(
            'Page: /projects/p1/dashboards/d1\nTitle: Sales overview',
        );
    });

    it('passes on why the page could not do it', () => {
        const output = toPageToolOutput({
            status: 'error',
            error: 'path must be an app path starting with "/".',
            page: null,
        });

        expect(toolPageOutputSchema.safeParse(output).success).toBe(true);
        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain('app path');
    });

    it('tells the model not to retry when the tab never answered', () => {
        const output = toPageToolOutput(null);

        expect(toolPageOutputSchema.safeParse(output).success).toBe(true);
        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain('did not answer');
    });

    it('treats a success without a page as a failure', () => {
        const output = toPageToolOutput({
            status: 'success',
            error: null,
            page: null,
        });

        expect(output.metadata.status).toBe('error');
    });
});
