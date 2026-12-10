import { NavLink } from 'react-router-dom';
import type { NavItem } from '../navigation';

export function MobileNavigation({
  items,
  badges,
}: {
  items: readonly NavItem[];
  badges?: Readonly<Record<string, number>>;
}) {
  return (
    <nav className="mobile-navigation" aria-label="Mobile navigation">
      {items.slice(0, 5).map((item) => {
        const badgeCount = badges?.[item.to] ?? 0;
        return (
          <NavLink key={item.to} to={item.to} className="mobile-navigation__link">
            <span>{item.label}</span>
            {badgeCount > 0 && (
              <span className="mobile-navigation__badge" aria-label={`${badgeCount} pending`}>
                {badgeCount > 99 ? '99+' : badgeCount}
              </span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}
