import { expect, it } from 'vitest';
import { formatGroupMemberCounts } from './groupMemberCounts';

it.each([
    { kinds: [], expected: '' },
    { kinds: [false, false], expected: '2 users' },
    { kinds: [false, true], expected: '1 user, 1 service account' },
    { kinds: [true, true], expected: '2 service accounts' },
])('formats group members as "$expected"', ({ kinds, expected }) => {
    expect(
        formatGroupMemberCounts(kinds.map((isInternal) => ({ isInternal }))),
    ).toBe(expected);
});
