import { getTruncatedNotice } from './notices';

describe('getTruncatedNotice', () => {
    it('names the cap when the result stopped at it', () => {
        expect(
            getTruncatedNotice({
                label: 'HubSpot',
                rowCount: 1000,
                limit: 5000,
                maxRows: 1000,
            }),
        ).toEqual({
            type: 'truncated',
            rowCount: 1000,
            maxRows: 1000,
            message:
                'Showing the first 1,000 rows, the most one HubSpot query can return. HubSpot has more: add filters to see the rest.',
        });
    });

    it('points at the row limit when the query asked for fewer rows than the cap', () => {
        expect(
            getTruncatedNotice({
                label: 'GitHub',
                rowCount: 500,
                limit: 500,
                maxRows: 999,
            }).message,
        ).toBe(
            'Showing the first 500 rows. GitHub has more: raise the row limit or add filters to see the rest.',
        );
    });

    it('says the vendor left rows out when the result stopped short of the limit and the cap', () => {
        expect(
            getTruncatedNotice({
                label: 'Mixpanel',
                rowCount: 300,
                limit: 5000,
                maxRows: 5000,
            }).message,
        ).toBe(
            'Mixpanel left some rows out of this result. Add filters to narrow it.',
        );
    });
});
