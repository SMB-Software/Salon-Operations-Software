import { Module } from '@nestjs/common';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { OnlineBookingModule } from '../online-booking/online-booking.module.js';
import { PublicWaitlistController, WaitlistController } from './waitlist.controller.js';
import { WaitlistService } from './waitlist.service.js';

/**
 * The waitlist (Phase 9, G-15): entries from the desk and the public booking
 * page; offers when a time opens (outbox: appointment.cancelled,
 * online-booking.expired); entries close when the client is booked
 * (appointment.booked) and lapse after their date.
 */
@Module({
  imports: [AppointmentsModule, CustomersModule, NotificationsModule, OnlineBookingModule],
  controllers: [WaitlistController, PublicWaitlistController],
  providers: [WaitlistService],
})
export class WaitlistModule {}
