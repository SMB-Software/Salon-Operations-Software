import { publicEnv } from '@/lib/env';

export const siteConfig = {
  name: publicEnv.NEXT_PUBLIC_APP_NAME,
  description: 'Appointments, clients, staff and sales for beauty businesses.',
} as const;
