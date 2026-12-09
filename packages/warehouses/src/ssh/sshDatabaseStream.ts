import { addAbortSignal, Duplex } from 'node:stream';
import { finished } from 'node:stream/promises';

const IDLE_TIMEOUT_MS = 5 * 60_000;

export interface SshDatabaseStream extends Duplex {
    connect(port?: number, host?: string): this;
    setNoDelay(noDelay?: boolean): this;
    setKeepAlive(enable?: boolean, initialDelay?: number): this;
    ref(): this;
    unref(): this;
}

type WriteCallback = (error?: Error | null) => void;

export function createSshDatabaseStream(
    openChannel: () => Promise<Duplex>,
    closed: AbortSignal,
): SshDatabaseStream {
    let channel: Duplex | null = null;
    let idleTimer: NodeJS.Timeout | null = null;
    let pending: {
        start: (target: Duplex) => void;
        callback: WriteCallback;
    } | null = null;

    function complete(error?: Error | null) {
        const operation = pending;
        pending = null;
        if (operation && !error) idleTimer?.refresh();
        operation?.callback(error);
    }

    // Node serializes _write and _final. Keep the one callback ssh2 may still
    // be holding for a window update when the channel closes.
    function send(
        operation: (target: Duplex, done: WriteCallback) => void,
        callback: WriteCallback,
    ) {
        pending = { start: (target) => operation(target, complete), callback };
        if (channel) pending.start(channel);
    }

    const socket = new Duplex({
        allowHalfOpen: false,
        read() {
            channel?.resume();
        },
        write(chunk: Buffer, encoding, callback) {
            idleTimer?.refresh();
            send(
                (target, done) => target.write(chunk, encoding, done),
                callback,
            );
        },
        final(callback) {
            send((target, done) => {
                if (target.writableEnded) done();
                else target.end(done);
            }, callback);
        },
        destroy(error, callback) {
            if (idleTimer) clearTimeout(idleTimer);
            idleTimer = null;
            if (pending) {
                complete(error ?? new Error('SSH database channel closed'));
            }
            channel?.destroy();
            channel = null;
            callback(error);
        },
    });

    async function open() {
        const target = await openChannel();
        void finished(target, { cleanup: true }).then(
            () => {
                // A clean close can acknowledge _final while inbound bytes
                // are still buffered for pg.
                if (socket.writableEnded && socket.writableLength === 0) {
                    complete();
                }
            },
            (error: Error) => socket.destroy(error),
        );
        if (socket.destroyed) {
            target.destroy();
            return;
        }
        channel = target;
        if (!channel.readable || !channel.writable) {
            socket.destroy(
                new Error('SSH database channel closed before connecting'),
            );
            return;
        }
        const receive = (chunk: Buffer) => {
            idleTimer?.refresh();
            if (!socket.push(chunk)) target.pause();
        };
        const endRead = () => socket.push(null);
        socket.once('close', () => {
            target.off('data', receive);
            target.off('end', endRead);
        });
        target.once('end', endRead);
        target.on('data', receive).resume();
        idleTimer?.refresh();
        pending?.start(channel);
        if (!socket.destroyed) socket.emit('connect');
    }

    function connect(this: SshDatabaseStream) {
        if (idleTimer || socket.destroyed) return this;
        addAbortSignal(closed, socket);
        if (!socket.destroyed) {
            idleTimer = setTimeout(() => {
                socket.destroy(
                    new Error('SSH database channel idle for 5 minutes'),
                );
            }, IDLE_TIMEOUT_MS).unref();
            void open().catch((error: Error) => socket.destroy(error));
        }
        return this;
    }

    // Socket settings belong to the shared SSH transport, never to a pg client.
    function unchanged(this: SshDatabaseStream) {
        return this;
    }

    return Object.assign(socket, {
        connect,
        setNoDelay: unchanged,
        setKeepAlive: unchanged,
        ref: unchanged,
        unref: unchanged,
    });
}
