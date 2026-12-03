import { LightdashMode } from '@lightdash/common';
import { Box, Button, Tooltip } from '@mantine/core';
import { IconNews } from '@tabler/icons-react';
import { useEffect, type FC } from 'react';
import useHeadway from '../../hooks/thirdPartyServices/useHeadway';
import useApp from '../../providers/App/useApp';
import useTracking from '../../providers/Tracking/useTracking';
import { EventName } from '../../types/Events';
import MantineIcon from '../common/MantineIcon';
import classes from './HeadwayMenuItem.module.css';
import { useNavLayout } from './NavLayoutContext';

type Props = {
    projectUuid?: string;
    withLabel?: boolean;
};

const HeadwayMenuItem: FC<Props> = ({ projectUuid, withLabel = false }) => {
    const { track } = useTracking();
    const { user, health } = useApp();
    // The public demo is a shared anonymous login: no changelog widget there.
    const isAllowed =
        health.data !== undefined && health.data.mode !== LightdashMode.DEMO;
    const isHeadwayloaded = useHeadway(isAllowed);
    const { layout, Trigger } = useNavLayout();

    useEffect(() => {
        if (!projectUuid || !isHeadwayloaded) return;

        const trackNotifications = {
            user_id: user.data?.userUuid,
            project_id: projectUuid,
            organization_id: user.data?.organizationUuid,
        };

        (window as any)?.Headway?.init({
            selector: '#headway-badge',
            trigger: '#headway-trigger',
            account: '7L3Bzx',
            callbacks: {
                onShowWidget: () => {
                    track({
                        name: EventName.NOTIFICATIONS_CLICKED,
                        properties: { ...trackNotifications },
                    });
                },
                onShowDetails: (changelog: any) => {
                    track({
                        name: EventName.NOTIFICATIONS_ITEM_CLICKED,
                        properties: {
                            ...trackNotifications,
                            item: changelog.title,
                        },
                    });
                },
                onReadMore: () => {
                    track({
                        name: EventName.NOTIFICATIONS_CLICKED,
                        properties: { ...trackNotifications },
                    });
                },
            },
        });
    }, [
        track,
        projectUuid,
        user.data?.organizationUuid,
        user.data?.userUuid,
        isHeadwayloaded,
    ]);

    if (!isAllowed || !isHeadwayloaded || !projectUuid) return null;

    if (layout === 'sidebar') {
        return (
            <Trigger
                variant="icon"
                withLabel={withLabel}
                id="headway-trigger"
                icon={<MantineIcon icon={IconNews} />}
                label="What's new"
                hasIndicator={false}
                badge={
                    <Box
                        id="headway-badge"
                        pos="absolute"
                        className={classes.badge}
                    />
                }
            />
        );
    }

    return (
        <Tooltip label="What's new?">
            <Button
                variant="default"
                size="xs"
                pos="relative"
                id="headway-trigger"
                aria-label="What's new?"
            >
                <MantineIcon icon={IconNews} />
                {withLabel && "What's new?"}
                <Box
                    id="headway-badge"
                    pos="absolute"
                    className={classes.badge}
                />
            </Button>
        </Tooltip>
    );
};

export default HeadwayMenuItem;
