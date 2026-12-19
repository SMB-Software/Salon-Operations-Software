import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/** Client-only UI preferences. Server data belongs in TanStack Query, not here. */
interface UiState {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    // Rehydrated after mount (see Providers) so server and first client render match.
    { name: 'salon-ui', skipHydration: true },
  ),
);
