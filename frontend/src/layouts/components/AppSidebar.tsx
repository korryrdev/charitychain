import { Bell } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { NavItem } from '../navigation';

export interface AppSidebarProps {
  items: readonly NavItem[];
  badges?: Readonly<Record<string, number>>;
  open?: boolean;
  onNavigate?: () => void;
}

export function AppSidebar({ items, badges, open = true, onNavigate }: AppSidebarProps) {
  return (
    <aside className={`app-sidebar${open ? ' app-sidebar--open' : ''}`} aria-label="Portal navigation">
      <nav>
        <ul>
          {items.map((item) => {
            const hasMoreSpecificSibling = items.some(
              (other) => other.to !== item.to && other.to.startsWith(`${item.to}/`)
            );
            const badgeCount = badges?.[item.to] ?? 0;
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={hasMoreSpecificSibling}
                  onClick={onNavigate}
                  className={({ isActive }) => (isActive ? 'is-active' : undefined)}
                >
                  {item.icon && <i className={`fa-solid ${item.icon}`} aria-hidden="true" />}
                  <span className="app-sidebar__label">{item.label}</span>
                  {badgeCount > 0 && (
                    <span
                      className="app-sidebar__badge"
                      aria-label={`${badgeCount} pending`}
                      title={`${badgeCount} pending task${badgeCount === 1 ? '' : 's'}`}
                    >
                      <Bell size={11} strokeWidth={2.3} aria-hidden="true" />
                      <span>{badgeCount > 99 ? '99+' : badgeCount}</span>
                    </span>
                  )}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
    </aside>
  );
}
