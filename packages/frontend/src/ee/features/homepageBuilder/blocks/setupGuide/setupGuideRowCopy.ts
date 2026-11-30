import {
    IconBrandSlack,
    IconChartRadar,
    IconDatabase,
    IconGitBranch,
    IconLayersLinked,
    IconPalette,
    IconPlugConnected,
    IconUsers,
    type Icon,
} from '@tabler/icons-react';
import { AI_NAME } from '../../../../../components/common/aiName';
import { BarChartIcon } from '../../../../../components/common/ContentIcons';
import { type SetupGuideRowId } from './setupGuideModel';

export const ROW_COPY: Record<
    SetupGuideRowId,
    { icon: Icon; pitch: string; time: string }
> = {
    warehouse: {
        icon: IconDatabase,
        pitch: 'Add your own tables so charts and answers can use them.',
        time: '3 min',
    },
    'app-data': {
        icon: IconPlugConnected,
        pitch: 'Query your tools live next to your warehouse metrics.',
        time: '2 min',
    },
    'semantic-layer': {
        icon: IconLayersLinked,
        pitch: 'Define revenue once and reuse it in charts and answers.',
        time: '5 min',
    },
    'first-chart': {
        icon: BarChartIcon,
        pitch: `Ask ${AI_NAME}, or pick a table and build it yourself.`,
        time: '2 min',
    },
    'chart-types': {
        icon: IconChartRadar,
        pitch: 'Heatmaps, radar charts and more, installed from the chart library.',
        time: '1 min',
    },
    'source-control': {
        icon: IconGitBranch,
        pitch: 'Keep your models in Git and review changes as pull requests.',
        time: '3 min',
    },
    brand: {
        icon: IconPalette,
        pitch: 'Use your colors and logo in charts and dashboards.',
        time: '1 min',
    },
    slack: {
        icon: IconBrandSlack,
        pitch: `Tag @${AI_NAME} in any channel and get answers in the thread.`,
        time: '1 min',
    },
    'invite-team': {
        icon: IconUsers,
        pitch: 'Give teammates access so they can ask their own questions.',
        time: '1 min',
    },
};
