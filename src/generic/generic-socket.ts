import * as http from 'http';
import { AbstractGenericSocket } from './generic-socket.abstract';
import type { MessageBroker } from '@3kles/3kles-amqpbroker';
import { GenericSocketOptions } from './generic-socket.interface';

export class GenericSocket extends AbstractGenericSocket {
    constructor(
        protected broker: MessageBroker,
        server: http.Server,
        config?: GenericSocketOptions,
    ) {
        super(server, config);
    }

    public async start(): Promise<void> {
        await super.start();

        const patterns = [...new Set((process.env.PATTERNS || '#').split(','))];
        const exchange = process.env.EXCHANGE || 'event';

        this.logger.info?.('Broker subscribe', {
            exchange,
            patterns
        });

        try {
            await this.broker.setupExchangeConsumer(
                {
                    exchange,
                    exchangeType: 'topic',
                    exchangeOptions: { durable: false },
                    queue: '',
                    queueOptions: { durable: false, exclusive: true, autoDelete: true },
                    routingKeys: patterns,
                },
                async (_message, context) => {
                    try {
                        await this.emitMessage(context.json());
                    } catch (error) {
                        this.logger.error?.('Failed to process notification message', { error });
                    }
                    context.ack();
                },
            );
        } catch (error) {
            this.logger.error?.('Broker subscribe error', {
                error,
            });
        }
    }

    protected async onNewUserConnected(user: any): Promise<void> {
        if (process.env.DETECT_NEW_USER === 'true') {
            await this.broker.sendToQueueInput({
                queue: 'new_user_connected',
                assertQueue: { durable: true },
                payload: Buffer.from(JSON.stringify(user)),
                options: { persistent: true },
            });
        }
    }
}
