import type { Customer, CustomerNote } from '../../generated/prisma/client.js';
import { fromDateColumn } from '../../common/validation/operations.validators.js';
import type { CustomerNoteResponseDto, CustomerResponseDto } from './dto/customer.dto.js';

export function toCustomerDto(c: Customer): CustomerResponseDto {
  return {
    id: c.id,
    fullName: c.fullName,
    phone: c.phone,
    email: c.email,
    gender: c.gender,
    dateOfBirth: c.dateOfBirth ? fromDateColumn(c.dateOfBirth) : null,
    addressLine1: c.addressLine1,
    city: c.city,
    allergies: c.allergies,
    preferredLocale: c.preferredLocale,
    consent: {
      sms: c.marketingSms,
      whatsapp: c.marketingWhatsapp,
      email: c.marketingEmail,
      updatedAt: c.consentUpdatedAt?.toISOString() ?? null,
    },
    reminders: { sms: c.remindersSms, whatsapp: c.remindersWhatsapp, email: c.remindersEmail },
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export function toCustomerNoteDto(n: CustomerNote): CustomerNoteResponseDto {
  return {
    id: n.id,
    body: n.body,
    pinned: n.pinned,
    author: { userId: n.authorUserId, name: n.authorName },
    createdAt: n.createdAt.toISOString(),
    updatedAt: n.updatedAt.toISOString(),
  };
}
