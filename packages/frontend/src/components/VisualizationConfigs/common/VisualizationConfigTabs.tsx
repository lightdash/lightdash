import { Box, Tabs } from '@mantine/core';
import { useRef, type FC, type ReactNode } from 'react';
import ConfigTabsList from '../../common/ChartGallery/ConfigTabsList';
import classes from './VisualizationConfigTabs.module.css';

type VisualizationConfigTab = {
    value: string;
    label: string;
    panel: ReactNode;
};

type Props = {
    tabs: VisualizationConfigTab[];
    defaultValue?: string;
};

export const VisualizationConfigTabs: FC<Props> = ({ tabs, defaultValue }) => {
    const ref = useRef<HTMLDivElement>(null);

    // The tabs stay put while a panel scrolls, so each one opens from its top
    const scrollToTop = () =>
        ref.current
            ?.closest('.mantine-ScrollArea-viewport')
            ?.scrollTo({ top: 0 });

    return (
        <Tabs
            ref={ref}
            defaultValue={defaultValue ?? tabs[0]?.value}
            keepMounted={false}
            onChange={scrollToTop}
        >
            <Box className={classes.list}>
                <ConfigTabsList>
                    {tabs.map(({ value, label }) => (
                        <Tabs.Tab key={value} px="sm" value={value}>
                            {label}
                        </Tabs.Tab>
                    ))}
                </ConfigTabsList>
            </Box>

            {tabs.map(({ value, panel }) => (
                <Tabs.Panel key={value} value={value}>
                    {panel}
                </Tabs.Panel>
            ))}
        </Tabs>
    );
};
