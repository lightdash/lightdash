import { useSyncExternalStore } from 'react';
import { useLocation } from 'react-router';

const subscribeToTitle = (onChange: () => void): (() => void) => {
    const observer = new MutationObserver(onChange);
    observer.observe(document.head, {
        subtree: true,
        childList: true,
        characterData: true,
    });
    return () => observer.disconnect();
};

const readTitle = (): string => document.title;

/** The page the person has open beside the chat, kept current as they move around. */
export const useOpenPage = (): { path: string; title: string } => {
    const { pathname, search } = useLocation();
    const title = useSyncExternalStore(subscribeToTitle, readTitle);
    return { path: `${pathname}${search}`, title };
};
