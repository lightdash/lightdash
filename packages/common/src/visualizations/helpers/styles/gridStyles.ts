import { GRAY_2 } from './themeColors';

/** Grid line styling for cartesian charts. */
export const getGridStyle = () => ({
    show: true,
    lineStyle: {
        color: GRAY_2,
        type: [3, 3] as const, // [dash length, gap length]
    },
});
