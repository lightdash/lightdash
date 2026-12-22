// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import MarkdownPreview from '@uiw/react-markdown-preview';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
    markdownSanitizeRehypePlugins,
    markdownUrlTransform,
} from './markdownUtils';

vi.unmock('@uiw/react-markdown-preview');

const scriptUrl = (scheme: string) => `${scheme}:alert(1)`;

describe('markdownUrlTransform', () => {
    it('drops script-capable URLs from rendered markdown', () => {
        const { container } = render(
            <MarkdownPreview
                urlTransform={markdownUrlTransform}
                source={[
                    `[script link](${scriptUrl('javascript')})`,
                    `[other script](${scriptUrl('vbscript')})`,
                    '[page link](data:text/html;base64,PHNjcmlwdD4=)',
                    '[image as link](data:image/png;base64,iVBORw0KGgo=)',
                    `![script image](${scriptUrl('javascript')})`,
                    '![page image](data:text/html;base64,PHNjcmlwdD4=)',
                ].join('\n\n')}
            />,
        );

        const links = Array.from(container.querySelectorAll('a'));
        expect(links).toHaveLength(4);
        links.forEach((link) => expect(link).toHaveAttribute('href', ''));
        expect(screen.getByAltText('script image')).not.toHaveAttribute('src');
        expect(screen.getByAltText('page image')).not.toHaveAttribute('src');
        expect(container.innerHTML).not.toMatch(/script:|data:/i);
    });

    it('keeps web links and inline images', () => {
        render(
            <MarkdownPreview
                urlTransform={markdownUrlTransform}
                source={[
                    '[docs](https://example.com/docs)',
                    '[email](mailto:someone@example.com)',
                    '[page](/projects/abc/dashboards/def)',
                    '![logo](data:image/png;base64,iVBORw0KGgo=)',
                ].join('\n\n')}
            />,
        );

        expect(screen.getByText('docs')).toHaveAttribute(
            'href',
            'https://example.com/docs',
        );
        expect(screen.getByText('email')).toHaveAttribute(
            'href',
            'mailto:someone@example.com',
        );
        expect(screen.getByText('page')).toHaveAttribute(
            'href',
            '/projects/abc/dashboards/def',
        );
        expect(screen.getByAltText('logo')).toHaveAttribute(
            'src',
            'data:image/png;base64,iVBORw0KGgo=',
        );
    });
});

describe('markdownSanitizeRehypePlugins', () => {
    const source =
        '**bold** <iframe srcdoc="<script>parent.x=1</script>"></iframe><form action="https://example.com"><input name="p"></form><style>body{display:none}</style>';

    it('drops active HTML that the preview library renders by default', () => {
        const unsanitized = render(<MarkdownPreview source={source} />);
        expect(unsanitized.container.querySelector('iframe')).not.toBeNull();

        const { container } = render(
            <MarkdownPreview
                source={source}
                rehypePlugins={markdownSanitizeRehypePlugins}
            />,
        );
        expect(container.querySelector('iframe, form, style, script')).toBe(
            null,
        );
        expect(container).not.toHaveTextContent('display:none');
        expect(container.querySelector('strong')).toHaveTextContent('bold');
    });
});

const SRC_DIR = join(__dirname, '..');

// The tile editor previews content that sanitizeMarkdownTileContent cleans on save and read.
const SITES_WITHOUT_HTML_SANITIZER = [
    'components/DashboardTiles/TileForms/MarkdownTileForm.tsx',
];

const listSourceFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) {
            return entry.name === '__mocks__' ? [] : listSourceFiles(path);
        }
        return /\.tsx$/.test(entry.name) && !/\.test\.tsx$/.test(entry.name)
            ? [path]
            : [];
    });

const count = (source: string, pattern: RegExp): number =>
    source.match(pattern)?.length ?? 0;

describe('markdown render sites', () => {
    const sites = listSourceFiles(SRC_DIR)
        .map((path) => ({
            file: relative(SRC_DIR, path),
            source: readFileSync(path, 'utf8'),
        }))
        .filter(({ source }) =>
            /from '(?:react-markdown|@uiw\/react-markdown-preview|@uiw\/react-md-editor)/.test(
                source,
            ),
        );

    it('finds the render sites', () => {
        expect(sites.length).toBeGreaterThan(10);
    });

    it('sanitizes raw HTML in every render site', () => {
        const unsanitized = sites
            .filter(
                ({ source }) =>
                    !/markdownSanitizeRehypePlugins|rehypeSanitize|sanitizeHtml/.test(
                        source,
                    ),
            )
            .map(({ file }) => file);

        expect(unsanitized).toEqual(SITES_WITHOUT_HTML_SANITIZER);
    });

    it.each(sites)(
        '$file filters URL schemes in every preview',
        ({ source }) => {
            const previews = count(
                source,
                /<(?:MarkdownPreview|ReactMarkdownPreview|ReactMarkdown|Markdown|MDEditor\.Markdown)[\s>]/g,
            );
            const editorsWithPreview =
                count(source, /<MDEditor[\s>]/g) -
                count(source, /preview="edit"/g);

            expect(
                count(source, /urlTransform=\{\s*markdownUrlTransform\s*\}/g),
            ).toEqual(previews);
            expect(
                count(source, /urlTransform:\s*markdownUrlTransform/g),
            ).toEqual(editorsWithPreview);
        },
    );
});
