import { type AiPromptContextInput } from '@lightdash/common';
import { useEffect, useSyncExternalStore } from 'react';

/** Something marked on the page that the next prompt will carry. */
export type LauncherDesignMark = {
    number: number;
    label: string;
    color: string;
};

/**
 * What a page with Design Mode gives the launcher: the switch, the marks
 * waiting to be sent, and how to turn them into a prompt. Lives outside Redux
 * because the callbacks are not serializable.
 */
export type LauncherDesignBridge = {
    on: boolean;
    setOn: (on: boolean) => void;
    marks: LauncherDesignMark[];
    /**
     * Turns the waiting marks and the typed words into what the agent is
     * sent. Null when nothing is marked; rejects when the marks cannot go.
     */
    take: (
        typed: string,
    ) => Promise<{ prompt: string; context: AiPromptContextInput } | null>;
    /** Throws the waiting marks away. */
    discard: () => void;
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
