import { type CompilationHistoryReport } from '@lightdash/common';
import { Text } from '@mantine/core';
import { type FC } from 'react';
import { getExploreTotals, getReportSources } from './compilationSources';

type CompilationExploresCellProps = {
    report: CompilationHistoryReport;
};

export const CompilationExploresCell: FC<CompilationExploresCellProps> = ({
    report,
}) => {
    const sources = getReportSources(report);
    if (!sources) {
        return <>{report.successfulExploresCount ?? 0}</>;
    }

    const { updated, kept } = getExploreTotals(sources);
    return (
        <Text span inherit>
            {`${updated} updated`}
            {kept > 0 && (
                <>
                    {' · '}
                    <Text span inherit c="yellow.8" fw={600} data-kept="true">
                        {`${kept} kept`}
                    </Text>
                </>
            )}
        </Text>
    );
};
