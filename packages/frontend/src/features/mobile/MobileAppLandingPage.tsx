import { LightdashMode } from '@lightdash/common';
import { Center, Paper, Stack, Text, Title } from '@mantine/core';
import { type FC } from 'react';
import { Navigate } from 'react-router';
import useHealth from '../../hooks/health/useHealth';
import { MOBILE_STRINGS } from './mobileStrings';
import { StoreBadges } from './StoreBadges';

const MobileAppLandingPage: FC = () => {
    const { data: health } = useHealth();

    // The public demo is a shared login that must never be handed to a phone.
    if (health?.mode === LightdashMode.DEMO) return <Navigate to="/" replace />;

    return (
        <Center mih="100vh" p="md">
            <Paper withBorder radius="md" p="xl" maw={480} w="100%">
                <Stack align="center" gap="md">
                    <Title order={1} size="h3" ta="center">
                        {MOBILE_STRINGS.landingTitle}
                    </Title>
                    <Text c="dimmed" ta="center">
                        {MOBILE_STRINGS.landingHint}
                    </Text>
                    <StoreBadges justify="center" />
                </Stack>
            </Paper>
        </Center>
    );
};

export default MobileAppLandingPage;
