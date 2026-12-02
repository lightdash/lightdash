import { createContext } from 'react';

// The workspace is the Studio. ?proto=0 in the address brings the older pages back in that browser; ?proto=1 undoes it
const KEY = 'studio-proto';

const readFlag = (): boolean => {
    try {
        const asked = new URLSearchParams(window.location.search).get('proto');
        if (asked !== null) window.localStorage.setItem(KEY, asked);
        return window.localStorage.getItem(KEY) !== '0';
    } catch {
        return true;
    }
};

export const IS_STUDIO_PROTO = readFlag();

export const PROTO_TABLE_PARAM = 'table';

/** Where the bar's two halves go once the bar itself is gone; null leaves the bar as it is. */
export const ProtoSlotsContext = createContext<{
    status: HTMLElement | null;
    actions: HTMLElement | null;
} | null>(null);

/** The person's place, carried between the model and code views so neither starts over. */
export const protoPlace: {
    /** The field open on the model page, by name. */
    openField: string | null;
    /** Where the caret last was in a file's code. */
    caret: { path: string; text: string; line: number } | null;
    /** The field the model page opens on arrival. */
    arrive: string | null;
    /** The model whose code is open, which a file shared by several models does not say. */
    codeModel: string | null;
    /** A model was picked while in the code view: its page hands over to its file as soon as the file is known. */
    wantsCode: boolean;
} = {
    openField: null,
    caret: null,
    arrive: null,
    codeModel: null,
    wantsCode: false,
};

/** The sidebar's one search, handed to the file tree so it needs no box of its own; null leaves the tree its own. */
export const ProtoFileSearchContext = createContext<string | null>(null);
