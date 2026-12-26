import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../../testing/testUtils';
import { type EChartsInstance } from '../../EChartsReactWrapper';
import ChartDownloadOptions from './ChartDownloadOptions';

const exportPng = async (width: number, height: number) => {
    const getDataURL = vi.fn(() => 'data:image/svg+xml,chart');
    const chartInstance = {
        getOption: () => ({ series: [] }),
        getWidth: () => width,
        getHeight: () => height,
        getDataURL,
    } as unknown as EChartsInstance;
    const toDataURL = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL');
    toDataURL.mockReturnValue('data:image/png;base64,');

    renderWithProviders(
        <ChartDownloadOptions getChartInstance={() => chartInstance} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Download PNG' }));
    await waitFor(() => expect(toDataURL).toHaveBeenCalled());

    const canvas = toDataURL.mock.contexts[0] as HTMLCanvasElement;
    return { width: canvas.width, height: canvas.height, getDataURL };
};

describe('ChartDownloadOptions image size', () => {
    beforeEach(() => {
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            fillRect: vi.fn(),
            drawImage: vi.fn(),
        } as unknown as GPUCanvasContext);
        vi.spyOn(HTMLImageElement.prototype, 'src', 'set').mockImplementation(
            function (this: HTMLImageElement) {
                this.onload?.(new Event('load'));
            },
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('draws the chart at 3x its on-screen size', async () => {
        const { width, height, getDataURL } = await exportPng(400, 250);

        expect([width, height]).toEqual([1200, 750]);
        // Charts using the canvas renderer must be redrawn at the same scale.
        expect(getDataURL).toHaveBeenCalledWith({ pixelRatio: 3 });
    });

    it('lowers the scale to stay within browser canvas limits', async () => {
        const { width, height } = await exportPng(4000, 2000);

        expect(width * height).toBeLessThanOrEqual(4096 * 4096);
        expect(width).toBeGreaterThan(4000);
        expect(width / height).toBeCloseTo(2, 2);
    });

    it('never exports below the on-screen size', async () => {
        const { width, height } = await exportPng(6000, 5000);

        expect([width, height]).toEqual([6000, 5000]);
    });
});
