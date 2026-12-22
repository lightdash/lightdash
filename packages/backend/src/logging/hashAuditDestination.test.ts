import {
    getAuditHashKeyId,
    hashAuditDestination,
} from './hashAuditDestination';

describe('audit hashing', () => {
    const secret = 'audit-test-secret';

    it('uses the versioned audit subkey for the destination and key ID', () => {
        expect(getAuditHashKeyId(secret)).toBe('v1:6a480a33eec6');
        expect(hashAuditDestination('slack', 'c123', secret)).toBe(
            'ce52cb054449bb0b721a80165da26a73',
        );
    });

    it('changes the key ID and hash on secret rotation', () => {
        const rotated = 'rotated-audit-test-secret';
        expect(getAuditHashKeyId(rotated)).toBe('v1:a990480296b7');
        expect(hashAuditDestination('slack', 'c123', rotated)).toBe(
            '01074cc3179dcf7c04b8a7097089f54b',
        );
    });

    it('separates identifiers from different domains under the same key', () => {
        const hashes = (
            [
                'slack',
                'slack_user',
                'slack_preview',
                'persistent_download',
            ] as const
        ).map((kind) => hashAuditDestination(kind, 'same-value', secret));
        expect(new Set(hashes).size).toBe(hashes.length);
    });
});
