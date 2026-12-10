import {
    ContentReviewContentType,
    ContentReviewRequestType,
} from '@lightdash/common';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '../../../../testing/testUtils';
import RequestReviewModal from './RequestReviewModal';

const createRequest = vi.fn().mockResolvedValue({});
const similarContent = vi.fn().mockReturnValue({ data: [] });

vi.mock('../hooks/useSimilarContent', () => ({
    useSimilarContent: () => similarContent(),
}));

vi.mock('../hooks/useContentReviewRequests', () => ({
    useCreateContentReviewRequest: () => ({
        mutateAsync: createRequest,
        isLoading: false,
    }),
}));

vi.mock('../../../../hooks/useSpaces', () => ({
    usePersonalSpace: () => ({
        data: { uuid: 'personal', name: 'Personal', slug: 'personal' },
    }),
    useSpaceSummaries: () => ({
        data: [
            { uuid: 'personal', name: 'Personal', parentSpaceUuid: null },
            {
                uuid: 'personal-drafts',
                name: 'Drafts',
                parentSpaceUuid: 'personal',
            },
            { uuid: 'finance', name: 'Finance', parentSpaceUuid: null },
            { uuid: 'marketing', name: 'Marketing', parentSpaceUuid: null },
            {
                uuid: 'users-root',
                name: 'Default User Spaces',
                parentSpaceUuid: null,
            },
            {
                uuid: 'other-personal',
                name: 'Someone else',
                parentSpaceUuid: 'users-root',
            },
            {
                uuid: 'other-personal-nested',
                name: 'Someone else nested',
                parentSpaceUuid: 'other-personal',
            },
        ],
        isInitialLoading: false,
    }),
}));

vi.mock('../../../../components/common/SpaceSelector/SpaceSelector', () => ({
    default: ({
        spaces,
        onSelectSpace,
    }: {
        spaces: { uuid: string; name: string }[];
        onSelectSpace: (uuid: string) => void;
    }) => (
        <ul>
            {spaces.map((space) => (
                <li key={space.uuid}>
                    <button
                        type="button"
                        onClick={() => onSelectSpace(space.uuid)}
                    >
                        {space.name}
                    </button>
                </li>
            ))}
        </ul>
    ),
}));

const renderModal = (
    requestType: ContentReviewRequestType = ContentReviewRequestType.PROMOTE,
) =>
    renderWithProviders(
        <RequestReviewModal
            projectUuid="project"
            contentType={ContentReviewContentType.CHART}
            contentUuid="chart"
            contentName="Weekly revenue"
            spaceUuid={
                requestType === ContentReviewRequestType.PROMOTE
                    ? 'personal'
                    : 'finance'
            }
            requestType={requestType}
            opened
            onClose={vi.fn()}
        />,
    );

const pickFinanceAndContinue = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Finance' }));
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
};

describe('RequestReviewModal', () => {
    beforeEach(() => {
        createRequest.mockClear();
        similarContent.mockReturnValue({ data: [] });
    });

    it('offers only shared spaces and waits for a target before continuing', async () => {
        renderModal();

        expect(screen.queryByText('Personal')).not.toBeInTheDocument();
        expect(
            screen.queryByText('Default User Spaces'),
        ).not.toBeInTheDocument();
        expect(screen.queryByText('Someone else')).not.toBeInTheDocument();
        expect(screen.queryByText('Drafts')).not.toBeInTheDocument();
        expect(
            screen.queryByText('Someone else nested'),
        ).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled();

        await pickFinanceAndContinue();
        expect(createRequest).not.toHaveBeenCalled();
        await userEvent.type(
            screen.getByLabelText('Note for reviewers'),
            '  For the weekly review  ',
        );
        await userEvent.click(
            screen.getByRole('button', { name: 'Request review' }),
        );

        await waitFor(() =>
            expect(createRequest).toHaveBeenCalledWith({
                contentType: ContentReviewContentType.CHART,
                contentUuid: 'chart',
                targetSpaceUuid: 'finance',
                note: 'For the weekly review',
                similarContent: [],
            }),
        );
    });

    it('verifies shared-space content in place with a single note step', async () => {
        renderModal(ContentReviewRequestType.VERIFY_IN_PLACE);

        expect(
            screen.queryByRole('button', { name: 'Continue' }),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Finance' }),
        ).not.toBeInTheDocument();
        expect(screen.getByText('Verified in place')).toBeInTheDocument();
        expect(
            screen.getByRole('radio', { name: /Keep it in Finance/ }),
        ).toBeChecked();
        expect(
            screen.getByRole('button', { name: 'Request review' }),
        ).toBeEnabled();

        await userEvent.type(
            screen.getByLabelText('Note for reviewers'),
            'Numbers checked against finance',
        );
        await userEvent.click(
            screen.getByRole('button', { name: 'Request review' }),
        );

        await waitFor(() =>
            expect(createRequest).toHaveBeenCalledWith({
                contentType: ContentReviewContentType.CHART,
                contentUuid: 'chart',
                note: 'Numbers checked against finance',
                similarContent: [],
            }),
        );
    });

    it('verifies shared-space content and moves it into the space the requester picks', async () => {
        renderModal(ContentReviewRequestType.VERIFY_IN_PLACE);

        await userEvent.click(
            screen.getByRole('radio', { name: /Move it to another space/ }),
        );
        // The content's own space and personal spaces are never targets
        expect(
            screen.queryByRole('button', { name: 'Finance' }),
        ).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Personal' }),
        ).not.toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Request review' }),
        ).toBeDisabled();

        await userEvent.click(
            screen.getByRole('button', { name: 'Marketing' }),
        );
        expect(screen.getByText('Verified in Marketing')).toBeInTheDocument();
        await userEvent.click(
            screen.getByRole('button', { name: 'Request review' }),
        );

        await waitFor(() =>
            expect(createRequest).toHaveBeenCalledWith({
                contentType: ContentReviewContentType.CHART,
                contentUuid: 'chart',
                targetSpaceUuid: 'marketing',
                note: null,
                similarContent: [],
            }),
        );
    });

    it('drops the picked target when the requester goes back to keeping it in place', async () => {
        renderModal(ContentReviewRequestType.VERIFY_IN_PLACE);

        await userEvent.click(
            screen.getByRole('radio', { name: /Move it to another space/ }),
        );
        await userEvent.click(
            screen.getByRole('button', { name: 'Marketing' }),
        );
        await userEvent.click(
            screen.getByRole('radio', { name: /Keep it in Finance/ }),
        );
        expect(
            screen.queryByRole('button', { name: 'Marketing' }),
        ).not.toBeInTheDocument();
        await userEvent.click(
            screen.getByRole('button', { name: 'Request review' }),
        );

        await waitFor(() =>
            expect(createRequest).toHaveBeenCalledWith(
                expect.not.objectContaining({ targetSpaceUuid: 'marketing' }),
            ),
        );
    });

    it.each([{ isError: true }, { isEnabled: false, isInitialLoading: false }])(
        'allows review submission without a warning when suggestions are unavailable: %j',
        async (state) => {
            similarContent.mockReturnValue(state);
            renderModal();
            await pickFinanceAndContinue();
            expect(screen.queryByRole('status')).not.toBeInTheDocument();
            expect(
                screen.queryByRole('button', { name: 'Retry' }),
            ).not.toBeInTheDocument();
            await userEvent.click(
                screen.getByRole('button', { name: 'Request review' }),
            );
            await waitFor(() =>
                expect(createRequest).toHaveBeenCalledWith(
                    expect.objectContaining({ similarContent: [] }),
                ),
            );
        },
    );

    it('shows a pending check without requiring a note', async () => {
        similarContent.mockReturnValue({ isInitialLoading: true });
        renderModal();
        await pickFinanceAndContinue();
        expect(screen.getByRole('status')).toHaveTextContent(
            'Checking for related content',
        );
        expect(screen.getByLabelText('Note for reviewers')).not.toBeRequired();
    });

    it('goes back to the space step without losing the choice', async () => {
        renderModal();

        await pickFinanceAndContinue();
        expect(screen.getByText('Finance')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('button', { name: 'Back' }));
        expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled();
    });

    it('keeps the note optional when similar names exist and submits the suggestions', async () => {
        const match = {
            contentType: ContentReviewContentType.CHART,
            contentUuid: 'existing',
            name: 'Weekly revenue by region',
            slug: 'weekly-revenue-by-region',
            spaceUuid: 'finance',
            spaceName: 'Finance',
            isVerified: true,
            score: 150,
        };
        similarContent.mockReturnValue({ data: [match] });
        renderModal();

        await pickFinanceAndContinue();
        expect(
            screen.getByRole('button', { name: '1 similar chart found' }),
        ).toBeInTheDocument();
        expect(
            screen.getByRole('button', { name: 'Request review' }),
        ).toBeEnabled();

        expect(screen.getByLabelText('Note for reviewers')).not.toBeRequired();
        expect(createRequest).not.toHaveBeenCalled();
        await userEvent.click(
            screen.getByRole('button', { name: 'Request review' }),
        );

        await waitFor(() =>
            expect(createRequest).toHaveBeenCalledWith(
                expect.objectContaining({
                    note: null,
                    similarContent: [match],
                }),
            ),
        );
    });
});
