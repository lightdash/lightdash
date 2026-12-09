import fs from 'fs';
import Handlebars from 'handlebars';
import { JSDOM } from 'jsdom';
import path from 'path';

const handlebars = Handlebars.create();
handlebars.registerPartial(
    '_deliveryUnsubscribe',
    fs.readFileSync(
        path.join(__dirname, 'templates/_deliveryUnsubscribe.html'),
        'utf8',
    ),
);
const renderTemplate = (name: string) =>
    handlebars.compile(
        fs.readFileSync(path.join(__dirname, `templates/${name}.html`), 'utf8'),
    );
const render = renderTemplate('imageNotification');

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

describe('scheduled delivery unsubscribe link', () => {
    it.each([
        'imageNotification',
        'chartCsvNotification',
        'dashboardCsvNotification',
        'genericNotification',
    ])(
        'renders the optional link in %s even with report links disabled',
        (template) => {
            const unsubscribeUrl =
                'https://example.com/api/v1/schedulers/unsubscribe#token';
            const renderEmail = renderTemplate(template);
            const { document } = new JSDOM(
                renderEmail({ includeLinks: false, unsubscribeUrl }),
            ).window;

            expect(
                document.querySelector(`a[href="${unsubscribeUrl}"]`)
                    ?.textContent,
            ).toBe('Unsubscribe from this delivery');
            expect(renderEmail({ includeLinks: false })).not.toContain(
                'Unsubscribe from this delivery',
            );
        },
    );
});
