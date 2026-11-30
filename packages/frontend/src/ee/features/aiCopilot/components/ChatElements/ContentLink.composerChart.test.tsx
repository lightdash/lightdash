import { type AiAgentMessageAssistant } from '@lightdash/common';
import { fireEvent, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../../../../testing/testUtils';
import { store } from '../../store';
import { clearPreview } from '../../store/aiArtifactSlice';
import { ContentLink } from './ContentLink';

const COMPOSER_CHART_HREF = '/projects/project-1/composer-charts/composer-1';
const THREAD_HREF = '/projects/project-1/ai-agents/agent-1/threads/thread-1';
const message: AiAgentMessageAssistant = {
    role: 'assistant',
    status: 'idle',
    uuid: 'message-1',
    threadUuid: 'thread-1',
    message: 'Here is your chart',
    errorMessage: null,
    interrupted: false,
    createdAt: '2026-11-28T09:00:00.000Z',
    humanScore: null,
    humanFeedback: null,
    toolCalls: [],
    toolResults: [],
    reasoning: [],
    savedQueryUuid: null,
    artifacts: null,
    modelConfig: null,
    tokenUsage: null,
    responseTiming: null,
    jevDecision: null,
    loadout: null,
};

describe('Composer chart content links', () => {
    beforeEach(() => store.dispatch(clearPreview()));

    const renderLink = () => {
        const router = createMemoryRouter(
            [
                {
                    path: THREAD_HREF,
                    element: (
                        <ContentLink
                            contentType="chart-link"
                            props={{
                                href: COMPOSER_CHART_HREF,
                                'data-chart-uuid': 'composer-1',
                                'data-chart-source': 'composer-chart',
                            }}
                            message={message}
                            projectUuid="project-1"
                            agentUuid="agent-1"
                        >
                            Orders by status
                        </ContentLink>
                    ),
                },
            ],
            { initialEntries: [THREAD_HREF] },
        );
        renderWithProviders(
            <Provider store={store}>
                <RouterProvider router={router} />
            </Provider>,
        );
        return screen.getByRole('link', { name: /Orders by status/ });
    };

    // Records whether the chip let the browser follow the link, then stops jsdom navigating
    const clickAndRecordNavigation = (
        link: HTMLElement,
        init: MouseEventInit = {},
    ) => {
        let navigated: boolean | null = null;
        const record = (e: Event) => {
            navigated = !e.defaultPrevented;
            e.preventDefault();
        };
        document.addEventListener('click', record);
        fireEvent.click(link, init);
        document.removeEventListener('click', record);
        return navigated;
    };

    it('opens the chart in the side panel on a plain click, like a saved chart', () => {
        const link = renderLink();
        expect(link).toHaveAttribute('href', COMPOSER_CHART_HREF);

        expect(clickAndRecordNavigation(link)).toBe(false);
        expect(store.getState().aiArtifact.preview).toEqual({
            type: 'composerChart',
            composerChartUuidOrSlug: 'composer-1',
            messageUuid: 'message-1',
            threadUuid: 'thread-1',
            projectUuid: 'project-1',
            agentUuid: 'agent-1',
        });
    });

    it('lets a cmd-click open the chart page in a new tab', () => {
        const link = renderLink();
        expect(link).toHaveAttribute('target', '_blank');

        expect(clickAndRecordNavigation(link, { metaKey: true })).toBe(true);
        expect(store.getState().aiArtifact.preview).toBeNull();
    });
});
