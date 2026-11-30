import { type AiPromptContextInput } from '@lightdash/common';
import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Something marked on the page that the next prompt will carry. */
export type LauncherDesignMark = {
    number: number;
    label: string;
};

/** What a prompt built from marks is made of. */
export type LauncherDesignPrompt = {
    message: string;
    context: AiPromptContextInput;
    toolHints: string[];
};

/**
 * What a page with Design Mode gives the launcher: the switch, the marks
 * waiting to be sent, and how to turn them into a prompt. Lives outside Redux
 * because the callbacks are not serializable.
 */
export type LauncherDesignBridge = {
    on: boolean;
    setOn: (on: boolean) => void;
    /** Not yet tried by this person: the switch is flagged as new. */
    isNew: boolean;
    marks: LauncherDesignMark[];
    /**
     * Turns the waiting marks and the typed words into what the agent is
     * sent. Null when nothing is marked; rejects when the marks cannot go.
     */
    take: (
        typed: string,
    ) => Promise<{ prompt: string; context: AiPromptContextInput } | null>;
    /** Takes one waiting mark off the page. */
    removeMark: (number: number) => void;
    /** Draws attention to a waiting mark on the page; null for none. */
    highlight: (number: number | null) => void;
};

let currentBridge: LauncherDesignBridge | null = null;
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

const getSnapshot = () => currentBridge;

const setLauncherDesignBridge = (bridge: LauncherDesignBridge | null): void => {
    currentBridge = bridge;
    listeners.forEach((listener) => listener());
};

/** The page with Design Mode publishes its bridge; cleared on unmount. */
export const useRegisterLauncherDesignBridge = (
    bridge: LauncherDesignBridge,
): void => {
    useEffect(() => {
        setLauncherDesignBridge(bridge);
        return () => setLauncherDesignBridge(null);
    }, [bridge]);
};

export const useLauncherDesignBridge = (): LauncherDesignBridge | null =>
    useSyncExternalStore(subscribe, getSnapshot);

type LauncherDesignSubmit = (prompt: LauncherDesignPrompt) => Promise<unknown>;

// How the open panel sends a prompt nobody typed, such as spoken marks.
let currentSubmit: LauncherDesignSubmit | null = null;

/** The panel on screen offers its way of sending a prompt. */
export const useRegisterLauncherDesignSubmit = (
    submit: LauncherDesignSubmit,
): void => {
    const submitRef = useRef(submit);
    submitRef.current = submit;
    useEffect(() => {
        const registered: LauncherDesignSubmit = (prompt) =>
            submitRef.current(prompt);
        currentSubmit = registered;
        return () => {
            if (currentSubmit === registered) currentSubmit = null;
        };
    }, []);
};

const PANEL_WAIT_STEP_MS = 100;
const PANEL_WAIT_STEPS = 30;

/**
 * Sends a prompt through the panel on screen. The panel may have only just
 * been asked to open, so this waits a moment for it; rejects when it never
 * shows.
 */
export const submitThroughLauncher = async (
    prompt: LauncherDesignPrompt,
): Promise<void> => {
    const waitForPanel = async (
        stepsLeft: number,
    ): Promise<LauncherDesignSubmit> => {
        if (currentSubmit) return currentSubmit;
        if (stepsLeft === 0) throw new Error('The AI panel is not open');
        await new Promise((resolve) => {
            setTimeout(resolve, PANEL_WAIT_STEP_MS);
        });
        return waitForPanel(stepsLeft - 1);
    };
    const submit = await waitForPanel(PANEL_WAIT_STEPS);
    await submit(prompt);
};
