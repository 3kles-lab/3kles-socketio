import { EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import type { MessageBroker, MessageHandler } from '@3kles/3kles-amqpbroker';
import type { Socket } from 'socket.io';
import { GenericSocket } from '../src/generic/generic-socket';

function createClient() {
    return Object.assign(new EventEmitter(), {
        connected: true,
        data: { sessionID: 'session-123', userID: '123' },
        join: jest.fn(),
        leave: jest.fn(),
        disconnect: jest.fn(),
    });
}

describe('socket connection lifecycle', () => {
    const setupExchangeConsumer = jest.fn<ReturnType<MessageBroker['setupExchangeConsumer']>, Parameters<MessageBroker['setupExchangeConsumer']>>();
    const sendToQueueInput = jest.fn();
    const logError = jest.fn();
    let gateway: GenericSocket;

    beforeEach(() => {
        jest.replaceProperty(process, 'env', { ...process.env, DETECT_NEW_USER: 'true', EXCHANGE: '', PATTERNS: '' });
        setupExchangeConsumer.mockReset();
        sendToQueueInput.mockReset();
        logError.mockClear();
        const broker = { setupExchangeConsumer, sendToQueueInput };
        gateway = new GenericSocket(broker as unknown as MessageBroker, createServer(), {
            authRequired: false,
            roomAccessControlRequired: false,
            logger: { error: logError },
        });
    });

    afterEach(async () => {
        jest.restoreAllMocks();
        await gateway.io.close();
    });

    function connect(client: ReturnType<typeof createClient>) {
        const [onConnection] = gateway.io.sockets.listeners('connection');
        return onConnection(client as unknown as Socket);
    }

    it('binds each configured routing key once on a temporary notification queue', async () => {
        process.env.EXCHANGE = 'notifications';
        process.env.PATTERNS = 'orders.*,invoices.#,orders.*';

        await gateway.start();

        expect(setupExchangeConsumer).toHaveBeenCalledWith({
            exchange: 'notifications',
            exchangeType: 'topic',
            exchangeOptions: { durable: false },
            queue: '',
            queueOptions: { durable: false, exclusive: true, autoDelete: true },
            routingKeys: ['orders.*', 'invoices.#'],
        }, expect.any(Function));
    });

    it('uses the default binding and acknowledges valid and malformed notifications', async () => {
        await gateway.start();

        const [subscription, handleMessage] = setupExchangeConsumer.mock.calls[0];
        expect(subscription).toEqual(expect.objectContaining({ exchange: 'event', routingKeys: ['#'] }));

        const broadcast = jest.spyOn(gateway.io.sockets.adapter, 'broadcast');
        const ack = jest.fn();
        const json = jest.fn().mockReturnValueOnce({ broadcast: true, content: 'hello' }).mockImplementationOnce(() => JSON.parse('{'));
        const context: Parameters<MessageHandler>[1] = { json, ack, nack: jest.fn(), reject: jest.fn(), buffer: jest.fn(), text: jest.fn(), settled: false };

        await handleMessage(undefined, context);
        await handleMessage(undefined, context);

        expect(broadcast).toHaveBeenCalledTimes(1);
        expect(broadcast).toHaveBeenCalledWith(expect.objectContaining({ data: ['notification', 'hello'] }), expect.anything());
        expect(ack).toHaveBeenCalledTimes(2);
        expect(logError).toHaveBeenCalledWith('Failed to process notification message', { error: expect.any(SyntaxError) });
    });

    it('handles a subscription sent on session and keeps the socket usable if publishing fails', async () => {
        await gateway.start();
        const client = createClient();
        const error = new Error('AMQP unavailable');
        let rejectPublication: (error: Error) => void;
        sendToQueueInput.mockReturnValue(new Promise((_, reject) => {
            rejectPublication = reject;
        }));

        const subscription = new Promise((resolve) => {
            client.once('session', () => client.emit('subscribe', 'project:orders', resolve));
        });
        const connection = connect(client);

        await expect(subscription).resolves.toEqual([{ success: true, room: 'project:orders' }]);
        expect(sendToQueueInput).toHaveBeenCalledWith({
            queue: 'new_user_connected',
            assertQueue: { durable: true },
            payload: Buffer.from(JSON.stringify(client.data)),
            options: { persistent: true },
        });
        rejectPublication(error);
        await connection;

        expect(logError).toHaveBeenCalledWith('Failed to publish new_user_connected', { userID: '123', error });
        expect(client.disconnect).not.toHaveBeenCalled();
        const unsubscription = new Promise((resolve) => client.emit('unsubscribe', 'project:orders', resolve));
        await expect(unsubscription).resolves.toEqual({ success: true, room: 'project:orders' });

        client.connected = false;
        client.emit('disconnect');
        expect(gateway.getUsers().size).toBe(0);
    });

    it('cleans up when the client disconnects while joining the personal room', async () => {
        await gateway.start();
        const client = createClient();
        const session = jest.fn();
        client.on('session', session);
        let finishJoin: () => void;
        client.join.mockReturnValueOnce(new Promise<void>((resolve) => {
            finishJoin = resolve;
        }));

        const connection = connect(client);
        client.connected = false;
        client.emit('disconnect');
        finishJoin();
        await connection;

        expect(client.leave).toHaveBeenCalledWith('@user:123');
        expect(gateway.getUsers().size).toBe(0);
        expect(session).not.toHaveBeenCalled();
        expect(sendToQueueInput).not.toHaveBeenCalled();
    });
});
