import { JSDOM } from 'jsdom';
import { renderEmailTemplate } from './renderEmailTemplate';

describe('image notification layout', () => {
    it.each([true, false])(
        'renders the inline image with fitImageToWidth=%s',
        (fitImageToWidth) => {
            const imageUrl = 'cid:chart-image';
            const { document } = new JSDOM(
                renderEmailTemplate('imageNotification', {
                    fitImageToWidth,
                    imageUrl,
                }),
            ).window;
            const image = document.querySelector(`img[src="${imageUrl}"]`);

            expect(image?.closest('table')?.getAttribute('width')).toBe(
                fitImageToWidth ? '100%' : null,
            );
            expect(image?.getAttribute('width')).toBe(
                fitImageToWidth ? '100%' : '630',
            );
            expect(image?.hasAttribute('height')).toBe(!fitImageToWidth);
        },
    );
});
