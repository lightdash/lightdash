import { describe, expect, it } from 'vitest';
import { countAssignees, getAssigneeOptions } from './assigneeOptions';

const orgUsers = [{ userUuid: 'user-1', email: 'ada@example.com' }];

describe('getAssigneeOptions', () => {
    it('lists users by email when there are no service accounts', () => {
        expect(getAssigneeOptions(orgUsers, [])).toEqual([
            { value: 'user-1', label: 'ada@example.com' },
        ]);
    });

    it('lists service accounts in their own group, keyed by their backing user', () => {
        expect(
            getAssigneeOptions(orgUsers, [
                { userUuid: 'sa-user-1', description: 'Nightly pipeline' },
            ]),
        ).toEqual([
            {
                group: 'Users',
                items: [{ value: 'user-1', label: 'ada@example.com' }],
            },
            {
                group: 'Service accounts',
                items: [{ value: 'sa-user-1', label: 'Nightly pipeline' }],
            },
        ]);
    });

    it('labels a service account with an empty description', () => {
        expect(
            getAssigneeOptions([], [{ userUuid: 'sa-1', description: ' ' }])[1],
        ).toEqual({
            group: 'Service accounts',
            items: [{ value: 'sa-1', label: 'No description' }],
        });
    });
});

describe('countAssignees', () => {
    it('counts service accounts apart from users', () => {
        expect(
            countAssignees(
                [{ userUuid: 'user-1' }, { userUuid: 'sa-1' }],
                new Set(['sa-1']),
            ),
        ).toEqual({ users: 1, serviceAccounts: 1 });
    });
});
