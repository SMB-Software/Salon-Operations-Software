'use client';

import { usePermission } from '@/stores/session-store';
import { CommissionStatementView } from './commission-statement';
import { CommissionsOverview } from './commissions-overview';

/** Managers see everyone's month; staff see their own statement. */
export function CommissionsHome() {
  const canViewAll = usePermission('commissions.view');
  return canViewAll ? <CommissionsOverview /> : <CommissionStatementView />;
}
