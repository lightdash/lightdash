import { type ModelExposure } from '@lightdash/common';
import { Anchor, Text } from '@mantine/core';
import { type FC } from 'react';
import { Link } from 'react-router';
import { exploreExposureText, getTablesSettingsPath } from './exposure';

/** Under a model's title, only when the model is not in Explore: why not. */
export const ModelExposureLines: FC<{
    projectUuid: string;
    exposure: ModelExposure;
    canOpenSettings: boolean;
}> = ({ projectUuid, exposure, canOpenSettings }) => {
    const exploreText = exploreExposureText(exposure.explore);
    if (exploreText === null) return null;
    return (
        <Text fz="xs" c="dimmed" mt={6}>
            {exploreText}
            {canOpenSettings ? (
                <>
                    {' '}
                    <Anchor
                        component={Link}
                        to={getTablesSettingsPath(projectUuid)}
                        inherit
                    >
                        Table selection
                    </Anchor>
                </>
            ) : null}
        </Text>
    );
};
