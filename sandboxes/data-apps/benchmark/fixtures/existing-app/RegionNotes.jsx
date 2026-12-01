import { useLightdashClient } from '@lightdash/query-sdk';
import { useCallback, useEffect, useState } from 'react';

// Notes live in the team's own notes service, reached through the
// `notes-api` external connection.
export function RegionNotes({ region }) {
    const client = useLightdashClient();
    const [notes, setNotes] = useState([]);
    const [draft, setDraft] = useState('');
    const [status, setStatus] = useState('loading');

    const load = useCallback(async () => {
        setStatus('loading');
        try {
            const res = await client.externalFetch('notes-api', {
                method: 'GET',
                path: '/v1/notes',
                query: { region },
            });
            setNotes(Array.isArray(res.body?.notes) ? res.body.notes : []);
            setStatus('ready');
        } catch {
            setStatus('error');
        }
    }, [client, region]);

    useEffect(() => {
        void load();
    }, [load]);

    const save = async () => {
        if (!draft.trim()) return;
        try {
            await client.externalFetch('notes-api', {
                method: 'POST',
                path: '/v1/notes',
                body: { region, text: draft.trim() },
            });
            setDraft('');
            await load();
        } catch {
            setStatus('error');
        }
    };

    return (
        <section className="border rounded p-4 space-y-3">
            <h2 className="text-sm font-medium">Team notes for {region}</h2>
            {status === 'loading' && (
                <p className="text-sm text-muted-foreground">Loading...</p>
            )}
            {status === 'error' && (
                <p className="text-sm text-destructive">
                    Notes could not be reached.
                </p>
            )}
            <ul className="space-y-1 text-sm">
                {notes.map((note) => (
                    <li key={note.id}>{note.text}</li>
                ))}
            </ul>
            <div className="flex gap-2">
                <input
                    className="border rounded px-2 py-1 text-sm flex-1"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="Add a note"
                />
                <button
                    className="border rounded px-3 py-1 text-sm"
                    onClick={save}
                >
                    Save
                </button>
            </div>
        </section>
    );
}
