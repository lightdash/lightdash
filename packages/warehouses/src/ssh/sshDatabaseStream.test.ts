import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { Duplex, duplexPair, PassThrough } from 'node:stream';
import { finished } from 'node:stream/promises';
import { setImmediate } from 'node:timers/promises';
import { TLSSocket } from 'node:tls';
import { Client } from 'pg';
import { describe, expect, test, vi } from 'vitest';
import { createSshDatabaseStream } from './sshDatabaseStream';

async function connected(
    channel: Duplex,
    closed = new AbortController().signal,
) {
    const socket = createSshDatabaseStream(async () => channel, closed);
    socket.connect();
    await once(socket, 'connect');
    return socket;
}

describe('createSshDatabaseStream', () => {
    test.each([false, true])(
        'pg connects and terminates with TLS=%s',
        async (tls) => {
            const [channel, peer] = duplexPair();
            const openChannel = vi.fn(async () => channel);
            const socket = createSshDatabaseStream(
                openChannel,
                new AbortController().signal,
            );
            // A per-test TLS pre-shared key keeps both peers entirely in memory.
            const psk = randomBytes(32);
            const tlsOptions = {
                ciphers: 'PSK-AES128-GCM-SHA256',
                maxVersion: 'TLSv1.2' as const,
            };
            const client = new Client({
                host: 'warehouse.example',
                database: 'test',
                user: 'test',
                keepAlive: true,
                stream: () => socket,
                ssl: tls && {
                    ...tlsOptions,
                    pskCallback: () => ({ identity: 'test', psk }),
                    rejectUnauthorized: false,
                },
            });

            async function acceptStartup() {
                let server = peer;
                if (tls) {
                    const [request] = await once(peer, 'data');
                    expect(request).toEqual(
                        Buffer.from('0000000804d2162f', 'hex'),
                    ); // SSLRequest
                    peer.write('S');
                    const options = {
                        ...tlsOptions,
                        isServer: true,
                        pskCallback: () => psk,
                    };
                    server = new TLSSocket(peer, options);
                }
                const [startup] = await once(server, 'data');
                expect(startup.readUInt32BE(4)).toBe(196608); // protocol 3.0
                // AuthenticationOk and ReadyForQuery.
                server.write(
                    Buffer.from('5200000008000000005a0000000549', 'hex'),
                );
                return server;
            }

            expect(openChannel).not.toHaveBeenCalled();
            const [server] = await Promise.all([
                acceptStartup(),
                client.connect(),
            ]);
            expect(openChannel.mock.calls).toEqual([[]]);
            expect(socket.unref().ref()).toBe(socket);
            const terminate = once(server, 'data');
            const ended = client.end();
            expect((await terminate)[0]).toEqual(
                Buffer.from('5800000004', 'hex'),
            );
            server.end();
            await ended;
            expect(socket.destroyed).toBe(true);
        },
    );

    test('a released tunnel rejects pg connects without opening a channel', async () => {
        const closed = new AbortController();
        const openChannel = vi.fn(async () => new PassThrough());
        const client = new Client({
            stream: () => createSshDatabaseStream(openChannel, closed.signal),
        });
        closed.abort();
        await expect(client.connect()).rejects.toMatchObject({
            name: 'AbortError',
        });
        expect(openChannel).not.toHaveBeenCalled();
    });

    test('a pending open cannot reconnect after release', async () => {
        const closed = new AbortController();
        const opening = Promise.withResolvers<Duplex>();
        const socket = createSshDatabaseStream(
            () => opening.promise,
            closed.signal,
        );
        const onConnect = vi.fn();
        const onWrite = vi.fn();
        socket.on('connect', onConnect);
        socket.connect().write('queued', onWrite);
        const closing = finished(socket);
        closed.abort();
        await expect(closing).rejects.toMatchObject({ name: 'AbortError' });
        expect(onWrite).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
        const late = new PassThrough();
        const discarded = once(late, 'close');
        opening.resolve(late);
        await discarded;
        expect(onConnect).not.toHaveBeenCalled();
    });

    test('pg receives the original forward error', async () => {
        const failure = new Error('test channel refused');
        const client = new Client({
            stream: () =>
                createSshDatabaseStream(
                    () => Promise.reject(failure),
                    new AbortController().signal,
                ),
        });
        await expect(client.connect()).rejects.toBe(failure);
    });

    test('a failed channel leaves another client on the same transport usable', async () => {
        const closed = new AbortController();
        const channel = new PassThrough();
        const first = await connected(channel, closed.signal);
        const second = await connected(new PassThrough(), closed.signal);
        const failure = new Error('test channel lost');
        const failed = finished(first);
        channel.destroy(failure);
        await expect(failed).rejects.toBe(failure);
        const reply = once(second, 'data');
        second.write('second');
        expect((await reply)[0].toString()).toBe('second');
        second.destroy();
    });

    test('pauses the channel at the readable high water mark and preserves buffered EOF', async () => {
        const channel = new PassThrough();
        const socket = await connected(channel);
        const first = Buffer.alloc(socket.readableHighWaterMark, 1);
        const last = Buffer.from('last');
        channel.write(first);
        channel.end(last);
        expect(channel.isPaused()).toBe(true);
        expect(socket.readableLength).toBe(first.length);
        const chunks: Buffer[] = [];
        for await (const chunk of socket) chunks.push(chunk);
        expect(Buffer.concat(chunks)).toEqual(Buffer.concat([first, last]));
    });

    test('a clean channel close finishes a pending end and preserves the last bytes', async () => {
        const channel = new Duplex({
            emitClose: false,
            read() {},
            final() {},
        });
        const socket = await connected(channel);
        const ended = once(socket, 'finish');
        socket.end();
        channel.push(Buffer.from('last'));
        channel.push(null);
        await once(channel, 'end');
        channel.emit('close');
        await ended;
        const closed = finished(socket);
        expect(socket.read().toString()).toBe('last');
        await closed;
    });

    test('waits for channel writes and settles a blocked write once on abrupt close', async () => {
        const acknowledgements: (() => void)[] = [];
        const channel = new Duplex({
            highWaterMark: 1,
            read() {},
            write(_chunk, _encoding, done) {
                acknowledgements.push(done);
            },
        });
        const socket = await connected(channel);
        const data = Buffer.alloc(socket.writableHighWaterMark);
        const drained = once(socket, 'drain');
        expect(socket.write(data)).toBe(false);
        expect(socket.writableNeedDrain).toBe(true);
        acknowledgements[0]();
        await drained;

        const onWrite = vi.fn();
        expect(socket.write(data, onWrite)).toBe(false);
        const closing = finished(socket);
        channel.destroy();
        await expect(closing).rejects.toMatchObject({
            code: 'ERR_STREAM_PREMATURE_CLOSE',
        });
        expect(onWrite).toHaveBeenCalledExactlyOnceWith(expect.any(Error));
        acknowledgements[1]();
        await setImmediate();
        expect(onWrite).toHaveBeenCalledTimes(1);
    });

    test('both directions refresh the five-minute idle timeout', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        try {
            const [channel, peer] = duplexPair();
            const socket = await connected(channel);
            vi.advanceTimersByTime(4 * 60_000);
            const sent = once(peer, 'data');
            socket.write('request');
            await sent;
            vi.advanceTimersByTime(4 * 60_000);
            const received = once(socket, 'data');
            peer.write('response');
            await received;
            vi.advanceTimersByTime(5 * 60_000 - 1);
            expect(socket.destroyed).toBe(false);
            const closing = finished(socket);
            vi.advanceTimersByTime(1);
            await expect(closing).rejects.toThrow('idle for 5 minutes');
            expect(channel.destroyed).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});
