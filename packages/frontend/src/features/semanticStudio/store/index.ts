import {
    configureStore,
    createSlice,
    type PayloadAction,
} from '@reduxjs/toolkit';
import { type DraftMarks } from '../draftMarks';
import { type FieldDraft } from '../fieldDraft';
import { sameStudioChatRef, type StudioChatRef } from '../studioChatRefs';

/** The person's place, carried between the model and code views so neither starts over. */
export type StudioPlace = {
    /** The field open on the model page, by name. */
    openField: string | null;
    /** Where the caret last was in a file's code. */
    caret: { path: string; text: string; line: number } | null;
    /** The field the model page opens on arrival. */
    arrive: string | null;
    /** The model whose code is open, which a file shared by several models does not say. */
    codeModel: string | null;
    /** The kind of file last open in the code beside a model, by extension. */
    codeExtension: string | null;
    /** A model was picked while in the code view: its page hands over to its file as soon as the file is known. */
    wantsCode: boolean;
};

const placeSlice = createSlice({
    name: 'place',
    initialState: {
        openField: null,
        caret: null,
        arrive: null,
        codeModel: null,
        codeExtension: null,
        wantsCode: false,
    } as StudioPlace,
    reducers: {
        moved: (state, action: PayloadAction<Partial<StudioPlace>>) => ({
            ...state,
            ...action.payload,
        }),
    },
});

/** The sidebar as the person left it, kept when the view around it changes. */
export type StudioRail = {
    search: string;
    /** Sections and schemas opened or closed by hand; the rest follow their defaults. */
    toggled: Record<string, boolean>;
    /** How many rows of each long list are drawn. */
    limits: Record<string, number>;
};

const railSlice = createSlice({
    name: 'rail',
    initialState: { search: '', toggled: {}, limits: {} } as StudioRail,
    reducers: {
        changed: (state, action: PayloadAction<Partial<StudioRail>>) => ({
            ...state,
            ...action.payload,
        }),
    },
});

const lensSlice = createSlice({
    name: 'lens',
    // The agent Studio is viewed as; null for everyone
    initialState: { agentUuid: null as string | null },
    reducers: {
        agentPicked: (state, action: PayloadAction<string | null>) => {
            state.agentUuid = action.payload;
        },
    },
});

const withoutRef = (refs: StudioChatRef[], ref: StudioChatRef) =>
    refs.filter((item) => !sameStudioChatRef(item, ref));

const chatSlice = createSlice({
    name: 'chat',
    initialState: {
        /** What the person pointed the chat at, waiting to be sent. */
        attached: [] as StudioChatRef[],
        /** A question asked from elsewhere in Studio, until the chat takes it. */
        askedPrompt: null as string | null,
    },
    reducers: {
        // The same lines again replace what was attached, since they may have been edited since
        attached: (state, action: PayloadAction<StudioChatRef>) => {
            state.attached = [
                ...withoutRef(state.attached, action.payload),
                action.payload,
            ];
        },
        detached: (state, action: PayloadAction<StudioChatRef>) => {
            state.attached = withoutRef(state.attached, action.payload);
        },
        attachedSent: (state) => {
            state.attached = [];
        },
        asked: (state, action: PayloadAction<string | null>) => {
            state.askedPrompt = action.payload;
        },
    },
});

type PublishedModels =
    DraftMarks['published'] extends Map<string, infer Model>
        ? Record<string, Model>
        : never;

const publishedSlice = createSlice({
    name: 'published',
    // Kept only while Studio is open: the marks are a receipt for a publish, not a record of it
    initialState: {} as PublishedModels,
    reducers: {
        marked: (state, action: PayloadAction<PublishedModels>) => ({
            ...state,
            ...action.payload,
        }),
    },
});

const fieldDraftsSlice = createSlice({
    name: 'fieldDrafts',
    // Unsaved edits, per field, so closing a field's details keeps them
    initialState: {} as Record<string, FieldDraft>,
    reducers: {
        set: (
            state,
            action: PayloadAction<{ key: string; draft: FieldDraft | null }>,
        ) => {
            const { key, draft } = action.payload;
            if (draft) state[key] = draft;
            else delete state[key];
        },
    },
});

export const placeActions = placeSlice.actions;
export const railActions = railSlice.actions;
export const lensActions = lensSlice.actions;
export const chatActions = chatSlice.actions;
export const publishedActions = publishedSlice.actions;
export const fieldDraftsActions = fieldDraftsSlice.actions;

// One store per open Studio
export const createStudioStore = () =>
    configureStore({
        reducer: {
            place: placeSlice.reducer,
            rail: railSlice.reducer,
            lens: lensSlice.reducer,
            chat: chatSlice.reducer,
            published: publishedSlice.reducer,
            fieldDrafts: fieldDraftsSlice.reducer,
        },
    });

export type StudioStore = ReturnType<typeof createStudioStore>;
export type StudioStoreState = ReturnType<StudioStore['getState']>;
export type StudioStoreDispatch = StudioStore['dispatch'];
