const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const capitalise = (text: string) =>
    text.charAt(0).toUpperCase() + text.slice(1);

const failureVerbOf = (title: string) =>
    /^Couldn't (\w+)/i.exec(title)?.[1]?.toLowerCase() ?? null;

const restatesVerb = (text: string, verb: string) => {
    const stem = escape(verb.replace(/e$/, ''));
    return new RegExp(
        `\\b(?:could not|couldn't|cannot|can't|failed to|unable to)\\s+(?:be\\s+)?${stem}\\w*\\b`,
        'i',
    ).test(text);
};

export const withoutRestatedFailure = (
    message: string | null | undefined,
    title: string,
): string | null => {
    const text = message?.trim();
    if (!text) return null;
    const verb = failureVerbOf(title);
    if (!verb) return text;
    const colon = text.indexOf(': ');
    const lead = colon > 0 ? text.slice(0, colon) : '';
    if (lead && !/[.!?]\s/.test(lead) && restatesVerb(lead, verb)) {
        const reason = text.slice(colon + 2).trim();
        return reason ? capitalise(reason) : null;
    }
    if (restatesVerb(text, verb) && !/[.!?]\s+\S/.test(text)) return null;
    return text;
};
