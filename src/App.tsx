import React, { useState, useEffect, useMemo, useCallback, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { lazyWithRetry, TabLoadingFallback, ModalLoadingFallback } from './utils/lazyWithRetry';
import { auth, db, isPersistentCacheEnabled, safeDeleteDoc, safeAddDoc, safeUpdateDoc, safeSetDoc, safeGetDoc, safeGetDocs, isQuotaCircuitBroken } from './firebase';
import { Z_DRAWER, Z_ELEVATED_DRAWER, Z_TOAST } from './constants/zIndex';
import { ESCAPE_PRIORITY_DRAWER, ESCAPE_PRIORITY_ELEVATED_DRAWER } from './utils/escapeStack';
import { onAuthStateChanged } from 'firebase/auth';
import { collection, onSnapshot, query, orderBy, doc, writeBatch, updateDoc, where, or, documentId, limit } from 'firebase/firestore';
import { Company, Contact, Enquiry, Invite, AuditLog, Salesperson, UserProfile, Product, Project, DropdownOption, Workspace, CallLogEntry, CallStatus, WORKSPACE_STORAGE_KEY } from './types';
export { WORKSPACE_STORAGE_KEY };
import { filterRecordsForWorkspace } from './utils/backupIsolation';
import {
  ActivityLauncherProvider,
  InitiateActivityOptions,
  ActivityDrawerContextState,
  normalizeActivityChannel
} from './context/ActivityLauncherContext';
import { INITIAL_COMPANIES, INITIAL_CONTACTS, INITIAL_ENQUIRIES, INITIAL_SALESPERSONS } from './seed';
import Login from './components/Login';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import type { ProcurementLaunchContext } from './components/ProcurementPayablesHub';
import WorkspaceManagerModal from './components/WorkspaceManagerModal';
import UserProfileModal from './components/UserProfileModal';
import { UNIVERSAL_UNITS, UNIVERSAL_CATEGORIES } from './constants';
import FreshAccountOnboardingModal from './components/FreshAccountOnboardingModal';
import CompanyEditModal from './components/CompanyEditModal';
import ContactModal from './components/ContactModal';

const EnquiryList = lazyWithRetry(() => import('./components/EnquiryList'));
const CompanyModal = lazyWithRetry(() => import('./components/CompanyModal'));
const SalespersonProfiles = lazyWithRetry(() => import('./components/SalespersonProfiles'));
const EnquiryForm = lazyWithRetry(() => import('./components/EnquiryForm'));
const EnquiryDetail = lazyWithRetry(() => import('./components/EnquiryDetail'));
const ProductManager = lazyWithRetry(() => import('./components/ProductManager'));
const ProjectRegistry = lazyWithRetry(() => import('./components/ProjectRegistry'));
const ProcurementPayablesHub = lazyWithRetry(() => import('./components/ProcurementPayablesHub'));
const SettingsHub = lazyWithRetry(() => import('./components/SettingsHub'));
const CloudSyncHub = lazyWithRetry(() => import('./components/CloudSyncHub'));
const CallLogManager = lazyWithRetry(() => import('./components/CallLogManager'));
const TrashBinModal = lazyWithRetry(() => import('./components/TrashBinModal'));
const Company360Modal = lazyWithRetry(() => import('./components/Company360Modal'));
const SuperAdminConsoleModal = lazyWithRetry(() =>
  import('./components/SuperAdminConsoleModal').then((m) => ({ default: m.SuperAdminConsoleModal }))
);
const QuickActivityDrawer = lazyWithRetry(() =>
  import('./components/QuickActivityDrawer').then((m) => ({ default: m.QuickActivityDrawer }))
);
import { EntityEditContext } from './context/EntityEditContext';
import { EnquiryRepository } from './services/repositories/EnquiryRepository';
import { CompanyRepository } from './services/repositories/CompanyRepository';
import { CallLogRepository } from './services/repositories/CallLogRepository';
import { MetadataRepository } from './services/repositories/MetadataRepository';
import { WorkspaceRepository } from './services/repositories/WorkspaceRepository';
import { releaseEnquiryStock, pauseStockMovementsSubscriptions, resumeStockMovementsSubscriptions } from './services/inventoryService';
import { healWorkspaceCounters } from './services/enquirySequences';
import { ShieldCheck, HelpCircle, CheckCircle2, AlertCircle, Info, X, User, Clock, Menu } from 'lucide-react';
import { BRAND_CONFIG } from './config';
import { motion, AnimatePresence } from 'motion/react';
import { seedStandardProductsIfNeeded, migrateExistingData, backfillMissingWorkspaceIds } from './utils/migration';
import { recordAuditLog } from './utils/auditLogger';
import { isAdmin, getUserWorkspaceRole, getEffectiveWorkspaceRole, isSuperAdmin, isUserInWorkspace, canAccessEnquiry, isActivityAttributedToUser, canUserViewActivity } from './utils/permissions';
import { SYSTEM_CALL_STATUSES, SYSTEM_CALL_OUTCOMES, SYSTEM_CALL_PURPOSES, SYSTEM_COMPANY_RELATIONSHIPS, SYSTEM_COMPANY_TEMPERATURES, SYSTEM_RELATIONSHIP_COLORS, SYSTEM_TEMPERATURE_COLORS, normalizeOptionName, healDropdownOptions, normalizeCompany, normalizeContact, normalizeEnquiry, normalizeCallLog } from './utils/defaults';
import { deduplicateList } from './utils/deduplicator';
import { rehydrateDocumentBlobsSync } from './services/attachmentStorage';
import { QuotationRepository } from './services/repositories/QuotationRepository';
import { ProcurementRepository } from './services/repositories/ProcurementRepository';

function getLocalCache<T>(key: string, defaultValue: T): T {
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.warn(`Error reading localStorage key ${key}:`, e);
  }
  return defaultValue;
}

function setLocalCache<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e: any) {
    if (e?.name === 'QuotaExceededError' || e?.code === 22 || String(e).includes('exceeded the quota')) {
      try {
        // Free up space by purging large non-essential cached arrays like audit logs
        if (key !== 'omni_audit_logs') {
          localStorage.removeItem('omni_audit_logs');
          localStorage.setItem(key, JSON.stringify(value));
        }
      } catch (_) {
        // Quota remains saturated; cloud database (Firestore) remains primary & safe
      }
    } else {
      console.warn(`Error writing localStorage key ${key}:`, e);
    }
  }
}

const FALLBACK_SALESPERSONS: Salesperson[] = [];

const FALLBACK_SOURCES = ['Email', 'Phone', 'WhatsApp', 'Meeting', 'Verbal'];
const FALLBACK_CATEGORIES = [...UNIVERSAL_CATEGORIES];
const FALLBACK_UNITS = [...UNIVERSAL_UNITS];
const FALLBACK_CALL_STATUSES = SYSTEM_CALL_STATUSES;
const FALLBACK_CALL_OUTCOMES = SYSTEM_CALL_OUTCOMES;
const FALLBACK_CALL_PURPOSES = [...SYSTEM_CALL_PURPOSES];

const WORKSPACE_BADGE_COLORS = [
  { dot: 'bg-blue-500', bg: 'bg-blue-50 border-blue-200 text-blue-700' },
  { dot: 'bg-indigo-500', bg: 'bg-indigo-50 border-indigo-200 text-indigo-700' },
  { dot: 'bg-emerald-500', bg: 'bg-emerald-50 border-emerald-200 text-emerald-700' },
  { dot: 'bg-amber-500', bg: 'bg-amber-50 border-amber-200 text-amber-800' },
  { dot: 'bg-purple-500', bg: 'bg-purple-50 border-purple-200 text-purple-700' },
  { dot: 'bg-rose-500', bg: 'bg-rose-50 border-rose-200 text-rose-700' },
  { dot: 'bg-cyan-500', bg: 'bg-cyan-50 border-cyan-200 text-cyan-700' },
  { dot: 'bg-teal-500', bg: 'bg-teal-50 border-teal-200 text-teal-700' }
];

function getWorkspaceBadgeStyle(id: string | undefined, name: string | undefined) {
  const key = (id || '') + (name || '');
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = key.charCodeAt(i) + ((hash << 5) - hash);
  }
  const index = Math.abs(hash) % WORKSPACE_BADGE_COLORS.length;
  return WORKSPACE_BADGE_COLORS[index];
}

const DEFAULT_WORKSPACE: Workspace = {
  id: 'ws_default',
  name: 'Main Workspace',
  description: 'Primary workspace for technical sales, enquiries, and call logs',
  created_by: 'System',
  createdAt: '2026-01-01T00:00:00.000Z',
  modules: {
    enquiriesEnabled: true,
    callLogEnabled: true
  },
  geography_options: [
    'Dubai, UAE',
    'Abu Dhabi, UAE',
    'Northern Emirates, UAE',
    'Saudi Arabia (KSA)',
    'Qatar',
    'Oman',
    'Kuwait',
    'Bahrain',
    'International / Other'
  ]
};

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [firebaseAuthUid, setFirebaseAuthUid] = useState<string | null>(() => auth.currentUser?.uid || null);
  const [authLoading, setAuthLoading] = useState(true);

  // Tab State (defaults to Dashboard on initial load & browser refresh)
  const [currentTab, setCurrentTab] = useState<string>(() => {
    try {
      const validTabs = new Set([
        'dashboard',
        'enquiries',
        'call_log',
        'projects',
        'procurement',
        'companies',
        'salespersons',
        'products',
        'settings',
        'invites',
        'docs-hub'
      ]);
      const params = new URLSearchParams(window.location.search);
      const queryTab = (params.get('tab') || '').trim().toLowerCase();
      if (queryTab && validTabs.has(queryTab)) return queryTab;
      const hashTab = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
      if (hashTab && validTabs.has(hashTab)) return hashTab;
    } catch {
      // ignore URL parsing errors
    }
    return 'dashboard';
  });

  // Workspaces State
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() =>
    getLocalCache('omni_workspaces', [DEFAULT_WORKSPACE])
  );
  const [activeWorkspaceId, setActiveWorkspaceIdState] = useState<string>(() => {
    const savedId = localStorage.getItem(WORKSPACE_STORAGE_KEY) || localStorage.getItem('last_active_workspace_id');
    if (savedId && savedId.trim() !== '') return savedId;
    return getLocalCache('omni_active_workspace_id', 'ws_default');
  });
  const [workspacesHydrated, setWorkspacesHydrated] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('omni_workspaces');
      const parsed = raw ? JSON.parse(raw) : null;
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return false;
    }
  });
  const [workspaceSelectionSettled, setWorkspaceSelectionSettled] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem('omni_workspaces');
      const parsed = raw ? JSON.parse(raw) : null;
      const savedId =
        localStorage.getItem(WORKSPACE_STORAGE_KEY) || localStorage.getItem('last_active_workspace_id');
      return (
        Array.isArray(parsed) &&
        parsed.length > 0 &&
        Boolean(savedId && parsed.some((w: Workspace) => w?.id === savedId))
      );
    } catch {
      return false;
    }
  });

  const [companiesHydrated, setCompaniesHydrated] = useState<boolean>(false);
  const [salespersonsHydrated, setSalespersonsHydrated] = useState<boolean>(false);

  const setActiveWorkspaceId = (id: string) => {
    if (id !== activeWorkspaceId) {
      setCompaniesHydrated(false);
    }
    setActiveWorkspaceIdState(id);
    localStorage.setItem(WORKSPACE_STORAGE_KEY, id);
    localStorage.setItem('last_active_workspace_id', id);
    setLocalCache('omni_active_workspace_id', id);

    // Auto-heal workspace membership for Admin / Super Admin
    if (user && id && WorkspaceRepository.isUserAdmin(user)) {
      const targetWs = workspaces?.find((w) => w.id === id);
      WorkspaceRepository.autoHealWorkspaceMembership(id, user, targetWs).catch(() => {});
    }
  };

  const [showWorkspaceModal, setShowWorkspaceModal] = useState(false);
  const [isSuperAdminConsoleOpen, setIsSuperAdminConsoleOpen] = useState(false);

  // Firestore & Local Workspace Collections State
  const [companies, setCompanies] = useState<Company[]>(() =>
    getLocalCache<Company[]>('omni_companies', []).map((c) => normalizeCompany(c, activeWorkspaceId))
  );

  // Call Logs State
  const [callLogs, setCallLogs] = useState<CallLogEntry[]>(() => {
    const cachedComp = getLocalCache<Company[]>('omni_companies', []);
    return getLocalCache<CallLogEntry[]>('omni_call_logs', []).map((l) => normalizeCallLog(l, activeWorkspaceId, cachedComp));
  });
  const [contacts, setContacts] = useState<Contact[]>(() =>
    getLocalCache<Contact[]>('omni_contacts', []).map((c) => normalizeContact(c, activeWorkspaceId))
  );
  const [enquiries, setEnquiries] = useState<Enquiry[]>(() =>
    getLocalCache<Enquiry[]>('omni_enquiries', []).map((e) => normalizeEnquiry(e, activeWorkspaceId))
  );
  const [invites, setInvites] = useState<Invite[]>(() => getLocalCache('omni_invites', []));
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>(() => getLocalCache('omni_audit_logs', []));
  const [salespersons, setSalespersons] = useState<Salesperson[]>(() => getLocalCache('omni_salespersons', []));
  const [products, setProducts] = useState<Product[]>(() => getLocalCache('omni_products', []));
  const [projects, setProjects] = useState<Project[]>(() => getLocalCache('omni_projects', []));
  const [enquirySources, setEnquirySources] = useState<DropdownOption[]>(() => getLocalCache('omni_sources', FALLBACK_SOURCES.map((s, i) => ({ id: 'src_' + i, name: s }))));
  const [productCategories, setProductCategories] = useState<DropdownOption[]>(() => {
    const cached = getLocalCache<DropdownOption[]>('omni_categories', []);
    const scrubbed = cached.filter(c => {
      const l = (c.name || '').toLowerCase();
      return l !== 'anthrecite' && l !== 'anthresite';
    });
    const healed = healDropdownOptions(scrubbed, UNIVERSAL_CATEGORIES, 'cat');
    return healed.mergedList;
  });
  const [units, setUnits] = useState<DropdownOption[]>(() => {
    const cached = getLocalCache<DropdownOption[]>('omni_units', []);
    const healed = healDropdownOptions(cached, UNIVERSAL_UNITS, 'u');
    return healed.mergedList;
  });
  const [callStatuses, setCallStatuses] = useState<DropdownOption[]>(() => {
    const cached = getLocalCache<DropdownOption[]>('omni_call_statuses', []);
    const healed = healDropdownOptions(cached, FALLBACK_CALL_STATUSES, 'cs');
    return healed.mergedList;
  });
  const [callPurposes, setCallPurposes] = useState<DropdownOption[]>(() => {
    const cached = getLocalCache<DropdownOption[]>('omni_call_purposes', []);
    const healed = healDropdownOptions(cached, FALLBACK_CALL_PURPOSES, 'purp');
    return healed.mergedList;
  });
  const [callOutcomes, setCallOutcomes] = useState<DropdownOption[]>(() => {
    const cached = getLocalCache<DropdownOption[]>('omni_call_outcomes', []);
    const healed = healDropdownOptions(cached, FALLBACK_CALL_OUTCOMES, 'co');
    return healed.mergedList;
  });
  const [companyRelationships, setCompanyRelationships] = useState<DropdownOption[]>(() => {
    const cached = getLocalCache<DropdownOption[]>('omni_company_relationships', []);
    const healed = healDropdownOptions(cached, SYSTEM_COMPANY_RELATIONSHIPS, 'cr', SYSTEM_RELATIONSHIP_COLORS);
    return healed.mergedList;
  });
  const [industryTypes, setIndustryTypes] = useState<DropdownOption[]>(() => {
    return getLocalCache('omni_industry_types', [
      { id: 'ind_0', name: 'Hospitality & Leisure' },
      { id: 'ind_1', name: 'Property & Facility Management' },
      { id: 'ind_2', name: 'Contracting & Construction' },
      { id: 'ind_3', name: 'Engineering & Utilities' },
      { id: 'ind_4', name: 'Manufacturing & Industrial' },
      { id: 'ind_5', name: 'Trading, Wholesale & Distribution' },
      { id: 'ind_6', name: 'Government & Public Infrastructure' },
      { id: 'ind_7', name: 'Healthcare & Education' },
      { id: 'ind_8', name: 'Professional & Technical Services' },
      { id: 'ind_9', name: 'Other' }
    ]);
  });
  const [companyTemperatures, setCompanyTemperatures] = useState<DropdownOption[]>(() => {
    const cached = getLocalCache<DropdownOption[]>('omni_company_temperatures', []);
    const healed = healDropdownOptions(cached, SYSTEM_COMPANY_TEMPERATURES, 'ct', SYSTEM_TEMPERATURE_COLORS);
    return healed.mergedList;
  });

  const [procurementLaunchContext, setProcurementLaunchContext] = useState<ProcurementLaunchContext | null>(null);
  const handleLaunchProcurement = useCallback((ctx: ProcurementLaunchContext) => {
    setProcurementLaunchContext(ctx);
    setCurrentTab('procurement');
  }, []);

  // Sync Mode Control State (Auto-defaults to false inside AI Studio preview iframes unless explicitly enabled)
  const [realtimeSyncEnabled, setRealtimeSyncEnabled] = useState<boolean>(() => {
    const isEmbeddedPreview = typeof window !== 'undefined' && window.self !== window.top;
    if (
      isEmbeddedPreview &&
      window.sessionStorage?.getItem('omni_iframe_explicit_live_sync') !== 'true'
    ) {
      try {
        window.localStorage?.setItem('omni_realtime_sync', 'false');
      } catch (_) {}
      return false;
    }
    return localStorage.getItem('omni_realtime_sync') !== 'false';
  });
  const [isIdlePaused, setIsIdlePaused] = useState<boolean>(false);

  // Background Tab & Inactive Preview Idle Guard: Automatically pauses onSnapshot listeners
  // after 25 minutes of inactivity or tab hidden when running on memory-only cache.
  // When Firestore persistentLocalCache (IndexedDB) is active, keep listeners warm so
  // routine idle pauses do not detach/re-attach and force full collection re-reads.
  useEffect(() => {
    if (isPersistentCacheEnabled) return;

    let idleTimer: NodeJS.Timeout | null = null;
    const IDLE_TIMEOUT_MS = 25 * 60 * 1000; // 25 minutes

    const triggerIdlePause = () => {
      if (realtimeSyncEnabled) {
        console.log('[IdleGuard] Tab backgrounded or preview idle > 25 min. Pausing active listeners to conserve Firestore quota.');
        setIsIdlePaused(true);
        setRealtimeSyncEnabled(false);
      }
    };

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(triggerIdlePause, IDLE_TIMEOUT_MS);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        resetIdleTimer();
      } else {
        if (idleTimer) clearTimeout(idleTimer);
      }
    };

    const handleActivity = () => {
      if (!document.hidden) {
        resetIdleTimer();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('mousemove', handleActivity, { passive: true });
    window.addEventListener('keydown', handleActivity, { passive: true });
    window.addEventListener('touchstart', handleActivity, { passive: true });

    resetIdleTimer();

    return () => {
      if (idleTimer) clearTimeout(idleTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('mousemove', handleActivity);
      window.removeEventListener('keydown', handleActivity);
      window.removeEventListener('touchstart', handleActivity);
    };
  }, [realtimeSyncEnabled]);

  // Synchronize QuotationRepository, ProcurementRepository, and StockMovements singleton listeners with realtimeSyncEnabled & settled workspace
  useEffect(() => {
    if (!realtimeSyncEnabled) {
      QuotationRepository.pauseSubscriptions();
      ProcurementRepository.pauseSubscriptions();
      pauseStockMovementsSubscriptions();
    } else if (!authLoading && workspaceSelectionSettled && activeWorkspaceId && firebaseAuthUid) {
      QuotationRepository.resumeSubscriptions(activeWorkspaceId);
      ProcurementRepository.resumeSubscriptions(activeWorkspaceId);
      resumeStockMovementsSubscriptions(activeWorkspaceId);
    }
  }, [realtimeSyncEnabled, authLoading, workspaceSelectionSettled, activeWorkspaceId, firebaseAuthUid]);

  // Admin Data Visibility & Salesperson Selection Permissions State
  const [dataVisibilityScope, setDataVisibilityScope] = useState<'ALL_DATA' | 'OWN_DATA_ONLY'>(() => {
    return (localStorage.getItem('omni_data_visibility_scope') as 'ALL_DATA' | 'OWN_DATA_ONLY') || 'ALL_DATA';
  });

  const [allowUserSalespersonSelection, setAllowUserSalespersonSelection] = useState<boolean>(() => {
    return localStorage.getItem('omni_allow_user_salesperson_selection') !== 'false';
  });

  useEffect(() => {
    localStorage.setItem('omni_data_visibility_scope', dataVisibilityScope);
  }, [dataVisibilityScope]);

  useEffect(() => {
    localStorage.setItem('omni_allow_user_salesperson_selection', String(allowUserSalespersonSelection));
  }, [allowUserSalespersonSelection]);

  // Drawer & Form Overlay states
  const [selectedEnquiryId, setSelectedEnquiryId] = useState<string | null>(null);
  const [autoOpenStudioForEnquiryId, setAutoOpenStudioForEnquiryId] = useState<string | null>(null);
  const [selected360CompanyId, setSelected360CompanyId] = useState<string | null>(null);
  const [isCompany360ElevatedAboveActivity, setIsCompany360ElevatedAboveActivity] = useState(false);
  const [showEnquiryForm, setShowEnquiryForm] = useState(false);
  const [enquiryToEdit, setEnquiryToEdit] = useState<Enquiry | null>(null);
  const [showTrashBinModal, setShowTrashBinModal] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  const handleNavigateToProject = (projectId: string) => {
    setSelectedEnquiryId(null); // Close enquiry modal
    setActiveProjectId(projectId);
    setCurrentTab('projects'); // Switch sidebar view
  };

  // Global mobile menu open trigger listener
  useEffect(() => {
    const handleOpenMobileSidebar = () => setIsMobileMenuOpen(true);
    window.addEventListener('open-mobile-sidebar', handleOpenMobileSidebar);
    return () => window.removeEventListener('open-mobile-sidebar', handleOpenMobileSidebar);
  }, []);

  // Strict Zero-Trust Audit: Block "Lingering State" Context Leaks on Workspace Switch
  useEffect(() => {
    setSelectedEnquiryId(null);
    setEnquiryToEdit(null);
    setShowEnquiryForm(false);
    setSelected360CompanyId(null);
    setIsActivityDrawerOpen(false);
    setActivityDrawerContext({});
    setIsMobileMenuOpen(false);
    setCompanyEditContext(null);
    setGlobalEditCompanyModal({ isOpen: false });
    setGlobalEditContactModal({ isOpen: false });
    setActiveProjectId(null);
    setProcurementLaunchContext(null);
    setShowTrashBinModal(false);
  }, [activeWorkspaceId]);

  // Quick Activity Drawer State
  const [isActivityDrawerOpen, setIsActivityDrawerOpen] = useState(false);
  const [companyEditContext, setCompanyEditContext] = useState<{ id: string; openEdit: boolean; timestamp?: number } | null>(null);

  // Universal Global Company & Contact Edit Modal States (high z-index overlay)
  const [globalEditCompanyModal, setGlobalEditCompanyModal] = useState<{
    isOpen: boolean;
    company?: Company | null;
    companyId?: string;
    onSavedCallback?: (savedCompany: Company) => void;
  }>({ isOpen: false });

  const [globalEditContactModal, setGlobalEditContactModal] = useState<{
    isOpen: boolean;
    contact?: Contact | null;
    companyId?: string;
    onSavedCallback?: (savedContact: Contact) => void;
  }>({ isOpen: false });

  const handleGlobalEditCompany = useCallback(
    (companyOrId: Company | string, onSaved?: (savedComp: Company) => void) => {
      let compObj: Company | null = null;
      let compId: string | undefined = undefined;
      if (typeof companyOrId === 'string') {
        compId = companyOrId;
        compObj = companies.find((c) => c.id === companyOrId) || null;
      } else if (companyOrId && typeof companyOrId === 'object') {
        compObj = companyOrId;
        compId = companyOrId.id;
      }
      setGlobalEditCompanyModal({
        isOpen: true,
        company: compObj,
        companyId: compId,
        onSavedCallback: onSaved
      });
    },
    [companies]
  );

  const handleGlobalEditContact = useCallback(
    (companyId?: string, contactOrId?: Contact | string, onSaved?: (savedCt: Contact) => void) => {
      let ctObj: Contact | null = null;
      let effectiveCompanyId = companyId;
      if (typeof contactOrId === 'string') {
        ctObj = contacts.find((c) => c.id === contactOrId) || null;
        if (!effectiveCompanyId && ctObj?.company_id) {
          effectiveCompanyId = ctObj.company_id;
        }
      } else if (contactOrId && typeof contactOrId === 'object') {
        ctObj = contactOrId;
        if (!effectiveCompanyId && ctObj.company_id) {
          effectiveCompanyId = ctObj.company_id;
        }
      }
      setGlobalEditContactModal({
        isOpen: true,
        contact: ctObj,
        companyId: effectiveCompanyId,
        onSavedCallback: onSaved
      });
    },
    [contacts]
  );

  const handleEditCompanyFrom360 = (company: Company) => {
    handleGlobalEditCompany(company);
  };
  const [activityDrawerContext, setActivityDrawerContext] = useState<ActivityDrawerContextState>({});

  const initiateActivity = useCallback(
    (options: InitiateActivityOptions) => {
      if (options.e) {
        options.e.stopPropagation();
      }

      if (options.externalUrl) {
        try {
          window.open(options.externalUrl, '_blank', 'noopener,noreferrer');
        } catch {
          // ignore popup blocker in sandbox
        }
      }

      let compId = options.companyId || options.company?.id || '';
      let compName = options.companyName || options.company?.display_name || options.company?.canonical_name || '';

      if (!compId && options.contact?.company_id) {
        compId = options.contact.company_id;
      }

      if (compId && !compName && companies.length > 0) {
        const found = companies.find((c) => c.id === compId);
        if (found) {
          compName = found.display_name || found.canonical_name || '';
        }
      }

      let ctId = options.contactId || options.contact?.id || '';
      let ctName = options.contactName || options.contact?.full_name || '';
      let ctPhone = options.contactPhone || options.contact?.mobile || options.contact?.landline || '';
      let ctEmail = options.contactEmail || options.contact?.email || '';

      if (ctId && (!ctName || !ctPhone || !ctEmail) && contacts.length > 0) {
        const foundCt = contacts.find((c) => c.id === ctId);
        if (foundCt) {
          ctName = ctName || foundCt.full_name || '';
          ctPhone = ctPhone || foundCt.mobile || foundCt.landline || '';
          ctEmail = ctEmail || foundCt.email || '';
          if (!compId && foundCt.company_id) {
            compId = foundCt.company_id;
          }
        }
      }

      if (options.detail) {
        const det = options.detail.trim();
        if (det.includes('@')) {
          ctEmail = det;
        } else {
          ctPhone = det;
        }
      }

      const targetType: 'contact' | 'company_mainline' =
        options.targetType ||
        (ctId || options.contact
          ? 'contact'
          : compId && !ctId
          ? 'company_mainline'
          : 'contact');

      const channel = normalizeActivityChannel(options.channel);

      const targetTaskId = options.targetTaskId || options.initialTaskId || options.existingLog?.id || options.logToEdit?.id;
      const targetCompanyId = options.targetCompanyId || compId;
      const initialTaskId = options.initialTaskId || targetTaskId;
      const targetTask = options.targetTask || options.existingLog || options.logToEdit || null;

      setActivityDrawerContext({
        companyId: compId,
        companyName: compName,
        contactId: ctId,
        contactName: ctName,
        contactPhone: ctPhone,
        contactEmail: ctEmail,
        targetType,
        enquiryId: options.enquiryId,
        channel,
        initialStatus: options.initialStatus,
        defaultOutcome: options.defaultOutcome,
        messageType: options.messageType,
        existingLog: options.existingLog || null,
        logToEdit: options.logToEdit || null,
        drawerMode: options.drawerMode || (options.logToEdit ? 'edit' : 'create'),
        targetTaskId,
        targetCompanyId,
        initialTaskId,
        targetTask
      });
      setIsActivityDrawerOpen(true);
    },
    [companies, contacts]
  );

  // Global toast notifications
  const [toast, setToast] = useState<{ id: string; message: string; type: 'success' | 'error' | 'info' } | null>(null);
  const [showUserProfileModal, setShowUserProfileModal] = useState(false);
  const [dismissedCheckInWsId, setDismissedCheckInWsId] = useState<string | null>(null);

  const triggerToast = (message: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ id: Date.now().toString(), message, type });
  };

  const refreshProducts = async () => {
    try {
      const freshProds = await MetadataRepository.fetchProductsOnce(activeWorkspace?.id, true);
      if (Array.isArray(freshProds)) {
        setProducts(freshProds);
      }
    } catch (err) {
      console.error('Failed to refresh products:', err);
    }
  };

  useEffect(() => {
    try {
      const isInitialized = localStorage.getItem('initialized') === 'true' || localStorage.getItem('omni_pristine_initialized') === 'true';
      if (!isInitialized) {
        // Pristine State Check: Clear local storage to purge any stale test data or legacy developer credentials
        localStorage.clear();
        localStorage.setItem('initialized', 'true');
        localStorage.setItem('omni_pristine_initialized', 'true');
        localStorage.setItem('omni_cache_version', 'v3_pristine');
      } else if (localStorage.getItem('omni_cache_version') !== 'v3_pristine') {
        localStorage.removeItem('omni_companies');
        localStorage.removeItem('omni_contacts');
        localStorage.removeItem('omni_enquiries');
        localStorage.removeItem('omni_salespersons');
        localStorage.removeItem('omni_invites');
        localStorage.removeItem('omni_audit_logs');
        localStorage.removeItem('omni_products');
        localStorage.setItem('omni_cache_version', 'v3_pristine');
      }
    } catch (e) {
      console.warn("Could not execute pristine state initialization:", e);
    }
  }, []);

  // Workspace Members State
  const [workspaceMembers, setWorkspaceMembers] = useState<any[]>(() =>
    getLocalCache('omni_workspace_members', [])
  );

  // Compute valid user-accessible workspaces, strictly ignoring orphaned records
  const userWorkspaces = useMemo(() => {
    if (!user) return [];

    // For Super Admins, return ALL active workspaces so Sidebar can partition into My Workspaces and System Workspaces
    if (isSuperAdmin(user)) {
      return (workspaces || []).filter((w) => w && w.id);
    }

    const userEmail = (user.email || '').toLowerCase().trim();
    const userUid = user.uid;

    return (workspaces || []).filter((w) => {
      if (!w || !w.id) return false;

      // Check membership using the canonical isUserInWorkspace helper
      if (isUserInWorkspace(user, w)) return true;

      // Check workspace_members collection first if available
      if (workspaceMembers && workspaceMembers.length > 0) {
        const activeMemberDocs = workspaceMembers.filter(
          (m: any) =>
            (m.workspace_id === w.id || m.workspaceId === w.id) &&
            m.status !== 'inactive'
        );

        const hasMemberDoc = activeMemberDocs.some((m: any) => {
          const mUid = m.user_id || m.uid;
          const mEmail = (m.email || '').toLowerCase().trim();
          return (
            (mUid && mUid === userUid) ||
            (mEmail && userEmail && mEmail === userEmail)
          );
        });

        if (hasMemberDoc) return true;
      }

      return false;
    });
  }, [workspaces, user, workspaceMembers]);

  // Filter & deduplicate visible workspaces
  const visibleWorkspaces = useMemo(() => {
    const baseList = userWorkspaces;

    // Map-based deduplication by workspace ID
    const seenIds = new Set<string>();
    const deduplicated = baseList.filter((w) => {
      if (!w || !w.id || seenIds.has(w.id)) return false;
      seenIds.add(w.id);
      return true;
    });

    return deduplicated.length > 0 ? deduplicated : [DEFAULT_WORKSPACE];
  }, [userWorkspaces]);

  // Auto-sync workspace collections to local storage cache whenever updated
  const activeWorkspace = useMemo(() => {
    return (
      visibleWorkspaces.find((w) => w.id === activeWorkspaceId) ||
      visibleWorkspaces[0] ||
      DEFAULT_WORKSPACE
    );
  }, [visibleWorkspaces, activeWorkspaceId]);

  // Auto-heal workspace membership for Admin / Super Admin when activeWorkspace resolves
  useEffect(() => {
    if (user && activeWorkspaceId && WorkspaceRepository.isUserAdmin(user)) {
      const targetWs = workspaces?.find((w) => w.id === activeWorkspaceId);
      WorkspaceRepository.autoHealWorkspaceMembership(activeWorkspaceId, user, targetWs).catch(() => {});
    }
  }, [user?.uid, user?.role, user?.is_super_admin, activeWorkspaceId]);

  const isDefaultWorkspace = useMemo(() => {
    return (
      activeWorkspace.id === 'ws_default' ||
      activeWorkspace.id === user?.defaultWorkspaceId ||
      activeWorkspace.id === visibleWorkspaces[0]?.id
    );
  }, [activeWorkspace.id, user?.defaultWorkspaceId, visibleWorkspaces]);

  useEffect(() => {
    const handleOpenSuperAdmin = () => {
      if (user && activeWorkspace && isAdmin(user, activeWorkspace.id, activeWorkspace)) {
        setIsSuperAdminConsoleOpen(true);
      }
    };
    window.addEventListener('open-super-admin-console', handleOpenSuperAdmin);
    return () => window.removeEventListener('open-super-admin-console', handleOpenSuperAdmin);
  }, [user, activeWorkspace]);

  // Workspace-filtered views
  const workspaceCompanies = useMemo(() => {
    return companies.filter((c) => {
      if (c.is_deleted) return false;
      const wId = c.workspace_id || (c as any).workspaceId;
      return wId === activeWorkspace.id || (!wId && isDefaultWorkspace);
    });
  }, [companies, activeWorkspace.id, isDefaultWorkspace]);

  const visibleCompanies = useMemo(() => workspaceCompanies, [workspaceCompanies]);

  const workspaceContacts = useMemo(() => {
    return contacts.filter((c) => {
      if (c.is_deleted) return false;
      const wId = c.workspace_id || (c as any).workspaceId;
      return wId === activeWorkspace.id || (!wId && isDefaultWorkspace);
    });
  }, [contacts, activeWorkspace.id, isDefaultWorkspace]);

  const workspaceEnquiries = useMemo(() => {
    return enquiries.filter((e) => {
      if (e.is_deleted) return false;
      const wId = e.workspace_id || (e as any).workspaceId;
      return wId === activeWorkspace.id || (!wId && isDefaultWorkspace);
    });
  }, [enquiries, activeWorkspace.id, isDefaultWorkspace]);

  const workspaceSalespersons = useMemo(() => {
    const raw = salespersons.filter((sp) => {
      const wId = sp.workspace_id || (sp as any).workspaceId;
      return wId === activeWorkspace.id || (!wId && isDefaultWorkspace);
    });
    // Deduplicate by ID to prevent React duplicate key collisions
    const uniqueMap = new Map<string, typeof raw[0]>();
    raw.forEach((sp) => {
      if (sp.id && !uniqueMap.has(sp.id)) {
        uniqueMap.set(sp.id, sp);
      }
    });
    return Array.from(uniqueMap.values());
  }, [salespersons, activeWorkspace.id, isDefaultWorkspace]);

  const workspaceProducts = useMemo(() => {
    return products.filter((p) => {
      if (p.is_deleted) return false;
      const wId = p.workspace_id || (p as any).workspaceId;
      return wId === activeWorkspace.id || (!wId && isDefaultWorkspace);
    });
  }, [products, activeWorkspace.id, isDefaultWorkspace]);

  const workspaceProjects = useMemo(() => {
    return projects.filter((p) => {
      if (p.is_deleted) return false;
      const wId = p.workspace_id || (p as any).workspaceId;
      return wId === activeWorkspace.id || (!wId && isDefaultWorkspace);
    });
  }, [projects, activeWorkspace.id, isDefaultWorkspace]);

  const occupiedWorkspaceSns = useMemo(() => {
    const set = new Set<number>();
    workspaceEnquiries.forEach((e) => {
      if (!e.is_deleted && typeof e.sn === 'number' && !isNaN(e.sn)) {
        set.add(e.sn);
      }
    });
    return set;
  }, [workspaceEnquiries]);

  const workspaceProductCategories = useMemo(() => {
    return productCategories.filter((c) => {
      const lower = (c.name || '').toLowerCase();
      // Data Scrubbing: Never include rogue typos
      if (lower === 'anthrecite' || lower === 'anthresite') return false;
      // System baseline categories (without workspace_id) are universal across workspaces
      if (!c.workspace_id) return true;
      // Custom categories strictly scoped to active workspace
      return c.workspace_id === activeWorkspace.id || (!c.workspace_id && isDefaultWorkspace);
    });
  }, [productCategories, activeWorkspace.id, isDefaultWorkspace]);

  const workspaceCallLogs = useMemo(() => {
    return callLogs.filter((l) => {
      const wId = l.workspace_id || (l as any).workspaceId;
      return wId === activeWorkspace.id || (!wId && isDefaultWorkspace);
    });
  }, [callLogs, activeWorkspace.id, isDefaultWorkspace]);

  // Strict active-workspace audit trail isolation (never leak cross-workspace or unassigned logs)
  const workspaceAuditLogs = useMemo(() => {
    return filterRecordsForWorkspace(auditLogs, activeWorkspace?.id, {
      includeDeleted: true
    });
  }, [auditLogs, activeWorkspace?.id]);

  // Strictly active-workspace-scoped arrays for CloudSyncHub backups (preserving active-workspace trash so optional trash toggle works without cross-workspace leaks)
  const backupScopedCompanies = useMemo(
    () => filterRecordsForWorkspace(companies, activeWorkspace?.id, { includeDeleted: true }),
    [companies, activeWorkspace?.id]
  );
  const backupScopedContacts = useMemo(
    () => filterRecordsForWorkspace(contacts, activeWorkspace?.id, { includeDeleted: true }),
    [contacts, activeWorkspace?.id]
  );
  const backupScopedEnquiries = useMemo(
    () => filterRecordsForWorkspace(enquiries, activeWorkspace?.id, { includeDeleted: true }),
    [enquiries, activeWorkspace?.id]
  );
  const backupScopedCallLogs = useMemo(
    () => filterRecordsForWorkspace(callLogs, activeWorkspace?.id, { includeDeleted: true }),
    [callLogs, activeWorkspace?.id]
  );
  const backupScopedProducts = useMemo(
    () => filterRecordsForWorkspace(products, activeWorkspace?.id, { includeDeleted: true }),
    [products, activeWorkspace?.id]
  );
  const backupScopedSalespersons = useMemo(
    () => filterRecordsForWorkspace(salespersons, activeWorkspace?.id, { includeDeleted: true }),
    [salespersons, activeWorkspace?.id]
  );
  const backupScopedProjects = useMemo(
    () => filterRecordsForWorkspace(projects, activeWorkspace?.id, { includeDeleted: true }),
    [projects, activeWorkspace?.id]
  );

  const currentUserInitials = useMemo(() => {
    return user?.initials || (user?.full_name ? user.full_name.split(' ').map((n) => n[0]).join('').toUpperCase() : '') || user?.username || '';
  }, [user]);

  // Tab Guardrail: Ensure non-admins are not stranded on restricted admin routes
  useEffect(() => {
    if (user && activeWorkspace) {
      const userWsRole = getUserWorkspaceRole(user, activeWorkspace.id, activeWorkspace);
      if (userWsRole !== 'Admin') {
        if (currentTab === 'invites') {
          setCurrentTab('settings');
        }
      }
    }
  }, [user, activeWorkspace, currentTab]);

  const currentSalespersonId = useMemo(() => {
    if (!user) return '';
    const userEmail = (user.email || '').toLowerCase().trim();
    const userName = (user.full_name || user.username || '').toLowerCase().trim();
    const matched = salespersons.find(
      (s) =>
        (s.linked_user_id && user.uid && s.linked_user_id === user.uid) ||
        (s.email && userEmail && s.email.toLowerCase() === userEmail) ||
        (s.full_name && userName && s.full_name.toLowerCase() === userName)
    );
    return matched?.id || '';
  }, [user, salespersons]);

  // Apply Role & Data Visibility Scope Filters (Admin or ALL_DATA sees everything; Member/Viewer sees filtered by ownership/attribution)
  const visibleEnquiries = useMemo(() => {
    if (!user) return [];
    const effectiveRole = getEffectiveWorkspaceRole(user, activeWorkspace);
    const isUserAdmin = effectiveRole === 'admin';

    if (isUserAdmin || dataVisibilityScope === 'ALL_DATA') {
      return workspaceEnquiries;
    }

    return workspaceEnquiries.filter((e) => canAccessEnquiry(user, e, activeWorkspace, salespersons));
  }, [workspaceEnquiries, user, activeWorkspace, salespersons, dataVisibilityScope]);

  const visibleCallLogs = useMemo(() => {
    if (!user) return [];
    const effectiveRole = getEffectiveWorkspaceRole(user, activeWorkspace);
    const isUserAdmin = effectiveRole === 'admin';

    if (isUserAdmin || dataVisibilityScope === 'ALL_DATA') {
      return workspaceCallLogs;
    }

    // Non-Admin: strictly isolate to activities attributed to them (respecting creator_access_released on linked enquiries)
    return workspaceCallLogs.filter((l) => isActivityAttributedToUser(user, l, salespersons, workspaceEnquiries));
  }, [workspaceCallLogs, user, activeWorkspace, salespersons, dataVisibilityScope, workspaceEnquiries]);

  useEffect(() => { setLocalCache('omni_workspaces', workspaces); }, [workspaces]);
  useEffect(() => { 
    setLocalCache('omni_active_workspace_id', activeWorkspaceId); 
    if (activeWorkspaceId) {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, activeWorkspaceId);
      localStorage.setItem('last_active_workspace_id', activeWorkspaceId);
    }
  }, [activeWorkspaceId]);
  // Rehydration & Validation on App Load / Reload or when accessible workspace list finishes loading
  useEffect(() => {
    if (authLoading || !workspacesHydrated) return;
    if (!visibleWorkspaces || visibleWorkspaces.length === 0) {
      setWorkspaceSelectionSettled(true);
      return;
    }

    const savedId = localStorage.getItem(WORKSPACE_STORAGE_KEY) || localStorage.getItem('last_active_workspace_id');
    const isValidMatch = Boolean(savedId && visibleWorkspaces.some((w) => w.id === savedId));

    const targetWorkspaceId =
      savedId && isValidMatch
        ? savedId
        : (user?.defaultWorkspaceId && visibleWorkspaces.some((w) => w.id === user.defaultWorkspaceId)
            ? user.defaultWorkspaceId
            : visibleWorkspaces[0]?.id || 'ws_default');

    if (activeWorkspaceId !== targetWorkspaceId) {
      setActiveWorkspaceId(targetWorkspaceId);
    } else if (!workspaceSelectionSettled) {
      setWorkspaceSelectionSettled(true);
    }
  }, [authLoading, workspacesHydrated, visibleWorkspaces, user?.defaultWorkspaceId, activeWorkspaceId, workspaceSelectionSettled]);
  useEffect(() => { setLocalCache('omni_call_logs', callLogs); }, [callLogs]);
  useEffect(() => { setLocalCache('omni_companies', companies); }, [companies]);
  useEffect(() => { setLocalCache('omni_contacts', contacts); }, [contacts]);
  useEffect(() => { setLocalCache('omni_enquiries', enquiries); }, [enquiries]);
  useEffect(() => { setLocalCache('omni_invites', invites); }, [invites]);
  useEffect(() => { setLocalCache('omni_audit_logs', auditLogs); }, [auditLogs]);
  useEffect(() => { setLocalCache('omni_salespersons', salespersons); }, [salespersons]);
  useEffect(() => { setLocalCache('omni_products', products); }, [products]);
  useEffect(() => { setLocalCache('omni_projects', projects); }, [projects]);
  useEffect(() => { setLocalCache('omni_sources', enquirySources); }, [enquirySources]);
  useEffect(() => { setLocalCache('omni_categories', productCategories); }, [productCategories]);
  useEffect(() => { setLocalCache('omni_units', units); }, [units]);
  useEffect(() => { setLocalCache('omni_call_statuses', callStatuses); }, [callStatuses]);
  useEffect(() => { setLocalCache('omni_call_outcomes', callOutcomes); }, [callOutcomes]);
  useEffect(() => { setLocalCache('omni_call_purposes', callPurposes); }, [callPurposes]);
  useEffect(() => { setLocalCache('omni_company_relationships', companyRelationships); }, [companyRelationships]);
  useEffect(() => { setLocalCache('omni_company_temperatures', companyTemperatures); }, [companyTemperatures]);
  useEffect(() => { setLocalCache('omni_industry_types', industryTypes); }, [industryTypes]);

  // Silent Auto-Provisioning & Roster Deduplication:
  // Link or create a single canonical salesperson record for the active workspace without creating duplicates
  const autoProvisionedKeysRef = React.useRef<Set<string>>(new Set());

  const deduplicateWorkspaceSalespersons = useCallback(async (silent = true): Promise<number> => {
    const wsId = activeWorkspace?.id;
    if (!wsId) return 0;

    const wsReps = salespersons.filter((s) => {
      const sWsId = s.workspace_id || (s as any).workspaceId;
      return sWsId === wsId || (!sWsId && isDefaultWorkspace);
    });
    if (wsReps.length <= 1) return 0;

    // Group by normalized email OR normalized full_name
    const groups = new Map<string, Salesperson[]>();
    wsReps.forEach((sp) => {
      const normName = (sp.full_name || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const normEmail = (sp.email || '').toLowerCase().trim();
      const key = normName || normEmail || sp.id;
      if (!key) return;
      const list = groups.get(key) || [];
      list.push(sp);
      groups.set(key, list);
    });

    const idsToRemove = new Set<string>();
    const updatesToPersist: Salesperson[] = [];
    const remapIdMap = new Map<string, Salesperson>();

    groups.forEach((group) => {
      if (group.length <= 1) return;
      // Pick canonical record: prefer one with linked_user_id/uid & email, or deterministic sp_${wsId}_* id
      const sorted = [...group].sort((a, b) => {
        const score = (r: Salesperson) =>
          (r.linked_user_id || r.uid ? 4 : 0) +
          (r.email ? 2 : 0) +
          (r.id.startsWith(`sp_${wsId}_`) ? 1 : 0);
        return score(b) - score(a);
      });
      const primary = { ...sorted[0] };
      for (let i = 1; i < sorted.length; i++) {
        const dup = sorted[i];
        if (!primary.linked_user_id && (dup.linked_user_id || dup.uid)) {
          primary.linked_user_id = dup.linked_user_id || dup.uid;
          primary.userId = dup.userId || dup.uid;
          primary.uid = dup.uid || dup.linked_user_id;
        }
        if (!primary.email && dup.email) primary.email = dup.email;
        if (!primary.phone && dup.phone) primary.phone = dup.phone;
        if (!primary.initials && dup.initials) primary.initials = dup.initials;
        idsToRemove.add(dup.id);
        remapIdMap.set(dup.id, primary);
      }
      updatesToPersist.push(primary);
    });

    if (idsToRemove.size === 0) {
      if (!silent) {
        setToast({ id: Date.now().toString(), message: 'Team roster is already clean — no duplicate profiles found.', type: 'info' });
      }
      return 0;
    }

    // Update state immediately
    setSalespersons((prev) => {
      const updatedMap = new Map(updatesToPersist.map((u) => [u.id, u]));
      const next = prev
        .filter((sp) => !idsToRemove.has(sp.id))
        .map((sp) => updatedMap.get(sp.id) || sp);
      setLocalCache('omni_salespersons', next);
      return next;
    });

    // Re-point any enquiries referencing a duplicate salesperson_id
    setEnquiries((prev) => {
      let changed = false;
      const next = prev.map((enq) => {
        const replacement = enq.salesperson_id ? remapIdMap.get(enq.salesperson_id) : undefined;
        if (replacement) {
          changed = true;
          safeUpdateDoc('enquiries', enq.id, {
            salesperson_id: replacement.id,
            salesperson_initials: replacement.initials || enq.salesperson_initials,
            assigned_to_uid: replacement.linked_user_id || replacement.uid || enq.assigned_to_uid
          }).catch(() => {});
          return {
            ...enq,
            salesperson_id: replacement.id,
            salesperson_initials: replacement.initials || enq.salesperson_initials,
            assigned_to_uid: replacement.linked_user_id || replacement.uid || enq.assigned_to_uid
          };
        }
        return enq;
      });
      if (changed) setLocalCache('omni_enquiries', next);
      return next;
    });

    // Persist merges & delete duplicate docs in Firestore
    for (const primary of updatesToPersist) {
      await safeSetDoc('salespersons', primary.id, primary, { merge: true }).catch(() => {});
    }
    for (const dupId of Array.from(idsToRemove)) {
      await safeDeleteDoc('salespersons', dupId).catch(() => {});
    }

    if (!silent) {
      setToast({
        id: Date.now().toString(),
        message: `Merged ${idsToRemove.size} duplicate salesperson profile${idsToRemove.size > 1 ? 's' : ''}.`,
        type: 'success'
      });
    }
    return idsToRemove.size;
  }, [activeWorkspace?.id, isDefaultWorkspace, salespersons]);

  useEffect(() => {
    if (authLoading || !workspaceSelectionSettled || !salespersonsHydrated || !user || !activeWorkspace?.id) return;

    const wsId = activeWorkspace.id;
    const userUid = user.uid;
    const userEmail = (user.email || '').toLowerCase().trim();
    if (!userUid) return;

    const key = `${wsId}_${userUid}`;
    if (autoProvisionedKeysRef.current.has(key)) return;

    const displayName =
      user.full_name ||
      (user as any).displayName ||
      user.username ||
      (userEmail ? userEmail.split('@')[0] : 'User');
    const normDisplayName = displayName.toLowerCase().replace(/\s+/g, ' ').trim();
    const nameParts = displayName.trim().split(/\s+/);
    let autoInitials = '';
    if (nameParts.length >= 2) {
      autoInitials = (nameParts[0][0] + nameParts[nameParts.length - 1][0]).toUpperCase();
    } else if (nameParts.length === 1 && nameParts[0].length >= 2) {
      autoInitials = nameParts[0].substring(0, 2).toUpperCase();
    } else {
      autoInitials = (displayName.substring(0, 2) || 'RM').toUpperCase();
    }
    const userInitials = (user.initials || autoInitials).toUpperCase().trim();

    // Check if matching salesperson record exists in this workspace (by UID, email, or unlinked full_name/initials)
    const existingMatch = salespersons.find((s) => {
      const sWsId = s.workspace_id || (s as any).workspaceId;
      if (sWsId !== wsId && !(!sWsId && isDefaultWorkspace)) return false;

      const matchesUid =
        (s.linked_user_id && s.linked_user_id === userUid) ||
        (s.user_id && s.user_id === userUid) ||
        s.uid === userUid;
      const matchesEmail = s.email && userEmail && s.email.toLowerCase().trim() === userEmail;
      if (matchesUid || matchesEmail) return true;

      const sNormName = (s.full_name || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const isUnlinked = !s.linked_user_id && !s.uid;
      if (sNormName && normDisplayName && sNormName === normDisplayName) return true;
      if (isUnlinked && s.initials && userInitials && s.initials.toUpperCase().trim() === userInitials && sNormName === normDisplayName) {
        return true;
      }
      return false;
    });

    if (existingMatch) {
      autoProvisionedKeysRef.current.add(key);
      // If existing record was created manually without UID/email, link it in-place rather than creating a second record
      if (!existingMatch.linked_user_id || !existingMatch.email) {
        const linkedPatch = {
          ...existingMatch,
          workspace_id: wsId,
          email: existingMatch.email || user.email || '',
          linked_user_id: userUid,
          user_id: userUid,
          uid: userUid,
          updatedAt: new Date().toISOString()
        };
        safeSetDoc('salespersons', existingMatch.id, linkedPatch, { merge: true }).catch(() => {});
      }
      return;
    }

    autoProvisionedKeysRef.current.add(key);

    const spDocId = `sp_${wsId}_${userUid}`;
    const newSalespersonDoc = {
      id: spDocId,
      workspace_id: wsId,
      full_name: displayName,
      email: user.email || '',
      initials: userInitials,
      linked_user_id: userUid,
      user_id: userUid,
      uid: userUid,
      status: 'Active' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    safeSetDoc('salespersons', spDocId, newSalespersonDoc, { merge: true }).catch((err) => {
      console.warn('Silent auto-provisioning salesperson error:', err);
    });
  }, [authLoading, workspaceSelectionSettled, salespersonsHydrated, user, activeWorkspace?.id, salespersons, isDefaultWorkspace]);

  // Auto-merge duplicate salesperson records in the active workspace on load
  const autoDedupedWsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (authLoading || !workspaceSelectionSettled || !salespersonsHydrated || !activeWorkspace?.id || salespersons.length <= 1) return;
    const wsId = activeWorkspace.id;
    const wsReps = salespersons.filter((s) => (s.workspace_id || (s as any).workspaceId) === wsId);
    const seenNames = new Set<string>();
    let hasDuplicate = false;
    for (const sp of wsReps) {
      const k = (sp.full_name || '').toLowerCase().replace(/\s+/g, ' ').trim();
      if (k && seenNames.has(k)) {
        hasDuplicate = true;
        break;
      }
      if (k) seenNames.add(k);
    }
    if (hasDuplicate && !autoDedupedWsRef.current.has(`${wsId}_${wsReps.length}`)) {
      autoDedupedWsRef.current.add(`${wsId}_${wsReps.length}`);
      deduplicateWorkspaceSalespersons(true).catch(() => {});
    }
  }, [authLoading, workspaceSelectionSettled, salespersonsHydrated, activeWorkspace?.id, salespersons, deduplicateWorkspaceSalespersons]);

  // Auto-Registration & Self-Healing: Register Active Workspace as an Internal Company if not exists
  const isAutoProvisioningInternalCompanyRef = React.useRef(false);
  const autoProvisionedInternalWsRef = React.useRef<Set<string>>(new Set());
  useEffect(() => {
    if (
      authLoading ||
      !workspaceSelectionSettled ||
      !companiesHydrated ||
      !activeWorkspace?.id ||
      !user ||
      isAutoProvisioningInternalCompanyRef.current ||
      autoProvisionedInternalWsRef.current.has(activeWorkspace.id)
    ) {
      return;
    }

    const currentWsId = activeWorkspace.id;
    const wsName = (activeWorkspace.name || 'Our Workspace').trim();
    const cleanWsName = wsName.toLowerCase();

    // Check if an internal company for this workspace already exists
    const existingInternal = companies.find((c) => {
      if (c.is_deleted) return false;
      if (c.linkedWorkspaceId === currentWsId) return true;
      if (c.isInternalCompany) {
        const cWsId = c.workspace_id || (c as any).workspaceId;
        if (cWsId === currentWsId) return true;
        const cName = (c.display_name || c.canonical_name || '').toLowerCase().trim();
        if (cName === cleanWsName) return true;
      }
      return false;
    });

    autoProvisionedInternalWsRef.current.add(currentWsId);

    if (!existingInternal) {
      isAutoProvisioningInternalCompanyRef.current = true;
      const internalCompId = `internal_ws_${currentWsId}`;
      const now = new Date().toISOString();
      const internalCompDoc: any = {
        id: internalCompId,
        workspace_id: currentWsId,
        linkedWorkspaceId: currentWsId,
        isInternalCompany: true,
        display_name: wsName,
        canonical_name: wsName.toLowerCase().replace(/[^a-z0-9]/g, '_'),
        legal_suffix: 'None / To Be Added Later',
        country: 'UAE',
        city: 'Dubai',
        industry_parent: 'management_consulting',
        business_type_raw: 'Corporate Headquarters / Internal Operations',
        relationship: 'Our Company',
        temperature: 'Warm',
        is_dnc: false,
        notes: `Auto-registered internal headquarters entity for workspace: ${wsName}`,
        search_terms: [wsName.toLowerCase(), 'internal', 'our company', 'headquarters', 'workspace', 'dubai'],
        created_by_uid: user.uid || 'system',
        created_by_name: user.full_name || user.username || user.email || 'System',
        createdAt: now,
        updatedAt: now
      };

      safeSetDoc('companies', internalCompId, internalCompDoc, { merge: true })
        .then(() => {
          setCompanies((prev) => {
            if (prev.some((c) => c.id === internalCompId)) return prev;
            return [normalizeCompany(internalCompDoc, currentWsId), ...prev];
          });
        })
        .catch((err) => {
          console.warn('Silent auto-provisioning internal company error:', err);
        })
        .finally(() => {
          isAutoProvisioningInternalCompanyRef.current = false;
        });
    }
  }, [authLoading, workspaceSelectionSettled, companiesHydrated, activeWorkspace?.id, activeWorkspace?.name, companies, user]);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Keep refs of all active subscription unsubscribers
  const activeUnsubscribersRef = React.useRef<{
    userProfile: (() => void) | null;
    workspaces: (() => void) | null;
    workspaceMembers: (() => void) | null;
    callLogs: (() => void) | null;
    companies: (() => void) | null;
    contacts: (() => void) | null;
    enquiries: (() => void) | null;
    invites: (() => void) | null;
    auditLogs: (() => void) | null;
    salespersons: (() => void) | null;
    products: (() => void) | null;
    projects: (() => void) | null;
    enquirySources: (() => void) | null;
    productCategories: (() => void) | null;
    units: (() => void) | null;
    callStatuses: (() => void) | null;
    callOutcomes: (() => void) | null;
    callPurposes: (() => void) | null;
  }>({
    userProfile: null,
    workspaces: null,
    workspaceMembers: null,
    callLogs: null,
    companies: null,
    contacts: null,
    enquiries: null,
    invites: null,
    auditLogs: null,
    salespersons: null,
    products: null,
    projects: null,
    enquirySources: null,
    productCategories: null,
    units: null,
    callStatuses: null,
    callOutcomes: null,
    callPurposes: null
  });

  const cleanupAllListeners = () => {
    const refs = activeUnsubscribersRef.current;
    if (refs.userProfile) { refs.userProfile(); refs.userProfile = null; }
    if (refs.workspaces) { refs.workspaces(); refs.workspaces = null; }
    if (refs.workspaceMembers) { refs.workspaceMembers(); refs.workspaceMembers = null; }
    if (refs.callLogs) { refs.callLogs(); refs.callLogs = null; }
    if (refs.companies) { refs.companies(); refs.companies = null; }
    if (refs.contacts) { refs.contacts(); refs.contacts = null; }
    if (refs.enquiries) { refs.enquiries(); refs.enquiries = null; }
    if (refs.invites) { refs.invites(); refs.invites = null; }
    if (refs.auditLogs) { refs.auditLogs(); refs.auditLogs = null; }
    if (refs.salespersons) { refs.salespersons(); refs.salespersons = null; }
    if (refs.products) { refs.products(); refs.products = null; }
    if (refs.projects) { refs.projects(); refs.projects = null; }
    if (refs.enquirySources) { refs.enquirySources(); refs.enquirySources = null; }
    if (refs.productCategories) { refs.productCategories(); refs.productCategories = null; }
    if (refs.units) { refs.units(); refs.units = null; }
    if (refs.callStatuses) { refs.callStatuses(); refs.callStatuses = null; }
    if (refs.callOutcomes) { refs.callOutcomes(); refs.callOutcomes = null; }
    if (refs.callPurposes) { refs.callPurposes(); refs.callPurposes = null; }
  };

  // Auth monitoring listener
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (firebaseUser) => {
      setFirebaseAuthUid(firebaseUser?.uid || null);
      // Synchronously clear all active subscriptions immediately on auth change
      cleanupAllListeners();

      if (!firebaseUser) {
        const localUserRaw = localStorage.getItem('omni_local_user');
        if (localUserRaw) {
          try {
            const localProfile = JSON.parse(localUserRaw);
            setUser(localProfile);
            setAuthLoading(false);
            return;
          } catch (e) {
            console.warn("Could not parse local user profile:", e);
          }
        }
        setUser(null);
        setAuthLoading(false);
        // Clear collections state only if no local session exists
        setCompanies([]);
        setContacts([]);
        setEnquiries([]);
        setInvites([]);
        setAuditLogs([]);
        setSalespersons([]);
      } else {
        const applyUserDocData = (uData: UserProfile | null) => {
          const rawLocal = localStorage.getItem('omni_local_user');
          let parsedLocal: UserProfile | null = null;
          if (rawLocal) {
            try { parsedLocal = JSON.parse(rawLocal); } catch (e) {}
          }
          if (uData) {
            const hasCompleted =
              uData.profileCompleted ||
              (parsedLocal?.uid === uData.uid ? parsedLocal?.profileCompleted : false) ||
              Boolean(uData.full_name);
            const mergedUser: UserProfile = {
              ...uData,
              profileCompleted: hasCompleted,
              full_name:
                uData.full_name ||
                (parsedLocal?.uid === uData.uid ? parsedLocal?.full_name : undefined) ||
                uData.username,
              initials:
                uData.initials ||
                (parsedLocal?.uid === uData.uid ? parsedLocal?.initials : undefined),
              role:
                uData.role ||
                (parsedLocal?.uid === uData.uid ? parsedLocal?.role : undefined) ||
                'Member'
            };
            setUser(mergedUser);
            setLocalCache(`omni_user_${firebaseUser.uid}`, mergedUser);
            localStorage.setItem('omni_local_user', JSON.stringify(mergedUser));
            try {
              localStorage.setItem(`omni_user_fetched_at_${firebaseUser.uid}`, String(Date.now()));
            } catch (_) {}
          } else {
            const cachedLocal = getLocalCache<UserProfile | null>(`omni_user_${firebaseUser.uid}`, null);
            const validCache =
              cachedLocal ||
              (parsedLocal && parsedLocal.uid === firebaseUser.uid ? parsedLocal : null);
            if (validCache) {
              setUser(validCache);
            } else {
              const isEmailAdmin = firebaseUser.email?.toLowerCase().startsWith('admin@');
              const defaultProf: UserProfile = {
                uid: firebaseUser.uid,
                email: firebaseUser.email || 'user@omnisuite.com',
                username: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Member',
                full_name: firebaseUser.displayName || undefined,
                role: isEmailAdmin ? 'Admin' : 'Member',
                workspaceIds: ['ws_default'],
                defaultWorkspaceId: 'ws_default',
                createdAt: new Date().toISOString()
              };
              setUser(defaultProf);
              setLocalCache(`omni_user_${firebaseUser.uid}`, defaultProf);
              localStorage.setItem('omni_local_user', JSON.stringify(defaultProf));
            }
          }
          setAuthLoading(false);
        };

        const isEmbeddedPreview = typeof window !== 'undefined' && window.self !== window.top;
        const isLiveSyncActive =
          localStorage.getItem('omni_realtime_sync') !== 'false' &&
          (!isEmbeddedPreview ||
            window.sessionStorage?.getItem('omni_iframe_explicit_live_sync') === 'true');

        if (!isLiveSyncActive) {
          // Local-first / Preview mode: use 30-minute localStorage-cached safeGetDoc instead of a permanent onSnapshot listener
          const USER_CACHE_TTL_MS = 30 * 60 * 1000;
          const cachedLocal = getLocalCache<UserProfile | null>(`omni_user_${firebaseUser.uid}`, null);
          const lastFetchedStr = localStorage.getItem(`omni_user_fetched_at_${firebaseUser.uid}`);
          const lastFetchedAt = lastFetchedStr ? parseInt(lastFetchedStr, 10) : 0;

          if (cachedLocal && lastFetchedAt > 0 && Date.now() - lastFetchedAt < USER_CACHE_TTL_MS) {
            applyUserDocData(cachedLocal);
          } else {
            safeGetDoc('users', firebaseUser.uid)
              .then((docSnap) => {
                if (docSnap && docSnap.exists()) {
                  applyUserDocData(docSnap.data() as UserProfile);
                } else {
                  applyUserDocData(null);
                }
              })
              .catch((error) => {
                console.warn('User profile one-time fetch notice (Quota/Network):', error);
                applyUserDocData(null);
              });
          }
        } else {
          // Subscribe to user profile document when Live Sync is ON
          activeUnsubscribersRef.current.userProfile = onSnapshot(
            doc(db, 'users', firebaseUser.uid),
            (docSnap) => {
              if (docSnap.exists()) {
                applyUserDocData(docSnap.data() as UserProfile);
              } else {
                applyUserDocData(null);
              }
            },
            (error) => {
              console.warn('User profile subscription error (Quota or Network):', error);
              applyUserDocData(null);
            }
          );
        }
      }
    });

    return () => {
      unsubAuth();
      cleanupAllListeners();
    };
  }, []);

  // 1. Static Metadata & Dropdowns: Cached locally with 24-hour TTL (eliminates 7 continuous real-time listeners)
  const fetchMetadataAndDropdownsOnce = useCallback(async (force = false) => {
    if (!user?.uid) return;

    // Always hydrate Products from MetadataRepository scoped by activeWorkspaceId (reads in-memory / IndexedDB PRODUCT_STORE with 0 Firestore reads unless cold or forced)
    try {
      const prods = await MetadataRepository.fetchProductsOnce(activeWorkspaceId || 'ws_default', force);
      if (Array.isArray(prods)) {
        setProducts(prods);
      }
    } catch (err) {
      console.warn('Products hydration notice:', err);
    }

    const TTL_MS = 24 * 60 * 60 * 1000;
    const lastFetchStr = localStorage.getItem('omni_metadata_last_fetched_at');
    const lastFetchTime = lastFetchStr ? parseInt(lastFetchStr, 10) : 0;
    const isExpired = Date.now() - lastFetchTime > TTL_MS;

    if (!force && !isExpired && lastFetchTime > 0) {
      return; // Already freshly cached in IndexedDB/localStorage
    }

    // Never overwrite local caches or stamp the 24h TTL when Firebase Auth is not ready, offline, or circuit-broken
    if (
      !auth.currentUser ||
      isQuotaCircuitBroken() ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    ) {
      return;
    }

    try {
      // Enquiry Sources
      const srcSnap = await safeGetDocs('dropdown_enquiry_sources');
      if (srcSnap && !srcSnap.empty) {
        const list = srcSnap.docs.map((d) => ({ id: d.id, name: d.data().name, color: d.data().color } as DropdownOption));
        setEnquirySources(list);
        setLocalCache('omni_sources', list);
      }

      // Product Categories — only update state/cache when cloud read succeeded (non-null snapshot)
      const catSnap = await safeGetDocs('dropdown_product_categories');
      if (catSnap) {
        const loadedCategories: DropdownOption[] = [];
        if (!catSnap.empty) {
          for (const d of catSnap.docs) {
            const data = d.data();
            const name = String(data.name || '').trim();
            const lower = name.toLowerCase();
            // Data Scrubbing: Explicitly delete or filter out rogue typo artifacts ('Anthrecite', 'Anthresite')
            if (lower === 'anthrecite' || lower === 'anthresite') {
              safeDeleteDoc('dropdown_product_categories', d.id).catch(() => {});
              continue;
            }
            if (!name) continue;
            loadedCategories.push({
              id: d.id,
              name,
              color: data.color,
              workspace_id: data.workspace_id || data.workspaceId || undefined
            });
          }
        }
        const healedCategories = healDropdownOptions(loadedCategories, UNIVERSAL_CATEGORIES, 'cat');
        setProductCategories(healedCategories.mergedList);
        setLocalCache('omni_categories', healedCategories.mergedList);
      }

      // Units — only update state/cache when cloud read succeeded (non-null snapshot)
      const unitSnap = await safeGetDocs('dropdown_units');
      if (unitSnap) {
        let loadedUnits: DropdownOption[] = [];
        if (!unitSnap.empty) {
          loadedUnits = unitSnap.docs
            .map((d) => ({
              id: d.id,
              name: String(d.data().name || '').trim(),
              color: d.data().color
            } as DropdownOption))
            .filter((u) => Boolean(u.name));
        }
        const healedUnits = healDropdownOptions(loadedUnits, UNIVERSAL_UNITS, 'u');
        setUnits(healedUnits.mergedList);
        setLocalCache('omni_units', healedUnits.mergedList);
      }

      // Call Statuses
      const csSnap = await safeGetDocs('dropdown_call_statuses');
      if (csSnap && !csSnap.empty) {
        const list = csSnap.docs.map((d) => ({ id: d.id, name: d.data().name, color: d.data().color } as DropdownOption));
        const healed = healDropdownOptions(list, FALLBACK_CALL_STATUSES, 'cs');
        setCallStatuses(healed.mergedList);
        setLocalCache('omni_call_statuses', healed.mergedList);
      }

      // Call Purposes
      const cpSnap = await safeGetDocs('dropdown_call_purposes');
      if (cpSnap && !cpSnap.empty) {
        const list = cpSnap.docs.map((d) => ({ id: d.id, ...d.data() } as DropdownOption));
        const healed = healDropdownOptions(list, FALLBACK_CALL_PURPOSES, 'purp');
        setCallPurposes(healed.mergedList);
        setLocalCache('omni_call_purposes', healed.mergedList);
      }

      // Call Outcomes
      const coSnap = await safeGetDocs('dropdown_call_outcomes');
      if (coSnap && !coSnap.empty) {
        const list = coSnap.docs.map((d) => ({ id: d.id, name: d.data().name, color: d.data().color } as DropdownOption));
        const healed = healDropdownOptions(list, FALLBACK_CALL_OUTCOMES, 'co');
        setCallOutcomes(healed.mergedList);
        setLocalCache('omni_call_outcomes', healed.mergedList);
      }

      // Only stamp the 24h TTL when all core metadata reads actually returned non-null snapshots
      if (srcSnap && catSnap && unitSnap && csSnap && cpSnap && coSnap) {
        localStorage.setItem('omni_metadata_last_fetched_at', Date.now().toString());
      }
    } catch (err) {
      console.warn('Metadata one-time fetch error:', err);
    }
  }, [user?.uid, activeWorkspaceId]);

  useEffect(() => {
    if (!authLoading && workspaceSelectionSettled && user?.uid) {
      fetchMetadataAndDropdownsOnce();
    }
  }, [authLoading, workspaceSelectionSettled, user?.uid, activeWorkspaceId, firebaseAuthUid, fetchMetadataAndDropdownsOnce]);

  const userWorkspaceIdsKey = useMemo(() => {
    if (!Array.isArray(user?.workspaceIds)) return '';
    return [...user.workspaceIds].filter(Boolean).sort().join(',');
  }, [user?.workspaceIds]);

  // 2. Workspace Members & Workspaces Listeners (Decoupled from operational collection listeners)
  useEffect(() => {
    if (authLoading || !user?.uid || !firebaseAuthUid || !auth.currentUser || !realtimeSyncEnabled) {
      if (activeUnsubscribersRef.current.workspaces) {
        activeUnsubscribersRef.current.workspaces();
        activeUnsubscribersRef.current.workspaces = null;
      }
      if (activeUnsubscribersRef.current.workspaceMembers) {
        activeUnsubscribersRef.current.workspaceMembers();
        activeUnsubscribersRef.current.workspaceMembers = null;
      }
      if (!authLoading && user?.uid && !realtimeSyncEnabled) {
        setWorkspacesHydrated(true);
      }
      return;
    }

    const refs = activeUnsubscribersRef.current;
    const userEmail = (user.email || '').toLowerCase().trim();
    const userUid = user.uid;
    const isGlobalSuperAdmin = isSuperAdmin(user);

    if (isGlobalSuperAdmin) {
      // Super Admin: query ALL active workspaces in the project so both My Workspaces and System Workspaces are available
      if (refs.workspaces) {
        refs.workspaces();
        refs.workspaces = null;
      }

      const allWsQuery = query(collection(db, 'workspaces'));
      refs.workspaces = onSnapshot(
        allWsQuery,
        (wsSnap) => {
          const fetchedList = wsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Workspace));
          if (!fetchedList.some((w) => w.id === 'ws_default')) {
            fetchedList.unshift(DEFAULT_WORKSPACE);
          }
          const finalWorkspaces = fetchedList.length > 0 ? fetchedList : [DEFAULT_WORKSPACE];
          setWorkspaces(finalWorkspaces);
          setLocalCache('omni_workspaces', finalWorkspaces);
          setWorkspacesHydrated(true);
        },
        (error) => {
          console.warn("Workspaces listener error (Quota/Offline):", error);
          setWorkspaces(getLocalCache('omni_workspaces', [DEFAULT_WORKSPACE]));
          setWorkspacesHydrated(true);
        }
      );

      // Still listen to workspace_members for the admin to keep workspaceMembers state synced
      if (refs.workspaceMembers) {
        refs.workspaceMembers();
        refs.workspaceMembers = null;
      }
      const wmQuery = query(
        collection(db, 'workspace_members'),
        or(
          where('user_id', '==', userUid),
          where('uid', '==', userUid),
          where('email', '==', userEmail),
          where('email', '==', user.email || '')
        )
      );
      refs.workspaceMembers = onSnapshot(
        wmQuery,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          setWorkspaceMembers(list);
          setLocalCache('omni_workspace_members', list);
        },
        (error) => {
          console.warn("Workspace members listener error (Quota/Offline):", error);
          setWorkspaceMembers(getLocalCache('omni_workspace_members', []));
        }
      );
    } else {
      // Standard 'Member' / 'Viewer' roles: query workspace_members to determine allowed workspaces
      const wmQuery = query(
        collection(db, 'workspace_members'),
        or(
          where('user_id', '==', userUid),
          where('uid', '==', userUid),
          where('email', '==', userEmail),
          where('email', '==', user.email || '')
        )
      );

      let lastAllowedWsKey = '';

      refs.workspaceMembers = onSnapshot(
        wmQuery,
        (snap) => {
          const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
          setWorkspaceMembers(list);
          setLocalCache('omni_workspace_members', list);

          const allowedWsIds = new Set<string>();
          list.forEach((m: any) => {
            const wsId = m.workspace_id || m.workspaceId;
            if (wsId && m.status !== 'inactive') {
              allowedWsIds.add(wsId);
            }
          });

          if (Array.isArray(user.workspaceIds)) {
            user.workspaceIds.forEach((id) => { if (id) allowedWsIds.add(id); });
          }
          if (user.defaultWorkspaceId) {
            allowedWsIds.add(user.defaultWorkspaceId);
          }
          if (allowedWsIds.size === 0) {
            allowedWsIds.add('ws_default');
          }

          const allowedWsArray = Array.from(allowedWsIds).slice(0, 30).sort();
          const nextAllowedWsKey = allowedWsArray.join(',');

          if (allowedWsArray.length > 0) {
            // Only recreate the workspaces listener when the sorted list of allowed workspace IDs actually changes
            if (nextAllowedWsKey !== lastAllowedWsKey || !refs.workspaces) {
              lastAllowedWsKey = nextAllowedWsKey;
              if (refs.workspaces) {
                refs.workspaces();
                refs.workspaces = null;
              }

              const wsQuery = query(
                collection(db, 'workspaces'),
                where(documentId(), 'in', allowedWsArray)
              );

              refs.workspaces = onSnapshot(
                wsQuery,
                (wsSnap) => {
                  const fetchedList = wsSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Workspace));
                  if (allowedWsIds.has('ws_default') && !fetchedList.some((w) => w.id === 'ws_default')) {
                    fetchedList.unshift(DEFAULT_WORKSPACE);
                  }
                  const finalWorkspaces = fetchedList.length > 0 ? fetchedList : [DEFAULT_WORKSPACE];
                  setWorkspaces(finalWorkspaces);
                  setLocalCache('omni_workspaces', finalWorkspaces);
                  setWorkspacesHydrated(true);
                },
                (error) => {
                  console.warn("Workspaces listener error (Quota/Offline):", error);
                  setWorkspaces(getLocalCache('omni_workspaces', [DEFAULT_WORKSPACE]));
                  setWorkspacesHydrated(true);
                }
              );
            }
          } else {
            lastAllowedWsKey = '';
            setWorkspaces([DEFAULT_WORKSPACE]);
            setWorkspacesHydrated(true);
          }
        },
        (error) => {
          console.warn("Workspace members listener error (Quota/Offline):", error);
          setWorkspaceMembers(getLocalCache('omni_workspace_members', []));
          setWorkspaces(getLocalCache('omni_workspaces', [DEFAULT_WORKSPACE]));
          setWorkspacesHydrated(true);
        }
      );
    }

    return () => {
      if (refs.workspaces) { refs.workspaces(); refs.workspaces = null; }
      if (refs.workspaceMembers) { refs.workspaceMembers(); refs.workspaceMembers = null; }
    };
  }, [authLoading, user?.uid, firebaseAuthUid, user?.email, user?.role, user?.is_super_admin, user?.defaultWorkspaceId, userWorkspaceIdsKey, realtimeSyncEnabled]);

  // 3. Operational Collections Listeners: strictly partitioned by settled activeWorkspaceId
  // Dependencies are stable primitives: [authLoading, workspaceSelectionSettled, user?.uid, firebaseAuthUid, activeWorkspaceId, realtimeSyncEnabled]
  // Eliminates boot attach-for-ws_default -> teardown -> re-attach churn and profile-update churn.
  useEffect(() => {
    const refs = activeUnsubscribersRef.current;

    // Clean up operational listeners first on workspace switch or disable
    if (refs.callLogs) { refs.callLogs(); refs.callLogs = null; }
    if (refs.companies) { refs.companies(); refs.companies = null; }
    if (refs.contacts) { refs.contacts(); refs.contacts = null; }
    if (refs.enquiries) { refs.enquiries(); refs.enquiries = null; }
    if (refs.invites) { refs.invites(); refs.invites = null; }
    if (refs.salespersons) { refs.salespersons(); refs.salespersons = null; }
    if (refs.projects) { refs.projects(); refs.projects = null; }

    if (authLoading || !workspaceSelectionSettled || !user?.uid || !firebaseAuthUid || !auth.currentUser || !realtimeSyncEnabled || !activeWorkspaceId) {
      return;
    }

    setCompaniesHydrated(false);
    const currentWsId = activeWorkspaceId;

    // Call Logs - Partitioned by active workspace (capped at 150 with NO orderBy to avoid composite indexes)
    const clQuery = query(collection(db, 'call_logs'), where('workspace_id', '==', currentWsId), limit(150));
    refs.callLogs = onSnapshot(clQuery, (snap) => {
      const cachedComp = getLocalCache<Company[]>('omni_companies', []);
      const removedIds = new Set<string>();
      snap.docChanges().forEach((change) => {
        if (change.type === 'removed') {
          removedIds.add(change.doc.id);
        }
      });
      const list = snap.docs.map((d) => normalizeCallLog({ id: d.id, ...d.data() }, currentWsId, cachedComp));
      setCallLogs((prev) => {
        const mergedById = new Map<string, CallLogEntry>();
        for (const existing of prev || []) {
          if (existing?.id && !removedIds.has(existing.id)) {
            mergedById.set(existing.id, existing);
          }
        }
        for (const incoming of list) {
          if (incoming?.id) {
            const old = mergedById.get(incoming.id);
            mergedById.set(incoming.id, old ? { ...old, ...incoming } : incoming);
          }
        }
        const clean = deduplicateList(Array.from(mergedById.values()), prev);
        setLocalCache('omni_call_logs', clean);
        return clean;
      });
    }, (error) => {
      console.warn("Call logs listener error (Quota/Offline):", error);
      const cachedComp = getLocalCache<Company[]>('omni_companies', []);
      setCallLogs(getLocalCache<CallLogEntry[]>('omni_call_logs', []).map((l) => normalizeCallLog(l, currentWsId, cachedComp)));
    });

    // Companies - Partitioned by active workspace
    const compQuery = query(collection(db, 'companies'), where('workspace_id', '==', currentWsId));
    refs.companies = onSnapshot(compQuery, (snap) => {
      const list = snap.docs.map((d) => normalizeCompany({ id: d.id, ...d.data() }, currentWsId));
      setCompanies((prev) => {
        const clean = deduplicateList(list, prev);
        setLocalCache('omni_companies', clean);
        return clean;
      });
      setCompaniesHydrated(true);
    }, (error) => {
      console.warn("Companies snapshot listener error (Quota/Offline):", error);
      setCompanies(getLocalCache<Company[]>('omni_companies', []).map((c) => normalizeCompany(c, currentWsId)));
      setCompaniesHydrated(true);
    });

    // Contacts - Partitioned by active workspace
    const ctQuery = query(collection(db, 'contacts'), where('workspace_id', '==', currentWsId));
    refs.contacts = onSnapshot(ctQuery, (snap) => {
      const list = snap.docs.map((d) => normalizeContact({ id: d.id, ...d.data() }, currentWsId));
      setContacts((prev) => {
        const clean = deduplicateList(list, prev);
        setLocalCache('omni_contacts', clean);
        return clean;
      });
    }, (error) => {
      console.warn("Contacts snapshot listener error (Quota/Offline):", error);
      setContacts(getLocalCache<Contact[]>('omni_contacts', []).map((c) => normalizeContact(c, currentWsId)));
    });

    // Enquiries - Partitioned by active workspace (sorted in-memory by sn to avoid composite indexes)
    const enqQuery = query(collection(db, 'enquiries'), where('workspace_id', '==', currentWsId));
    refs.enquiries = onSnapshot(enqQuery, (snap) => {
      const list = snap.docs.map((d) => normalizeEnquiry({ id: d.id, ...d.data() }, currentWsId));

      list.sort((a, b) => (a.sn || 0) - (b.sn || 0));
      setEnquiries((prev) => {
        const clean = deduplicateList(list, prev);
        setLocalCache('omni_enquiries', clean);
        return clean;
      });
    }, (error) => {
      console.warn("Enquiries snapshot listener error (Quota/Offline):", error);
      setEnquiries(getLocalCache<Enquiry[]>('omni_enquiries', INITIAL_ENQUIRIES).map((e) => normalizeEnquiry(e, currentWsId)));
    });

    // Invites — One-time fetch with 12-hour TTL guard (honors timestamp even when cachedInvites.length === 0)
    const STATIC_TTL_MS = 12 * 60 * 60 * 1000;
    const cachedInvites = getLocalCache<Invite[]>('omni_invites', []);
    const lastInvitesFetch = parseInt(localStorage.getItem('omni_invites_fetched_at') || '0', 10);
    if (lastInvitesFetch > 0 && Date.now() - lastInvitesFetch < STATIC_TTL_MS) {
      setInvites(cachedInvites);
    } else {
      safeGetDocs('invites')
        .then((snap) => {
          if (snap) {
            const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Invite));
            setInvites(list);
            setLocalCache('omni_invites', list);
            try {
              localStorage.setItem('omni_invites_fetched_at', String(Date.now()));
            } catch (_) {}
          }
        })
        .catch((error) => {
          console.warn("Invites fetch notice (Quota/Offline):", error);
          setInvites(cachedInvites);
        });
    }

    // Salespersons — One-time fetch with 12-hour TTL guard (honors timestamp even when cachedSalespersons.length === 0)
    const cachedSalespersons = getLocalCache<Salesperson[]>('omni_salespersons', []);
    const lastSpFetch = parseInt(localStorage.getItem('omni_salespersons_fetched_at') || '0', 10);
    if (lastSpFetch > 0 && Date.now() - lastSpFetch < STATIC_TTL_MS) {
      setSalespersons(cachedSalespersons.length > 0 ? cachedSalespersons : INITIAL_SALESPERSONS);
      setSalespersonsHydrated(true);
    } else {
      safeGetDocs('salespersons')
        .then((snap) => {
          if (snap) {
            const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Salesperson));
            setSalespersons(list);
            setLocalCache('omni_salespersons', list);
            try {
              localStorage.setItem('omni_salespersons_fetched_at', String(Date.now()));
            } catch (_) {}
          }
          setSalespersonsHydrated(true);
        })
        .catch((error) => {
          console.warn("Salespersons fetch notice (Quota/Offline):", error);
          setSalespersons(cachedSalespersons.length > 0 ? cachedSalespersons : INITIAL_SALESPERSONS);
          setSalespersonsHydrated(true);
        });
    }

    // Projects - Partitioned by active workspace
    const prjQuery = query(collection(db, 'projects'), where('workspace_id', '==', currentWsId));
    refs.projects = onSnapshot(prjQuery, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Project));
      list.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
      setProjects((prev) => {
        const clean = deduplicateList(list, prev);
        setLocalCache('omni_projects', clean);
        return clean;
      });
    }, (error) => {
      console.warn("Projects snapshot listener error (Quota/Offline):", error);
      setProjects(getLocalCache<Project[]>('omni_projects', []));
    });

    return () => {
      if (refs.callLogs) { refs.callLogs(); refs.callLogs = null; }
      if (refs.companies) { refs.companies(); refs.companies = null; }
      if (refs.contacts) { refs.contacts(); refs.contacts = null; }
      if (refs.enquiries) { refs.enquiries(); refs.enquiries = null; }
      if (refs.invites) { refs.invites(); refs.invites = null; }
      if (refs.salespersons) { refs.salespersons(); refs.salespersons = null; }
      if (refs.projects) { refs.projects(); refs.projects = null; }
    };
  }, [authLoading, workspaceSelectionSettled, user?.uid, firebaseAuthUid, activeWorkspaceId, realtimeSyncEnabled]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center space-y-4">
        <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-mono text-slate-500 uppercase tracking-widest">
          Synchronizing {BRAND_CONFIG.shortName} Cloud Node...
        </span>
      </div>
    );
  }

  if (!user) {
    return <Login onLoginSuccess={(profile) => setUser(profile)} />;
  }

  // Calculate next S/N for registration
  const nextSn = workspaceEnquiries.length > 0 ? workspaceEnquiries.reduce((max, e) => Math.max(max, e.sn || 0), 1000) + 1 : 1001;

  const selectedEnquiry = enquiries.find((e) => e.id === selectedEnquiryId);

  // Individual deletion
  const handleDeleteEnquiry = async (id: string) => {
    if (!id || typeof id !== 'string' || id.trim() === '') {
      console.warn('[handleDeleteEnquiry] Invalid or empty enquiry ID provided for deletion:', id);
      return;
    }
    const cleanId = id.trim();
    const enqToDelete = enquiries.find((e) => e.id === cleanId);

    // Active project guard: block deletion if linked to an active non-deleted project
    if (enqToDelete?.project_id) {
      const linkedProject = projects.find((p) => !p.is_deleted && (p.id === enqToDelete.project_id || p.enquiry_id === cleanId));
      const isCancelled = linkedProject ? linkedProject.status === 'Cancelled' : true;
      if (!isCancelled) {
        const errorMsg = `Cannot delete Proposal #${enqToDelete.sn}: An active project is linked. Please cancel the project first.`;
        if (triggerToast) {
          triggerToast(errorMsg, 'error');
        } else {
          setToast({ id: Date.now().toString(), message: errorMsg, type: 'error' });
        }
        return;
      }
    }

    try {
      // Auto-release any active warehouse stock reservations before soft-deleting
      if (enqToDelete && (enqToDelete.stock_reserved || (enqToDelete.line_items && enqToDelete.line_items.some(it => it.product_id)))) {
        try {
          await releaseEnquiryStock(enqToDelete, user);
        } catch (stockErr) {
          console.warn('[handleDeleteEnquiry] Failed auto-releasing stock reservations on deletion:', stockErr);
        }
      }

      // 1. Immediately update local state and local cache for instant UI feedback
      setEnquiries((prev) => {
        const next = prev.map((e) => e.id === cleanId ? {
          ...e,
          is_deleted: true,
          deleted_at: new Date().toISOString(),
          deleted_by_uid: user?.uid,
          deleted_by_name: user?.full_name || user?.username || 'Unknown'
        } : e);
        setLocalCache('omni_enquiries', next);
        return next;
      });

      if (selectedEnquiryId === cleanId) {
        setSelectedEnquiryId(null);
      }

      // 2. Perform Firestore document soft deletion
      try {
        await safeUpdateDoc('enquiries', cleanId, {
          is_deleted: true,
          deleted_at: new Date().toISOString(),
          deleted_by_uid: user?.uid,
          deleted_by_name: user?.full_name || user?.username || 'Unknown'
        });
      } catch (err) {
        console.warn(`[handleDeleteEnquiry] Firestore soft delete returned false for enquiry ${cleanId}.`);
      }

      // 3. Record Audit Log
      if (user && enqToDelete) {
        try {
          await recordAuditLog({
            document_id: cleanId,
            entity_type: 'enquiry',
            entity_title: `Enquiry #${enqToDelete.sn}`,
            action: 'delete',
            user: user,
            before: enqToDelete,
            details: `Deleted Enquiry #${enqToDelete.sn} (${enqToDelete.quote_ref_no || 'No Ref'})`
          });
        } catch (auditErr) {
          console.warn('[handleDeleteEnquiry] Audit log error on deletion:', auditErr);
        }
      }

      // 4. Self-healing sequence rollback: Reconcile workspace counters down to remaining active ceilings
      const targetWsId = enqToDelete?.workspace_id || (enqToDelete as any)?.workspaceId || activeWorkspace?.id;
      if (targetWsId) {
        try {
          const updatedEnquiries = enquiries.map((e) => e.id === cleanId ? { ...e, is_deleted: true } : e);
          await healWorkspaceCounters(targetWsId, updatedEnquiries);
        } catch (healErr) {
          console.warn('[handleDeleteEnquiry] Non-critical counter healing failed:', healErr);
        }
      }

      // 5. S/N numbers are immutable on deletion: deleting an enquiry never modifies or re-sequences other records
      setToast({ message: `Enquiry #${enqToDelete?.sn || ''} successfully deleted`, type: 'info' });
    } catch (error) {
      console.error('[handleDeleteEnquiry] Error during enquiry deletion:', error);
    }
  };

  // Bulk deletion
  const handleBulkDeleteEnquiries = async (ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const validIds = ids.filter((i) => i && typeof i === 'string' && i.trim() !== '').map((i) => i.trim());
    if (validIds.length === 0) return;

    try {
      // 1. Immediately update local state & local cache
      setEnquiries((prev) => {
        const next = prev.map((e) => validIds.includes(e.id) ? {
          ...e,
          is_deleted: true,
          deleted_at: new Date().toISOString(),
          deleted_by_uid: user?.uid,
          deleted_by_name: user?.full_name || user?.username || 'Unknown'
        } : e);
        setLocalCache('omni_enquiries', next);
        return next;
      });
      setSelectedEnquiryId(null);

      // 2. Perform Firestore soft deletes
      try {
        const batch = writeBatch(db);
        validIds.forEach((id) => {
          if (!id.startsWith('local_') && !id.startsWith('temp_')) {
            batch.update(doc(db, 'enquiries', id), {
              is_deleted: true,
              deleted_at: new Date().toISOString(),
              deleted_by_uid: user?.uid || null,
              deleted_by_name: user?.full_name || user?.username || 'Unknown'
            });
          }
        });
        await batch.commit();
      } catch (batchErr) {
        console.warn('[handleBulkDeleteEnquiries] Batch soft-delete failed, falling back to safeUpdateDoc loop:', batchErr);
        for (const id of validIds) {
          await safeUpdateDoc('enquiries', id, {
            is_deleted: true,
            deleted_at: new Date().toISOString(),
            deleted_by_uid: user?.uid || null,
            deleted_by_name: user?.full_name || user?.username || 'Unknown'
          });
        }
      }

      // 3. Self-healing sequence rollback: Reconcile workspace counters down to remaining active ceilings
      if (activeWorkspace?.id) {
        try {
          const updatedEnquiries = enquiries.map((e) => validIds.includes(e.id) ? { ...e, is_deleted: true } : e);
          await healWorkspaceCounters(activeWorkspace.id, updatedEnquiries);
        } catch (healErr) {
          console.warn('[handleBulkDeleteEnquiries] Non-critical counter healing failed:', healErr);
        }
      }

      // 4. S/N numbers are immutable on deletion: deleting enquiries never modifies or re-sequences other records
      setToast({ message: `Successfully deleted ${validIds.length} enquiries`, type: 'info' });
    } catch (error) {
      console.error('[handleBulkDeleteEnquiries] Error bulk deleting enquiries:', error);
    }
  };

  return (
    <EntityEditContext.Provider
      value={{
        openEditCompany: handleGlobalEditCompany,
        openEditContact: handleGlobalEditContact
      }}
    >
      <ActivityLauncherProvider
        isActivityDrawerOpen={isActivityDrawerOpen}
        setIsActivityDrawerOpen={setIsActivityDrawerOpen}
        activityDrawerContext={activityDrawerContext}
        setActivityDrawerContext={setActivityDrawerContext}
        companies={visibleCompanies}
        contacts={contacts}
      >
      <div className="flex bg-slate-50 text-slate-900 h-screen overflow-hidden">
      {/* Sidebar Navigation */}
      <Sidebar
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        user={user}
        workspaces={visibleWorkspaces}
        activeWorkspace={activeWorkspace}
        onSelectWorkspace={setActiveWorkspaceId}
        onOpenWorkspaceManager={() => setShowWorkspaceModal(true)}
        onOpenTrashBin={() => setShowTrashBinModal(true)}
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
      />

      {/* Main Panel Area */}
      <main className="flex-1 h-screen overflow-hidden flex flex-col">
        {/* Top Header Bar with Cloud Sync Hub */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between z-20 shadow-xs shrink-0">
          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(true)}
              className="md:hidden p-1.5 -ml-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition cursor-pointer"
              title="Open Navigation Menu"
              aria-label="Open Navigation Menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 font-mono flex items-center gap-1.5 flex-wrap">
              <span>Workspace</span>
              <span>/</span>
              {(() => {
                const style = getWorkspaceBadgeStyle(activeWorkspace?.id, activeWorkspace?.name);
                return (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-xs font-semibold font-sans tracking-normal shadow-2xs ${style.bg}`}
                    title={`Active Workspace: ${activeWorkspace?.name || 'Workspace'}`}
                  >
                    <span className={`h-2 w-2 rounded-full ${style.dot} shrink-0`} />
                    <span className="truncate max-w-[180px] font-bold">{activeWorkspace?.name || 'Main Workspace'}</span>
                  </span>
                );
              })()}
              <span>/</span>
              <span className="text-slate-900 font-sans">
                {currentTab === 'dashboard'
                  ? 'Dashboard'
                  : currentTab === 'call_log'
                  ? 'Call Center & Logs'
                  : currentTab === 'enquiries'
                  ? 'Enquiries & Quotes'
                  : currentTab === 'projects'
                  ? 'Projects / Operations'
                  : currentTab === 'procurement'
                  ? 'Procurement & Payables'
                  : currentTab === 'companies'
                  ? 'Companies & Contacts'
                  : currentTab === 'salespersons'
                  ? 'Team Roster'
                  : currentTab === 'products'
                  ? 'Products Catalog'
                  : currentTab === 'settings'
                  ? 'Settings & System'
                  : currentTab.replace('_', ' ')}
              </span>
            </span>
          </div>

          <div className="flex items-center space-x-3">
            <button
              onClick={() => {
                setActivityDrawerContext({});
                setIsActivityDrawerOpen(true);
              }}
              className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold transition flex items-center space-x-1.5 shadow-xs cursor-pointer"
              title="Log Quick Activity (Call, WhatsApp, Meeting, Site Visit)"
            >
              <Clock className="w-4 h-4" />
              <span className="hidden sm:inline">Log Activity</span>
            </button>

            <button
              onClick={() => setShowUserProfileModal(true)}
              className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-800 rounded-xl text-xs font-bold transition flex items-center space-x-1.5 shadow-2xs cursor-pointer"
              title="Edit Profile & Initials"
            >
              <div className="w-5 h-5 rounded-lg bg-blue-600 text-white font-mono text-[10px] font-bold flex items-center justify-center">
                {user?.initials || (user?.username || user?.full_name || user?.email || 'OU').substring(0, 2).toUpperCase()}
              </div>
              <span className="hidden sm:inline font-sans">{user?.full_name || user?.username || user?.email || 'User'}</span>
            </button>

            {/* 1-Click Live Sync Quota Guard Badge (Super Admins & Embedded Preview only) */}
            {(isSuperAdmin(user) || (typeof window !== 'undefined' && window.self !== window.top)) && (
              <button
                type="button"
                onClick={() => {
                  setRealtimeSyncEnabled((prev) => {
                    const next = !prev;
                    try {
                      localStorage.setItem('omni_realtime_sync', next ? 'true' : 'false');
                      sessionStorage.setItem('omni_iframe_explicit_live_sync', next ? 'true' : 'false');
                    } catch (_) {}
                    if (next) {
                      setIsIdlePaused(false);
                      triggerToast('Real-time sync enabled', 'success');
                    } else {
                      triggerToast('Real-time sync paused (quota protected)', 'info');
                    }
                    return next;
                  });
                }}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 border shadow-2xs cursor-pointer ${
                  realtimeSyncEnabled
                    ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-300'
                    : 'bg-amber-50 hover:bg-amber-100 text-amber-800 border-amber-300'
                }`}
                title={
                  realtimeSyncEnabled
                    ? 'Click to Pause Live Firestore Listeners (Saves Quota while testing in Preview)'
                    : 'Click to Resume Live Firestore Listeners'
                }
              >
                <span className={`w-2 h-2 rounded-full shrink-0 ${realtimeSyncEnabled ? 'bg-emerald-500' : 'bg-amber-500 animate-pulse'}`} />
                <span className="hidden sm:inline font-mono text-[11px]">
                  {realtimeSyncEnabled ? 'Live Sync: ON' : 'Live Sync: Paused'}
                </span>
              </button>
            )}

            <Suspense fallback={null}>
              <CloudSyncHub
                companies={backupScopedCompanies}
                contacts={backupScopedContacts}
                enquiries={backupScopedEnquiries}
                callLogs={backupScopedCallLogs}
                auditLogs={workspaceAuditLogs}
                products={backupScopedProducts}
                salespersons={backupScopedSalespersons}
                projects={backupScopedProjects}
                enquirySources={enquirySources}
                productCategories={workspaceProductCategories}
                units={units}
                user={user}
                activeWorkspace={activeWorkspace}
                setCompanies={setCompanies}
                setContacts={setContacts}
                setEnquiries={setEnquiries}
                setCallLogs={setCallLogs}
                setAuditLogs={setAuditLogs}
                setProducts={setProducts}
                setSalespersons={setSalespersons}
                setEnquirySources={setEnquirySources}
                setProductCategories={setProductCategories}
                setUnits={setUnits}
                realtimeSyncEnabled={realtimeSyncEnabled}
                setRealtimeSyncEnabled={setRealtimeSyncEnabled}
                showToast={triggerToast}
              />
            </Suspense>
          </div>
        </header>

        {/* Subtle Live Sync Auto-Paused Pill / Banner */}
        {isIdlePaused && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-900 flex items-center justify-between shadow-2xs z-30 animate-in fade-in duration-150">
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse shrink-0" />
              <span className="font-medium">
                ⚡ <strong>Live Sync Paused</strong> to save Firestore read quota while tab was backgrounded/idle.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsIdlePaused(false);
                setRealtimeSyncEnabled(true);
                try {
                  localStorage.setItem('omni_realtime_sync', 'true');
                } catch (_) {}
                triggerToast('Resumed live real-time sync', 'success');
              }}
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-[11px] font-bold shadow-2xs transition cursor-pointer shrink-0"
            >
              Click to Resume
            </button>
          </div>
        )}

        <div className="flex-1 overflow-y-auto overflow-x-hidden">
          {currentTab === 'dashboard' && (
            <Dashboard
              key={activeWorkspace.id}
              enquiries={visibleEnquiries}
              companies={workspaceCompanies}
              contacts={workspaceContacts || contacts}
              salespersons={workspaceSalespersons}
              callLogs={workspaceCallLogs}
              setCallLogs={setCallLogs}
              setCompanies={setCompanies}
              setContacts={setContacts}
              callStatuses={callStatuses}
              callOutcomes={callOutcomes}
              callPurposes={callPurposes}
              triggerToast={triggerToast}
              onSelectEnquiry={setSelectedEnquiryId}
              user={user}
              activeWorkspace={activeWorkspace}
              products={workspaceProducts}
              projects={workspaceProjects}
              onAddEnquiry={() => {
                setEnquiryToEdit(null);
                setShowEnquiryForm(true);
              }}
              onOpenCompany360={(companyId) => setSelected360CompanyId(companyId)}
              onLaunchProcurement={handleLaunchProcurement}
              onOpenActivityDrawer={(ctx) => {
                setActivityDrawerContext(ctx || {});
                setIsActivityDrawerOpen(true);
              }}
              onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
              onNavigate={(targetTab: string) => {
                if (targetTab === 'call_center' || targetTab === 'calls' || targetTab === 'call_logs' || targetTab === 'call_log') {
                  setCurrentTab('call_log');
                } else {
                  setCurrentTab(targetTab);
                }
              }}
            />
          )}

          <Suspense fallback={<TabLoadingFallback />}>
            {currentTab === 'call_log' && (
              <CallLogManager
                key={activeWorkspace.id}
                activeWorkspace={activeWorkspace}
                callLogs={visibleCallLogs}
                companies={workspaceCompanies}
                contacts={workspaceContacts}
                enquiries={visibleEnquiries}
                salespersons={workspaceSalespersons}
                user={user}
                triggerToast={triggerToast}
                initialSubTab="log"
                setCallLogs={setCallLogs}
                setCompanies={setCompanies}
                setContacts={setContacts}
                callStatuses={callStatuses}
                callOutcomes={callOutcomes}
                callPurposes={callPurposes}
                setCallStatuses={setCallStatuses}
                setCallOutcomes={setCallOutcomes}
                setCallPurposes={setCallPurposes}
                setEnquiries={setEnquiries}
                companyRelationships={companyRelationships}
                industryTypes={industryTypes}
                companyTemperatures={companyTemperatures}
                onEditCompany={handleEditCompanyFrom360}
                onOpenCompany360={(companyId) => setSelected360CompanyId(companyId)}
                onOpenActivityDrawer={(ctx) => {
                  setActivityDrawerContext(ctx || {});
                  setIsActivityDrawerOpen(true);
                }}
                onInitiateActivity={initiateActivity}
                onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
              />
            )}


        {currentTab === 'enquiries' && (
          <EnquiryList
            key={activeWorkspace.id}
            enquiries={visibleEnquiries}
            occupiedWorkspaceSns={occupiedWorkspaceSns}
            setEnquiries={setEnquiries}
            companies={workspaceCompanies}
            setCompanies={setCompanies}
            contacts={workspaceContacts}
            salespersons={workspaceSalespersons}
            projects={workspaceProjects}
            setProjects={setProjects}
            onSelectEnquiry={setSelectedEnquiryId}
            onAddEnquiry={() => {
              setEnquiryToEdit(null);
              setShowEnquiryForm(true);
            }}
            onEditEnquiry={(enq) => {
              setEnquiryToEdit(enq);
              setShowEnquiryForm(true);
            }}
            onDeleteEnquiry={handleDeleteEnquiry}
            onBulkDeleteEnquiries={handleBulkDeleteEnquiries}
            user={user}
            activeWorkspace={activeWorkspace}
            triggerToast={triggerToast}
            onOpenCompany360={(companyId) => setSelected360CompanyId(companyId)}
            onOpenActivityDrawer={(context) => {
              setActivityDrawerContext(context);
              setIsActivityDrawerOpen(true);
            }}
            onInitiateActivity={initiateActivity}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onStockUpdated={refreshProducts}
          />
        )}

        {currentTab === 'projects' && (
          <ProjectRegistry
            key={activeWorkspace.id}
            projects={workspaceProjects}
            setProjects={setProjects}
            enquiries={workspaceEnquiries}
            setEnquiries={setEnquiries}
            salespersons={workspaceSalespersons}
            workspaceMembers={workspaceMembers}
            products={workspaceProducts}
            setProducts={setProducts}
            activeWorkspace={activeWorkspace}
            user={user}
            triggerToast={triggerToast}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            initialProjectId={activeProjectId}
            onClearInitialProject={() => setActiveProjectId(null)}
            onStockUpdated={refreshProducts}
            onSelectEnquiry={(enqId) => setSelectedEnquiryId(enqId)}
          />
        )}

        {currentTab === 'companies' && (
          <CompanyModal
            key={activeWorkspace.id}
            companies={workspaceCompanies}
            contacts={workspaceContacts}
            enquiries={visibleEnquiries}
            callLogs={workspaceCallLogs}
            salespersons={workspaceSalespersons}
            onSelectEnquiry={setSelectedEnquiryId}
            user={user}
            setCompanies={setCompanies}
            setContacts={setContacts}
            setEnquiries={setEnquiries}
            setSalespersons={setSalespersons}
            setCallLogs={setCallLogs}
            activeWorkspace={activeWorkspace}
            companyRelationships={companyRelationships}
            industryTypes={industryTypes}
            companyTemperatures={companyTemperatures}
            onOpenCompany360={(companyId) => setSelected360CompanyId(companyId)}
            initialSelectedCompanyId={companyEditContext?.id}
            initialOpenEdit={companyEditContext?.openEdit}
            companyEditTrigger={companyEditContext?.timestamp}
            onClearCompanyEditContext={() => setCompanyEditContext(null)}
            onOpenActivityDrawer={(context) => {
              setActivityDrawerContext(context);
              setIsActivityDrawerOpen(true);
            }}
            onInitiateActivity={initiateActivity}
            onLaunchProcurement={handleLaunchProcurement}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            triggerToast={triggerToast}
          />
        )}

        {currentTab === 'salespersons' && (
          <SalespersonProfiles
            key={activeWorkspace.id}
            salespersons={workspaceSalespersons}
            workspaceMembers={workspaceMembers}
            enquiries={visibleEnquiries}
            companies={workspaceCompanies}
            onSelectEnquiry={setSelectedEnquiryId}
            setSalespersons={setSalespersons}
            setEnquiries={setEnquiries}
            callLogs={workspaceCallLogs}
            setCallLogs={setCallLogs}
            activeWorkspace={activeWorkspace}
            currentUser={user}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onDeduplicateSalespersons={() => deduplicateWorkspaceSalespersons(false)}
          />
        )}

        {currentTab === 'procurement' && (
          <ProcurementPayablesHub
            key={activeWorkspace.id}
            activeWorkspace={activeWorkspace}
            user={user}
            companies={workspaceCompanies}
            products={workspaceProducts}
            setProducts={setProducts}
            enquiries={visibleEnquiries}
            projects={workspaceProjects}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onSelectEnquiry={(enqId) => setSelectedEnquiryId(enqId)}
            onOpenCompany360={(companyId) => setSelected360CompanyId(companyId)}
            launchContext={procurementLaunchContext}
            onClearLaunchContext={() => setProcurementLaunchContext(null)}
            triggerToast={triggerToast}
          />
        )}

        {currentTab === 'products' && (
          <ProductManager 
            key={activeWorkspace.id}
            products={workspaceProducts} 
            productCategories={workspaceProductCategories.map(c => c.name)}
            units={units.map(u => u.name)}
            user={user} 
            setProducts={setProducts}
            setProductCategories={setProductCategories}
            setUnits={setUnits}
            activeWorkspace={activeWorkspace}
            setWorkspaces={setWorkspaces}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onOpenProcurement={() => setCurrentTab('procurement')}
            companies={workspaceCompanies}
            triggerToast={triggerToast}
          />
        )}

        {(currentTab === 'settings' || currentTab === 'invites' || currentTab === 'docs-hub') && (
          <SettingsHub
            key={activeWorkspace.id}
            user={user}
            activeWorkspace={activeWorkspace}
            enquirySources={enquirySources}
            productCategories={workspaceProductCategories}
            units={units}
            callStatuses={callStatuses}
            callOutcomes={callOutcomes}
            callPurposes={callPurposes}
            companyRelationships={companyRelationships}
            industryTypes={industryTypes}
            companyTemperatures={companyTemperatures}
            enquiries={workspaceEnquiries}
            products={workspaceProducts}
            companies={workspaceCompanies}
            contacts={workspaceContacts}
            salespersons={workspaceSalespersons}
            projects={backupScopedProjects}
            invites={invites}
            callLogs={backupScopedCallLogs}
            auditLogs={workspaceAuditLogs}
            setEnquirySources={setEnquirySources}
            setProductCategories={setProductCategories}
            setUnits={setUnits}
            setCallStatuses={setCallStatuses}
            setCallOutcomes={setCallOutcomes}
            setCallPurposes={setCallPurposes}
            setCompanyRelationships={setCompanyRelationships}
            setIndustryTypes={setIndustryTypes}
            setCompanyTemperatures={setCompanyTemperatures}
            setEnquiries={setEnquiries}
            setProducts={setProducts}
            setCompanies={setCompanies}
            setContacts={setContacts}
            setSalespersons={setSalespersons}
            setInvites={setInvites}
            setCallLogs={setCallLogs}
            setAuditLogs={setAuditLogs}
            realtimeSyncEnabled={realtimeSyncEnabled}
            setRealtimeSyncEnabled={setRealtimeSyncEnabled}
            dataVisibilityScope={dataVisibilityScope}
            setDataVisibilityScope={setDataVisibilityScope}
            allowUserSalespersonSelection={allowUserSalespersonSelection}
            setAllowUserSalespersonSelection={setAllowUserSalespersonSelection}
            triggerToast={triggerToast}
            workspaces={visibleWorkspaces}
            setWorkspaces={setWorkspaces}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          />
        )}
          </Suspense>
        </div>
      </main>

      {/* Slide-over Enquiry Details Inspection */}
      {selectedEnquiry && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <EnquiryDetail
            enquiry={selectedEnquiry}
            activeWorkspace={activeWorkspace}
            activeWorkspaceId={activeWorkspace?.id}
            companies={workspaceCompanies}
            setCompanies={setCompanies}
            contacts={workspaceContacts}
            salespersons={workspaceSalespersons}
            products={workspaceProducts}
            setProducts={setProducts}
            productCategories={workspaceProductCategories.map(c => c.name)}
            units={units.map(u => u.name)}
            setProductCategories={setProductCategories}
            auditLogs={auditLogs}
            user={user}
            enquiries={visibleEnquiries} // Pass enquiries list to EnquiryDetail so it can show linked revisions!
            projects={workspaceProjects}
            setEnquiries={setEnquiries}
            onUpdateEnquiry={(updated) =>
              setEnquiries((prev) =>
                prev.map((e) => (e.id === updated.id ? normalizeEnquiry(updated, activeWorkspace.id) : e))
              )
            }
            onClose={() => setSelectedEnquiryId(null)}
            onNavigateToProject={handleNavigateToProject}
            onDeleteEnquiry={handleDeleteEnquiry}
            onEditEnquiry={(enq) => {
              setEnquiryToEdit(enq);
              setShowEnquiryForm(true);
            }}
            onOpenActivityDrawer={(context) => {
              setActivityDrawerContext(context);
              setIsActivityDrawerOpen(true);
            }}
            onInitiateActivity={initiateActivity}
            onStockUpdated={refreshProducts}
            triggerToast={triggerToast}
            autoOpenStudio={Boolean(selectedEnquiry.id && selectedEnquiry.id === autoOpenStudioForEnquiryId)}
            onAutoOpenStudioConsumed={() => setAutoOpenStudioForEnquiryId(null)}
          />
        </Suspense>
      )}

      {/* 360° Company View Modal */}
      {selected360CompanyId && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <Company360Modal
            companyId={selected360CompanyId}
            companies={workspaceCompanies}
            setCompanies={setCompanies}
            contacts={workspaceContacts}
            salespersons={workspaceSalespersons}
            enquiries={workspaceEnquiries}
            callLogs={workspaceCallLogs}
            user={user}
            activeWorkspace={activeWorkspace}
            zIndexClass={isCompany360ElevatedAboveActivity && isActivityDrawerOpen ? Z_ELEVATED_DRAWER : Z_DRAWER}
            escapePriority={isCompany360ElevatedAboveActivity && isActivityDrawerOpen ? ESCAPE_PRIORITY_ELEVATED_DRAWER : ESCAPE_PRIORITY_DRAWER}
            onClose={() => {
              setSelected360CompanyId(null);
              setIsCompany360ElevatedAboveActivity(false);
            }}
            onOpenActivityDrawer={(context) => {
              setActivityDrawerContext(context);
              setIsActivityDrawerOpen(true);
            }}
            onInitiateActivity={initiateActivity}
            onOpenEnquiry={(enquiryId) => setSelectedEnquiryId(enquiryId)}
            onEditCompany={handleEditCompanyFrom360}
            onLaunchProcurement={handleLaunchProcurement}
          />
        </Suspense>
      )}

      {/* Full form entry for Add/Edit Enquiry */}
      {showEnquiryForm && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <EnquiryForm
            enquiries={workspaceEnquiries}
            companies={workspaceCompanies}
            contacts={workspaceContacts}
            salespersons={workspaceSalespersons}
            products={workspaceProducts}
            setProducts={setProducts}
            enquirySources={enquirySources.map(s => s.name)}
            productCategories={workspaceProductCategories.map(c => c.name)}
            units={units.map(u => u.name)}
            enquiryToEdit={enquiryToEdit}
            onClose={() => setShowEnquiryForm(false)}
            onSaveAndOpenStudio={(savedEnq) => {
              setShowEnquiryForm(false);
              if (savedEnq?.id) {
                setSelectedEnquiryId(savedEnq.id);
                setAutoOpenStudioForEnquiryId(savedEnq.id);
              }
            }}
            user={user}
            nextSn={nextSn}
            triggerToast={triggerToast}
            setEnquiries={setEnquiries}
            setCompanies={setCompanies}
            setContacts={setContacts}
            setAuditLogs={setAuditLogs}
            setProductCategories={setProductCategories}
            setEnquirySources={setEnquirySources}
            setUnits={setUnits}
            setSalespersons={setSalespersons}
            activeWorkspace={activeWorkspace}
            allowUserSalespersonSelection={allowUserSalespersonSelection}
          />
        </Suspense>
      )}

      {/* Workspace Manager Modal */}
      <WorkspaceManagerModal
        isOpen={showWorkspaceModal}
        onClose={() => setShowWorkspaceModal(false)}
        workspaces={visibleWorkspaces}
        activeWorkspaceId={activeWorkspaceId}
        onSelectWorkspace={(id) => {
          setActiveWorkspaceId(id);
          setShowWorkspaceModal(false);
        }}
        onWorkspacesChange={setWorkspaces}
        currentUser={user}
        onProfileUpdated={(updated) => setUser(updated)}
        triggerToast={triggerToast}
      />

      {/* Global Toast Notification Viewport (Portal-Mounted above all drawers, modals & lightboxes) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className={`fixed bottom-6 right-6 ${Z_TOAST} pointer-events-none max-w-sm w-[calc(100vw-3rem)] font-sans print:hidden`}
          >
            <AnimatePresence>
              {toast && (
                <motion.div
                  key={toast.id}
                  initial={{ opacity: 0, y: 50, scale: 0.95 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 20, scale: 0.95 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                  className="pointer-events-auto flex items-center p-4 rounded-xl shadow-lg border bg-white border-slate-100 w-full font-sans"
                >
                  <div className="flex items-start space-x-3 w-full">
                    {toast.type === 'success' && (
                      <div className="flex-shrink-0 p-1 bg-emerald-50 text-emerald-600 rounded-lg">
                        <CheckCircle2 className="w-5 h-5" />
                      </div>
                    )}
                    {toast.type === 'error' && (
                      <div className="flex-shrink-0 p-1 bg-red-50 text-red-600 rounded-lg">
                        <AlertCircle className="w-5 h-5" />
                      </div>
                    )}
                    {toast.type === 'info' && (
                      <div className="flex-shrink-0 p-1 bg-blue-50 text-blue-600 rounded-lg">
                        <Info className="w-5 h-5" />
                      </div>
                    )}

                    <div className="flex-1 min-w-0 pt-0.5">
                      <p className="text-sm font-semibold text-slate-800">
                        {toast.type === 'success' ? 'Success' : toast.type === 'error' ? 'Error' : 'Notice'}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5 font-medium leading-relaxed">
                        {toast.message}
                      </p>
                    </div>

                    <button
                      onClick={() => setToast(null)}
                      className="flex-shrink-0 text-slate-400 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-50 transition cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>,
          document.body
        )}

      {/* User Profile & Onboarding Modal */}
      {user && (
        <UserProfileModal
          isOpen={showUserProfileModal || (!user.profileCompleted && !user.full_name)}
          onClose={() => setShowUserProfileModal(false)}
          currentUser={user}
          onProfileUpdated={(updated) => {
            setUser(updated);
            setLocalCache(`omni_user_${updated.uid}`, updated);
            localStorage.setItem('omni_local_user', JSON.stringify(updated));
          }}
          isMandatoryOnboarding={!user.profileCompleted && !user.full_name}
          salespersons={salespersons}
          setSalespersons={setSalespersons}
          activeWorkspaceId={activeWorkspace.id}
        />
      )}

      {/* Recycle Bin & Data Recovery Modal */}
      {showTrashBinModal && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <TrashBinModal
            isOpen={showTrashBinModal}
            onClose={() => setShowTrashBinModal(false)}
            currentUser={user}
            enquiries={enquiries}
            companies={companies}
            contacts={contacts}
            products={products}
            callLogs={callLogs}
            projects={projects}
            setProjects={setProjects}
            setEnquiries={setEnquiries}
            activeWorkspaceId={activeWorkspace?.id}
            activeWorkspace={activeWorkspace}
            triggerToast={triggerToast}
            onRefreshData={async () => {
              // Re-sync local cache repositories
              try {
                const [localEnqs, localComps, localCts, localProds, localLogs] = await Promise.all([
                  EnquiryRepository.getAllLocal(),
                  CompanyRepository.getCompaniesLocal(),
                  CompanyRepository.getContactsLocal(),
                  MetadataRepository.fetchProductsOnce(activeWorkspace?.id || activeWorkspaceId || 'ws_default'),
                  CallLogRepository.getAllLocal()
                ]);
                setEnquiries(localEnqs);
                setCompanies(localComps);
                setContacts(localCts);
                setProducts(localProds);
                setCallLogs(localLogs);
              } catch (e) {
                console.warn('Refresh data failed:', e);
              }
            }}
          />
        </Suspense>
      )}

      {/* Quick Activity Drawer */}
      {isActivityDrawerOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <QuickActivityDrawer
            isOpen={isActivityDrawerOpen}
            onClose={() => {
              setIsActivityDrawerOpen(false);
              setIsCompany360ElevatedAboveActivity(false);
            }}
            drawerMode={activityDrawerContext.drawerMode || (activityDrawerContext.existingLog || activityDrawerContext.logToEdit ? 'edit' : undefined)}
            existingLog={activityDrawerContext.existingLog || activityDrawerContext.logToEdit}
            logToEdit={activityDrawerContext.logToEdit || activityDrawerContext.existingLog}
            targetTaskId={activityDrawerContext.targetTaskId}
            targetCompanyId={activityDrawerContext.targetCompanyId}
            initialTaskId={activityDrawerContext.initialTaskId || activityDrawerContext.targetTaskId}
            companyId={activityDrawerContext.companyId}
            companyName={activityDrawerContext.companyName}
            contactId={activityDrawerContext.contactId}
            contactName={activityDrawerContext.contactName}
            contactPhone={activityDrawerContext.contactPhone}
            contactEmail={activityDrawerContext.contactEmail}
            targetType={activityDrawerContext.targetType}
            enquiryId={activityDrawerContext.enquiryId}
            initialChannel={activityDrawerContext.channel}
            initialStatus={activityDrawerContext.initialStatus}
            defaultOutcome={activityDrawerContext.defaultOutcome}
            messageType={activityDrawerContext.messageType}
            initialIsInternalOps={activityDrawerContext.initialIsInternalOps}
            hasActiveParentModal={Boolean(activityDrawerContext.companyId || selected360CompanyId)}
            activeWorkspaceId={activeWorkspace.id}
            currentSalespersonId={currentSalespersonId}
            currentUserInitials={currentUserInitials}
            user={user}
            currentUserUid={user?.uid}
            currentUserName={user?.full_name || user?.username || user?.email}
            companies={visibleCompanies}
            contacts={contacts}
            salespersons={workspaceSalespersons}
            enquiries={visibleEnquiries}
            setCompanies={setCompanies}
            setContacts={setContacts}
            setCallLogs={setCallLogs}
            callStatuses={callStatuses}
            callOutcomes={callOutcomes}
            callPurposes={callPurposes}
            onOpen360={(companyId) => {
              setIsCompany360ElevatedAboveActivity(true);
              setSelected360CompanyId(companyId);
            }}
            onInspectCompany={(companyId) => {
              setIsCompany360ElevatedAboveActivity(true);
              setSelected360CompanyId(companyId);
            }}
            onSave={(savedLog) => {
              setCallLogs((prev) => {
                const exists = prev.some((l) => l.id === savedLog.id);
                if (exists) {
                  return prev.map((l) => (l.id === savedLog.id ? { ...l, ...savedLog } : l));
                }
                return [savedLog, ...prev];
              });
            }}
            onUpdate={(updatedLog) => {
              setCallLogs((prev) => {
                const exists = prev.some((l) => l.id === updatedLog.id);
                if (exists) {
                  return prev.map((l) => (l.id === updatedLog.id ? { ...l, ...updatedLog } : l));
                }
                return [updatedLog, ...prev];
              });
            }}
            onSaveSuccess={() => {
              setIsActivityDrawerOpen(false);
              setIsCompany360ElevatedAboveActivity(false);
              triggerToast('Activity logged successfully!', 'success');
            }}
            triggerToast={triggerToast}
          />
        </Suspense>
      )}

      {/* Fresh Account Onboarding Wizard */}
      {user && (
        <FreshAccountOnboardingModal
          isOpen={workspacesHydrated && !authLoading && userWorkspaces.length === 0}
          currentUser={user}
          onWorkspaceCreated={(newWs) => {
            setWorkspaces((prev) => [newWs, ...prev.filter((w) => w.id !== newWs.id)]);
            setActiveWorkspaceId(newWs.id);

            // Update local user state with the newly provisioned workspace
            const updatedUser: UserProfile = {
              ...user,
              workspaceIds: Array.from(new Set([...(user.workspaceIds || []), newWs.id])),
              defaultWorkspaceId: newWs.id,
              workspace_roles: {
                ...(user.workspace_roles || {}),
                [newWs.id]: 'Admin'
              }
            };
            setUser(updatedUser);
            setLocalCache(`omni_user_${user.uid}`, updatedUser);
            localStorage.setItem('omni_local_user', JSON.stringify(updatedUser));
          }}
          triggerToast={triggerToast}
        />
      )}

      {/* Super Admin God Mode Database Studio Console */}
      {isSuperAdminConsoleOpen && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <SuperAdminConsoleModal
            isOpen={isSuperAdminConsoleOpen}
            onClose={() => setIsSuperAdminConsoleOpen(false)}
            workspaces={workspaces}
          />
        </Suspense>
      )}

      {/* Universal Global Company Edit Modal */}
      {user && (
        <CompanyEditModal
          isOpen={globalEditCompanyModal.isOpen}
          onClose={() => setGlobalEditCompanyModal({ isOpen: false })}
          company={globalEditCompanyModal.company}
          companyId={globalEditCompanyModal.companyId}
          companies={companies}
          activeWorkspace={activeWorkspace}
          user={user}
          companyRelationships={companyRelationships}
          industryTypes={industryTypes}
          setCompanies={setCompanies}
          setCallLogs={setCallLogs}
          triggerToast={triggerToast}
          onSaved={(saved) => {
            if (globalEditCompanyModal.onSavedCallback) {
              globalEditCompanyModal.onSavedCallback(saved);
            }
          }}
        />
      )}

      {/* Universal Global Contact Modal */}
      {user && (
        <ContactModal
          isOpen={globalEditContactModal.isOpen}
          onClose={() => setGlobalEditContactModal({ isOpen: false })}
          companyId={globalEditContactModal.companyId || globalEditContactModal.contact?.company_id || ''}
          contact={globalEditContactModal.contact}
          companies={companies}
          activeWorkspaceId={activeWorkspace?.id || ''}
          user={user}
          setContacts={setContacts}
          setCompanies={setCompanies}
          setCallLogs={setCallLogs}
          onSaved={(saved) => {
            if (globalEditContactModal.onSavedCallback) {
              globalEditContactModal.onSavedCallback(saved);
            }
          }}
        />
      )}
    </div>
    </ActivityLauncherProvider>
    </EntityEditContext.Provider>
  );
}

