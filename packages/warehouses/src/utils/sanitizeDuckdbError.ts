import { getErrorMessage } from '@lightdash/common';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const escapeRegExp = (value: string) =>
    value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const STORAGE_URI_PATTERNS = [
    /s3:\/\/[^\s'"`]+/giu,
    /https?:\/\/[^\s'"`]*\/(?:external-sources|pre-aggregates)\/[^\s'"`]+/giu,
    new RegExp(
        `${escapeRegExp(join(tmpdir(), 'composer-results-'))}[^\\s'"\`]+`,
        'giu',
    ),
];
const TRAILING_PUNCTUATION = /[\])}>,;:.!?]+$/u;

const redactStorageUri = (uri: string): string => {
    const punctuation = uri.match(TRAILING_PUNCTUATION)?.[0] ?? '';
    return `[external source data]${punctuation}`;
};

export const sanitizeDuckdbError = (error: unknown): string =>
    STORAGE_URI_PATTERNS.reduce(
        (message, pattern) => message.replace(pattern, redactStorageUri),
        getErrorMessage(error),
    );
