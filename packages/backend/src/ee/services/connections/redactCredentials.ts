const REDACTED = '[REDACTED]';

// A shorter credential is left alone: it protects nothing, and replacing a
// key such as `demo` would rewrite that word wherever the response holds it.
const MIN_CREDENTIAL_LENGTH = 8;

/** How a credential can read once an upstream writes it into a body or a header. */
const toEchoedForms = (credential: string): string[] => [
    credential,
    // In a URL: percent-encoded, with a space as %20 or as +
    encodeURIComponent(credential),
    new URLSearchParams({ c: credential }).toString().slice(2),
    // Inside a JSON string: quotes, backslashes and control characters escaped
    JSON.stringify(credential).slice(1, -1),
];

/**
 * `text` with every credential Lightdash sent upstream replaced. An upstream
 * can echo a request's headers or URL in its response, and the caller of a
 * connection is given its data, never the credential behind it.
 */
export const redactCredentials = (
    text: string,
    credentials: Iterable<string | null | undefined>,
): string => {
    const forms = new Set(
        [...credentials]
            .filter(
                (credential): credential is string =>
                    typeof credential === 'string' &&
                    credential.length >= MIN_CREDENTIAL_LENGTH,
            )
            .flatMap(toEchoedForms),
    );
    // Longest first, so a form that contains another is replaced whole
    return [...forms]
        .sort((a, b) => b.length - a.length)
        .reduce((redacted, form) => redacted.split(form).join(REDACTED), text);
};
