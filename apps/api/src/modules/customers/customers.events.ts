/** Domain events of the customers module, emitted after the transaction commits. */
export const CUSTOMER_EVENTS = {
  merged: 'customer.merged',
} as const;

export interface CustomerMergedEvent {
  tenantId: string;
  /** The profile that was kept. */
  targetId: string;
  /** The duplicate, now hidden. */
  sourceId: string;
}
