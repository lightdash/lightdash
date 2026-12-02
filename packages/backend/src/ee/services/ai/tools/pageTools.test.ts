import { toolPageOutputSchema } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { toPageToolOutput } from './pageTools';

const page = {
    path: '/projects/p1/dashboards/d1',
    title: 'Sales overview',
    outline: '- button "Add filter" [ref=e1]',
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
        expect(output.result).toContain('- button "Add filter" [ref=e1]');
        expect(output.result).toContain('/projects/p1/dashboards/d1');
    });

    it('reports a failed action together with the page as it is now', () => {
        const output = toPageToolOutput({
            status: 'error',
            error: 'The user declined. Nothing was changed.',
            page,
        });

        expect(toolPageOutputSchema.safeParse(output).success).toBe(true);
        expect(output.metadata.status).toBe('error');
        expect(output.result).toContain('The user declined');
        expect(output.result).toContain('- button "Add filter" [ref=e1]');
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
