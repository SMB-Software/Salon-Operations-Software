import { createHmac } from 'node:crypto';
import { Module } from '@nestjs/common';
import { AppConfigService } from '../../config/app-config.service.js';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { ServicesModule } from '../services/services.module.js';
import { BookingDepositsService } from './booking-deposits.service.js';
import { bookingLinkKey, BookingLinks } from './booking-links.js';
import { BookingPaymentsService } from './booking-payments.service.js';
import {
  OnlineBookingController,
  PaymentWebhooksController,
  PublicBookingController,
} from './online-booking.controller.js';
import { OnlineBookingCrossTenant } from './online-booking.cross-tenant.js';
import { OnlineBookingSettingsService } from './online-booking-settings.service.js';
import {
  NoPaymentGateway,
  PAYMENT_GATEWAY,
  PayHereGateway,
  type PaymentGateway,
  TestPaymentGateway,
} from './payments/payment-gateway.js';
import { PublicBookingService } from './public-booking.service.js';
import { PublicBookingScope } from './public-booking-scope.js';

const linkKey = (config: AppConfigService) =>
  bookingLinkKey(config.get('BOOKING_LINK_SECRET'), config.get('JWT_ACCESS_SECRET'));

/**
 * Online booking (Phase 9): the public booking page, deposits paid through a
 * hosted checkout behind the PaymentGateway port (PayHere; a test gateway for
 * development), the client's private link, and deposits used at the till
 * (SalesPorts). Depends on appointments (booking and availability),
 * customers, services, sales and notifications (the staff inbox).
 */
@Module({
  imports: [AppointmentsModule, CustomersModule, ServicesModule, SalesModule, NotificationsModule],
  controllers: [OnlineBookingController, PublicBookingController, PaymentWebhooksController],
  providers: [
    {
      provide: PAYMENT_GATEWAY,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService): PaymentGateway => {
        switch (config.get('PAYMENT_GATEWAY_DRIVER')) {
          case 'payhere':
            return new PayHereGateway({
              merchantId: config.get('PAYHERE_MERCHANT_ID')!,
              merchantSecret: config.get('PAYHERE_MERCHANT_SECRET')!,
              sandbox: config.get('PAYHERE_SANDBOX'),
            });
          case 'test':
            return new TestPaymentGateway(
              createHmac('sha256', linkKey(config)).update('salon:test-payments:v1').digest(),
              config.get('WEB_APP_URL'),
            );
          default:
            return new NoPaymentGateway();
        }
      },
    },
    {
      provide: BookingLinks,
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) =>
        new BookingLinks(linkKey(config), config.get('WEB_APP_URL')),
    },
    OnlineBookingCrossTenant,
    PublicBookingScope,
    OnlineBookingSettingsService,
    BookingDepositsService,
    PublicBookingService,
    BookingPaymentsService,
  ],
  exports: [PublicBookingScope, OnlineBookingSettingsService, BookingLinks, PAYMENT_GATEWAY],
})
export class OnlineBookingModule {}
