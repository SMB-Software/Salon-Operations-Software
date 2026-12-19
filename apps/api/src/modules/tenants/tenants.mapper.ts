import type { BusinessSettings, TenantProfile } from '@salon/shared';
import type { BusinessSetting, Tenant } from '../../generated/prisma/client.js';

export function toTenantProfile(tenant: Tenant): TenantProfile {
  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    legalName: tenant.legalName,
    status: tenant.status,
    countryCode: tenant.countryCode,
    currencyCode: tenant.currencyCode,
    timezone: tenant.timezone,
    defaultLocale: tenant.defaultLocale,
    createdAt: tenant.createdAt.toISOString(),
    updatedAt: tenant.updatedAt.toISOString(),
  };
}

export function toBusinessSettings(settings: BusinessSetting): BusinessSettings {
  return {
    email: settings.email,
    phone: settings.phone,
    website: settings.website,
    addressLine1: settings.addressLine1,
    addressLine2: settings.addressLine2,
    city: settings.city,
    region: settings.region,
    postalCode: settings.postalCode,
    registrationNumber: settings.registrationNumber,
    taxRegistrationNumber: settings.taxRegistrationNumber,
    invoicePrefix: settings.invoicePrefix,
    invoiceFooter: settings.invoiceFooter,
    serviceChargeRate: settings.serviceChargeRate?.toString() ?? null,
    pricesIncludeTax: settings.pricesIncludeTax,
    brandColor: settings.brandColor,
    timeFormat: settings.timeFormat,
    weekStartsOn: settings.weekStartsOn,
    updatedAt: settings.updatedAt.toISOString(),
  };
}
