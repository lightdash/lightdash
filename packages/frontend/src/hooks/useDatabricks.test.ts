import { type HealthState } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { isDatabricksSsoAvailable } from './useDatabricks';

const health = (databricks: HealthState['auth']['databricks']) =>
    ({ auth: { databricks } }) as HealthState;

describe('isDatabricksSsoAvailable', () => {
    it('is available on an instance with its own OAuth client', () => {
        expect(
            isDatabricksSsoAvailable(
                health({ enabled: true, allowProjectOauthClient: true }),
                undefined,
            ),
        ).toBe(true);
    });

    it('is available when the project has an OAuth client', () => {
        expect(
            isDatabricksSsoAvailable(
                health({ enabled: false, allowProjectOauthClient: true }),
                'project-client-id',
            ),
        ).toBe(true);
    });

    it.each([undefined, '', '  '])(
        'is not available when the project client is %j',
        (userOauthClientId) => {
            expect(
                isDatabricksSsoAvailable(
                    health({ enabled: false, allowProjectOauthClient: true }),
                    userOauthClientId,
                ),
            ).toBe(false);
        },
    );

    it('ignores a project client on an instance that does not allow one', () => {
        expect(
            isDatabricksSsoAvailable(
                health({ enabled: false, allowProjectOauthClient: false }),
                'project-client-id',
            ),
        ).toBe(false);
    });

    it('is not available before health has loaded', () => {
        expect(isDatabricksSsoAvailable(undefined, 'project-client-id')).toBe(
            false,
        );
    });
});
