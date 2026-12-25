import React, { useRef, useEffect } from 'react';
import { LucideIcon } from 'lucide-react';
import { UserProfile } from '../../types';
import { isSuperAdmin } from '../../utils/permissions';

export interface PageHeaderBadge {
  text: string;
  variant?: 'blue' | 'green' | 'amber' | 'indigo' | 'purple' | 'rose' | 'slate';
}

export interface PageHeaderAction {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  variant?: 'outline' | 'ghost';
  active?: boolean;
}

export interface PageHeaderProps {
  title: string;
  subtitle: string;
  icon?: LucideIcon;
  badge?: PageHeaderBadge;
  primaryAction?: {
    label: string;
    icon?: LucideIcon;
    onClick: () => void;
  };
  secondaryActions?: Array<PageHeaderAction>;
  beforePrimaryActions?: React.ReactNode;
  maxWidth?: string;
  className?: string;
  children?: React.ReactNode;
  currentUser?: UserProfile | null;
  onOpenSuperAdminConsole?: () => void;
  onOpenSidebar?: () => void;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  icon: Icon,
  badge,
  primaryAction,
  secondaryActions,
  beforePrimaryActions,
  maxWidth = 'max-w-[1600px]',
  className = '',
  children,
  currentUser,
  onOpenSuperAdminConsole,
  onOpenSidebar
}) => {
  const clicksRef = useRef<number[]>([]);
  const canAccessGodMode = isSuperAdmin(currentUser);

  const checkAndOpenGodMode = () => {
    if (!canAccessGodMode) return;
    if (onOpenSuperAdminConsole) {
      onOpenSuperAdminConsole();
    }
    window.dispatchEvent(new CustomEvent('open-super-admin-console'));
  };

  const handleTitleClick = () => {
    if (!canAccessGodMode) return;
    const now = Date.now();
    const recent = [...clicksRef.current.filter((t) => now - t <= 3000), now];
    clicksRef.current = recent;
    if (recent.length >= 5) {
      clicksRef.current = [];
      checkAndOpenGodMode();
    }
  };

  useEffect(() => {
    if (!canAccessGodMode) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.altKey && (e.key === 'g' || e.key === 'G')) {
        e.preventDefault();
        checkAndOpenGodMode();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canAccessGodMode, onOpenSuperAdminConsole]);

  const badgeClasses: Record<NonNullable<PageHeaderBadge['variant']>, string> = {
    blue: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
    green: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
    amber: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
    indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
    purple: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
    rose: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
    slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
  };

  return (
    <div className={`relative shrink-0 w-full px-4 py-3 sm:px-6 sm:py-3.5 lg:px-8 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs ${className}`}>
      <div className={`${maxWidth} mx-auto w-full flex flex-wrap items-start xl:items-center justify-between gap-3 sm:gap-4`}>
        {/* Left Info Column — guaranteed min-width so title never truncates awkwardly */}
        <div className="flex items-start sm:items-center space-x-3 sm:space-x-3.5 flex-1 min-w-[260px] sm:min-w-[320px]">
          <div
            onClick={canAccessGodMode ? handleTitleClick : undefined}
            title={
              canAccessGodMode
                ? 'Super Admin Console (click 5 times or press Ctrl+Shift+Alt+G)'
                : undefined
            }
            className={`flex items-start sm:items-center space-x-3 sm:space-x-3.5 min-w-0 flex-1 ${
              canAccessGodMode ? 'cursor-pointer select-none group' : ''
            }`}
          >
            {Icon && (
              <div
                className={`p-2 sm:p-2.5 bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/60 rounded-xl text-blue-600 dark:text-blue-400 shrink-0 shadow-2xs transition mt-0.5 sm:mt-0 ${
                  canAccessGodMode ? 'group-hover:border-purple-500/50' : ''
                }`}
              >
                {React.isValidElement(Icon) ? Icon : React.createElement(Icon as React.ComponentType<{ className?: string }>, { className: 'w-5 h-5 sm:w-6 sm:h-6' })}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
                <h1
                  className={`text-lg sm:text-xl lg:text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight font-sans transition whitespace-normal break-words ${
                    canAccessGodMode ? 'group-hover:text-purple-600 dark:group-hover:text-purple-400' : ''
                  }`}
                >
                  {title}
                </h1>
                {badge && (
                  <span
                    className={`px-2 sm:px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold border shrink-0 whitespace-nowrap ${
                      badgeClasses[badge.variant || 'blue'] || badgeClasses.blue
                    }`}
                  >
                    {badge.text}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5 line-clamp-2 leading-relaxed">
                {subtitle}
              </p>
            </div>
          </div>
        </div>

        {/* Right Action Bar Column */}
        {(primaryAction || (secondaryActions && secondaryActions.length > 0) || beforePrimaryActions || children) && (
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:justify-end shrink-0">
            {secondaryActions?.map((act, index) => {
              const SecIcon = act.icon;
              const isGhost = act.variant === 'ghost';
              const isActive = Boolean(act.active);
              return (
                <button
                  key={index}
                  type="button"
                  onClick={act.onClick}
                  className={
                    isActive
                      ? 'px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-300 dark:border-blue-700 hover:bg-blue-100/70 dark:hover:bg-blue-900/50 shadow-2xs rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0'
                      : isGhost
                      ? 'px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0'
                      : 'px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60 shadow-2xs rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0'
                  }
                >
                  {SecIcon && (
                    React.isValidElement(SecIcon)
                      ? SecIcon
                      : React.createElement(SecIcon as React.ComponentType<{ className?: string }>, {
                          className: `w-4 h-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`
                        })
                  )}
                  <span>{act.label}</span>
                </button>
              );
            })}

            {beforePrimaryActions}

            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="px-3.5 py-1.5 sm:px-4 sm:py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-xs transition cursor-pointer flex items-center gap-1.5 sm:gap-2 border border-blue-500/20 active:scale-[0.98] whitespace-nowrap shrink-0"
              >
                {primaryAction.icon && (
                  React.isValidElement(primaryAction.icon)
                    ? primaryAction.icon
                    : React.createElement(primaryAction.icon as React.ComponentType<{ className?: string }>, { className: 'w-4 h-4 shrink-0' })
                )}
                <span>{primaryAction.label}</span>
              </button>
            )}

            {children}
          </div>
        )}
      </div>
    </div>
  );
};
