import { Link } from 'react-router-dom';
import { GraduationCap, HandHeart, ShieldCheck } from 'lucide-react';
import type { LoginPortalCode } from '../services/auth.api';

export interface AuthPortalNavProps {
  mode: 'login' | 'register';
  active: LoginPortalCode;
}

export function AuthPortalNav({ mode, active }: AuthPortalNavProps) {
  const donorTo = mode === 'login' ? '/auth/login' : '/auth/register';
  const studentTo = mode === 'login' ? '/student/auth/login' : '/student/auth/register';
  const label = mode === 'login' ? 'Choose sign-in portal' : 'Choose registration portal';

  return (
    <nav
      className={`cc-portal-switch${mode === 'login' ? ' cc-portal-switch--three' : ''}`}
      aria-label={label}
    >
      <Link
        to={donorTo}
        className={`cc-portal-switch__link${active === 'donor' ? ' is-active' : ''}`}
        aria-current={active === 'donor' ? 'page' : undefined}
      >
        <HandHeart size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>Donor</span>
      </Link>
      <Link
        to={studentTo}
        className={`cc-portal-switch__link${active === 'student' ? ' is-active' : ''}`}
        aria-current={active === 'student' ? 'page' : undefined}
      >
        <GraduationCap size={16} strokeWidth={1.9} aria-hidden="true" />
        <span>Student</span>
      </Link>
      {mode === 'login' && (
        <Link
          to="/staff/login"
          className={`cc-portal-switch__link${active === 'staff' ? ' is-active' : ''}`}
          aria-current={active === 'staff' ? 'page' : undefined}
        >
          <ShieldCheck size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>Staff</span>
        </Link>
      )}
    </nav>
  );
}
