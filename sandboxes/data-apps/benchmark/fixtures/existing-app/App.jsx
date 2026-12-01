import { useState } from 'react';
import { RegionNotes } from './components/RegionNotes';
import { RevenueByMonth } from './components/RevenueByMonth';

const REGIONS = ['All', 'EMEA', 'AMER', 'APAC'];

function App() {
    const [region, setRegion] = useState('All');

    return (
        <div className="min-h-screen bg-background p-6 space-y-6">
            <header className="flex items-center justify-between">
                <h1 className="text-2xl font-semibold">Revenue review</h1>
                <select
                    className="border rounded px-2 py-1 text-sm"
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                >
                    {REGIONS.map((r) => (
                        <option key={r} value={r}>
                            {r}
                        </option>
                    ))}
                </select>
            </header>
            <RevenueByMonth region={region} />
            <RegionNotes region={region} />
        </div>
    );
}

export default App;
