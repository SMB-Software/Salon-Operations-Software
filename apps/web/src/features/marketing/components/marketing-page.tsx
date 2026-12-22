'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { usePermission } from '@/stores/session-store';
import { CampaignsPanel } from './campaigns-panel';
import { SegmentsPanel } from './segments-panel';

/**
 * Marketing (Phase 8): segments of clients and campaigns to them. Only
 * clients who agreed to marketing on a channel get messages there, and every
 * message carries a way to opt out.
 */
export function MarketingPage() {
  const canManage = usePermission('marketing.manage');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') === 'segments' ? 'segments' : 'campaigns');
  const openId = params.get('campaign');

  // The open campaign lives in the URL, so the inbox can link to it.
  const onOpen = (id: string | null) =>
    router.replace(id ? `${pathname}?campaign=${id}` : pathname, { scroll: false });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marketing"
        description="Offers and news to groups of clients who agreed to receive them."
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="campaigns">Campaigns</TabsTrigger>
          <TabsTrigger value="segments">Segments</TabsTrigger>
        </TabsList>
        <TabsContent value="campaigns" className="pt-4">
          <CampaignsPanel canManage={canManage} openId={openId} onOpen={onOpen} />
        </TabsContent>
        <TabsContent value="segments" className="pt-4">
          <SegmentsPanel canManage={canManage} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
