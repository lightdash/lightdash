import fs from 'fs';
import { JSDOM } from 'jsdom';
import path from 'path';
import { renderEmailTemplate } from './renderEmailTemplate';

const tokenUrl =
    'https://lightdash.example.com/api/v1/file/AbCdEfGhIjKlMnOpQrStU?downloadToken=eyJhbGciOiJIUzI1NiJ9.eyJmaWxlSWQiOiJ4In0.c2ln';
const bucketUrl =
    'https://bucket.example.com/report.csv?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Expires=3600&X-Amz-Signature=abc';
const schedulerUrl =
    'https://lightdash.example.com/projects/p/dashboards/d/view?scheduler_uuid=8b5c8f8e-1a2b-4c3d-9e8f-0a1b2c3d4e5f';

const renderDashboardCsv = (csvPath: string, displayName: string) =>
    renderEmailTemplate('dashboardCsvNotification', {
        title: 'Weekly "sales" <report>',
        csvUrls: [{ path: csvPath, displayName }],
        url: 'https://lightdash.example.com/projects/p/dashboards/d',
        schedulerUrl,
        includeLinks: true,
        host: 'https://lightdash.example.com',
    });

// Only links built from context, not the template's static ones.
const rawHrefs = (html: string) =>
    html.match(/href="https:\/\/[^"]*example\.com[^"]*"/g);

describe('renderEmailTemplate link attributes', () => {
    it('writes `=` as is and keeps `&` escaped', () => {
        expect(rawHrefs(renderDashboardCsv(tokenUrl, 'sales.csv')))
            .toMatchInlineSnapshot(`
              [
                "href="https://lightdash.example.com/api/v1/file/AbCdEfGhIjKlMnOpQrStU?downloadToken=eyJhbGciOiJIUzI1NiJ9.eyJmaWxlSWQiOiJ4In0.c2ln"",
                "href="https://lightdash.example.com/projects/p/dashboards/d"",
                "href="https://lightdash.example.com/projects/p/dashboards/d/view?scheduler_uuid=8b5c8f8e-1a2b-4c3d-9e8f-0a1b2c3d4e5f"",
              ]
            `);
        expect(
            rawHrefs(renderDashboardCsv(bucketUrl, 'sales.csv'))?.[0],
        ).toMatchInlineSnapshot(
            `"href="https://bucket.example.com/report.csv?X-Amz-Algorithm=AWS4-HMAC-SHA256&amp;X-Amz-Expires=3600&amp;X-Amz-Signature=abc""`,
        );
    });

    it('cannot break out of the attribute or inject markup', () => {
        const hostileUrl = `https://x.example.com/?a=1"><script>alert(1)</script><b onclick='x' data-y=\`z\`>&#x3D;`;
        const hostileName = '"><img src=x onerror=alert(1)>';
        const html = renderDashboardCsv(hostileUrl, hostileName);

        const { document } = new JSDOM(html).window;
        const link = document.querySelector('a[href^="https://x.example.com"]');
        expect(link?.getAttribute('href')).toBe(hostileUrl);
        expect(link?.textContent?.trim()).toBe(hostileName);
        expect(
            document.querySelectorAll(
                'script, img[onerror], [onclick], report',
            ),
        ).toHaveLength(0);
    });

    it('is used for every URL attribute, and only inside double quotes', () => {
        const templatesDir = path.join(__dirname, 'templates');
        const misuses = fs
            .readdirSync(templatesDir)
            .filter((file) => file.endsWith('.html'))
            .flatMap((file) => {
                const source = fs.readFileSync(
                    path.join(templatesDir, file),
                    'utf-8',
                );
                return [
                    ...(
                        source.match(/.{0,2}\{\{attr [^}]*\}\}.?/g) ?? []
                    ).filter((use) => !/^="\{\{attr [\w.]+\}\}"$/.test(use)),
                    ...(source.match(/(?:href|src)="\{\{(?!attr )[^}]*\}\}/g) ??
                        []),
                ].map((use) => `${file}: ${use}`);
            });
        expect(misuses).toEqual([]);
    });
});
