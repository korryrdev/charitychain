import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Heart, Menu } from 'lucide-react';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { LanguageToggle } from '../../components/LanguageToggle';
import { GlobalSearch } from '../../components/navigation/GlobalSearch';
import { UserMenu } from './UserMenu';

export interface AppHeaderProps {
  title?: string;
  onMenuToggle?: () => void;
  notificationsSlot?: ReactNode;
}

export function AppHeader({ title = 'CharityChain', onMenuToggle, notificationsSlot }: AppHeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header__left">
        {onMenuToggle && (
          <button
            type="button"
            className="cc-icon-btn app-header__menu"
            onClick={onMenuToggle}
            aria-label="Toggle navigation"
          >
            <Menu size={18} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}
        <Link className="cc-brand app-header__brand" to="/">
          <span className="cc-brand__mark" aria-hidden="true">
            <Heart size={15} fill="currentColor" strokeWidth={2} aria-hidden="true" />
          </span>
          <span>CharityChain</span>
        </Link>
        {title && title !== 'CharityChain' && (
          <>
            <span className="app-header__sep" aria-hidden="true">
              /
            </span>
            <span className="app-header__workspace">{title}</span>
          </>
        )}
      </div>

      <div className="app-header__right">
        <div className="app-header__utilities">
          <GlobalSearch />
          {notificationsSlot}
          <LanguageToggle />
          <ThemeToggle />
        </div>
        <span className="app-header__divider" aria-hidden="true" />
        <UserMenu />
      </div>
    </header>
  );
}
