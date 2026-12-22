// @vitest-environment jsdom
import {
    DashboardTileTypes,
    type DashboardMarkdownTile,
} from '@lightdash/common';
import { screen } from '@testing-library/react';
import { type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { createDashboardTestStore } from '../../testing/dashboardStore';
import { DashboardStoreTestProvider } from '../../testing/DashboardStoreTestProvider';
import { renderWithProviders as renderWithAppProviders } from '../../testing/testUtils';
import MarkdownTile from './DashboardMarkdownTile';

vi.unmock('@uiw/react-markdown-preview');

vi.mock('../../providers/Dashboard/useDashboardContext', () => ({
    default: vi.fn((selector) =>
        selector({
            hasTileComments: () => false,
            dashboard: undefined,
            dashboardTiles: [],
            setDashboardTiles: vi.fn(),
            setHaveTilesChanged: vi.fn(),
            dashboardCommentsCheck: undefined,
        }),
    ),
}));

vi.mock('../../hooks/dashboard/useDashboardStorage', () => ({
    default: () => ({ getUnsavedDashboardTiles: () => [] }),
}));

// A dashboard manager gets "Edit tile content" in view mode, which is what
// puts the actions menu on an untitled Markdown tile.
vi.mock('../../hooks/dashboard/useCanManageDashboard', () => ({
    useCanManageDashboard: () => true,
}));

const bannerTile: DashboardMarkdownTile = {
    uuid: 'tile-1',
    type: DashboardTileTypes.MARKDOWN,
    x: 0,
    y: 0,
    h: 1,
    w: 5,
    tabUuid: undefined,
    properties: {
        title: '',
        content: '<div style="background-color:#004B87">[ TURNOVER ]</div>',
        hideFrame: true,
    },
};

const renderTile = (
    props: Partial<{ minimal: boolean; content: string }> = {},
) =>
    renderWithProviders(
        <MarkdownTile
            tile={{
                ...bannerTile,
                properties: {
                    ...bannerTile.properties,
                    content: props.content ?? bannerTile.properties.content,
                },
            }}
            isEditMode={false}
            minimal={props.minimal}
            onEdit={vi.fn()}
            onDelete={vi.fn()}
        />,
    );

const renderWithProviders = (ui: ReactElement) =>
    renderWithAppProviders(
        <DashboardStoreTestProvider store={createDashboardTestStore()}>
            {ui}
        </DashboardStoreTestProvider>,
    );

describe('MarkdownTile in the minimal dashboard view', () => {
    it('shows the tile actions in the regular view', () => {
        renderTile();

        expect(screen.getByTestId('tile-icon-more')).toBeInTheDocument();
    });

    it('renders no tile actions in minimal mode', () => {
        renderTile({ minimal: true });

        expect(screen.queryByTestId('tile-icon-more')).not.toBeInTheDocument();
    });
});

describe('MarkdownTile content', () => {
    it('uses the tile formatting rules when rendering content', () => {
        const { container } = renderTile({
            content: [
                bannerTile.properties.content,
                '**Dashboard notes**',
                '<span data-preview-marker="legacy">Additional notes</span>',
                '<iframe src="https://example.com/embed" width="320" height="200"></iframe>',
            ].join('\n\n'),
        });

        expect(screen.getByText('[ TURNOVER ]')).toHaveStyle({
            backgroundColor: 'rgb(0, 75, 135)',
        });
        expect(
            screen.getByText('Dashboard notes', { selector: 'strong' }),
        ).toBeInTheDocument();
        expect(screen.getByText('Additional notes')).not.toHaveAttribute(
            'data-preview-marker',
        );
        expect(container.querySelector('iframe')).toHaveAttribute(
            'src',
            'https://example.com/embed',
        );
        expect(container.querySelector('iframe')).toHaveAttribute(
            'width',
            '320',
        );
        expect(container.querySelector('iframe')).toHaveAttribute(
            'sandbox',
            'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox',
        );
    });

    it('drops script-capable URLs written in markdown syntax', () => {
        const { container } = renderTile({
            content: [
                '[script link](javascript:alert(1))',
                '[mixed case](JaVaScRiPt:alert(1))',
                '[encoded](&#106;avascript:alert(1))',
                '[page link](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
                '[other script](vbscript:msgbox(1))',
                '[reference][unsafe]',
                '![script image](javascript:alert(1))',
                '[unsafe]: javascript:alert(1)',
            ].join('\n\n'),
        });

        const links = Array.from(container.querySelectorAll('a'));
        expect(links).toHaveLength(6);
        links.forEach((link) => expect(link).toHaveAttribute('href', ''));
        expect(screen.getByAltText('script image')).not.toHaveAttribute('src');
        expect(container.innerHTML).not.toMatch(/script:|data:/i);
    });

    it('keeps web links and inline images written in markdown syntax', () => {
        renderTile({
            content: [
                '[docs](https://example.com/docs)',
                '[email](mailto:someone@example.com)',
                '[dashboard](/projects/abc/dashboards/def)',
                '![logo](data:image/png;base64,iVBORw0KGgo=)',
            ].join('\n\n'),
        });

        expect(screen.getByText('docs')).toHaveAttribute(
            'href',
            'https://example.com/docs',
        );
        expect(screen.getByText('email')).toHaveAttribute(
            'href',
            'mailto:someone@example.com',
        );
        expect(screen.getByText('dashboard')).toHaveAttribute(
            'href',
            '/projects/abc/dashboards/def',
        );
        expect(screen.getByAltText('logo')).toHaveAttribute(
            'src',
            'data:image/png;base64,iVBORw0KGgo=',
        );
    });

    it('renders no script-capable markup written as HTML', () => {
        const { container } = renderTile({
            content: [
                '<script>alert(1)</script>',
                '<img src="x" onerror="alert(1)" alt="broken" />',
                '<a href="javascript:alert(1)" onclick="alert(1)">html link</a>',
                '<iframe srcdoc="<script>alert(1)</script>"></iframe>',
                '<svg onload="alert(1)"><circle /></svg>',
                '<form action="https://example.com"><input name="password" /></form>',
                '`code`\n<!--rehype:onclick=alert(1)&style=position:fixed-->',
            ].join('\n\n'),
        });

        const rendered = container.querySelector('.markdown-tile');
        expect(
            rendered?.querySelectorAll('script, svg, form, input'),
        ).toHaveLength(0);
        expect(rendered?.querySelector('iframe')).not.toHaveAttribute('srcdoc');
        expect(screen.getByAltText('broken')).not.toHaveAttribute('onerror');
        expect(screen.getByText('html link')).not.toHaveAttribute('href');
        expect(screen.getByText('code')).not.toHaveAttribute('style');
        expect(rendered?.innerHTML).not.toMatch(/alert\(1\)|onclick|onload/);
    });

    it('keeps a frame of the page origin from acting as that origin, unless it shows an app page', () => {
        const { container } = renderTile({
            content: [
                '<iframe src="/api/v1/file/abc"></iframe>',
                `<iframe src="${window.location.origin}/api/apps/abc/versions/1/t/token/"></iframe>`,
                '<iframe src="/embed/abc#token"></iframe>',
                `<iframe src="${window.location.origin}/projects/abc/dashboards/def"></iframe>`,
            ].join('\n\n'),
        });

        const sandboxes = Array.from(container.querySelectorAll('iframe')).map(
            (frame) => frame.getAttribute('sandbox'),
        );
        const isolated = 'allow-scripts allow-forms allow-popups';
        const full =
            'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox';
        expect(sandboxes).toEqual([isolated, isolated, full, full]);
    });

    it('leaves frames out in minimal mode', () => {
        const { container } = renderTile({
            minimal: true,
            content:
                '<p>Dashboard notes</p><iframe src="https://example.com/embed"></iframe>',
        });

        expect(screen.getByText('Dashboard notes')).toBeInTheDocument();
        expect(container.querySelector('iframe')).not.toBeInTheDocument();
    });

    it('leaves frames out in a capture render', () => {
        window.sessionStorage.setItem('lightdashHeadlessCapture', 'true');
        try {
            const { container } = renderTile({
                content: '<iframe src="https://example.com/embed"></iframe>',
            });

            expect(container.querySelector('iframe')).not.toBeInTheDocument();
        } finally {
            window.sessionStorage.removeItem('lightdashHeadlessCapture');
        }
    });
});
