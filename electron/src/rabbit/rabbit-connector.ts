import * as amqp from 'amqplib';
import type { Channel, ChannelModel, ConsumeMessage } from 'amqplib';

export type SendToRenderer = (channel: string, data: unknown) => void;

export type ExchangeBind = {
    name: string;
    routingKey: string;
};

export type RabbitBaseConfig = {
    protocol?: string;
    hostname: string;
    port: number;
    username: string;
    password: string;
    vhost: string;
};

export type RabbitConnectorOptions = {
    rabbitHosts: string[]; // e.g. ['host1:port1', ...]
    rabbitConfig: RabbitBaseConfig;
    terminalId: number;
    locationId: number;
    sendToRenderer: SendToRenderer;
    onMessage: (msg: ConsumeMessage, channel: Channel) => void;

    queueName?: string;
    exchangesToBind?: ExchangeBind[];

    // optional: in case you want to cap retry
    maxReconnectDelayMs?: number;
};

export type RabbitStatusPayload = {
    connected: boolean;
    terminalId: number;
    locationId: number;
    reconnectAttempt: number;
    reconnectInMs?: number;
    error?: string;
    blocked?: boolean;
    reason?: string;
};

export type RabbitConnector = {
    connectToRabbitMQ: () => Promise<void>;
    scheduleRabbitReconnect: (reason?: string) => void;
    isConnected: () => boolean;
    getReconnectAttempt: () => number;
    close: () => Promise<void>;
};

function isConnectedInternal(connection: ChannelModel | null, channel: Channel | null): boolean {
    if (!connection || !channel) return false;
    const raw = connection as unknown as { connection?: { stream?: unknown } };
    return !!raw.connection?.stream;
}

export function createRabbitConnector(opts: RabbitConnectorOptions): RabbitConnector {
    let rabbitConnection: ChannelModel | null = null;
    let rabbitChannel: Channel | null = null;
    let rabbitConnecting = false;
    let rabbitReconnectTimer: NodeJS.Timeout | null = null;
    let rabbitReconnectAttempt = 0;
    let connectionGeneration = 0;

    const maxDelay = opts.maxReconnectDelayMs ?? 30_000;

    function sendRabbitStatus(payload: Partial<RabbitStatusPayload>): void {
        const base: RabbitStatusPayload = {
            connected: isConnectedInternal(rabbitConnection, rabbitChannel),
            terminalId: opts.terminalId,
            locationId: opts.locationId,
            reconnectAttempt: rabbitReconnectAttempt,
        };

        opts.sendToRenderer('rabbit-status', { ...base, ...payload });
    }

    function scheduleRabbitReconnect(reason?: string): void {
        if (rabbitReconnectTimer) return;

        rabbitReconnectAttempt += 1;
        const delayMs = Math.min(maxDelay, 1000 * Math.pow(2, Math.min(5, rabbitReconnectAttempt - 1)));

        // keep same log style as before
        // eslint-disable-next-line no-console
        console.log(`🔁 Scheduling RabbitMQ reconnect in ${delayMs}ms (${reason || 'unknown'})`);
        sendRabbitStatus({ connected: false, error: reason || 'Disconnected', reconnectInMs: delayMs });

        rabbitReconnectTimer = setTimeout(() => {
            rabbitReconnectTimer = null;
            void connectToRabbitMQ();
        }, delayMs);
    }

    async function connectToRabbitMQ(): Promise<void> {
        if (rabbitConnecting) return;
        rabbitConnecting = true;

        try {
            // Best-effort cleanup to avoid old consumers lingering.
            // This is especially important when reconnecting to prevent ack/nack on the wrong channel.
            await close();

            // eslint-disable-next-line no-console
            console.log('🐰 Connecting to RabbitMQ cluster...');

            let connection: ChannelModel | null = null;

            for (const host of opts.rabbitHosts) {
                try {
                    const [hostname, portStr] = host.split(':');
                    const port = Number.parseInt(portStr, 10);

                    const hostConfig = {
                        ...opts.rabbitConfig,
                        hostname,
                        port,
                    };

                    // eslint-disable-next-line no-console
                    console.log(`🔗 Trying to connect to ${hostConfig.hostname}:${hostConfig.port}`);

                    connection = (await amqp.connect(hostConfig as any)) as ChannelModel;

                    if (connection) {
                        // eslint-disable-next-line no-console
                        console.log(`✅ Connected to RabbitMQ on ${hostConfig.hostname}:${hostConfig.port}`);
                        // eslint-disable-next-line no-console
                        console.log('🔐 Credentials: user=' + hostConfig.username + ', vhost=' + hostConfig.vhost);
                        break;
                    }
                } catch (hostError) {
                    const msg = hostError instanceof Error ? hostError.message : String(hostError);
                    // eslint-disable-next-line no-console
                    console.log(`❌ Failed to connect to ${host}: ${msg}`);
                    continue;
                }
            }

            if (!connection) {
                throw new Error('Unable to connect to any RabbitMQ host');
            }

            const thisGen = ++connectionGeneration;
            const connectionRef: ChannelModel = connection;
            const channelRef = await connectionRef.createChannel();

            rabbitConnection = connectionRef;
            rabbitChannel = channelRef;

            rabbitReconnectAttempt = 0;
            sendRabbitStatus({ connected: true });

            connectionRef.on('error', (err: unknown) => {
                // eslint-disable-next-line no-console
                console.error('❌ RabbitMQ connection error event:', err);
                if (connectionGeneration !== thisGen) return;
                if (rabbitConnection === connectionRef) rabbitConnection = null;
                if (rabbitChannel === channelRef) rabbitChannel = null;
                const msg = err instanceof Error ? err.message : String(err);
                scheduleRabbitReconnect(msg || 'connection error');
            });

            connectionRef.on('close', () => {
                // eslint-disable-next-line no-console
                console.warn('⚠️  RabbitMQ connection closed');
                if (connectionGeneration !== thisGen) return;
                if (rabbitConnection === connectionRef) rabbitConnection = null;
                if (rabbitChannel === channelRef) rabbitChannel = null;
                scheduleRabbitReconnect('connection closed');
            });

            connectionRef.on('blocked', (reason: string) => {
                // eslint-disable-next-line no-console
                console.warn('⚠️  RabbitMQ connection blocked:', reason);
                sendRabbitStatus({ connected: isConnectedInternal(rabbitConnection, rabbitChannel), blocked: true, reason });
            });

            connectionRef.on('unblocked', () => {
                // eslint-disable-next-line no-console
                console.log('✅ RabbitMQ connection unblocked');
                sendRabbitStatus({ connected: isConnectedInternal(rabbitConnection, rabbitChannel), blocked: false });
            });

            channelRef.on('error', (err: unknown) => {
                // eslint-disable-next-line no-console
                console.error('❌ RabbitMQ channel error event:', err);
                if (connectionGeneration !== thisGen) return;
                if (rabbitChannel === channelRef) rabbitChannel = null;
                const msg = err instanceof Error ? err.message : String(err);
                scheduleRabbitReconnect(msg || 'channel error');
            });

            channelRef.on('close', () => {
                // eslint-disable-next-line no-console
                console.warn('⚠️  RabbitMQ channel closed');
                if (connectionGeneration !== thisGen) return;
                if (rabbitChannel === channelRef) rabbitChannel = null;
                scheduleRabbitReconnect('channel closed');
            });

            const queueName = opts.queueName ?? `BET_BROKER_Q_${opts.terminalId}`;
            await channelRef.assertQueue(queueName, { durable: true });
            // eslint-disable-next-line no-console
            console.log(`✅ Queue ready: ${queueName}`);

            const exchangesToBind: ExchangeBind[] =
                opts.exchangesToBind ??
                [
                    { name: 'BET_TERMINAL_EX', routingKey: `#.${opts.terminalId}` },
                    { name: 'BET_PRINTER_JOBS_EX', routingKey: `#.${opts.terminalId}` },
                ];

            for (const exchange of exchangesToBind) {
                try {
                    await channelRef.bindQueue(queueName, exchange.name, exchange.routingKey);
                    // eslint-disable-next-line no-console
                    console.log(`✅ Bound to ${exchange.name} with routing key: ${exchange.routingKey}`);
                } catch (error) {
                    const msg = error instanceof Error ? error.message : String(error);
                    // eslint-disable-next-line no-console
                    console.log(`⚠️  Failed to bind to ${exchange.name}: ${msg}`);
                }
            }

            // eslint-disable-next-line no-console
            console.log(`✅ Listening on queue: ${queueName}`);

            // IMPORTANT: capture channelRef for this consumer, to avoid ack/nack on a newer channel after reconnect.
            channelRef.consume(
                queueName,
                (msg: ConsumeMessage | null) => {
                    if (!msg) return;
                    if (connectionGeneration !== thisGen) return;
                    opts.onMessage(msg, channelRef);
                },
                { noAck: false }
            );

            // eslint-disable-next-line no-console
            console.log('👂 Consumer registered - waiting for messages');

            sendRabbitStatus({ connected: true });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            // eslint-disable-next-line no-console
            console.error('❌ RabbitMQ connection error:', error);
            rabbitConnection = null;
            rabbitChannel = null;
            scheduleRabbitReconnect(msg || 'connect error');
        } finally {
            rabbitConnecting = false;
        }
    }

    async function close(): Promise<void> {
        if (rabbitReconnectTimer) {
            clearTimeout(rabbitReconnectTimer);
            rabbitReconnectTimer = null;
        }

        try {
            await rabbitChannel?.close();
        } catch {
            // ignore
        } finally {
            rabbitChannel = null;
        }

        try {
            await rabbitConnection?.close();
        } catch {
            // ignore
        } finally {
            rabbitConnection = null;
        }

        sendRabbitStatus({ connected: false });
    }

    return {
        connectToRabbitMQ,
        scheduleRabbitReconnect,
        isConnected: () => isConnectedInternal(rabbitConnection, rabbitChannel),
        getReconnectAttempt: () => rabbitReconnectAttempt,
        close,
    };
}
