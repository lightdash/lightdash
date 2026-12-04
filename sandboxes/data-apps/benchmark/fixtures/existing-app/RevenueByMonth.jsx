import { query, useLightdash } from '@lightdash/query-sdk';
import {
    CartesianGrid,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';

const baseQuery = query('orders')
    .label('Revenue by Month Chart')
    .dimensions(['order_date_month'])
    .metrics(['total_revenue'])
    .sorts([{ field: 'order_date_month', direction: 'asc' }])
    .limit(24);

export function RevenueByMonth({ region }) {
    const q =
        region === 'All'
            ? baseQuery
            : baseQuery.filters([
                  { field: 'region', operator: 'equals', value: region },
              ]);
    const { data, format, loading, error, lineage } = useLightdash(q);

    if (loading) {
        return <p className="text-sm text-muted-foreground">Loading...</p>;
    }
    if (error) {
        return <p className="text-sm text-destructive">{error.message}</p>;
    }

    return (
        <section className="border rounded p-4" {...lineage}>
            <h2 className="text-sm font-medium mb-2">Revenue by month</h2>
            <ResponsiveContainer width="100%" height={280}>
                <LineChart data={data}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis
                        dataKey="order_date_month"
                        tickFormatter={(v) => String(v).slice(0, 7)}
                    />
                    <YAxis
                        tickFormatter={(v) =>
                            format({ total_revenue: v }, 'total_revenue')
                        }
                    />
                    <Tooltip />
                    <Line type="monotone" dataKey="total_revenue" />
                </LineChart>
            </ResponsiveContainer>
        </section>
    );
}
