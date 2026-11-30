// PROTOTYPE ONLY (not for merge): Tiles-tab note for merged tiles.
import {
    getItemId,
    getItemLabelWithoutTableName,
    parseMergeDefinitionReference,
    type SavedMergeDefinition,
} from '@lightdash/common';
import { Text } from '@mantine/core';
import { type FC } from 'react';
import { useExplore } from '../../../hooks/useExplore';
import { useProjectUuid } from '../../../hooks/useProjectUuid';
import { useSavedQuery } from '../../../hooks/useSavedQuery';

const findPartner = (
    merge: SavedMergeDefinition,
    selectedId: string,
): { query: string; fieldId: string } | null => {
    for (const [chartFieldId, refs] of Object.entries(merge.keys)) {
        const suffix = chartFieldId.startsWith(`${selectedId}_`)
            ? chartFieldId.slice(selectedId.length)
            : chartFieldId === selectedId
              ? ''
              : null;
        if (suffix === null) continue;
        const ref = parseMergeDefinitionReference(refs[0]);
        if (ref.query === null) continue;
        return {
            query: ref.query,
            fieldId: suffix
                ? ref.fieldId.slice(0, -suffix.length)
                : ref.fieldId,
        };
    }
    return null;
};

export const JoinKeyNote: FC<{
    savedChartUuid: string | null;
    selectedFieldId: string | null;
}> = ({ savedChartUuid, selectedFieldId }) => {
    const projectUuid = useProjectUuid();
    const { data: chart } = useSavedQuery({
        uuidOrSlug: savedChartUuid ?? undefined,
        projectUuid,
    });
    const partner =
        chart?.merge && selectedFieldId
            ? findPartner(chart.merge, selectedFieldId)
            : null;
    const { data: explore } = useExplore(
        partner && chart?.merge
            ? chart.merge.queries[partner.query]?.explore
            : undefined,
    );
    if (!partner) return null;
    const field = explore
        ? Object.values(explore.tables)
              .flatMap((t) => Object.values(t.dimensions))
              .find((d) => getItemId(d) === partner.fieldId)
        : undefined;
    return (
        <Text fz="xs" c="dimmed" mt={4}>
            Also filters {explore?.label ?? partner.query} ›{' '}
            {field ? getItemLabelWithoutTableName(field) : partner.fieldId}{' '}
            (joined on)
        </Text>
    );
};
