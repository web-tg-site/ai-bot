import { ConfigService } from '@nestjs/config';

export const pinoFactoryConfig = (configService: ConfigService) => ({
    pinoHttp: {
        // Payment webhooks send API keys and signatures in headers; never
        // write them to the log stream.
        redact: [
            'req.headers.authorization',
            'req.headers.cookie',
            'req.headers["x-shkeeper-api-key"]',
            'req.headers["x-shkeeper-signature"]',
            'req.headers["x-telegram-bot-api-secret-token"]',
            'req.headers["x-api-key"]',
            'req.headers["x-signature"]',
            'req.headers["x-apay-signature"]',
            'req.headers["x-apay-callback"]',
            'req.headers["x-endora-site-secret"]',
        ],
        level: configService.get<string>('LOG_LEVEL', 'info'),
        transport:
            configService.get<string>('NODE_ENV') !== 'production'
                ? {
                      target: 'pino-pretty',
                      options: {
                          colorize: true,
                          singleLine: true,
                          translateTime: 'SYS:HH:MM:ss',
                      },
                  }
                : undefined,
    },
});
