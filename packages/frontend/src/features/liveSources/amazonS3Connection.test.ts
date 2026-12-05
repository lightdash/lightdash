import {
    ApiConnectorType,
    type ExternalConnection,
    type ExternalConnectionApiSource,
} from '@lightdash/common';
import { describe, expect, it } from 'vitest';
import { AMAZON_S3_TOKEN_FORM } from './amazonS3Connection';

const { account } = AMAZON_S3_TOKEN_FORM;

describe('Amazon S3 token form', () => {
    it('joins its fields into one account id and back', () => {
        const target = account.parts.join([
            'acme-finance',
            'eu-west-1',
            'AKIAABCDEFGHIJKLMNOP',
            'exports/',
            '',
        ]);

        expect(account.isValid(target)).toBe(true);
        expect(account.parts.split(target)).toEqual([
            'acme-finance',
            'eu-west-1',
            'AKIAABCDEFGHIJKLMNOP',
            'exports/',
            '',
        ]);
        expect(AMAZON_S3_TOKEN_FORM.toApiSource(target)).toEqual({
            connector: ApiConnectorType.AMAZON_S3,
            bucket: 'acme-finance',
            region: 'eu-west-1',
            accessKeyId: 'AKIAABCDEFGHIJKLMNOP',
            prefix: 'exports/',
            endpoint: null,
            selection: { items: [] },
        });
    });

    it('refuses a folder without a trailing slash and an http endpoint', () => {
        expect(
            account.isValid(
                account.parts.join([
                    'b-1',
                    'eu-west-1',
                    'AKIA1234',
                    'exports',
                    '',
                ]),
            ),
        ).toBe(false);
        expect(
            account.isValid(
                account.parts.join([
                    'b-1',
                    'eu-west-1',
                    'AKIA1234',
                    '',
                    'http://minio.local',
                ]),
            ),
        ).toBe(false);
    });

    it('keeps the picked files when its settings are edited', () => {
        const saved = {
            connector: ApiConnectorType.AMAZON_S3,
            bucket: 'acme-finance',
            region: 'eu-west-1',
            accessKeyId: 'AKIAABCDEFGHIJKLMNOP',
            prefix: null,
            endpoint: null,
            selection: {
                items: [{ id: 'orders.csv', kind: 'file', name: 'orders.csv' }],
            },
        } satisfies ExternalConnectionApiSource;
        const target = AMAZON_S3_TOKEN_FORM.getAccountId({
            apiSource: saved,
        } as unknown as ExternalConnection);

        expect(
            AMAZON_S3_TOKEN_FORM.toApiSource(
                target.replace('eu-west-1', 'eu-west-2'),
                saved,
            ),
        ).toMatchObject({ region: 'eu-west-2', selection: saved.selection });
    });
});
