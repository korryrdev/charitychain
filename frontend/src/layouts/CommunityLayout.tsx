import { useMemo, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from '../app/i18n/I18nContext';
import { SkipLink } from '../components/SkipLink';
import { HelpFab } from '../components/navigation/HelpFab';
import { useSession } from '../features/authentication/hooks/useSession';
import {
  CLERK_OVERVIEW_PERMISSIONS,
  useClerkTaskBadges,
} from '../features/clerk/hooks/useClerkTaskBadges';
import { NAVIGATION, allowedNavigation } from './navigation';
import { AppHeader } from './components/AppHeader';
import { AppSidebar } from './components/AppSidebar';
import { ClerkTaskNotifications } from './components/ClerkTaskNotifications';
import { MobileNavigation } from './components/MobileNavigation';

export function CommunityLayout() {
  const { t } = useTranslation();
  const { session } = useSession();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);

  const area = pathname.startsWith('/admin')
    ? 'administration'
    : pathname.startsWith('/student')
      ? 'student'
      : pathname.startsWith('/clerk') || pathname.startsWith('/finance') || pathname.startsWith('/inventory')
        ? 'operations'
        : pathname.startsWith('/auditor')
          ? 'auditor'
          : pathname.startsWith('/committee')
            ? 'governance'
            : 'community';

  const titles = {
    administration: t('portalAdmin'),
    student: t('portalStudent'),
    operations: t('portalOperations'),
    governance: t('portalGovernance'),
    auditor: t('portalAuditor'),
    community: t('portalDonor'),
  };

  const items = useMemo(() => allowedNavigation(NAVIGATION[area], session), [area, session]);
  const allowedRoutes = useMemo(() => items.map((item) => item.to), [items]);

  const showClerkBadges =
    area === 'operations' &&
    CLERK_OVERVIEW_PERMISSIONS.some((permission) => session?.permissions?.includes(permission));

  const clerkTasks = useClerkTaskBadges(showClerkBadges, allowedRoutes);

  return (
    <div className="portal-layout">
      <SkipLink targetId="main-content" />
      <AppHeader
        title={titles[area]}
        onMenuToggle={() => setOpen(!open)}
        notificationsSlot={
          showClerkBadges ? (
            <ClerkTaskNotifications
              items={clerkTasks.items}
              totalPending={clerkTasks.totalPending}
              loading={clerkTasks.loading}
              onRefresh={clerkTasks.refresh}
            />
          ) : undefined
        }
      />
      <AppSidebar
        items={items}
        badges={showClerkBadges ? clerkTasks.badges : undefined}
        open={open}
        onNavigate={() => setOpen(false)}
      />
      <main id="main-content" tabIndex={-1} className="portal-layout__content">
        <Outlet />
      </main>
      <MobileNavigation items={items} badges={showClerkBadges ? clerkTasks.badges : undefined} />
      <HelpFab />
    </div>
  );
}
