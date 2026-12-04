import { LightdashMode } from '@lightdash/common';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import useApp from '../../providers/App/useApp';
import { renderWithProviders } from '../../testing/testUtils';
import { EventName } from '../../types/Events';
import { DemoProjectPicker } from './DemoProjectPicker';
import { getPickerColumns } from './getPickerColumns';

const HOUSING = 'housing-uuid';
const ENERGY = 'energy-uuid';
const RETAIL = 'retail-uuid';

const mocks = vi.hoisted(() => ({
    api: vi.fn(),
    track: vi.fn(),
}));

vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => mocks.api,
}));
vi.mock('../../providers/Tracking/useTracking', () => ({
    default: () => ({ track: mocks.track }),
}));

const PROJECTS = [
    { projectUuid: ENERGY, name: 'Energy' },
    { projectUuid: HOUSING, name: 'Housing' },
    { projectUuid: RETAIL, name: 'UK Retail' },
    { projectUuid: 'unlisted-uuid', name: 'Old project' },
];

// Energy has a data app with a thumbnail, Retail has one without, Housing
// has no data app at all.
const TOP_APP: Record<string, string | undefined> = {
    [ENERGY]: 'energy-app',
    [RETAIL]: 'retail-app',
};
const HEADINGS: Record<string, string | undefined> = {
    [ENERGY]: '# Why did **energy bills** double?\n\nMore text',
    [HOUSING]: 'No heading here',
};

const respond = async ({ url }: { url: string }) => {
    if (url === '/org/projects') return PROJECTS;
    if (url.startsWith('/content?')) {
        const params = new URLSearchParams(url.slice('/content?'.length));
        const appUuid = TOP_APP[params.get('projectUuids') ?? ''];
        return { data: appUuid ? [{ uuid: appUuid, name: 'Top app' }] : [] };
    }
    if (url.endsWith('/apps/energy-app/thumbnail')) {
        return { thumbnailUrl: 'https://storage.test/energy.png' };
    }
    if (url.endsWith('/thumbnail')) throw new Error('No thumbnail');
    const homepage = url.match(/^\/projects\/(.+)\/homepage$/);
    if (homepage) {
        const content = HEADINGS[homepage[1]];
        if (!content) return null;
        return {
            type: 'homepage',
            homepage: {
                homepageUuid: 'h',
                name: 'Home',
                config: {
                    version: 1,
                    rows: [
                        {
                            id: 'r',
                            blocks: [
                                {
                                    id: 'b',
                                    type: 'markdown',
                                    config: { content },
                                },
                            ],
                        },
                    ],
                },
            },
        };
    }
    throw new Error(`Unexpected request: ${url}`);
};

const Where = () => {
    const { health } = useApp();
    const { pathname } = useLocation();
    return (
        <>
            <output data-testid="mode">{health.data?.mode ?? 'loading'}</output>
            <output data-testid="path">{pathname}</output>
        </>
    );
};

const renderPicker = ({
    mode = LightdashMode.DEMO,
    projectUuids = [HOUSING, ENERGY, RETAIL],
    path = '/projects/start-uuid/home',
}: { mode?: LightdashMode; projectUuids?: string[]; path?: string } = {}) =>
    renderWithProviders(
        <MemoryRouter initialEntries={[path]}>
            <Where />
            <Link to="/projects/start-uuid/home">Go home</Link>
            <Link to="/projects/start-uuid/dashboards/d">Go to dashboard</Link>
            <DemoProjectPicker />
        </MemoryRouter>,
        { health: { mode, demo: { projectPickerProjectUuids: projectUuids } } },
    );

const findCards = async () => {
    const dialog = await screen.findByRole('dialog', {
        name: 'What would you like to explore?',
    });
    await within(dialog).findAllByRole('link');
    return within(dialog).getAllByRole('link');
};

const eventsNamed = (name: EventName) =>
    mocks.track.mock.calls.filter(([event]) => event.name === name);

beforeEach(() => {
    window.sessionStorage.clear();
    mocks.track.mockClear();
    mocks.api.mockReset();
    mocks.api.mockImplementation(respond);
});

describe('DemoProjectPicker', () => {
    it('renders nothing and makes no request outside demo mode', async () => {
        renderPicker({ mode: LightdashMode.DEFAULT });

        await waitFor(() =>
            expect(screen.getByTestId('mode')).toHaveTextContent(
                LightdashMode.DEFAULT,
            ),
        );
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(mocks.api).not.toHaveBeenCalled();
        expect(mocks.track).not.toHaveBeenCalled();
    });

    it('renders nothing and makes no request when no projects are listed', async () => {
        renderPicker({ projectUuids: [] });

        await waitFor(() =>
            expect(screen.getByTestId('mode')).toHaveTextContent(
                LightdashMode.DEMO,
            ),
        );
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(mocks.api).not.toHaveBeenCalled();
        expect(mocks.track).not.toHaveBeenCalled();
    });

    it('shows one card per listed project, in the listed order', async () => {
        renderPicker();

        const cards = await findCards();
        expect(cards.map((card) => card.getAttribute('href'))).toEqual([
            `/projects/${HOUSING}/home`,
            `/projects/${ENERGY}/home`,
            `/projects/${RETAIL}/home`,
        ]);
        expect(
            within(cards[1]).getByText('Why did energy bills double?'),
        ).toBeInTheDocument();
        expect(screen.queryByText('Old project')).not.toBeInTheDocument();
    });

    it('skips listed projects the visitor cannot see', async () => {
        renderPicker({ projectUuids: ['missing-uuid', ENERGY] });

        const cards = await findCards();
        expect(cards.map((card) => card.getAttribute('href'))).toEqual([
            `/projects/${ENERGY}/home`,
        ]);
    });

    it('shows the thumbnail of the most-viewed data app', async () => {
        renderPicker();

        const [, energy] = await findCards();
        const image = await within(energy).findByRole('img', {
            name: 'Top app',
        });
        expect(image).toHaveAttribute('src', 'https://storage.test/energy.png');
        expect(
            within(energy).queryByTestId('demo-project-picker-fallback'),
        ).not.toBeInTheDocument();
        expect(mocks.api).toHaveBeenCalledWith(
            expect.objectContaining({
                version: 'v2',
                url: `/content?projectUuids=${ENERGY}&contentTypes=data_app&pageSize=1&sortBy=views&sortDirection=desc&dataAppVizsFilter=exclude`,
            }),
        );
    });

    it('shows the name on a plain tile when a project has no data app', async () => {
        renderPicker();

        const [housing] = await findCards();
        const tile = await within(housing).findByTestId(
            'demo-project-picker-fallback',
        );
        expect(tile).toHaveTextContent('Housing');
        expect(within(housing).queryByRole('img')).not.toBeInTheDocument();
    });

    it('shows the plain tile when the app has no thumbnail', async () => {
        renderPicker();

        const [, , retail] = await findCards();
        expect(
            await within(retail).findByTestId('demo-project-picker-fallback'),
        ).toHaveTextContent('UK Retail');
        expect(within(retail).queryByRole('img')).not.toBeInTheDocument();
    });

    it('swaps to the plain tile when the thumbnail fails to load', async () => {
        renderPicker();

        const [, energy] = await findCards();
        fireEvent.error(await within(energy).findByRole('img'));

        expect(
            within(energy).getByTestId('demo-project-picker-fallback'),
        ).toHaveTextContent('Energy');
        expect(within(energy).queryByRole('img')).not.toBeInTheDocument();
    });

    it('opens the clicked project and tracks the click once', async () => {
        renderPicker();

        const [, energy] = await findCards();
        fireEvent.click(energy);

        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
        expect(screen.getByTestId('path')).toHaveTextContent(
            `/projects/${ENERGY}/home`,
        );
        expect(eventsNamed(EventName.DEMO_PROJECT_PICKER_SHOWN)).toEqual([
            [
                {
                    name: EventName.DEMO_PROJECT_PICKER_SHOWN,
                    properties: {
                        projectUuids: [HOUSING, ENERGY, RETAIL],
                        path: '/projects/start-uuid/home',
                    },
                },
            ],
        ]);
        expect(eventsNamed(EventName.DEMO_PROJECT_PICKER_CLICKED)).toEqual([
            [
                {
                    name: EventName.DEMO_PROJECT_PICKER_CLICKED,
                    properties: {
                        projectUuid: ENERGY,
                        position: 2,
                        path: '/projects/start-uuid/home',
                    },
                },
            ],
        ]);
        expect(eventsNamed(EventName.DEMO_PROJECT_PICKER_CLOSED)).toEqual([]);
    });

    it('stays on the page and tracks the close once when closed', async () => {
        renderPicker();

        await findCards();
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));

        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );
        expect(screen.getByTestId('path')).toHaveTextContent(
            '/projects/start-uuid/home',
        );
        expect(eventsNamed(EventName.DEMO_PROJECT_PICKER_SHOWN)).toHaveLength(
            1,
        );
        expect(eventsNamed(EventName.DEMO_PROJECT_PICKER_CLOSED)).toEqual([
            [
                {
                    name: EventName.DEMO_PROJECT_PICKER_CLOSED,
                    properties: { path: '/projects/start-uuid/home' },
                },
            ],
        ]);
        expect(eventsNamed(EventName.DEMO_PROJECT_PICKER_CLICKED)).toEqual([]);
    });

    it('opens once per browser session', async () => {
        const first = renderPicker();
        await findCards();
        first.unmount();
        mocks.api.mockClear();
        mocks.track.mockClear();

        renderPicker();

        await waitFor(() =>
            expect(screen.getByTestId('mode')).toHaveTextContent(
                LightdashMode.DEMO,
            ),
        );
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(mocks.api).not.toHaveBeenCalled();
        expect(mocks.track).not.toHaveBeenCalled();
    });

    it('stays closed on a page that is not a project homepage', async () => {
        renderPicker({ path: '/projects/start-uuid/dashboards/d' });

        await waitFor(() =>
            expect(screen.getByTestId('mode')).toHaveTextContent(
                LightdashMode.DEMO,
            ),
        );
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(mocks.api).not.toHaveBeenCalled();
        expect(mocks.track).not.toHaveBeenCalled();
    });

    it('opens when a visitor who landed elsewhere first reaches a homepage', async () => {
        renderPicker({ path: '/projects/start-uuid/dashboards/d' });
        await waitFor(() =>
            expect(screen.getByTestId('mode')).toHaveTextContent(
                LightdashMode.DEMO,
            ),
        );

        fireEvent.click(screen.getByRole('link', { name: 'Go home' }));

        expect(await findCards()).toHaveLength(3);
    });

    it('does not reopen after closing, leaving the homepage and returning', async () => {
        renderPicker();
        await findCards();
        fireEvent.click(screen.getByRole('button', { name: /close/i }));
        await waitFor(() =>
            expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
        );

        fireEvent.click(screen.getByRole('link', { name: 'Go to dashboard' }));
        fireEvent.click(screen.getByRole('link', { name: 'Go home' }));

        await waitFor(() =>
            expect(screen.getByTestId('path')).toHaveTextContent(
                '/projects/start-uuid/home',
            ),
        );
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(eventsNamed(EventName.DEMO_PROJECT_PICKER_SHOWN)).toHaveLength(
            1,
        );
    });

    it.each([
        [1, 1],
        [3, 3],
        [4, 4],
        [5, 3],
        [6, 3],
        [7, 4],
        [8, 4],
        [9, 3],
        [10, 4],
        [12, 4],
    ])('lays %i cards out %i across', (cards, columns) => {
        expect(getPickerColumns(cards)).toBe(columns);
    });
});
