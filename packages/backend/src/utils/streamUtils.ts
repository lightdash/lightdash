import type { WarehouseResults } from '@lightdash/common';
import { createTimeBudgetYield } from '@lightdash/warehouses';
import { once } from 'node:events';
import split2 from 'split2';
import { pipeline, Readable, Writable } from 'stream';

/**
 * Write data to a stream with backpressure handling.
 * Waits for the drain event if the write buffer is full.
 */
export async function writeWithBackpressure(
    stream: Writable,
    data: string,
): Promise<void> {
    if (!stream.writable) {
        throw stream.errored ?? new Error('Cannot write to a closed stream');
    }
    const canContinue = stream.write(data);
    if (!canContinue) {
        await once(stream, 'drain');
    }
}

/**
 * Cap on a single JSONL line. Well beyond any legitimate row; a stream that
 * exceeds it (e.g. a non-JSONL file) errors instead of buffering unboundedly.
 */
const MAX_JSONL_LINE_LENGTH = 64 * 1024 * 1024; // 64MB

/**
 * Iterate over the lines of a newline-delimited JSON (JSONL) stream,
 * splitting strictly on `\n` (a trailing `\r` is stripped for CRLF input).
 *
 * Do NOT use `readline` to read JSONL: since Node 24 it also treats
 * U+2028/U+2029 as line terminators. `JSON.stringify` leaves those characters
 * unescaped inside string values, so `readline` splits such rows mid-string
 * and they fail to parse.
 */
export function splitJsonlStream(stream: Readable): AsyncIterable<string> {
    return pipeline(
        stream,
        // skipOverflow defaults to false: exceeding maxLength emits an error
        split2({ maxLength: MAX_JSONL_LINE_LENGTH }),
        // pipeline requires a callback; iteration surfaces errors so noop here
        () => {},
    );
}

export function createJsonlWriter(stream: Writable) {
    const yieldIfNeeded = createTimeBudgetYield();
    return async (rows: WarehouseResults['rows']): Promise<void> => {
        let buffer = '';
        for (const row of rows) {
            buffer += `${JSON.stringify(row)}\n`;
            const yielding = yieldIfNeeded();
            if (buffer.length >= 64 * 1024 || yielding) {
                // eslint-disable-next-line no-await-in-loop
                await writeWithBackpressure(stream, buffer);
                buffer = '';
                if (yielding) {
                    // eslint-disable-next-line no-await-in-loop
                    await yielding;
                }
            }
        }
        if (buffer.length > 0) await writeWithBackpressure(stream, buffer);
        const yielding = yieldIfNeeded();
        if (yielding) await yielding;
    };
}
