// Points and boxes are fractions (0 to 1) of the capture region, origin top left.
export type Point = { x: number; y: number };
export type Box = { x: number; y: number; width: number; height: number };
/** Something on the page a mark can sit on, such as a tile. Content pixels. */
export type Anchor = { id: string; rect: Box };
export type Stroke = { points: Point[] };
export type MarkShape = 'circle' | 'underline' | 'arrow' | 'scribble' | 'pick';
/** A mark drawn with the pointer, or an element picked with a click. */
export type MarkKind = 'ink' | 'pick';

/** How marks are coloured: by the bubble they belong to, or all in Design Mode's purple. */
export type MarkTone = 'bubble' | 'accent';
export type CaptureTarget = {
    kind: string;
    id: string;
    label: string;
    /** The id of the thing this is a part of (a bar's tile); null when it stands alone. */
    parentId: string | null;
};

/** A target under a mark and the share (0 to 1) of the mark's area on it. */
/** An element a click picked, with its bounds in viewport pixels. */
export type PickedElement = { target: CaptureTarget; rect: DOMRect };

export type CaptureCover = { target: CaptureTarget; share: number };

export type CaptureMark = {
    number: number;
    imageIndex: number;
    startMs: number;
    endMs: number;
    strokes: Stroke[];
    shape: MarkShape;
    /** The dashboard tab the mark was made on; null when there are no tabs. */
    tabName: string | null;
    box: Box;
    arrow: { from: Point; to: Point } | null;
    /** What the mark is on; for an arrow, what it starts on. */
    target: CaptureTarget | null;
    /** What an arrow ends on. Null for other shapes. */
    arrowTo: CaptureTarget | null;
    /** Everything the strokes passed over, in drawing order, no repeats in a row. */
    trail: CaptureTarget[];
    /** What the area the mark encloses sits on, biggest share first. */
    covers: CaptureCover[];
};

// atMs is when the phrase started (its first interim result).
export type TranscriptPhrase = { atMs: number; text: string };

// A spoken word timed from the start of the audio recording.
export type TranscriptWord = { startMs: number; endMs: number; text: string };

export type VoiceState = 'on' | 'off';

/** A page that offers Design Mode: where to draw, how to picture it, what is on it. */
export type DesignSurface = {
    getRegion: () => DOMRect;
    /** Scroll offset of the surface's content, for content coords. */
    getScroll: () => { x: number; y: number };
    /**
     * Where marks and bubbles are put so the browser scrolls them with the
     * content. Null when the content scrolls somewhere they cannot be put.
     */
    getScrollContainer: () => HTMLElement | null;
    /** Tells when the scroll changed. Null when the surface scrolls with the window. */
    watchScroll: ((onChange: () => void) => () => void) | null;
    frameSource: 'dom' | 'app';
    /** Required when frameSource is 'app'. */
    grabAppImage: (() => Promise<Blob>) | null;
    getTab: () => { uuid: string; name: string } | null;
    resolveTarget:
        | ((point: { x: number; y: number }) => CaptureTarget | null)
        | null;
    /** What a click at a viewport point picks, with its bounds. Null when nothing can be picked. */
    pickAt:
        | ((point: { x: number; y: number }) => Promise<PickedElement | null>)
        | null;
    transcribe: ((audio: Blob) => Promise<TranscriptWord[]>) | null;
    /** Where each thing marks sit on is now, in content pixels. Null when marks cannot follow the page. */
    getAnchors: (() => Anchor[]) | null;
};

export type DesignPayload = {
    bubbleId: string;
    /** The marks and speech from buildSummary; empty when there are none. */
    summary: string;
    /** The words typed into the bubble, trimmed. */
    typed: string;
    marks: CaptureMark[];
    images: File[];
    transcript: TranscriptPhrase[];
};

// 'queued': the surface holds the bubble to send later with others.
export type DesignSendResult =
    | { threadId: string; agentUuid: string }
    | 'queued'
    | 'cancelled';

/** A mark kept on screen. Box and stroke points are content pixels (viewport plus scroll). */
export type LayerMark = {
    bubbleId: string;
    number: number;
    tabUuid: string | null;
    box: Box;
    strokes: Stroke[];
    /** A pick: the element's bounds are outlined. */
    outlined: boolean;
};
