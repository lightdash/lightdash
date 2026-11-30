import fs from 'fs';
import Handlebars from 'handlebars';
import { JSDOM } from 'jsdom';
import path from 'path';

const render = Handlebars.compile(
    fs.readFileSync(
        path.join(__dirname, 'templates/imageNotification.html'),
        'utf8',
    ),
);

describe('image notification layout', () => {
    it.each([true, false])(
        'renders the inline image with fitImageToWidth=%s',
        (fitImageToWidth) => {
            const imageUrl = 'cid:chart-image';
            const { document } = new JSDOM(
                render({ fitImageToWidth, imageUrl }),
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
