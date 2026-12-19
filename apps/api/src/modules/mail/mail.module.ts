import { Global, Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service.js';
import {
  ConsoleMailTransport,
  MAIL_TRANSPORT,
  type MailTransport,
  MemoryMailTransport,
  SmtpMailTransport,
} from './mail-transport.js';
import { MailService } from './mail.service.js';

/** Email through a provider port (MAIL_TRANSPORT: console | smtp | memory). */
@Global()
@Module({
  providers: [
    {
      provide: MAIL_TRANSPORT,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService): MailTransport => {
        switch (config.get('MAIL_TRANSPORT')) {
          case 'smtp':
            return new SmtpMailTransport(
              {
                SMTP_HOST: config.get('SMTP_HOST'),
                SMTP_PORT: config.get('SMTP_PORT'),
                SMTP_SECURE: config.get('SMTP_SECURE'),
                SMTP_USER: config.get('SMTP_USER'),
                SMTP_PASSWORD: config.get('SMTP_PASSWORD'),
              },
              config.get('MAIL_FROM'),
            );
          case 'memory':
            return new MemoryMailTransport();
          default:
            return new ConsoleMailTransport();
        }
      },
    },
    MailService,
  ],
  exports: [MailService, MAIL_TRANSPORT],
})
export class MailModule {}
