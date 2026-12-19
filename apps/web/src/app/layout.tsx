import type { Metadata, Viewport } from 'next';
import { Fraunces, Geist } from 'next/font/google';
import { siteConfig } from '@/config/site';
import { Providers } from './providers';
import './globals.css';

const geist = Geist({ variable: '--font-geist', subsets: ['latin'] });
const fraunces = Fraunces({ variable: '--font-fraunces', subsets: ['latin'], axes: ['opsz'] });

export const metadata: Metadata = {
  title: { default: siteConfig.name, template: `%s · ${siteConfig.name}` },
  description: siteConfig.description,
  robots: { index: false, follow: false }, // business app: keep out of search engines
};

export const viewport: Viewport = {
  themeColor: '#fcf9fa',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${geist.variable} ${fraunces.variable}`}>
      <body className="min-h-dvh">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
