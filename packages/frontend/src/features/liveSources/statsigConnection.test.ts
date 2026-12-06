import { ApiConnectorType } from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { STATSIG_TOKEN_FORM } from './statsigConnection';
import {
    toTokenLiveSourceCreatePayload,
    toTokenLiveSourceUpdatePayload,
} from './tokenLiveSource';

describe('statsigConnection', () => {
    it('asks for the Console API key only', () => {
        expect(STATSIG_TOKEN_FORM.account).toBeNull();
    });

    it('sends the key in the STATSIG-API-KEY header, not as a bearer token', () => {
        expect(
            toTokenLiveSourceCreatePayload(STATSIG_TOKEN_FORM, {
                name: ' Statsig ',
                accountId: '',
                token: ' console-key ',
            }),
        ).toMatchObject({
            name: 'Statsig',
            type: 'api_key',
            apiKeyName: 'STATSIG-API-KEY',
            apiKeyLocation: 'header',
            origin: 'https://statsigapi.net',
            secret: 'console-key',
            apiSource: { connector: ApiConnectorType.STATSIG },
            allowedMethods: ['GET'],
            allowedPathPrefixes: [
                '/console/v1/experiments',
                '/console/v1/gates',
                '/console/v1/metrics/values',
                '/console/v1/exposure_count',
                '/console/v1/logs',
            ],
        });
    });

    it('keeps the saved key when the field is blank', () => {
        expect(
            toTokenLiveSourceUpdatePayload(STATSIG_TOKEN_FORM, {
                name: 'Statsig',
                accountId: '',
                token: '',
            }),
        ).toEqual({
            name: 'Statsig',
            apiSource: { connector: ApiConnectorType.STATSIG },
        });
    });
});
