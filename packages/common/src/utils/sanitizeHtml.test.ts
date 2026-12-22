import {
    findUnsafeMarkdownTileMarkup,
    getMarkdownTileRenderRules,
    getSafeMarkdownUrl,
    hasMarkdownSyntaxScriptUrl,
    HTML_SANITIZE_DEFAULT_RULES,
    HTML_SANITIZE_MARKDOWN_TILE_EXPORT_RULES,
    HTML_SANITIZE_MARKDOWN_TILE_RULES,
    sanitizeHtml,
    sanitizeMarkdownTileContent,
} from './sanitizeHtml';

describe('sanitizeHtml', () => {
    test('empty input', () => {
        expect(sanitizeHtml('')).toEqual('');
    });

    test('no html tags in input', () => {
        expect(sanitizeHtml('Hello this is just some text')).toEqual(
            'Hello this is just some text',
        );
    });

    test('script tag is discarded', () => {
        expect(sanitizeHtml('<script>console.log("sup");</script>')).toEqual(
            '',
        );
    });

    test('script tag with neighboring text is discarded', () => {
        expect(
            sanitizeHtml('<script>console.log("sup");</script> Some text'),
        ).toEqual(' Some text');
    });

    test('valid tag is preserved', () => {
        expect(
            sanitizeHtml('<a href="https://www.lightdash.com/">Lightdash</a>'),
        ).toEqual('<a href="https://www.lightdash.com/">Lightdash</a>');
    });

    test('style tag in paragraph is discarded', () => {
        expect(
            sanitizeHtml('<p style="color:red;font-size:24px">@Foo</p>'),
        ).toEqual('<p>@Foo</p>');
    });

    describe('as part of markdown tiles', () => {
        test('markdown tile rule set', () => {
            expect(
                sanitizeHtml(
                    '<iframe src="https://google.com" width=400 height="300"></iframe>',
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual(
                '<iframe src="https://google.com" width="400" height="300"></iframe>',
            );

            expect(
                sanitizeHtml(
                    '<img src="https://google.com" width=400 height="300" />',
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual(
                '<img src="https://google.com" width="400" height="300" />',
            );

            expect(
                sanitizeHtml(
                    '<style>body { content: "hello this is ur bank"; }</style>',
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual('');
        });

        test('style tag in span is preserved', () => {
            expect(
                sanitizeHtml(
                    '<span style="color:red;font-size:24px">@Foo</span>',
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual('<span style="color:red;font-size:24px">@Foo</span>');
        });

        test('valid tag with surrounding + inner text', () => {
            expect(
                sanitizeHtml(
                    'Here is some text <p>And a paragraph.</p><br />',
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual('Here is some text <p>And a paragraph.</p><br />');
        });

        test('double sanitization (with invalid tags)', () => {
            expect(
                sanitizeHtml(
                    sanitizeHtml(
                        '<script>console.log("boo");</script><p><span style="color: red">@Foo</span></p>',
                        HTML_SANITIZE_MARKDOWN_TILE_RULES,
                    ),
                ),
            ).toEqual('<p><span style="color:red">@Foo</span></p>');
        });

        test('malformed tag', () => {
            expect(
                sanitizeHtml(
                    '<span style="color:red">@Foo',
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual('<span style="color:red">@Foo</span>');
        });

        test('valid style attribute in allowed tags', () => {
            const allowedTags = [
                '<span style="color:red">Text</span>',
                '<a href="#" style="font-size:16px">Link</a>',
                '<p style="font-weight:bold">Paragraph</p>',
            ];

            allowedTags.forEach((tag) => {
                expect(
                    sanitizeHtml(tag, HTML_SANITIZE_MARKDOWN_TILE_RULES),
                ).toEqual(tag);
            });
        });

        test('invalid style attributes in allowed tags', () => {
            const invalidTags = [
                [
                    '<span style="background-image:url(\'https://example.com/image.jpg\');">Text</span>',
                    '<span>Text</span>',
                ],
                [
                    '<a href="#" style="border:1px solid black">Link</a>',
                    '<a href="#">Link</a>',
                ],
                [
                    '<p style="text-align:right;background: red;">Paragraph</p>',
                    '<p style="text-align:right;background:red">Paragraph</p>',
                ],
                [
                    '<p style="color:rgba(1,1,1,0)">Paragraph</p>',
                    '<p>Paragraph</p>',
                ],
                ['<p style="color:#0000">Paragraph</p>', '<p>Paragraph</p>'],
                [
                    '<p style="color:#00000000">Paragraph</p>',
                    '<p>Paragraph</p>',
                ],
            ];

            invalidTags.forEach(([tag, expected]) => {
                expect(
                    sanitizeHtml(tag, HTML_SANITIZE_MARKDOWN_TILE_RULES),
                ).toEqual(expected);
            });
        });

        test('valid style attribute in allowed tags with multiple styles', () => {
            const tag = '<span style="color:red;font-weight:bold">Text</span>';
            expect(
                sanitizeHtml(tag, HTML_SANITIZE_MARKDOWN_TILE_RULES),
            ).toEqual(tag);
        });

        test('invalid style attributes in allowed tags with multiple styles', () => {
            expect(
                sanitizeHtml(
                    `<span style="color:red;font-weight:bold;text-align:right;background: url('foo.jpg')">Text</span>`,
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual(
                '<span style="color:red;font-weight:bold;text-align:right">Text</span>',
            );
        });

        test('responsive CSS properties are preserved', () => {
            const responsiveTags = [
                '<img src="logo.png" style="max-width:100%;height:auto;max-height:40px" />',
                '<img src="logo.png" style="min-width:50px;min-height:20px" />',
                '<img src="logo.png" style="object-fit:contain" />',
                '<img src="logo.png" style="width:auto;max-width:none" />',
                '<div style="max-width:100%;max-height:none">Content</div>',
            ];

            responsiveTags.forEach((tag) => {
                expect(
                    sanitizeHtml(tag, HTML_SANITIZE_MARKDOWN_TILE_RULES),
                ).toEqual(tag);
            });
        });

        test('invalid object-fit values are stripped', () => {
            expect(
                sanitizeHtml(
                    '<img src="logo.png" style="object-fit:url(evil)" />',
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                ),
            ).toEqual('<img src="logo.png" />');
        });

        test('style attributes in disallowed tags', () => {
            const disallowedTags = [
                [
                    '<div style="color:red;">Text</div>',
                    '<div style="color:red">Text</div>',
                ],
                [
                    '<table style="border:1px solid black;"><tr><td>Cell</td></tr></table>',
                    '<table><tr><td>Cell</td></tr></table>',
                ],
            ];

            disallowedTags.forEach(([tag, expected]) => {
                expect(
                    sanitizeHtml(tag, HTML_SANITIZE_MARKDOWN_TILE_RULES),
                ).toEqual(expected);
            });
        });
    });

    describe('hostile script URIs in scheme-carrying attributes (CVE-2026-53606)', () => {
        const hostileCases: Array<{
            input: string;
            expectedDefault: string;
            expectedMarkdown: string;
        }> = [
            {
                input: '<form action="javascript:alert(1)"><input type="submit"></form>',
                expectedDefault: '',
                expectedMarkdown: '',
            },
            {
                input: '<button formaction="javascript:alert(1)">click</button>',
                expectedDefault: 'click',
                expectedMarkdown: 'click',
            },
            {
                input: '<object data="javascript:alert(1)"></object>',
                expectedDefault: '',
                expectedMarkdown: '',
            },
            {
                input: '<video poster="javascript:alert(1)"></video>',
                expectedDefault: '',
                expectedMarkdown: '',
            },
            {
                input: '<body background="javascript:alert(1)">text</body>',
                expectedDefault: 'text',
                expectedMarkdown: 'text',
            },
            {
                input: '<table background="javascript:alert(1)"><tr><td>cell</td></tr></table>',
                expectedDefault: '<table><tr><td>cell</td></tr></table>',
                expectedMarkdown: '<table><tr><td>cell</td></tr></table>',
            },
            {
                input: '<iframe src="javascript:alert(1)" width="400"></iframe>',
                expectedDefault: '',
                expectedMarkdown: '<iframe width="400"></iframe>',
            },
            {
                input: '<img src="javascript:alert(1)" alt="x" />',
                expectedDefault: '',
                expectedMarkdown: '<img alt="x" />',
            },
            {
                input: '<a href="javascript:alert(1)">link</a>',
                expectedDefault: '<a>link</a>',
                expectedMarkdown: '<a>link</a>',
            },
        ];

        hostileCases.forEach(({ input, expectedDefault, expectedMarkdown }) => {
            test(`strips javascript: URI from ${input}`, () => {
                const defaultOutput = sanitizeHtml(
                    input,
                    HTML_SANITIZE_DEFAULT_RULES,
                );
                const markdownOutput = sanitizeHtml(
                    input,
                    HTML_SANITIZE_MARKDOWN_TILE_RULES,
                );

                expect(defaultOutput).toEqual(expectedDefault);
                expect(markdownOutput).toEqual(expectedMarkdown);
                expect(defaultOutput).not.toContain('javascript');
                expect(markdownOutput).not.toContain('javascript');
            });
        });
    });

    describe('legitimate URL-bearing content is preserved', () => {
        test('https iframe embed keeps src, dimensions and name', () => {
            const input =
                '<iframe src="https://www.youtube.com/embed/abc123" width="560" height="315" name="yt"></iframe>';
            expect(
                sanitizeHtml(input, HTML_SANITIZE_MARKDOWN_TILE_RULES),
            ).toEqual(input);
        });

        test('protocol-relative iframe src is preserved', () => {
            const input = '<iframe src="//example.com/embed"></iframe>';
            expect(
                sanitizeHtml(input, HTML_SANITIZE_MARKDOWN_TILE_RULES),
            ).toEqual(input);
        });

        test('https img with dimensions, alt and style is preserved', () => {
            const input =
                '<img src="https://example.com/logo.png" width="100" height="50" alt="logo" style="max-width:100%" />';
            expect(
                sanitizeHtml(input, HTML_SANITIZE_MARKDOWN_TILE_RULES),
            ).toEqual(input);
        });

        test('styled span mention survives both rule sets', () => {
            const input = '<span style="color:red">@Foo Bar</span>';
            expect(sanitizeHtml(input, HTML_SANITIZE_DEFAULT_RULES)).toEqual(
                input,
            );
            expect(
                sanitizeHtml(input, HTML_SANITIZE_MARKDOWN_TILE_RULES),
            ).toEqual(input);
        });

        test('rendered markdown email body survives default rules', () => {
            const input =
                '<h1>Weekly report</h1><p>Hello <strong>team</strong>, see <a href="https://example.com/dashboard">the dashboard</a>.</p><ul><li>First item</li><li>Second item</li></ul>';
            expect(sanitizeHtml(input, HTML_SANITIZE_DEFAULT_RULES)).toEqual(
                input,
            );
        });
    });

    describe('markdown tile display rules', () => {
        const sandbox =
            'sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"';
        const isolatedSandbox =
            'sandbox="allow-scripts allow-forms allow-popups"';
        const pageUrl = 'https://app.example.com/projects/abc/dashboards/def';
        const HTML_SANITIZE_MARKDOWN_TILE_RENDER_RULES =
            getMarkdownTileRenderRules({ pageUrl, isAppPage: true });

        test('frames are sandboxed and keep src, dimensions and name', () => {
            expect(
                sanitizeHtml(
                    '<iframe src="https://www.youtube.com/embed/abc123" width="560" height="315" name="yt"></iframe>',
                    HTML_SANITIZE_MARKDOWN_TILE_RENDER_RULES,
                ),
            ).toEqual(
                `<iframe src="https://www.youtube.com/embed/abc123" width="560" height="315" name="yt" ${sandbox}></iframe>`,
            );
        });

        test('a sandbox value in the content is replaced', () => {
            expect(
                sanitizeHtml(
                    '<iframe src="https://example.com/embed" sandbox="allow-top-navigation"></iframe>',
                    HTML_SANITIZE_MARKDOWN_TILE_RENDER_RULES,
                ),
            ).toEqual(
                `<iframe src="https://example.com/embed" ${sandbox}></iframe>`,
            );
        });

        test('srcdoc, event handlers and script urls are still removed', () => {
            expect(
                sanitizeHtml(
                    '<iframe src="javascript:alert(1)" srcdoc="<p>x</p>" onload="alert(1)"></iframe>',
                    HTML_SANITIZE_MARKDOWN_TILE_RENDER_RULES,
                ),
            ).toEqual(`<iframe ${isolatedSandbox}></iframe>`);
        });

        test.each([
            '/api/v1/file/abc',
            '/api/apps/abc/versions/1/t/token/',
            '/API/v1/file/abc',
            '/',
            '/login',
            '/embed',
            '/projects/../api/v1/file/abc',
            '/projects/%2e%2e/api/v1/file/abc',
            '/projects/..%2fapi/v1/file/abc',
            '/projects/abc%2f..%2f..%2fapi',
            '/projects\\..\\api/v1/file/abc',
            '/projects/abc;x=1/dashboards',
            'https://app.example.com/api/v1/file/abc',
            '//app.example.com/api/v1/file/abc',
            'https://user@app.example.com/api/v1/file/abc',
            ' https://app.example.com/api/v1/file/abc',
            'https://app.exa\tmple.com/api/v1/file/abc',
            'https://app.example.com:99999/projects/abc',
        ])(
            'a frame of the page origin that is not an app page cannot act as that origin: %j',
            (src) => {
                const output = sanitizeHtml(
                    `<iframe src="${src}"></iframe>`,
                    HTML_SANITIZE_MARKDOWN_TILE_RENDER_RULES,
                );

                expect(output).toContain(isolatedSandbox);
                expect(output).not.toContain('allow-same-origin');
            },
        );

        test.each([
            '/projects/abc/dashboards/def',
            '/projects/abc/saved/my-chart_1/view',
            '/minimal/projects/abc/dashboards/def?tab=2',
            '/embed/abc#token.with.dots',
            '/share/abc123',
            '?tab=2',
            'other-dashboard',
            'https://app.example.com/embed/abc',
            'HTTPS://APP.EXAMPLE.COM/embed/abc',
            'https://app.example.com:443/embed/abc',
            '//app.example.com/embed/abc',
        ])('a frame of an app page keeps the page origin: %j', (src) => {
            expect(
                sanitizeHtml(
                    `<iframe src="${src}"></iframe>`,
                    HTML_SANITIZE_MARKDOWN_TILE_RENDER_RULES,
                ),
            ).toEqual(`<iframe src="${src}" ${sandbox}></iframe>`);
        });

        test('no path of the page origin is an app page when the page is another site', () => {
            const output = sanitizeHtml(
                '<iframe src="/embed/abc"></iframe><iframe src="https://example.com/embed"></iframe>',
                getMarkdownTileRenderRules({ pageUrl, isAppPage: false }),
            );

            expect(output).toEqual(
                `<iframe src="/embed/abc" ${isolatedSandbox}></iframe><iframe src="https://example.com/embed" ${sandbox}></iframe>`,
            );
        });

        test.each([
            'https://example.com/embed',
            'https://sub.app.example.com/embed',
            'http://app.example.com/embed',
            'https://app.example.com:8443/embed',
            '//www.youtube.com/embed/abc123',
        ])('a frame of another origin keeps its own origin: %s', (src) => {
            expect(
                sanitizeHtml(
                    `<iframe src="${src}"></iframe>`,
                    HTML_SANITIZE_MARKDOWN_TILE_RENDER_RULES,
                ),
            ).toEqual(`<iframe src="${src}" ${sandbox}></iframe>`);
        });

        test('stored content is not given a sandbox attribute', () => {
            const input = '<iframe src="https://example.com/embed"></iframe>';
            expect(
                sanitizeHtml(input, HTML_SANITIZE_MARKDOWN_TILE_RULES),
            ).toEqual(input);
        });

        test('export rules leave frames out and keep the rest', () => {
            expect(
                sanitizeHtml(
                    '<p>Keep this</p><iframe src="https://example.com/embed">fallback</iframe><img src="https://example.com/logo.png" />',
                    HTML_SANITIZE_MARKDOWN_TILE_EXPORT_RULES,
                ),
            ).toEqual(
                '<p>Keep this</p><img src="https://example.com/logo.png" />',
            );
        });
    });
});

describe('markdown tile content', () => {
    test('frames only load web addresses', () => {
        expect(
            sanitizeMarkdownTileContent(
                '<iframe src="ftp://example.com/file"></iframe><iframe src="mailto:a@example.com"></iframe>',
            ),
        ).toEqual('<iframe></iframe><iframe></iframe>');
        expect(
            sanitizeMarkdownTileContent(
                '<iframe src="http://example.com/embed"></iframe>',
            ),
        ).toEqual('<iframe src="http://example.com/embed"></iframe>');
    });

    test('cleaning content twice gives the same content', () => {
        const content = [
            '# Notes & numbers > 5',
            '<script>alert(1)</script><div style="color:red" onclick="alert(1)">Banner</div>',
            '<iframe src="https://example.com/embed" width=320></iframe>',
            '[link](https://example.com) "quoted"',
        ].join('\n\n');
        const cleaned = sanitizeMarkdownTileContent(content);

        expect(cleaned).not.toContain('script');
        expect(cleaned).not.toContain('onclick');
        expect(sanitizeMarkdownTileContent(cleaned)).toEqual(cleaned);
    });

    test('names the script-capable markup in content', () => {
        expect(
            findUnsafeMarkdownTileMarkup(
                [
                    '<script>alert(1)</script>',
                    '<img src="x" onerror="alert(1)" />',
                    '<a href="java\tscript:alert(1)">link</a>',
                    '<iframe srcdoc="<p>hi</p>"></iframe>',
                    '<svg><circle /></svg>',
                ].join(''),
            ),
        ).toEqual([
            '<script>',
            'onerror attribute',
            'href URL',
            'srcdoc attribute',
            '<svg>',
        ]);
    });

    test('names nothing in content the rules keep or only tidy', () => {
        expect(
            findUnsafeMarkdownTileMarkup(
                [
                    '# Notes & numbers > 5',
                    '<div style="color:red;position:fixed" data-note="x">Banner</div>',
                    '<center>Old markup</center>',
                    '<iframe src="https://example.com/embed" width=320></iframe>',
                    '<img src="https://example.com/logo.png" alt="logo" />',
                    '<img src="https://example.com/a.png" alt="Data: 2026 report" />',
                    '<iframe src="https://example.com/embed" name="data:frame"></iframe>',
                    '[link](https://example.com)',
                ].join('\n\n'),
            ),
        ).toEqual([]);
    });

    describe('script URLs written in markdown syntax, in cleaned content', () => {
        test.each([
            '[x](javascript:alert(1))',
            '[x](JaVaScRiPt:alert(1))',
            '[x](&#106;avascript&colon;alert(1))',
            '[x](javascript\\:alert(1))',
            '[x](\n  javascript:alert(1))',
            '[x](vbscript:msgbox(1))',
            '[x](data:text/html;base64,PHNjcmlwdD4=)',
            '![x](javascript:alert(1))',
            '[x][r]\n\n[r]: javascript:alert(1)',
            '<p>[x](javascript:alert(1))</p>',
        ])('are reported: %j', (content) => {
            const cleaned = sanitizeMarkdownTileContent(content);

            expect(findUnsafeMarkdownTileMarkup(content)).toEqual([]);
            expect(hasMarkdownSyntaxScriptUrl(cleaned)).toBe(true);
        });

        test.each([
            '# Notes & numbers > 5',
            '[docs](https://example.com/docs) and [email](mailto:someone@example.com)',
            '[dashboard](/projects/abc/dashboards/def?tab=2#top)',
            '[app](slack://channel?team=T1)',
            '![logo](data:image/png;base64,iVBORw0KGgo=)',
            '![logo][l]\n\n[l]: data:image/svg+xml;base64,PHN2Zz4=',
            '[Source]: Data: internal figures',
            'The javascript: scheme is dropped from links',
            '<a href="https://example.com">javascript:alert(1)</a>',
        ])('are not reported: %j', (content) => {
            expect(
                hasMarkdownSyntaxScriptUrl(
                    sanitizeMarkdownTileContent(content),
                ),
            ).toBe(false);
        });

        test('stay in cleaned content for renderers to drop', () => {
            const url = `${'javascript'}:alert(1)`;
            const content = `[x](${url})`;

            expect(sanitizeMarkdownTileContent(content)).toEqual(content);
            expect(getSafeMarkdownUrl(url, 'link')).toEqual('');
        });
    });

    describe('URLs written in markdown syntax', () => {
        test.each([
            'https://example.com/a?b=c#d',
            'http://example.com',
            'mailto:someone@example.com',
            'tel:+351123456789',
            '/projects/abc/dashboards/def',
            '#section',
            '?tab=2',
            '//example.com/path',
            'docs/page:1',
        ])('keeps %s', (url) => {
            expect(getSafeMarkdownUrl(url, 'link')).toEqual(url);
            expect(getSafeMarkdownUrl(url, 'image')).toEqual(url);
        });

        const scriptUrl = (scheme: string) => `${scheme}:alert(1)`;

        test.each([
            scriptUrl('javascript'),
            scriptUrl('JaVaScRiPt'),
            ' javascript:alert(1)',
            'java\tscript:alert(1)',
            'vbscript:msgbox(1)',
            'data:text/html,<script>alert(1)</script>',
            'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
            'blob:https://example.com/1234',
            'file:///etc/passwd',
        ])('drops %j', (url) => {
            expect(getSafeMarkdownUrl(url, 'link')).toEqual('');
            expect(getSafeMarkdownUrl(url, 'image')).toEqual('');
        });

        test('keeps an inline image only where an image is shown', () => {
            const image = 'data:image/png;base64,iVBORw0KGgo=';

            expect(getSafeMarkdownUrl(image, 'image')).toEqual(image);
            expect(getSafeMarkdownUrl(image, 'link')).toEqual('');
        });
    });
});
