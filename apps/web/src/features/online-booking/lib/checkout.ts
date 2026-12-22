import type { HostedCheckout } from '@salon/shared';

/**
 * Sends the browser to a payment provider's hosted checkout. The fields are
 * posted (or sent as a query) exactly as the API signed them; card details
 * are typed on the provider's page, never on ours.
 */
export function openCheckout(checkout: HostedCheckout): void {
  const form = document.createElement('form');
  form.method = checkout.method;
  form.action = checkout.url;
  for (const [name, value] of Object.entries(checkout.fields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  document.body.appendChild(form);
  form.submit();
}

/** "08:30" for minutes after midnight. */
export const minuteLabel = (minute: number): string =>
  `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
