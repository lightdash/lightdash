const MEMORY_CITATION_TAG = 'ld-mem-cite';
const MEMORY_CITATION_TAG_REGEX = new RegExp(
    `<\\/?${MEMORY_CITATION_TAG}\\b[^>]*>`,
    'gi',
);
export const stripMemoryCitations = (value: string): string =>
    value.replace(MEMORY_CITATION_TAG_REGEX, '');
