import React, { useMemo } from 'react';
import { UserProfile, Workspace, WORKSPACE_STORAGE_KEY } from '../types';
import { auth } from '../firebase';
import { signOut } from 'firebase/auth';
import { BRAND_CONFIG } from '../config';
import { Z_SIDEBAR } from '../constants/zIndex';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { getEffectiveWorkspaceRole, isSuperAdmin, isUserInWorkspace, getUserProfileBadge } from '../utils/permissions';
import {
  LayoutDashboard,
  FileText,
  Building2,
  Users2,
  LogOut,
  ChevronRight,
  Package,
  Settings,
  PhoneCall,
  Phone,
  Layers,
  ChevronDown,
  Trash2,
  X,
  Briefcase,
  ShoppingBag
} from 'lucide-react';

interface SidebarProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  user: UserProfile;
  workspaces: Workspace[];
  activeWorkspace: Workspace;
  onSelectWorkspace: (id: string) => void;
  onOpenWorkspaceManager: () => void;
  onOpenTrashBin?: () => void;
  isOpen?: boolean;
  onClose?: () => void;
}

export default function Sidebar({
  currentTab,
  onTabChange,
  user,
  workspaces,
  activeWorkspace,
  onSelectWorkspace,
  onOpenWorkspaceManager,
  onOpenTrashBin,
  isOpen = false,
  onClose
}: SidebarProps) {
  const profileBadge = getUserProfileBadge(user, activeWorkspace);
  const isSuper = profileBadge.isSuperAdmin;
  const isAdmin = isSuper || profileBadge.role === 'admin';

  useEscapeLayer(
    Boolean(isOpen && onClose),
    () => {
      onClose?.();
    },
    50
  );

  // Scoped strictly to assigned workspaces to keep switcher minimal and uncluttered
  const assignedWorkspaces = useMemo(() => {
    const list: Workspace[] = [];
    const seenIds = new Set<string>();

    (workspaces || []).forEach((ws) => {
      if (!ws || !ws.id || seenIds.has(ws.id)) return;
      if (isUserInWorkspace(user, ws)) {
        seenIds.add(ws.id);
        list.push(ws);
      }
    });

    // Ensure activeWorkspace is represented if user is in it or fallback
    if (activeWorkspace?.id && !seenIds.has(activeWorkspace.id)) {
      seenIds.add(activeWorkspace.id);
      list.push(activeWorkspace);
    }

    if (list.length === 0 && activeWorkspace) {
      list.push(activeWorkspace);
    }

    return list;
  }, [workspaces, user, activeWorkspace]);

  const menuItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, role: 'Viewer' },
    { id: 'call_log', label: 'Call Center & Logs', icon: Phone, role: 'Viewer' },
    {
      id: 'enquiries',
      label: 'Enquiries & Quotes',
      icon: FileText,
      role: 'Viewer',
      moduleKey: 'enquiriesEnabled'
    },
    { id: 'projects', label: 'Projects / Operations', icon: Briefcase, role: 'Viewer' },
    { id: 'procurement', label: 'Procurement & Payables', icon: ShoppingBag, role: 'Viewer' },
    { id: 'companies', label: 'Companies & Contacts', icon: Building2, role: 'Viewer' },
    { id: 'salespersons', label: 'Team Roster', icon: Users2, role: 'Viewer' },
    { id: 'products', label: 'Products Catalog', icon: Package, role: 'Viewer' },
    { id: 'settings', label: 'Settings & System', icon: Settings, role: 'Viewer' }
  ];

  const handleLogout = async () => {
    try {
      localStorage.removeItem('omni_local_user');
      localStorage.removeItem('omni_offline_guest_mode');
      await signOut(auth).catch(() => {});
      window.location.reload();
    } catch (err) {
      console.error('Sign out error:', err);
    }
  };

  const handleTabClick = (tabId: string) => {
    onTabChange(tabId);
    if (onClose) onClose();
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white dark:bg-slate-900">
      {/* Brand Header */}
      <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between">
        <div>
          <div className="flex items-center space-x-2.5 mb-1">
            <span className="text-lg font-black text-slate-900 dark:text-slate-100 tracking-wider font-sans uppercase">
              {BRAND_CONFIG.appName}
            </span>
          </div>
          <div className="text-[10px] text-slate-400 dark:text-slate-500 font-mono uppercase tracking-widest">
            Technical Component Sales Registry
          </div>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="md:hidden p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Workspace Switcher Header Block */}
      <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60">
        <div className="flex items-center justify-between mb-1.5">
          <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider flex items-center space-x-1">
            <Layers className="w-3 h-3 text-blue-600 dark:text-blue-400" />
            <span>Active Workspace</span>
          </div>
          <button
            onClick={() => {
              onOpenWorkspaceManager();
              if (onClose) onClose();
            }}
            className="text-[10px] text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 font-bold hover:underline cursor-pointer"
          >
            Manage
          </button>
        </div>

        <div className="relative">
          <select
            value={activeWorkspace?.id || 'ws_default'}
            onChange={(e) => {
              if (e.target.value === '__manage__') {
                onOpenWorkspaceManager();
              } else {
                const selectedWorkspaceId = e.target.value;
                localStorage.setItem(WORKSPACE_STORAGE_KEY, selectedWorkspaceId);
                onSelectWorkspace(selectedWorkspaceId);
              }
              if (onClose) onClose();
            }}
            className="w-full bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 font-bold text-xs px-3 py-2 rounded-xl border border-slate-200/90 dark:border-slate-700 shadow-2xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 cursor-pointer appearance-none truncate pr-8"
          >
            {assignedWorkspaces.map((ws) => (
              <option key={ws?.id || Math.random().toString()} value={ws?.id || 'ws_default'}>
                {ws?.name || 'Workspace'}
              </option>
            ))}
            <option value="__manage__">Manage / New Workspace...</option>
          </select>
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5 pointer-events-none" />
        </div>
      </div>

      {/* User Information */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
        <div className="flex items-center space-x-3">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 font-extrabold text-xs transition-colors ${
              profileBadge.isSuperAdmin
                ? 'bg-purple-100 dark:bg-purple-950/60 border border-purple-300 dark:border-purple-700 text-purple-900 dark:text-purple-200 shadow-2xs'
                : profileBadge.role === 'admin'
                ? 'bg-indigo-100 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-700 text-indigo-900 dark:text-indigo-200'
                : 'bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200'
            }`}
          >
            {(user?.username || user?.full_name || user?.email || 'U').charAt(0).toUpperCase()}
          </div>
          <div className="overflow-hidden min-w-0 flex-1">
            <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate font-sans">
              {user?.full_name || user?.username || user?.email || 'User'}
            </div>
            <div className="flex items-center space-x-1.5 mt-1">
              {profileBadge.isSuperAdmin ? (
                <span className="inline-flex items-center space-x-1.5 text-[9px] font-mono font-bold tracking-tight px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300 border border-purple-300 dark:border-purple-700/80 shadow-2xs">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-600 dark:bg-purple-400" />
                  <span>Super Admin</span>
                </span>
              ) : profileBadge.role === 'admin' ? (
                <span className="inline-flex items-center space-x-1.5 text-[9px] font-mono font-bold tracking-tight px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 dark:bg-indigo-400" />
                  <span>Admin</span>
                </span>
              ) : profileBadge.role === 'viewer' ? (
                <span className="inline-flex items-center space-x-1.5 text-[9px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                  <span>Viewer</span>
                </span>
              ) : (
                <span className="inline-flex items-center space-x-1.5 text-[9px] font-mono font-semibold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/80">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                  <span>Member</span>
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {menuItems.map((item) => {
          const Icon = item.icon;
          // Filter tabs based on role permissions
          if (item.role === 'Admin' && !isAdmin) return null;
          if (item.role === 'Member' && profileBadge.role === 'viewer' && !isSuper) return null;

          // Check if module is disabled in active workspace
          if (
            item.moduleKey === 'enquiriesEnabled' &&
            activeWorkspace.modules?.enquiriesEnabled === false
          ) {
            return null;
          }

          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => handleTabClick(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold transition duration-150 ${
                isActive
                  ? 'bg-slate-900 dark:bg-blue-600 text-white shadow'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/80'
              }`}
            >
              <div className="flex items-center space-x-2.5">
                <Icon className={`w-4 h-4 ${isActive ? 'text-white' : 'text-slate-400 dark:text-slate-500'}`} />
                <span className="font-sans">{item.label}</span>
              </div>
              {isActive && <ChevronRight className="w-3.5 h-3.5 text-slate-400 dark:text-blue-200" />}
            </button>
          );
        })}
      </nav>

      {/* Footer Block */}
      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-1">
        {onOpenTrashBin && isAdmin && (
          <button
            onClick={() => {
              onOpenTrashBin();
              if (onClose) onClose();
            }}
            className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition duration-150 cursor-pointer"
          >
            <Trash2 className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            <span className="font-sans">Recycle Bin</span>
          </button>
        )}
        <button
          onClick={handleLogout}
          className="w-full flex items-center justify-center space-x-2 p-2.5 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition duration-150"
        >
          <LogOut className="w-4 h-4" />
          <span className="font-sans">Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar */}
      <aside id="sidebar-layout" className="hidden md:flex w-64 border-r border-slate-200 dark:border-slate-800 flex-col h-[100dvh] shrink-0 sticky top-0 bg-white dark:bg-slate-900">
        {sidebarContent}
      </aside>

      {/* Mobile Off-Canvas Drawer */}
      {isOpen && (
        <div
          id="mobile-sidebar-backdrop"
          className={`md:hidden fixed inset-0 ${Z_SIDEBAR} bg-slate-900/80 backdrop-blur-sm flex`}
          onClick={onClose}
        >
          <aside
            id="mobile-sidebar-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="w-72 max-w-[85vw] bg-white dark:bg-slate-900 h-full flex flex-col shadow-2xl animate-in slide-in-from-left duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}

