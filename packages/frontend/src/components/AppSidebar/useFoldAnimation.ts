import { useLayoutEffect, useRef } from 'react';

const DURATION_MS = 240;
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

type SidebarOnScreen = { isFoldedByPage: boolean; width: number };

// Kept outside the component: some pages sit under another layout, which
// mounts a new sidebar in place of the one that was on screen.
let onScreen: SidebarOnScreen | null = null;
// A page opened directly starts folded; there is nothing to fold away.
let hasPainted = false;

/**
 * A page folding the sidebar, or giving it back, snaps the layout to its new
 * width and animates only what is painted over it: a cover slides away under
 * the rail, or the returning rows are wiped in from it. The page beside the
 * sidebar is laid out once either way.
 */
export const useFoldAnimation = (isFoldedByPage: boolean) => {
    const sidebar = useRef<HTMLDivElement>(null);
    const cover = useRef<HTMLDivElement>(null);
    const content = useRef<HTMLDivElement>(null);
    const running = useRef<Animation | null>(null);

    useLayoutEffect(() => {
        const sidebarNode = sidebar.current;
        const coverNode = cover.current;
        const contentNode = content.current;
        if (!sidebarNode || !coverNode || !contentNode) return;

        const before = onScreen;
        const width = sidebarNode.getBoundingClientRect().width;
        onScreen = { isFoldedByPage, width };
        if (!hasPainted) {
            requestAnimationFrame(() => {
                hasPainted = true;
            });
            return;
        }
        if (
            before === null ||
            before.isFoldedByPage === isFoldedByPage ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
            return;
        }
        const widthChange = width - before.width;
        const timing = { duration: DURATION_MS, easing: EASE_OUT };
        running.current?.cancel();

        if (isFoldedByPage && widthChange < 0) {
            coverNode.style.setProperty('width', `${-widthChange}px`);
            sidebarNode.dataset.foldingAway = 'true';
            const animation = coverNode.animate(
                [
                    { visibility: 'visible', transform: 'none' },
                    { visibility: 'visible', transform: 'translateX(-100%)' },
                ],
                timing,
            );
            const settle = () => {
                delete sidebarNode.dataset.foldingAway;
            };
            animation.addEventListener('finish', settle);
            animation.addEventListener('cancel', settle);
            running.current = animation;
        } else if (!isFoldedByPage && widthChange > 0) {
            running.current = contentNode.animate(
                [
                    { clipPath: `inset(0 ${widthChange}px 0 0)` },
                    { clipPath: 'inset(0)' },
                ],
                timing,
            );
        }
    });

    return { sidebar, cover, content };
};
