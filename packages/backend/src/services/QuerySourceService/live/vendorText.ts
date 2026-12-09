/** Longest description of a table or column kept from a vendor. */
export const MAX_VENDOR_DESCRIPTION_LENGTH = 500;
/** Longest label of a table, column or option kept from a vendor. */
export const MAX_VENDOR_LABEL_LENGTH = 200;

const MAX_LENGTH_BY_KEY: Record<string, number> = {
    description: MAX_VENDOR_DESCRIPTION_LENGTH,
    label: MAX_VENDOR_LABEL_LENGTH,
};

/**
 * A vendor's text as one line of at most `maxLength` characters: control
 * and invisible characters go, and runs of whitespace become one space.
 */
export const toVendorText = (text: string, maxLength: number): string => {
    const line = text
        // Control, line separator and format characters (zero-width spaces,
        // direction marks, tags). The two joiners stay: Persian, Indic
        // scripts and emoji are written with them
        .replace(/[\p{Cc}\p{Zl}\p{Zp}]|(?![\u200c\u200d])\p{Cf}/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return line.length > maxLength
        ? `${line.slice(0, maxLength - 1).trimEnd()}…`
        : line;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * What a scan found with every label and description in it short and on
 * one line. A vendor's account holds whatever its users wrote there, and
 * these texts go on to explores and to the AI agent's context.
 */
export const withShortVendorText = <T>(found: T): T => {
    if (Array.isArray(found)) {
        return found.map(withShortVendorText) as T;
    }
    if (typeof found !== 'object' || found === null) {
        return found;
    }
    return Object.fromEntries(
        Object.entries(found).map(([key, value]) => {
            // An option's label by its stored value
            if (key === 'valueLabels' && isRecord(value)) {
                return [
                    key,
                    Object.fromEntries(
                        Object.entries(value).map(([stored, label]) => [
                            stored,
                            typeof label === 'string'
                                ? toVendorText(label, MAX_VENDOR_LABEL_LENGTH)
                                : label,
                        ]),
                    ),
                ];
            }
            const maxLength = MAX_LENGTH_BY_KEY[key];
            return [
                key,
                maxLength !== undefined && typeof value === 'string'
                    ? toVendorText(value, maxLength)
                    : withShortVendorText(value),
            ];
        }),
    ) as T;
};
