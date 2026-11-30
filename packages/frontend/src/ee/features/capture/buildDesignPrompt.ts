/**
 * Invisible, and put before the typed words: everything ahead of it in a
 * message is written by Design Mode, everything after it by the user.
 */
export const TYPED_WORDS_MARK = '⁣';

/**
 * The message a Design Mode bubble sends to the agent: what it is about, the
 * marks and speech, then the typed words. Without images only the mark and
 * speech lines are kept, since every other summary line refers to an image.
 */
export const buildDesignPrompt = ({
    surfaceHeading,
    summary,
    typed,
    hasImages,
}: {
    surfaceHeading: string;
    /** From buildSummary; empty when nothing was marked or said. */
    summary: string;
    typed: string;
    hasImages: boolean;
}): string => {
    const marks = hasImages
        ? summary
        : summary
              .split('\n')
              .filter((line) => line.startsWith('- '))
              .join('\n');
    return [surfaceHeading, marks, `${TYPED_WORDS_MARK}${typed.trim()}`]
        .filter((part) => part !== '')
        .join('\n\n');
};

// buildSummary's lines: "- ① (0:01) circled…: "said"" and "- (0:03) "said"".
const MARK_LINE = /^- (?:([①-⑳])|\((\d+)\)) \(\d+:\d\d\) (.*)$/;
const SPEECH_LINE = /^- \(\d+:\d\d\) "(.*)"$/;
const SAID_WITH_MARK = ': "';

/** A mark as a message shows it: its number, a short name, and the tile it was made on. */
export type DesignPromptChip = {
    number: number;
    label: string;
    tile: string | null;
};

const PICKED_TILE = /^picked "(.+)"$/;
const PICKED_PART = /^picked ([a-z][a-z ]*?) "([^"]+)"(?:.* on "(.+)")?$/;
const POINTED_AT = /^pointed at "?(.+?)"?$/;

// buildSummary's phrase for a mark, cut down to a name that fits a chip.
const nameMark = (phrase: string): Omit<DesignPromptChip, 'number'> => {
    const tile = PICKED_TILE.exec(phrase);
    if (tile) return { label: tile[1], tile: tile[1] };
    const part = PICKED_PART.exec(phrase);
    if (part) return { label: `${part[2]} ${part[1]}`, tile: part[3] ?? null };
    const pointed = POINTED_AT.exec(phrase);
    if (pointed) return { label: pointed[1], tile: null };
    if (phrase.startsWith('picked ')) {
        return { label: phrase.slice('picked '.length), tile: null };
    }
    if (phrase.startsWith('picked')) return { label: 'Selection', tile: null };
    if (phrase.startsWith('circled')) {
        return { label: 'Circled area', tile: null };
    }
    if (phrase.startsWith('underlined')) {
        return { label: 'Underline', tile: null };
    }
    if (phrase.startsWith('arrow')) return { label: 'Arrow', tile: null };
    return { label: 'Drawing', tile: null };
};

/**
 * What the user put into a message built by buildDesignPrompt: the marks they
 * made and the words they said and typed. Null for any other message.
 */
export const readDesignPrompt = (
    message: string,
): {
    marks: number[];
    chips: DesignPromptChip[];
    said: string[];
    typed: string;
} | null => {
    const at = message.indexOf(TYPED_WORDS_MARK);
    if (at === -1) return null;
    const marks: number[] = [];
    const chips: DesignPromptChip[] = [];
    const said: string[] = [];
    message
        .slice(0, at)
        .split('\n')
        .forEach((line) => {
            const speech = SPEECH_LINE.exec(line);
            if (speech) {
                said.push(speech[1]);
                return;
            }
            const mark = MARK_LINE.exec(line);
            if (!mark) return;
            const number = mark[1]
                ? mark[1].codePointAt(0)! - 0x245f
                : Number(mark[2]);
            marks.push(number);
            const rest = mark[3];
            const saidAt = rest.lastIndexOf(SAID_WITH_MARK);
            const wasSaid = saidAt !== -1 && rest.endsWith('"');
            if (wasSaid) {
                said.push(rest.slice(saidAt + SAID_WITH_MARK.length, -1));
            }
            chips.push({
                number,
                ...nameMark(wasSaid ? rest.slice(0, saidAt) : rest),
            });
        });
    return { marks, chips, said, typed: message.slice(at + 1).trim() };
};
