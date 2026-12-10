import {
    ContentReviewContentType,
    ContentReviewRequestStatus,
    ContentReviewRequestType,
    type ContentReviewRequestDetail,
} from '@lightdash/common';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { renderWithProviders } from '../../../../testing/testUtils';
import { ContentReviewRequestDetailView } from './ContentReviewRequestPage';

const approve = vi.fn().mockResolvedValue({});
const reject = vi.fn().mockResolvedValue({});
const cancel = vi.fn();

vi.mock('../hooks/useContentReviewRequests', () => ({
    useApproveContentReviewRequest: () => ({
        mutateAsync: approve,
        isLoading: false,
    }),
    useRejectContentReviewRequest: () => ({
        mutateAsync: reject,
        isLoading: false,
    }),
    useCancelContentReviewRequest: () => ({
        mutate: cancel,
        isLoading: false,
    }),
}));

const request: ContentReviewRequestDetail = {
    uuid: 'request-uuid',
    projectUuid: 'project',
    contentType: ContentReviewContentType.DASHBOARD,
    contentUuid: 'dashboard',
    requestType: ContentReviewRequestType.PROMOTE,
    sourceSpaceUuid: 'personal',
    targetSpaceUuid: 'finance',
    requestedBy: { userUuid: 'requester', firstName: 'Ada', lastName: 'L' },
    requestNote: 'Please review',
    similarContent: [],
    status: ContentReviewRequestStatus.PENDING,
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
    verifiedOnApprove: null,
    movedContent: [],
    grantedPrincipals: [],
    createdAt: new Date('2026-09-01T10:00:00Z'),
    updatedAt: new Date('2026-09-01T10:00:00Z'),
    content: { name: 'Weekly revenue', slug: 'weekly-revenue' },
    sourceSpaceName: 'Personal',
    targetSpaceName: 'Finance',
    moveSet: [
        {
            contentType: ContentReviewContentType.DASHBOARD,
            contentUuid: 'dashboard',
            name: 'Weekly revenue',
        },
        {
            contentType: ContentReviewContentType.CHART,
            contentUuid: 'c1',
            name: 'Revenue',
        },
    ],
    canReview: true,
    canVerify: true,
    verifyByDefault: true,
};

const renderView = (overrides: Partial<ContentReviewRequestDetail> = {}) =>
    renderWithProviders(
        <MemoryRouter>
            <ContentReviewRequestDetailView
                projectUuid="project"
                request={{ ...request, ...overrides }}
            />
        </MemoryRouter>,
    );

describe('ContentReviewRequestDetailView', () => {
    beforeEach(() => {
        approve.mockClear();
        reject.mockClear();
    });

    it('lists what will move and approves with the verify default', async () => {
        renderView();

        expect(screen.getByText('Also moves 1 chart')).toBeInTheDocument();
        expect(screen.getByText('Revenue')).toBeInTheDocument();
        expect(screen.getByLabelText('Verify on approve')).toBeChecked();

        await userEvent.click(
            screen.getByRole('button', { name: 'Approve and move' }),
        );

        await waitFor(() =>
            expect(approve).toHaveBeenCalledWith({
                requestUuid: 'request-uuid',
                body: { verify: true, note: null },
            }),
        );
    });

    it('disables verification without the permission', () => {
        renderView({ canVerify: false });

        const checkbox = screen.getByLabelText('Verify on approve');
        expect(checkbox).toBeDisabled();
        expect(checkbox).not.toBeChecked();
    });

    it('requires a note to reject', async () => {
        renderView();

        await userEvent.click(screen.getByRole('button', { name: 'Reject' }));
        const confirmButton = () =>
            screen.getAllByRole('button', { name: 'Reject' }).at(-1)!;
        await waitFor(() => expect(confirmButton()).toBeDisabled());

        await userEvent.type(
            screen.getByLabelText('Tell the requester why'),
            'Duplicate of the finance dashboard',
        );
        await userEvent.click(confirmButton());

        await waitFor(() =>
            expect(reject).toHaveBeenCalledWith({
                requestUuid: 'request-uuid',
                body: { note: 'Duplicate of the finance dashboard' },
            }),
        );
    });

    it('hides decisions for a decided request', () => {
        renderView({
            status: ContentReviewRequestStatus.REJECTED,
            reviewedBy: { userUuid: 'admin', firstName: 'Bob', lastName: 'K' },
            reviewedAt: new Date('2026-09-01T12:00:00Z'),
            reviewNote: 'Not yet',
            canReview: true,
        });

        expect(
            screen.queryByRole('button', { name: 'Approve and move' }),
        ).not.toBeInTheDocument();
        expect(screen.getByText('Bob K')).toBeInTheDocument();
        expect(screen.getByText('rejected this request')).toBeInTheDocument();
        expect(screen.getByText('Not yet')).toBeInTheDocument();
    });

    describe('verify in place', () => {
        const inPlace: Partial<ContentReviewRequestDetail> = {
            requestType: ContentReviewRequestType.VERIFY_IN_PLACE,
            sourceSpaceUuid: 'finance',
            targetSpaceUuid: null,
            sourceSpaceName: 'Finance',
            targetSpaceName: null,
            moveSet: [],
        };

        it('approves and verifies without offering a move', async () => {
            renderView(inPlace);

            expect(screen.getByText('Verify in place')).toBeInTheDocument();
            expect(
                screen.getByText(
                    'Dashboard in Finance, waiting to be verified',
                ),
            ).toBeInTheDocument();
            expect(
                screen.queryByLabelText('Verify on approve'),
            ).not.toBeInTheDocument();
            expect(screen.queryByText(/Also moves/)).not.toBeInTheDocument();

            await userEvent.click(
                screen.getByRole('button', { name: 'Approve and verify' }),
            );

            await waitFor(() =>
                expect(approve).toHaveBeenCalledWith({
                    requestUuid: 'request-uuid',
                    body: { verify: true, note: null },
                }),
            );
        });

        it('cannot approve without the verification permission', () => {
            renderView({ ...inPlace, canVerify: false });

            expect(
                screen.getByRole('button', { name: 'Approve and verify' }),
            ).toBeDisabled();
            expect(
                screen.getByRole('button', { name: 'Reject' }),
            ).toBeEnabled();
        });

        it('tells the requester the content was verified where it is', () => {
            renderView({
                ...inPlace,
                status: ContentReviewRequestStatus.APPROVED,
                reviewedBy: {
                    userUuid: 'admin',
                    firstName: 'Bob',
                    lastName: 'K',
                },
                reviewedAt: new Date('2026-09-01T12:00:00Z'),
                verifiedOnApprove: true,
                canReview: false,
            });

            expect(
                screen.getByText('approved and verified it'),
            ).toBeInTheDocument();
            expect(
                screen.getByText('Dashboard in Finance, verified in place'),
            ).toBeInTheDocument();
        });
    });

    describe('verify and move', () => {
        const verifyAndMove: Partial<ContentReviewRequestDetail> = {
            requestType: ContentReviewRequestType.VERIFY_AND_MOVE,
            sourceSpaceUuid: 'finance',
            targetSpaceUuid: 'finance-verified',
            sourceSpaceName: 'Finance',
            targetSpaceName: 'Finance verified',
        };

        it('approves, verifies and moves without an optional verify checkbox', async () => {
            renderView(verifyAndMove);

            expect(screen.getByText('Verify and move')).toBeInTheDocument();
            expect(
                screen.getByText('Dashboard in Finance'),
            ).toBeInTheDocument();
            expect(screen.getByText('Also moves 1 chart')).toBeInTheDocument();
            expect(
                screen.queryByLabelText('Verify on approve'),
            ).not.toBeInTheDocument();

            await userEvent.click(
                screen.getByRole('button', {
                    name: 'Approve, verify and move',
                }),
            );

            await waitFor(() =>
                expect(approve).toHaveBeenCalledWith({
                    requestUuid: 'request-uuid',
                    body: { verify: true, note: null },
                }),
            );
        });

        it('cannot approve without the verification permission', () => {
            renderView({ ...verifyAndMove, canVerify: false });

            expect(
                screen.getByRole('button', {
                    name: 'Approve, verify and move',
                }),
            ).toBeDisabled();
            expect(
                screen.getByRole('button', { name: 'Reject' }),
            ).toBeEnabled();
        });

        it('tells the requester the content was verified and moved', () => {
            renderView({
                ...verifyAndMove,
                status: ContentReviewRequestStatus.APPROVED,
                reviewedBy: {
                    userUuid: 'admin',
                    firstName: 'Bob',
                    lastName: 'K',
                },
                reviewedAt: new Date('2026-09-01T12:00:00Z'),
                verifiedOnApprove: true,
                canReview: false,
            });

            expect(
                screen.getByText('approved, verified and moved it'),
            ).toBeInTheDocument();
            expect(
                screen.getByText(
                    'Dashboard verified in Finance verified, moved from Finance',
                ),
            ).toBeInTheDocument();
        });
    });

    it('lets a reviewer approve a Document without verifying it', async () => {
        renderView({
            contentType: ContentReviewContentType.DOCUMENT,
            contentUuid: 'document',
            content: { name: 'Q3 review', slug: 'q3-review' },
            moveSet: [
                {
                    contentType: ContentReviewContentType.DOCUMENT,
                    contentUuid: 'document',
                    name: 'Q3 review',
                },
            ],
            canVerify: false,
        });

        expect(screen.getByLabelText('Verify on approve')).toBeDisabled();
        expect(
            screen.getByRole('link', { name: 'Open Document' }),
        ).toHaveAttribute('href', '/projects/project/documents/q3-review');
        await userEvent.click(
            screen.getByRole('button', { name: 'Approve and move' }),
        );
        await waitFor(() =>
            expect(approve).toHaveBeenCalledWith({
                requestUuid: 'request-uuid',
                body: { verify: false, note: null },
            }),
        );
    });
});

it.each([
    ['potential_duplicate', 'Potential duplicate'],
    ['related', 'Related analysis'],
    ['same_name', 'Same name'],
    ['similar_name', 'Similar name'],
] as const)(
    'shows the %s verdict and explanation to reviewers',
    async (matchReason, label) => {
        renderView({
            similarContent: [
                {
                    contentType: ContentReviewContentType.CHART,
                    contentUuid: 'copy',
                    name: 'Delivery analysis',
                    slug: 'copy',
                    spaceUuid: 'finance',
                    spaceName: 'Finance',
                    isVerified: false,
                    score: 100,
                    matchReason,
                    explanation: 'Same shipping analysis.',
                },
            ],
        });
        await userEvent.click(screen.getByRole('button', { name: 'Show' }));
        expect(
            await screen.findByText(`${label} · in Finance`),
        ).toBeInTheDocument();
        expect(screen.getByText('Same shipping analysis.')).toBeInTheDocument();
    },
);
