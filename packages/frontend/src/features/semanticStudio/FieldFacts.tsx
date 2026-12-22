import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { type FC } from 'react';
import { useMetricChartAnalytics } from '../metricsCatalog/hooks/useMetricChartAnalytics';
import { type Field } from './model';
import classes from './Workspace.module.css';

dayjs.extend(relativeTime);

type Props = {
    field: Field;
    exploreName: string;
    warehouseProjectUuid: string | null;
};

const FieldFacts: FC<Props> = ({
    field,
    exploreName,
    warehouseProjectUuid,
}) => {
    const analytics = useMetricChartAnalytics({
        projectUuid: warehouseProjectUuid ?? undefined,
        table: field.table,
        field: field.name,
    });
    const chartUsage =
        warehouseProjectUuid !== null
            ? analytics.isSuccess
                ? analytics.data.charts.length
                : null
            : field.chartUsage;
    const facts = [
        field.table !== exploreName ? `from ${field.tableLabel}` : null,
        field.visibleTo ? `visible to people with ${field.visibleTo}` : null,
        chartUsage === null
            ? null
            : chartUsage
              ? `used in ${chartUsage} ${chartUsage === 1 ? 'chart' : 'charts'}`
              : 'not used in any chart',
        field.lastEdit
            ? `changed by ${field.lastEdit.by} ${dayjs(field.lastEdit.at).fromNow()}`
            : null,
    ].filter((fact) => fact !== null);
    // The row already says the field's type; this line is only for what it does not say
    const about = [...facts, field.group ? `in ${field.group}` : null].filter(
        (fact) => fact !== null,
    );
    return about.length > 0 ? (
        <>
            <span data-last />
            <span className={classes.facts} data-last>
                {about.join(' · ')}
            </span>
        </>
    ) : null;
};

export default FieldFacts;
