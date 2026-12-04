import { type AiAgentReviewItemSummary } from '@lightdash/common';
import { Box, Stack, Text } from '@mantine/core';
import { type FC } from 'react';
import styles from './IssueDetailModal.module.css';

type Props = {
    item: AiAgentReviewItemSummary & { source: 'memory' };
};

export const MemoryProvenance: FC<Props> = ({ item }) => {
    const nominationReason = item.nominationReason ?? item.description;
    const nominator =
        item.nominator?.name ?? item.nominator?.email ?? 'Unknown user';

    return (
        <Stack gap="md" className={styles.evidenceSection}>
            <Text className={styles.sectionLabel}>Memory provenance</Text>
            <Stack gap="sm">
                <Box>
                    <Text fz="xs" fw={600} c="dimmed">
                        Nomination reason
                    </Text>
                    <Text fz="sm">{nominationReason}</Text>
                </Box>
                <Box>
                    <Text fz="xs" fw={600} c="dimmed">
                        Nominated by
                    </Text>
                    <Text fz="sm">{nominator}</Text>
                </Box>
            </Stack>
        </Stack>
    );
};
