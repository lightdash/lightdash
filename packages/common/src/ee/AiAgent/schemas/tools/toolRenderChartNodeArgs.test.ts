import { toolRenderChartComposerArgsSchema } from './toolRenderChartNodeArgs';

describe('render_chart composer input', () => {
    it('accepts a node call without chartConfig or queryUuid', () => {
        expect(
            toolRenderChartComposerArgsSchema.safeParse({
                node: {
                    sessionId: 'session',
                    nodeId: 'totals',
                    vizConfig: { type: 'bar' },
                },
            }).success,
        ).toBe(true);
    });
});
