# 14 — Localization

First market: Sri Lanka. Design rule: **market specifics are tenant configuration, never constants in business logic.**

## What is configurable, and where

| Setting               | Stored in                                                                                   | Default for new tenants (from API config, Phase 1) |
| --------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Country               | `tenants.country_code` (ISO 3166-1, e.g. `LK`)                                              | `LK`                                               |
| Currency              | `tenants.currency_code` (ISO 4217)                                                          | `LKR`                                              |
| Timezone              | `tenants.timezone` (IANA); `branches.timezone` overrides                                    | `Asia/Colombo`                                     |
| Default language      | `tenants.default_locale` (BCP 47)                                                           | `en-LK`                                            |
| User language         | `users.preferred_locale` (overrides the tenant default in the UI)                           | none                                               |
| Date / time format    | Derived from locale via `Intl`; optional explicit override in `business_settings` (Phase 1) | locale default                                     |
| Taxes, service charge | `business_settings` / tax rate table (Phase 3)                                              | none: the owner sets them during onboarding        |
| Invoice format        | `business_settings` (header, footer, registration numbers, numbering prefix)                | minimal                                            |
| Payment methods       | `payment_methods` per tenant (Phase 3)                                                      | Cash, Card, Bank transfer, QR                      |

Phase 1 adds `PLATFORM_DEFAULT_COUNTRY`, `PLATFORM_DEFAULT_CURRENCY`, `PLATFORM_DEFAULT_TIMEZONE` and `PLATFORM_DEFAULT_LOCALE` to the API env schema. These are used only to pre-fill the onboarding form.

## Languages

| Locale  | Language | Script  | Notes                                                   |
| ------- | -------- | ------- | ------------------------------------------------------- |
| `en-LK` | English  | Latin   | Default; all strings written here first                 |
| `si-LK` | Sinhala  | Sinhala | Needs Noto Sans Sinhala; longer strings: test layouts   |
| `ta-LK` | Tamil    | Tamil   | Needs Noto Sans Tamil; longest strings: test truncation |

### Implementation plan (Phase 1)

- **Web**: `next-intl` with message catalogues in `apps/web/src/i18n/messages/{en-LK,si-LK,ta-LK}.json`, namespaced by feature (`dashboard.kpi.todaysRevenue`). Locale comes from the user preference, then the tenant default. No locale in the URL: this is an authenticated app, not a public site. `LocaleProvider` sets it client-side from the session; missing keys fall back to `en-LK` (`i18n/messages.ts`).
- **Status after Phase 1**: the shell (navigation, header, menus) and shared strings use the catalogue. Sinhala and Tamil catalogues are empty, so everything falls back to English. Feature screens (auth, settings, onboarding) still have English literals; moving them into the catalogue, and the lint rule below, come before the first Sinhala or Tamil translation.
- **API**: errors return stable `code`s, and the UI translates them. Human-readable `message` stays in English for logs and developers. Customer-facing content the API generates (SMS, WhatsApp, email, invoice PDFs) uses templates per locale (Phase 3/8), chosen by the **customer's** language.
- **Fonts**: load the Noto Sinhala or Tamil subsets only when that locale is active.
- **Rule**: no user-facing string literals in components once i18n lands. A lint rule (`i18next/no-literal-string` or equivalent) is enabled for `features/**`.

## Numbers, money, dates

- Format with `Intl` through [lib/format.ts](../apps/web/src/lib/format.ts) (`formatMoney`, `formatDateTime`), always passing the tenant's locale, currency and timezone. Never format by string concatenation.
- Money comes from the API as decimal strings (`"2500.00"`). Calculations happen **only in the API** (Prisma `Decimal`). The UI displays.
- LKR has 2 minor units; cash rounding (e.g. to the nearest rupee) is a tenant setting applied to the invoice total at checkout (Phase 3), recorded as a separate rounding line.
- Sri Lankan grouping is standard thousands (`1,250,000.00`). Indian-style lakh grouping isn't used by `en-LK`.
- Times are stored as UTC `timestamptz`. "Today", "this month" and opening hours are computed in the **branch timezone**. Asia/Colombo is UTC+05:30, a half-hour offset: tests must cover it (see `format.test.ts`).
- Week start: Monday by default; configurable later.

## Phone numbers

- Stored in **E.164** (`+94771234567`). Input accepts local formats (`077 123 4567`, `0771234567`) and normalises using the tenant country as the default region (`libphonenumber-js`, Phase 2, shared by web and API).
- Displayed in national format to local users (`077 123 4567`), international otherwise.
- Customer lookup at the front desk searches the normalised number.

## Payments (recording, Phase 3)

Payment methods are tenant data with a system `type`: `CASH`, `CARD`, `BANK_TRANSFER`, `QR` (e.g. LANKAQR), `GIFT_VOUCHER`, `PACKAGE`, `OTHER`. The system **records** payments made through external terminals or QR. Integrated payment gateways are a later decision.

## Client messages (Phase 8)

- **Language**: a client's messages use the client's `preferred_locale` (set on the client form), else the business's default locale. Every message has built-in text in **en-LK, si-LK and ta-LK** (`DEFAULT_TEMPLATES` in `@salon/shared`); a business can override each message per channel and language (Settings → Messages), with a live preview.
- **Placeholders**: `{{customerName}}`, `{{firstName}}`, `{{businessName}}`, `{{branchName}}`, `{{branchPhone}}`, `{{date}}`, `{{time}}`, `{{services}}`, `{{staff}}`, `{{itemName}}` (each message allows its own subset; campaigns only the first three). Dates and times are formatted in the client's language and the branch's timezone.
- **SMS length**: GSM-7 text fits 160 characters (153 per part when split); anything outside GSM-7 (Sinhala, Tamil, most emoji) switches the whole message to UCS-2: 70 characters (67 per part). The template editor and campaign editor show the parts. Notify.lk is sent `type=unicode` for such text.
- **WhatsApp**: business-initiated messages must use templates approved by Meta, per language (`en`, `si`, `ta`). The platform sends `salon_<event>` (e.g. `salon_appointment_reminder`) with the event's variables in order as body parameters, and `salon_marketing_message` (business name, text) for campaigns; a business may name its own approved template. Approval is a manual operational step.
- **Opt-out text** is added in the client's language: "Reply STOP to opt out." (SMS, WhatsApp) or an unsubscribe link (email).
