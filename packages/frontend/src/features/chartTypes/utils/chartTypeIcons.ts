import { isChartTypeIcon, type ChartTypeIcon } from '@lightdash/common';
import {
    IconActivity,
    IconArrowsSplit,
    IconBinaryTree,
    IconCalendar,
    IconChartArcs,
    IconChartArrows,
    IconChartArrowsVertical,
    IconChartBubble,
    IconChartCandle,
    IconChartCircles,
    IconChartDonut,
    IconChartDonut2,
    IconChartDots2,
    IconChartGridDots,
    IconChartHistogram,
    IconChartInfographic,
    IconChartPie2,
    IconChartRadar,
    IconChartScatter3d,
    IconClock,
    IconGitBranch,
    IconGitMerge,
    IconGridDots,
    IconHierarchy,
    IconHierarchy2,
    IconLayoutGrid,
    IconLayoutKanban,
    IconList,
    IconNetwork,
    IconNumber,
    IconPercentage,
    IconPuzzle,
    IconSitemap,
    IconStack,
    IconTarget,
    IconTimeline,
    IconTopologyStar,
    IconTrendingDown,
    IconTrendingUp,
    IconWaveSine,
    IconWorld,
    type Icon as TablerIcon,
} from '@tabler/icons-react';
import {
    AreaChartIcon,
    BarChartIcon,
    BigNumberIcon,
    CustomChartTypeIcon,
    FunnelChartIcon,
    GaugeChartIcon,
    LineChartIcon,
    MapChartIcon,
    MixedChartIcon,
    PieChartIcon,
    SankeyChartIcon,
    ScatterChartIcon,
    TableIcon,
    TreemapChartIcon,
} from '../../../components/common/ContentIcons';

/** Every curated chart type icon, statically imported so the bundle only
 *  carries these components rather than the whole Tabler set. Names that
 *  match a built-in content icon draw that icon, the rest stay on Tabler. */
const CHART_TYPE_ICON_COMPONENTS: Record<ChartTypeIcon, TablerIcon> = {
    'chart-bar': BarChartIcon,
    'chart-histogram': IconChartHistogram,
    'chart-line': LineChartIcon,
    'chart-area': AreaChartIcon,
    'chart-area-line': MixedChartIcon,
    'chart-arrows': IconChartArrows,
    'chart-arrows-vertical': IconChartArrowsVertical,
    'chart-candle': IconChartCandle,
    'chart-infographic': IconChartInfographic,
    'chart-dots': ScatterChartIcon,
    'chart-dots-2': IconChartDots2,
    'chart-bubble': IconChartBubble,
    'chart-scatter-3d': IconChartScatter3d,
    'chart-grid-dots': IconChartGridDots,
    'chart-pie': PieChartIcon,
    'chart-pie-2': IconChartPie2,
    'chart-donut': IconChartDonut,
    'chart-donut-2': IconChartDonut2,
    'chart-arcs': IconChartArcs,
    'chart-circles': IconChartCircles,
    'chart-radar': IconChartRadar,
    'chart-treemap': TreemapChartIcon,
    'chart-sankey': SankeyChartIcon,
    hierarchy: IconHierarchy,
    'hierarchy-2': IconHierarchy2,
    'binary-tree': IconBinaryTree,
    sitemap: IconSitemap,
    'topology-star': IconTopologyStar,
    network: IconNetwork,
    'git-branch': IconGitBranch,
    'git-merge': IconGitMerge,
    'arrows-split': IconArrowsSplit,
    map: MapChartIcon,
    world: IconWorld,
    timeline: IconTimeline,
    calendar: IconCalendar,
    clock: IconClock,
    table: TableIcon,
    'layout-grid': IconLayoutGrid,
    'layout-kanban': IconLayoutKanban,
    list: IconList,
    'grid-dots': IconGridDots,
    number: IconNumber,
    'square-number-1': BigNumberIcon,
    percentage: IconPercentage,
    'trending-up': IconTrendingUp,
    'trending-down': IconTrendingDown,
    gauge: GaugeChartIcon,
    target: IconTarget,
    activity: IconActivity,
    'wave-sine': IconWaveSine,
    filter: FunnelChartIcon,
    stack: IconStack,
    puzzle: IconPuzzle,
};

/** The component for a chosen chart type icon; the custom chart type icon
 *  for null (no icon chosen) or an unrecognised name, matching the rest of
 *  the app's fallback. */
export const getChartTypeIcon = (icon: ChartTypeIcon | null): TablerIcon =>
    (icon && CHART_TYPE_ICON_COMPONENTS[icon]) || CustomChartTypeIcon;

/** Human label for an icon name: drops a leading "chart-", turns hyphens
 *  into spaces, and capitalises the first letter. */
export const getChartTypeIconLabel = (icon: ChartTypeIcon): string => {
    // Drop the "chart-" prefix unless that would collide with another icon.
    const stripped = icon.startsWith('chart-') ? icon.slice(6) : icon;
    const base =
        isChartTypeIcon(stripped) && stripped !== icon ? icon : stripped;
    const label = base.replace(/-/g, ' ');
    return label.charAt(0).toUpperCase() + label.slice(1);
};
