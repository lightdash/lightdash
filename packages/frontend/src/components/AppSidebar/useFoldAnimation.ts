import { useEffect, useLayoutEffect, useRef } from 'react';

const DURATION_MS = 240;
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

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

    // A page opened directly starts folded; there is nothing to fold away.
    const hasPainted = useRef(false);
    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            hasPainted.current = true;
        });
        return () => cancelAnimationFrame(frame);
    }, []);

    // Effects run once the sidebar already has its new width, so the old one
    // has to be read while the change is still only being rendered.
    const widthBefore = useRef(0);
    const renderedFold = useRef(isFoldedByPage);
    if (renderedFold.current !== isFoldedByPage) {
        renderedFold.current = isFoldedByPage;
        widthBefore.current =
            sidebar.current?.getBoundingClientRect().width ?? 0;
    }

    useLayoutEffect(() => {
        const sidebarNode = sidebar.current;
        const coverNode = cover.current;
        const contentNode = content.current;
        if (
            !sidebarNode ||
            !coverNode ||
            !contentNode ||
            !hasPainted.current ||
            widthBefore.current === 0 ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ) {
            return undefined;
        }
        const widthChange =
            sidebarNode.getBoundingClientRect().width - widthBefore.current;
        const timing = { duration: DURATION_MS, easing: EASE_OUT };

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
            return () => animation.cancel();
        }

        if (!isFoldedByPage && widthChange > 0) {
            const animation = contentNode.animate(
                [
                    { clipPath: `inset(0 ${widthChange}px 0 0)` },
                    { clipPath: 'inset(0)' },
                ],
                timing,
            );
            return () => animation.cancel();
        }

        return undefined;
    }, [isFoldedByPage]);

    return { sidebar, cover, content };
};
