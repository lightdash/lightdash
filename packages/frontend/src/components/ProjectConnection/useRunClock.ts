import { useEffect, useState } from 'react';

const FINISHED_HOLD_MS = 4000;

export const formatElapsed = (seconds: number) =>
    `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

export const useRunClock = ({
    running,
    startedAt,
    succeeded,
}: {
    running: boolean;
    startedAt: number | null;
    succeeded: boolean;
}) => {
    const [now, setNow] = useState(() => Date.now());
    const [runStart, setRunStart] = useState<number | null>(startedAt);
    const [wasRunning, setWasRunning] = useState(running);
    const [justFinished, setJustFinished] = useState(false);

    if (startedAt !== null && startedAt !== runStart) {
        setRunStart(startedAt);
    }
    if (running !== wasRunning) {
        setWasRunning(running);
        setJustFinished(!running && succeeded);
    }

    useEffect(() => {
        if (!running) return undefined;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => {
            clearInterval(timer);
            setNow(Date.now());
        };
    }, [running]);

    useEffect(() => {
        if (!justFinished) return undefined;
        const timer = setTimeout(
            () => setJustFinished(false),
            FINISHED_HOLD_MS,
        );
        return () => clearTimeout(timer);
    }, [justFinished]);

    const elapsed =
        runStart === null
            ? null
            : Math.max(0, Math.floor((now - runStart) / 1000));
    return { elapsed, justFinished: justFinished && succeeded };
};
