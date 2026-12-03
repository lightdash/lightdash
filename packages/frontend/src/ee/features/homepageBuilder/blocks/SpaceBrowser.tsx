import { type SpaceSummary } from '@lightdash/common';
import { Box, Divider, Group, Text } from '@mantine/core';
import { type FC, type ReactNode } from 'react';
import SpaceSelector from '../../../../components/common/SpaceSelector/SpaceSelector';
import { useSpaceSummaries } from '../../../../hooks/useSpaces';
import classes from './blockStyles.module.css';

type Props = {
    projectUuid: string;
    selectedSpaceUuid: string | null;
    onSelectSpace: (spaceUuid: string | null) => void;
    /** Shown on the right until a space is picked. */
    emptyHint: string;
    /** What the picked space holds. */
    children: (space: SpaceSummary) => ReactNode;
};

/** The space tree on the left, the picked space's content on the right. */
export const SpaceBrowser: FC<Props> = ({
    projectUuid,
    selectedSpaceUuid,
    onSelectSpace,
    emptyHint,
    children,
}) => {
    const { data: spaces } = useSpaceSummaries(projectUuid, true);
    const selectedSpace = spaces?.find(
        (space) => space.uuid === selectedSpaceUuid,
    );

    return (
        <Group align="stretch" gap="md" wrap="nowrap" h="100%">
            <Box w={340} className={classes.pickerScrollList}>
                <SpaceSelector
                    projectUuid={projectUuid}
                    spaces={spaces}
                    selectedSpaceUuid={selectedSpaceUuid}
                    onSelectSpace={onSelectSpace}
                    itemType={undefined}
                    isRootSelectionEnabled={false}
                />
            </Box>
            <Divider orientation="vertical" />
            <Box flex={1} miw={0} className={classes.pickerScrollList}>
                {selectedSpace ? (
                    children(selectedSpace)
                ) : (
                    <Text size="sm" c="dimmed" p="sm">
                        {emptyHint}
                    </Text>
                )}
            </Box>
        </Group>
    );
};
