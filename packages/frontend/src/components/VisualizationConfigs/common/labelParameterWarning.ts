import { parameterRegex } from '@lightdash/common';
import { distance } from 'fastest-levenshtein';

const closestParameter = (name: string, candidates: string[]) => {
    const limit = Math.min(2, Math.floor(name.length / 3));
    let best = limit + 1;
    let suggestion: string | null = null;
    for (const candidate of candidates) {
        if (Math.abs(candidate.length - name.length) > limit) continue;
        const edits = distance(name, candidate);
        if (edits < best) {
            best = edits;
            suggestion = candidate;
        } else if (edits === best) {
            suggestion = null;
        }
    }
    return suggestion;
};

export const getLabelParameterWarning = (label: string, names: string[]) => {
    for (const [, name] of label.matchAll(parameterRegex)) {
        if (names.includes(name)) continue;
        const suggestion = closestParameter(name, names);
        return { name, suggestion };
    }
    return null;
};

export const replaceLabelParameter = (
    label: string,
    name: string,
    suggestion: string,
) =>
    label.replace(parameterRegex, (token, key: string) =>
        key === name
            ? token.slice(0, -name.length - 1) + suggestion + '}'
            : token,
    );
