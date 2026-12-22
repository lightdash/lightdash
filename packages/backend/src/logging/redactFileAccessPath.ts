export const redactFileAccessPath = (url: string): string =>
    url.replace(
        /^((?:[a-z]+ )?(?:https?:\/\/[^/?#]+)?(?:\/[^/?#]+)*\/api\/v1\/(?:slack\/(?:preview|card-image|image)|file)\/)[^/?#]+/iu,
        '$1[REDACTED]',
    );
