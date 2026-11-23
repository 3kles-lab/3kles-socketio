# @3kles/3kles-socketio

This package contains class to create sockets

## Models

**IGenericMessage** is a model to represent the message exchanged
- **type?: string**: Type of the message
- **to?: string**: Stable user ID for a personal notification. The server joins the user to their personal room on connection.
- **room?: string**: Application room where the message should be sent.
- **broadcast?: true**: Explicitly send the message to all connected clients.
- **content: any**: Content of the message

Each message must specify exactly one of `to`, `room`, or `broadcast: true`. For existing global broadcasts that omitted the destination, add `broadcast: true` before deploying this version. The default RabbitMQ binding remains `PATTERNS=#`.

Personal rooms are reserved for the server. Clients receive personal notifications without subscribing. If an existing producer sends personal notifications using `room: userId`, migrate it to `to: userId`.

## Interfaces

**IGenericSocket** is a generic socket interface
- **start(): Promise\<void>**: To initialize the connections
- **getUsers(): Map<string, any>**: To get the users connected
- **addListener(listener?: { event: string, listener: (...args: any[]) => void }): void**: To add a listener

## Install

### npm

```
npm install @3kles/3kles-socketio --save
```

## How to use

`GenericSocket` requires a broker from `@3kles/3kles-amqpbroker` v3.3.2 or later within v3 and Node.js 20 or later. Applications that previously called `MessageBroker.getInstance()` must create a `ConnectionManager` and pass it to `MessageBroker.create()` or `MessageBroker.get()`.

With `connectionManagerConfigFromEnv()`, set `RABBITMQ_HOST` for a hostname or IP address. Use `RABBITMQ_URL` for a full `amqp://` or `amqps://` connection URI.

```javascript
import { createServer } from 'node:http';
import { ConnectionManager, connectionManagerConfigFromEnv, MessageBroker } from '@3kles/3kles-amqpbroker';
import { GenericSocket } from '@3kles/3kles-socketio';

const connectionManager = await ConnectionManager.create('socket-notifications', connectionManagerConfigFromEnv());
const broker = await MessageBroker.create('socket-notifications', { connectionManager });
const server = createServer();
const socket = new GenericSocket(broker, server);
await socket.start();
server.listen(3000);
```

RabbitMQ creates a non-durable, exclusive notification queue for each subscription and deletes it when the connection closes. Notifications published while that queue is absent are unavailable to that subscriber.

Check the [`documentation`](https://doc.3kles-consulting.com) here.
