import { z } from 'zod';

/**
 * Public (browser-visible) configuration, validated once. Only NEXT_PUBLIC_*
 * variables may appear here: anything else would be inlined into the bundle.
 * Next.js inlines these at build time, so each must be referenced literally.
 */
const publicEnvSchema = z.object({
  NEXT_PUBLIC_API_URL: z.url().default('http://localhost:4000/api/v1'),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default('Salon Platform'),
});

export const publicEnv = publicEnvSchema.parse({
  NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  NEXT_PUBLIC_APP_NAME: process.env.NEXT_PUBLIC_APP_NAME,
});
