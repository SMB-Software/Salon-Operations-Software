import { BrandMark } from '@/components/layout/brand-mark';
import { siteConfig } from '@/config/site';

export default function AuthLayout({ children }: LayoutProps<'/'>) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel (desktop only) */}
      <aside className="relative hidden overflow-hidden bg-primary text-primary-foreground lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -right-24 size-[28rem] rounded-full bg-highlight/25 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute -bottom-40 -left-20 size-[26rem] rounded-full bg-white/10 blur-3xl"
        />
        <BrandMark className="relative [&>span:first-child]:bg-primary-foreground [&>span:first-child]:text-primary" />
        <div className="relative max-w-md space-y-4">
          <p className="font-display text-4xl leading-tight font-semibold">
            Every appointment, client and sale, beautifully in one place.
          </p>
          <p className="text-primary-foreground/75">{siteConfig.description}</p>
        </div>
        <p className="relative text-sm text-primary-foreground/60">{siteConfig.name}</p>
      </aside>

      <main className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <BrandMark className="mb-10 lg:hidden" />
          {children}
        </div>
      </main>
    </div>
  );
}
