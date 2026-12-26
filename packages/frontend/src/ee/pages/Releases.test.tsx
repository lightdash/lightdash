import {
    type PrivateRelease,
    type PrivateReleasesResults,
} from '@lightdash/common';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    compareReleases,
    getNewerReleases,
} from '../features/releases/compareReleases';
import Releases from './Releases';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../../providers/LightdashApi/useLightdashApi', () => ({
    useLightdashApi: () => request,
}));

const release: PrivateRelease = {
    version: '1.0.1',
    previousVersion: '1.0.0',
    publishedAt: '2026-12-17T09:00:00Z',
    revision: 'a'.repeat(40),
    digest: 'sha256:' + 'b'.repeat(64),
    changes: [
        {
            pr: 421,
            commit: 'a'.repeat(40),
            title: '<em>Review upgrade</em>',
            risk: 'flagged',
            releaseSafety: null,
        },
    ],
};
const newest: PrivateRelease = {
    ...release,
    version: '1.0.9',
    previousVersion: release.version,
    revision: 'c'.repeat(40),
    changes: [
        {
            pr: 456,
            commit: 'c'.repeat(40),
            title: 'New change',
            risk: 'unknown',
            releaseSafety: null,
        },
        {
            pr: 421,
            commit: 'a'.repeat(40),
            title: 'Review upgrade',
            risk: 'not_flagged',
            releaseSafety: null,
        },
    ],
};
const baseline: PrivateRelease = {
    ...release,
    version: '1.0.0',
    previousVersion: null,
    changes: null,
};
const feed: PrivateReleasesResults = {
    installedVersion: baseline.version,
    cloudVersion: null,
    updatedAt: '2026-12-17T09:00:00Z',
    releases: [newest, release, baseline],
};

const renderPage = () =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <MantineProvider env="test">
                <Releases />
            </MantineProvider>
        </QueryClientProvider>,
    );

describe('Upgrade comparison', () => {
    it('follows previousVersion, excluding the baseline and deduplicating by SHA without losing flags', () => {
        expect(
            compareReleases(
                feed.releases,
                baseline.version,
                newest,
            )?.changes.map((change) => change.risk),
        ).toEqual(['unknown', 'flagged']);
        expect(
            compareReleases(feed.releases, baseline.version, baseline),
        ).toBeNull();
        expect(
            compareReleases(feed.releases, release.version, baseline),
        ).toBeNull();
    });
    it('uses a direct link to the installed version even if its row has expired', () => {
        expect(
            compareReleases([newest, release], baseline.version, newest),
        ).toEqual(compareReleases(feed.releases, baseline.version, newest));
    });
    it('excludes older builds and ignores SHA ordering when the installed tag is absent', () => {
        const versions = [
            '3.554.0',
            '3.553.9-test.build.100.gbbbbbbbbbbbb',
            '3.553.9-test.build.99.gbbbbbbbbbbbb',
            '3.553.9-test.build.9.gbbbbbbbbbbbb',
            '3.553.8',
        ];
        const rows = versions.map((version) => ({ ...release, version }));
        expect(
            getNewerReleases(rows, '3.553.9-test.build.99.gaaaaaaaaaaaa'),
        ).toEqual(rows.slice(0, 2));
        expect(getNewerReleases(rows, '3.553.9')).toEqual(rows.slice(0, 4));
    });
    it('stops at a gap or cycle and keeps only the connected changes', () => {
        for (const item of [
            { ...release, changes: null },
            { ...release, previousVersion: newest.version },
            { ...release, previousVersion: '0.1.0' },
        ]) {
            expect(
                compareReleases(
                    [newest, item, baseline],
                    baseline.version,
                    newest,
                ),
            ).toEqual({ fromVersion: item.version, changes: newest.changes });
        }
        expect(compareReleases(feed.releases, null, newest)).toBeNull();
        expect(
            compareReleases([newest, baseline], baseline.version, newest),
        ).toBeNull();
    });
});

describe('Releases', () => {
    beforeEach(() => {
        request.mockReset().mockResolvedValue(feed);
    });

    it('shows three recent releases and current, and reveals only versions in between', async () => {
        const user = userEvent.setup();
        const rows = [
            '1.0.9',
            '1.0.8',
            '1.0.7',
            '1.0.6',
            '1.0.5',
            '1.0.4',
            '1.0.3',
        ].map((version) => ({ ...release, version }));
        request.mockResolvedValue({
            ...feed,
            releases: rows,
            cloudVersion: '1.0.8',
            installedVersion: '1.0.4',
        });
        renderPage();
        expect(await screen.findByText('Latest')).toBeInTheDocument();
        expect(screen.getByText('Cloud')).toBeInTheDocument();
        expect(screen.getByText('Current')).toBeInTheDocument();
        expect(
            screen.getAllByRole('button', { name: /Changes in/ }),
        ).toHaveLength(4);
        expect(screen.queryByText('1.0.6')).not.toBeInTheDocument();
        expect(screen.getByText('Current version')).toBeInTheDocument();
        expect(screen.getAllByText('1.0.4')).toHaveLength(2);
        await user.click(
            screen.getByRole('button', { name: 'See more versions (2)' }),
        );
        expect(screen.getByText('1.0.6')).toBeInTheDocument();
        expect(screen.queryByText('1.0.3')).not.toBeInTheDocument();
        await user.click(
            screen.getByRole('button', { name: 'Show fewer versions' }),
        );
        expect(screen.queryByText('1.0.6')).not.toBeInTheDocument();
    });

    it('compares rolling builds with a numbered release using the full tags', async () => {
        const user = userEvent.setup();
        const installed = '3.553.9-test.build.294.gaaaaaaaaaaaa';
        const rolling = '3.553.9-test.build.295.gbbbbbbbbbbbb';
        request.mockResolvedValue({
            ...feed,
            installedVersion: installed,
            cloudVersion: rolling,
            releases: [
                { ...newest, version: '3.554.0', previousVersion: rolling },
                { ...release, version: rolling, previousVersion: installed },
                { ...baseline, version: installed },
            ],
        });
        renderPage();
        const buttons = await screen.findAllByRole('button', {
            name: 'Compare versions',
        });
        expect(screen.getAllByText('3.553.9 (build 294)')).toHaveLength(2);
        expect(screen.getByText('3.553.9 (build 295)')).toHaveAttribute(
            'title',
            rolling,
        );
        await user.click(buttons[0]);
        const panel = within(
            await screen.findByRole('dialog', { name: 'Compare versions' }),
        );
        expect(panel.getByText('3.554.0')).toBeVisible();
        expect(panel.getByText('3.553.9 (build 294)')).toHaveAttribute(
            'title',
            installed,
        );
        expect(panel.getByText('2 changes')).toBeVisible();
        expect(panel.getByText('1 risky')).toBeVisible();
    });

    it('does not offer a downgrade when the instance is ahead of the feed', async () => {
        request.mockResolvedValue({ ...feed, installedVersion: '1.0.10' });
        renderPage();
        expect(
            await screen.findByText(/No newer versions available/),
        ).toBeVisible();
        const table = within(screen.getByRole('table', { name: 'Releases' }));
        expect(table.getByText('1.0.10')).toBeVisible();
        expect(table.getByText('Current')).toBeVisible();
        expect(table.getAllByRole('row')).toHaveLength(2);
        expect(table.queryByRole('button')).not.toBeInTheDocument();
        expect(table.queryByText(newest.version)).not.toBeInTheDocument();
        expect(screen.queryByText('Latest')).not.toBeInTheDocument();
        expect(screen.queryByText('Compare versions')).not.toBeInTheDocument();
    });

    it('keeps all markers on one row when already up to date', async () => {
        request.mockResolvedValue({
            ...feed,
            installedVersion: newest.version,
            cloudVersion: newest.version,
        });
        renderPage();
        expect(await screen.findByText('Latest')).toBeInTheDocument();
        expect(screen.getByText('Current')).toBeInTheDocument();
        expect(screen.getByText('Cloud')).toBeInTheDocument();
        expect(screen.queryByText(release.version)).not.toBeInTheDocument();
        expect(screen.queryByText('Compare versions')).not.toBeInTheDocument();
    });

    it('expands a single release and explains risk independently', async () => {
        const user = userEvent.setup();
        renderPage();
        const toggle = await screen.findByRole('button', {
            name: 'Changes in 1.0.1',
        });
        expect(screen.getByText('Risky')).toBeInTheDocument();
        expect(
            screen.queryByText(/^(Unknown|Not flagged)$/),
        ).not.toBeInTheDocument();
        await user.click(
            screen.getByRole('button', { name: 'Why is this release risky?' }),
        );
        expect(
            await screen.findByText(/database migration/),
        ).toBeInTheDocument();
        expect(toggle).toHaveAttribute('aria-expanded', 'false');
        await user.keyboard('{Escape}');
        await user.click(toggle);
        expect(screen.getByText('<em>Review upgrade</em>')).toBeInTheDocument();
        expect(screen.queryByText('New change')).not.toBeInTheDocument();
        expect(screen.getByText('#421')).toBeInTheDocument();
        await user.click(toggle);
        expect(screen.queryByText('#421')).not.toBeInTheDocument();
    });

    it('keeps verification collapsed inside the comparison panel', async () => {
        const user = userEvent.setup();
        renderPage();
        const buttons = await screen.findAllByRole('button', {
            name: 'Compare versions',
        });
        await user.click(buttons[1]);
        const panel = within(
            await screen.findByRole('dialog', { name: 'Compare versions' }),
        );
        expect(panel.getByText(release.digest)).not.toBeVisible();
        await user.click(panel.getByText('Verify this release'));
        expect(panel.getByText(release.digest)).toBeVisible();
        expect(
            panel.getByRole('link', { name: 'Download public key' }),
        ).toHaveAttribute('download', 'lightdash.pub');
        expect(
            screen.queryByText(
                /docker pull|Docker Hub|Amazon ECR|Container image|Registry/,
            ),
        ).not.toBeInTheDocument();
        await user.click(panel.getByRole('button', { name: 'Copy digest' }));
        expect(await navigator.clipboard.readText()).toBe(release.digest);
    });

    it('can verify the current release without comparing it to itself', async () => {
        const user = userEvent.setup();
        renderPage();
        await user.click(
            await screen.findByRole('button', { name: 'View details' }),
        );
        const panel = within(
            await screen.findByRole('dialog', { name: 'Release details' }),
        );
        expect(panel.queryByText('Incomplete history')).not.toBeInTheDocument();
        await user.click(panel.getByText('Verify this release'));
        expect(panel.getByText(baseline.digest)).toBeVisible();
    });

    it('reviews the full range through the chosen version, including hidden releases', async () => {
        const user = userEvent.setup();
        request.mockResolvedValue({
            ...feed,
            releases: [
                {
                    ...newest,
                    version: '1.0.11',
                    previousVersion: '1.0.10',
                    changes: [],
                },
                {
                    ...newest,
                    version: '1.0.10',
                    previousVersion: newest.version,
                    changes: [
                        {
                            pr: 567,
                            title: 'feat: New report',
                            commit: 'e'.repeat(40),
                            risk: 'not_flagged',
                            releaseSafety: null,
                        },
                    ],
                },
                newest,
                release,
                baseline,
            ],
        });
        renderPage();
        const buttons = await screen.findAllByRole('button', {
            name: 'Compare versions',
        });
        expect(buttons).toHaveLength(3);
        await user.click(buttons[1]);
        const panel = within(
            await screen.findByRole('dialog', { name: 'Compare versions' }),
        );
        expect(panel.getByText('1.0.10')).toBeVisible();
        expect(panel.getByText('3 changes')).toBeInTheDocument();
        expect(panel.getByText('Risky')).toBeInTheDocument();
        expect(
            panel.queryByText(/^(Unknown|Not flagged)$/),
        ).not.toBeInTheDocument();
        expect(panel.getByText('1 risky')).toBeInTheDocument();
        expect(panel.getByText('1 unassessed')).toBeInTheDocument();
        expect(panel.getByText('Features')).toBeInTheDocument();
        expect(panel.getByText('New report')).toBeVisible();
        expect(panel.queryByText('feat: New report')).not.toBeInTheDocument();
        await user.click(
            panel.getByRole('button', { name: 'Copy commit SHA for #567' }),
        );
        expect(await navigator.clipboard.readText()).toBe('e'.repeat(40));
        expect(panel.getByText('#421')).toBeInTheDocument();
        expect(request).toHaveBeenCalledWith({
            url: '/org/releases',
            version: 'v1',
            method: 'GET',
            body: undefined,
        });
    });

    it('shows the available range when the public version predates the feed', async () => {
        const user = userEvent.setup();
        const rolling = '3.553.9-test.build.210.gcccccccccccc';
        const intermediate = '3.553.9-test.build.295.gbbbbbbbbbbbb';
        request.mockResolvedValue({
            ...feed,
            installedVersion: '3.553.9',
            releases: [
                {
                    ...newest,
                    version: '3.554.0',
                    previousVersion: intermediate,
                },
                { ...release, version: intermediate, previousVersion: rolling },
                { ...baseline, version: rolling },
            ],
        });
        renderPage();
        const buttons = await screen.findAllByRole('button', {
            name: 'Compare versions',
        });
        expect(screen.getAllByText('3.553.9')).toHaveLength(2);
        expect(screen.getByText('Current')).toBeVisible();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
        await user.click(buttons[0]);
        const panel = within(
            await screen.findByRole('dialog', { name: 'Compare versions' }),
        );
        expect(panel.getByText('3.553.9 (build 210)')).toBeVisible();
        expect(panel.getByText('3.554.0')).toBeVisible();
        expect(panel.queryByText('3.553.9')).not.toBeInTheDocument();
        expect(panel.getByText('2 changes')).toBeVisible();
        expect(panel.getByText('1 risky')).toBeVisible();
        expect(panel.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows release details without a comparison when the installation is unknown', async () => {
        request.mockResolvedValue({ ...feed, installedVersion: null });
        const user = userEvent.setup();
        renderPage();
        const buttons = await screen.findAllByRole('button', {
            name: 'View details',
        });
        expect(screen.queryByText('Compare versions')).not.toBeInTheDocument();
        expect(screen.queryByText('Unknown')).not.toBeInTheDocument();
        await user.click(buttons[0]);
        const panel = within(
            await screen.findByRole('dialog', { name: 'Release details' }),
        );
        expect(panel.getByText('New change')).toBeVisible();
        expect(panel.queryByText('1 risky')).not.toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('rejects malformed versions and retries an empty catalogue', async () => {
        request
            .mockResolvedValueOnce({
                ...feed,
                releases: [{ ...release, version: '1.2.3;whoami' }],
            })
            .mockResolvedValueOnce({ ...feed, releases: [] });
        const user = userEvent.setup();
        renderPage();
        expect(
            await screen.findByText('Release information unavailable'),
        ).toBeInTheDocument();
        expect(screen.queryByText(/docker pull/)).not.toBeInTheDocument();
        await user.click(screen.getByRole('button', { name: 'Try again' }));
        expect(
            await screen.findByText('No releases available yet.'),
        ).toBeInTheDocument();
    });
});
