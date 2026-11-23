import { createServer } from 'node:http';
import { Socket } from 'socket.io';
import { AbstractGenericSocket } from '../src/generic/generic-socket.abstract';

class TestGateway extends AbstractGenericSocket {}

function clientSocket(userID: string) {
    const client = {
        connected: true,
        data: { userID, sessionID: `session-${userID}` },
        join: jest.fn(),
        leave: jest.fn(),
        emit: jest.fn(),
    };
    return { client, socket: client as unknown as Socket };
}

describe('room access and message routing', () => {
    const roomAccessControl = jest.fn(() => true);
    let gateway: TestGateway;

    beforeEach(() => {
        roomAccessControl.mockClear();
        gateway = new TestGateway(createServer(), {
            authRequired: false,
            roomAccessControl,
            logger: {},
        });
    });

    afterEach(async () => {
        await gateway.io.close();
    });

    it('joins the personal room before announcing the session and routes to that room', async () => {
        const { client, socket } = clientSocket('123');
        client.join.mockImplementation(() => {
            expect(client.emit).not.toHaveBeenCalled();
        });
        const broadcast = jest.spyOn(gateway.io.sockets.adapter, 'broadcast');

        await gateway['onConnection'](socket);
        await gateway['emitMessage']({ to: '123', content: 'hello' });

        expect(client.join).toHaveBeenCalledWith('@user:123');
        expect(client.emit).toHaveBeenCalledWith('session', client.data);
        expect(broadcast).toHaveBeenCalledWith(
            expect.objectContaining({ data: ['notification', 'hello'] }),
            expect.objectContaining({ rooms: new Set(['@user:123']) }),
        );
    });

    it('rejects client changes to personal rooms before consulting the application policy', async () => {
        const { client, socket } = clientSocket('123');

        await expect(gateway['onSubscribe'](socket, '@user:123')).resolves.toEqual([
            { success: false, room: '@user:123', error: 'INVALID_ROOM' },
        ]);
        await expect(gateway['onUnsubscribe'](socket, '@user:123')).resolves.toEqual({
            success: false, room: '@user:123', error: 'INVALID_ROOM',
        });
        expect(roomAccessControl).not.toHaveBeenCalled();
        expect(client.join).not.toHaveBeenCalled();
        expect(client.leave).not.toHaveBeenCalled();
    });

    it('uses the application policy and normal routing for application rooms', async () => {
        const { client, socket } = clientSocket('123');
        const broadcast = jest.spyOn(gateway.io.sockets.adapter, 'broadcast');

        await gateway['onSubscribe'](socket, 'user:123');
        await gateway['emitMessage']({ room: 'user:123', content: 'hello' });
        await gateway['onUnsubscribe'](socket, 'user:123');

        expect(roomAccessControl).toHaveBeenCalledTimes(2);
        expect(client.join).toHaveBeenCalledWith('user:123');
        expect(client.leave).toHaveBeenCalledWith('user:123');
        expect(broadcast).toHaveBeenCalledWith(
            expect.objectContaining({ data: ['notification', 'hello'] }),
            expect.objectContaining({ rooms: new Set(['user:123']) }),
        );
    });

    it('rejects personal rooms and invalid room types in the room destination field', async () => {
        const broadcast = jest.spyOn(gateway.io.sockets.adapter, 'broadcast');

        await expect(gateway['emitMessage']({ room: '@user:123', content: 'hello' })).rejects.toThrow('Invalid destination room');
        await expect(gateway['emitMessage']({ room: ['@user:123'], content: 'hello' })).rejects.toThrow('Invalid destination room');
        expect(broadcast).not.toHaveBeenCalled();
    });

    it('broadcasts a message when broadcast is explicitly true', async () => {
        const broadcast = jest.spyOn(gateway.io.sockets.adapter, 'broadcast');

        await gateway['emitMessage']({ broadcast: true, type: 'notice', content: null });

        expect(broadcast).toHaveBeenCalledWith(
            expect.objectContaining({ data: ['notice', null] }),
            expect.objectContaining({ rooms: new Set() }),
        );
    });

    it.each([
        ['no destination', { content: 'hello' }, 'expected exactly one'],
        ['to and room', { to: '123', room: 'project:orders', content: 'hello' }, 'expected exactly one'],
        ['to and broadcast', { to: '123', broadcast: true, content: 'hello' }, 'expected exactly one'],
        ['room and broadcast', { room: 'project:orders', broadcast: true, content: 'hello' }, 'expected exactly one'],
        ['an empty room and broadcast', { room: '', broadcast: true, content: 'hello' }, 'expected exactly one'],
        ['a blank user ID', { to: ' ', content: 'hello' }, 'Invalid destination user'],
        ['a numeric user ID', { to: 123, content: 'hello' }, 'Invalid destination user'],
        ['an empty room', { room: '', content: 'hello' }, 'Invalid destination room'],
        ['broadcast false', { broadcast: false, content: 'hello' }, 'Invalid destination broadcast'],
        ['broadcast as a string', { broadcast: 'true', content: 'hello' }, 'Invalid destination broadcast'],
        ['null instead of an object', null, 'expected an object'],
    ])('rejects %s without emitting anything', async (_description, message, error) => {
        const broadcast = jest.spyOn(gateway.io.sockets.adapter, 'broadcast');

        await expect(gateway['emitMessage'](message)).rejects.toThrow(error);

        expect(broadcast).not.toHaveBeenCalled();
    });
});
