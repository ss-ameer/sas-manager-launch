import React, { useState, useEffect, useMemo, useCallback, useRef, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { lazyWithRetry, ModalLoadingFallback } from '../utils/lazyWithRetry';
import { Z_BLOCKING_DIALOG } from '../constants/zIndex';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { ESCAPE_PRIORITY_BLOCKING_DIALOG } from '../utils/escapeStack';
import { CallLogEntry, Company, Contact, Enquiry, Workspace, UserProfile, LegalSuffix, Salesperson, getCompanyPhones, getContactPhones, getCompanyEmails, isSamePhoneNumber, CallStatus } from '../types';
import { useActivityLauncher, InitiateActivityOptions } from '../context/ActivityLauncherContext';
import { useEntityEdit } from '../context/EntityEditContext';
import { doc, deleteDoc, updateDoc, setDoc } from 'firebase/firestore';
import { db, safeAddDoc, safeUpdateDoc, safeDeleteDoc, safeSetDoc } from '../firebase';
import { recordAuditLog } from '../utils/auditLogger';
import { getReferenceId } from '../utils/refId';
import { isRecordOwner, canEditOrDeleteRecord, canUserClickRecord, getSalespersonFullName, getUserWorkspaceRole, getWorkspaceInitials, isAdmin, isSuperAdmin, isActivityAttributedToUser, canUserViewActivity } from '../utils/permissions';
import {
  Phone,
  PhoneCall,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Plus,
  ArrowUpDown,
  Search,
  Filter,
  Building,
  User,
  Globe,
  FileText,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  PhoneOff,
  Edit3,
  Pencil,
  Trash2,
  Trash,
  Check,
  ShieldAlert,
  Zap,
  BarChart2,
  ListFilter,
  Printer,
  Eye,
  ExternalLink,
  Tag,
  MapPin,
  Mail,
  MessageSquare,
  Send,
  Users2,
  Users,
  Briefcase,
  LayoutGrid,
  List,
  Flame,
  Sun,
  Cloud,
  Snowflake,
  Table,
  Loader2,
  History,
  X,
  RotateCcw,
  CheckSquare,
  SlidersHorizontal
} from 'lucide-react';
import { HoverScrollText } from './common/HoverScrollText';
import PhoneDataDiagnosticModal from './PhoneDataDiagnosticModal';
import CallLogDetailModal from './CallLogDetailModal';
const Company360Modal = lazyWithRetry(() => import('./Company360Modal'));
import CallLogReportModal from './CallLogReportModal';
import QuickActivityDrawer from './QuickActivityDrawer';
import LiveExecutionModal from './LiveExecutionModal';
import TemperatureBadge from './TemperatureBadge';
import GoogleSearchButton from './common/GoogleSearchButton';
import { PARENT_INDUSTRIES, IndustryBadge } from '../utils/taxonomy';
import { findDuplicateCompany } from '../utils/fuzzyMatch';
import {
  isSuccessStatus,
  normalizeStatusBadgeLabel,
  isContactUnassigned,
  resolveContactByPhoneNumber,
  resolveGeographyFromCompany,
  cleanNotePrefix,
  combineInteractionNotes
} from '../utils/activityLogic';
import { getWhatsAppUrl, sanitizeWhatsAppNumber } from '../utils/defaults';
import { CallLogRepository } from '../services/repositories/CallLogRepository';
import { CompanyRepository } from '../services/repositories/CompanyRepository';
import { isTaskPending, TaskService } from '../services/taskService';

export function getOffsetDateString(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString().split('T')[0];
}

export function formatActivityDate(dateStr?: string): string {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[d.getMonth()];
    const day = d.getDate();
    const year = d.getFullYear();
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;

    const hasTime = dateStr.includes('T') || dateStr.includes(':');
    if (hasTime) {
      return `${month} ${day}, ${year} - ${hours}:${minutes} ${ampm}`;
    } else {
      return `${month} ${day}, ${year}`;
    }
  } catch {
    return dateStr;
  }
}

export function formatActivityDateParts(dateStr?: string): { datePart: string; timePart: string | null } {
  if (!dateStr) return { datePart: '—', timePart: null };
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return { datePart: dateStr, timePart: null };
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[d.getMonth()];
    const day = d.getDate();
    const year = d.getFullYear();
    const datePart = `${month} ${day}, ${year}`;
    const hasTime = dateStr.includes('T') || dateStr.includes(':');
    if (!hasTime) return { datePart, timePart: null };
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;
    return { datePart, timePart: `${hours}:${minutes} ${ampm}` };
  } catch {
    return { datePart: dateStr, timePart: null };
  }
}

export function formatOverdueDisplayDate(dateStr?: string): string {
  if (!dateStr) return 'Date Unknown';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const month = months[d.getMonth()];
    const day = d.getDate();
    let hours = d.getHours();
    const minutes = d.getMinutes().toString().padStart(2, '0');
    const ampm = hours >= 12 ? 'PM' : 'AM';
    hours = hours % 12;
    hours = hours ? hours : 12;

    const hasTime = dateStr.includes('T') || dateStr.includes(':');
    if (hasTime) {
      return `${month} ${day}, ${hours}:${minutes} ${ampm}`;
    } else {
      return `${month} ${day}`;
    }
  } catch {
    return dateStr;
  }
}

export function parseTaskScheduledDate(dateStr?: any): Date | null {
  if (!dateStr) return null;
  if (dateStr instanceof Date) return isNaN(dateStr.getTime()) ? null : dateStr;
  if (typeof dateStr === 'object' && typeof dateStr.toDate === 'function') {
    const d = dateStr.toDate();
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof dateStr === 'object' && typeof dateStr.seconds === 'number') {
    return new Date(dateStr.seconds * 1000);
  }
  if (typeof dateStr !== 'string') return null;
  const clean = dateStr.trim();
  let d = new Date(clean);
  if (!isNaN(d.getTime())) return d;

  // Handle strings with dashes or bullets like "Aug 20, 2026 - 10:00 AM" or "Aug 20, 2026 • 10:00 AM"
  const sanitized = clean.replace(/\s*[-•]\s*/g, ' ');
  d = new Date(sanitized);
  if (!isNaN(d.getTime())) return d;

  return null;
}

export function parseLocalDateBoundary(dateStr: string, isEndOfDay = false): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.trim().split('-');
  if (parts.length !== 3) return null;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10) - 1;
  const day = parseInt(parts[2], 10);
  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;
  if (isEndOfDay) {
    return new Date(year, month, day, 23, 59, 59, 999);
  }
  return new Date(year, month, day, 0, 0, 0, 0);
}

export function isTaskOverdue(dateStr?: string): boolean {
  if (!dateStr) return false;
  const parsed = parseTaskScheduledDate(dateStr);
  if (!parsed) return false;
  
  const str = typeof dateStr === 'string' ? dateStr : '';
  const hasTime = str.includes('T') || str.includes(':');
  if (!hasTime) {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return parsed.getTime() < startOfToday.getTime();
  }
  
  return parsed.getTime() < Date.now();
}

export function isTaskDueTodayOrOverdue(dateStr?: string): boolean {
  if (!dateStr) return false;
  const parsed = parseTaskScheduledDate(dateStr);
  if (!parsed) return false;
  
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  return parsed.getTime() <= endOfToday.getTime();
}

export function isTaskDueToday(dateStr?: string): boolean {
  if (!dateStr) return false;
  const parsed = parseTaskScheduledDate(dateStr);
  if (!parsed) return false;
  
  const now = new Date();
  return (
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate()
  );
}

export function isTaskUpcoming(dateStr?: string): boolean {
  if (!dateStr) return false;
  const parsed = parseTaskScheduledDate(dateStr);
  if (!parsed) return false;
  
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);
  return parsed.getTime() > endOfToday.getTime();
}

import { DropdownOption } from '../types';
import { PageHeader, PageBody, KpiStatCard } from './layout/UiContainer';

interface CallLogManagerProps {
  key?: any;
  activeWorkspace: Workspace;
  callLogs: CallLogEntry[];
  companies: Company[];
  contacts: Contact[];
  enquiries: Enquiry[];
  salespersons?: Salesperson[];
  user: UserProfile;
  triggerToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  initialSubTab?: 'queue' | 'log';
  setCallLogs?: React.Dispatch<React.SetStateAction<CallLogEntry[]>>;
  setCompanies?: React.Dispatch<React.SetStateAction<Company[]>>;
  setContacts?: React.Dispatch<React.SetStateAction<Contact[]>>;
  callStatuses?: DropdownOption[];
  callOutcomes?: DropdownOption[];
  callPurposes?: DropdownOption[];
  setCallStatuses?: React.Dispatch<React.SetStateAction<DropdownOption[]>>;
  setCallOutcomes?: React.Dispatch<React.SetStateAction<DropdownOption[]>>;
  setCallPurposes?: React.Dispatch<React.SetStateAction<DropdownOption[]>>;
  setEnquiries?: React.Dispatch<React.SetStateAction<Enquiry[]>>;
  companyRelationships?: DropdownOption[];
  industryTypes?: DropdownOption[];
  companyTemperatures?: DropdownOption[];
  onSelectEnquiry?: (enquiryId: string) => void;
  onOpenActivityDrawer?: (context: {
    companyId?: string;
    companyName?: string;
    contactId?: string;
    contactName?: string;
    contactPhone?: string;
    contactEmail?: string;
    targetType?: 'contact' | 'company_mainline';
    defaultOutcome?: string;
    enquiryId?: string;
    channel?: 'Call' | 'WhatsApp' | 'Email' | 'Meeting' | 'Site Visit' | string;
    initialStatus?: string;
    initialChannel?: string;
    existingLog?: any;
    logToEdit?: any;
    drawerMode?: 'create' | 'edit' | 'execute';
    initialIsInternalOps?: boolean;
  }) => void;
  onInitiateActivity?: (options: InitiateActivityOptions) => void;
  onEditCompany?: (company: Company) => void;
  onOpenCompany360?: (companyId: string) => void;
  onViewCompany360?: (company: Company) => void;
  onOpenMobileMenu?: () => void;
}

export default function CallLogManager({
  activeWorkspace,
  callLogs,
  companies,
  contacts,
  enquiries,
  salespersons = [],
  user,
  triggerToast,
  initialSubTab = 'log',
  setCallLogs,
  setCompanies,
  setContacts,
  callStatuses = [],
  callOutcomes = [],
  callPurposes = [],
  industryTypes = [],
  setCallStatuses,
  setCallOutcomes,
  setEnquiries,
  onSelectEnquiry,
  onOpenActivityDrawer,
  onInitiateActivity,
  onEditCompany,
  onOpenCompany360,
  onViewCompany360,
  onOpenMobileMenu
}: CallLogManagerProps) {
  const { openEditCompany, openEditContact } = useEntityEdit();
  const launcher = useActivityLauncher();
  const handleInitiate = onInitiateActivity || launcher.initiateActivity;
  const [drawerMode, setDrawerMode] = useState<'create' | 'edit' | 'execute'>('create');
  const [editingLog, setEditingLog] = useState<CallLogEntry | null>(null);
  const [executionModalTask, setExecutionModalTask] = useState<CallLogEntry | any | null>(null);
  const [executionModalQueue, setExecutionModalQueue] = useState<CallLogEntry[]>([]);
  const [executionModalInitialIndex, setExecutionModalInitialIndex] = useState<number>(0);
  const [isActivityDrawerOpen, setIsActivityDrawerOpen] = useState(false);
  const [subTab, setSubTab] = useState<'queue' | 'log'>(initialSubTab);
  const [historyActivityType, setHistoryActivityType] = useState<'sales' | 'internal'>('sales');
  
  // Table vs Card View (defaults to Table to match Enquiries & Quotes density)
  const [viewMode, setViewMode] = useState<'card' | 'table'>(() => (localStorage.getItem('callLogViewMode') as 'card' | 'table') || 'table');
  
  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState<number | 'All'>(25);

  // Local component log feed state with instant update capabilities
  const [logs, setLogs] = useState<CallLogEntry[]>(() => callLogs || []);

  // Synchronize local state whenever the parent callLogs array updates
  useEffect(() => {
    setLogs(callLogs || []);
  }, [callLogs]);

  const handleLogSaved = (savedLog: CallLogEntry, spawnedLog?: CallLogEntry) => {
    if (savedLog?.id) {
      try {
        const payload: Record<string, any> = {};
        for (const [k, v] of Object.entries(savedLog)) {
          if (v !== undefined) payload[k] = v;
        }
        updateDoc(doc(db, 'activity_logs', savedLog.id), payload).catch(() => {
          safeUpdateDoc('activity_logs', savedLog.id, payload).catch(() => {});
        });
        updateDoc(doc(db, 'call_logs', savedLog.id), payload).catch(() => {
          safeUpdateDoc('call_logs', savedLog.id, payload).catch(() => {});
        });
      } catch (err) {
        console.warn('[CallLogManager] updateDoc failed on save:', err);
      }
    }
    CallLogRepository.saveLocalOnly(savedLog).catch((err) => console.warn('[CallLogManager] Failed to cache savedLog:', err));
    if (spawnedLog) {
      CallLogRepository.saveLocalOnly(spawnedLog).catch((err) => console.warn('[CallLogManager] Failed to cache spawnedLog:', err));
    }
    setLogs((prev) => {
      let updatedList = prev.map((l) => (l.id === savedLog.id ? { ...l, ...savedLog } : l));
      if (!prev.some((l) => l.id === savedLog.id)) {
        updatedList = [savedLog, ...updatedList];
      }
      if (spawnedLog) {
        updatedList = [spawnedLog, ...updatedList.filter((l) => l.id !== spawnedLog.id)];
      }
      return updatedList;
    });
    if (setCallLogs) {
      setCallLogs((prev) => {
        let updatedList = prev.map((l) => (l.id === savedLog.id ? { ...l, ...savedLog } : l));
        if (!prev.some((l) => l.id === savedLog.id)) {
          updatedList = [savedLog, ...updatedList];
        }
        if (spawnedLog) {
          updatedList = [spawnedLog, ...updatedList.filter((l) => l.id !== spawnedLog.id)];
        }
        return updatedList;
      });
    }
    if (savedLog.company_id && setCompanies) {
      const nowIso = new Date().toISOString();
      const nextDate = spawnedLog
        ? spawnedLog.next_followup_date || spawnedLog.date
        : isTaskPending(savedLog)
        ? savedLog.next_followup_date || savedLog.date
        : null;
      const finalNext = nextDate && nextDate.trim() !== '' ? nextDate.trim() : null;

      setCompanies((prev) =>
        prev.map((c) =>
          c.id === savedLog.company_id
            ? {
                ...c,
                lastContactedAt: nowIso,
                lastContactedChannel: savedLog.channel || 'Phone Call',
                lastContactedBy: savedLog.sales_person || savedLog.logged_by || 'User',
                nextFollowUpAt: finalNext,
                last_contacted_at: nowIso,
                next_followup_at: finalNext,
                updatedAt: nowIso
              }
            : c
        )
      );
    }
  };

  const handleCompleteTaskFromModal = async (completedTask: CallLogEntry, advanceToNext: boolean) => {
    try {
      await CallLogRepository.save(completedTask);
      if (completedTask.company_id) {
        await TaskService.syncCompanyMasterOnInteraction({
          companyId: completedTask.company_id,
          interactionChannel: completedTask.channel || 'Phone Call',
          userIdOrInitials: completedTask.sales_person || completedTask.logged_by || 'User',
          nextFollowUpDate: null
        });
        if (setCompanies) {
          const nowIso = new Date().toISOString();
          setCompanies((prev) =>
            prev.map((c) =>
              c.id === completedTask.company_id
                ? {
                    ...c,
                    lastContactedAt: nowIso,
                    lastContactedChannel: completedTask.channel || 'Phone Call',
                    lastContactedBy: completedTask.sales_person || completedTask.logged_by || 'User',
                    nextFollowUpAt: null,
                    last_contacted_at: nowIso,
                    next_followup_at: null,
                    updatedAt: nowIso
                  }
                : c
            )
          );
        }
      }
      setLogs((prev) => prev.map((l) => (l.id === completedTask.id ? { ...l, ...completedTask } : l)));
      if (setCallLogs) {
        setCallLogs((prev) => prev.map((l) => (l.id === completedTask.id ? { ...l, ...completedTask } : l)));
      }
      triggerToast('Task marked completed successfully!', 'success');
    } catch (err: any) {
      console.warn('[CallLogManager] Error syncing completed task:', err);
    }
  };

  const handleRescheduleTaskFromModal = async (rescheduledTask: CallLogEntry, newDate: string, notes?: string) => {
    try {
      await CallLogRepository.save(rescheduledTask);
      if (rescheduledTask.company_id) {
        const nowIso = new Date().toISOString();
        const finalNext = newDate && newDate.trim() !== '' ? newDate.trim() : null;
        await CompanyRepository.updateCompany(rescheduledTask.company_id, {
          nextFollowUpAt: finalNext,
          next_followup_at: finalNext,
          updatedAt: nowIso
        });
        if (setCompanies) {
          setCompanies((prev) =>
            prev.map((c) =>
              c.id === rescheduledTask.company_id
                ? {
                    ...c,
                    nextFollowUpAt: finalNext,
                    next_followup_at: finalNext,
                    updatedAt: nowIso
                  }
                : c
            )
          );
        }
      }
      setLogs((prev) => prev.map((l) => (l.id === rescheduledTask.id ? { ...l, ...rescheduledTask } : l)));
      if (setCallLogs) {
        setCallLogs((prev) => prev.map((l) => (l.id === rescheduledTask.id ? { ...l, ...rescheduledTask } : l)));
      }
      triggerToast(`Task rescheduled to ${newDate ? new Date(newDate).toLocaleDateString() : 'new date'}`, 'success');
    } catch (err: any) {
      console.warn('[CallLogManager] Error syncing rescheduled task:', err);
    }
  };

  const handleCancelTaskFromModal = async (cancelledTask: CallLogEntry, reason?: string) => {
    try {
      await CallLogRepository.save(cancelledTask);
      if (cancelledTask.company_id) {
        await TaskService.clearCompanyNextFollowUp(cancelledTask.company_id);
        if (setCompanies) {
          const nowIso = new Date().toISOString();
          setCompanies((prev) =>
            prev.map((c) =>
              c.id === cancelledTask.company_id
                ? {
                    ...c,
                    nextFollowUpAt: null,
                    next_followup_at: null,
                    updatedAt: nowIso
                  }
                : c
            )
          );
        }
      }
      setLogs((prev) => prev.map((l) => (l.id === cancelledTask.id ? { ...l, ...cancelledTask } : l)));
      if (setCallLogs) {
        setCallLogs((prev) => prev.map((l) => (l.id === cancelledTask.id ? { ...l, ...cancelledTask } : l)));
      }
      triggerToast('Task cancelled and removed from active queue.', 'info');
    } catch (err: any) {
      console.warn('[CallLogManager] Error syncing cancelled task:', err);
    }
  };
  const [queueTimeframe, setQueueTimeframe] = useState<'today' | 'upcoming' | 'all'>('today');
  const [queueSortOrder, setQueueSortOrder] = useState<'oldest' | 'newest'>('oldest');
  const [queueSearchTerm, setQueueSearchTerm] = useState<string>('');
  const [historySortOrder, setHistorySortOrder] = useState<'newest' | 'oldest'>('newest');

  const [confirmResolver, setConfirmResolver] = useState<((val: boolean) => void) | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmText?: string;
    cancelText?: string;
    isDestructive?: boolean;
  }>({
    isOpen: false,
    title: '',
    message: ''
  });

  const askConfirm = (title: string, message: string, isDestructive = false, confirmText = 'Confirm', cancelText = 'Cancel') => {
    setConfirmDialog({
      isOpen: true,
      title,
      message,
      confirmText,
      cancelText,
      isDestructive
    });
    return new Promise<boolean>((resolve) => {
      setConfirmResolver(() => resolve);
    });
  };

  useEscapeLayer(
    confirmDialog.isOpen,
    () => {
      confirmResolver?.(false);
      setConfirmResolver(null);
      setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
    },
    ESCAPE_PRIORITY_BLOCKING_DIALOG
  );

  // Centralized log deletion handler supporting immediate UI removal, Firestore soft-delete, and hard purge
  const handleDeleteLog = async (
    targetLog: CallLogEntry | { id?: string; is_deleted?: boolean; isDeleted?: boolean; status?: string; company_name?: string; note?: string; title?: string },
    options?: { hardDelete?: boolean; skipConfirm?: boolean; confirmTitle?: string; confirmMessage?: string; silentToast?: boolean }
  ) => {
    const targetLogId = targetLog?.id;
    if (!targetLogId) return;

    const isAlreadyDeleted =
      (targetLog as any).is_deleted === true ||
      (targetLog as any).isDeleted === true ||
      targetLog.status === 'DELETED' ||
      (typeof targetLog.status === 'string' && targetLog.status.trim().toUpperCase() === 'DELETED');

    const isTestOrPlaceholder = Boolean(
      (targetLog as any).is_placeholder === true ||
      (targetLog as any).is_gap_placeholder === true ||
      (targetLog as any).company_name?.includes('[Reserved') ||
      (targetLog as any).title?.includes('[Test') ||
      (targetLog as any).note?.includes('[Test')
    );

    const shouldHardDelete = Boolean(options?.hardDelete || isAlreadyDeleted || isTestOrPlaceholder);

    if (!options?.skipConfirm) {
      const title = options?.confirmTitle || (shouldHardDelete ? 'Permanently Delete Log' : 'Delete Interaction Log');
      const message =
        options?.confirmMessage ||
        (shouldHardDelete
          ? 'Are you sure you want to permanently delete this log? This action cannot be undone.'
          : 'Are you sure you want to delete this interaction log? It will be moved to the Trash Bin.');
      const confirmDelete = await askConfirm(title, message, true, 'Delete', 'Cancel');
      if (!confirmDelete) return;
    }

    try {
      if (shouldHardDelete) {
        // Direct hard-deletion via Firestore deleteDoc on 'activity_logs'
        try {
          await deleteDoc(doc(db, 'activity_logs', targetLogId));
        } catch (actErr) {
          console.warn('[handleDeleteLog] Direct activity_logs deleteDoc error:', actErr);
          await safeDeleteDoc('activity_logs', targetLogId).catch(() => {});
        }
        try {
          await deleteDoc(doc(db, 'call_logs', targetLogId));
        } catch (callErr) {
          // Optional collection mirror
        }
        await CallLogRepository.purgePermanent(targetLogId).catch(() => {});
      } else {
        // Soft delete: update Firestore with { is_deleted: true, deleted_at: new Date().toISOString() }
        const nowIso = new Date().toISOString();
        const deletePayload = {
          is_deleted: true,
          deleted_at: nowIso,
          deleted_by_uid: user?.uid || null,
          deleted_by_name: user?.full_name || user?.username || 'User',
          updatedAt: nowIso
        };

        try {
          const actRef = doc(db, 'activity_logs', targetLogId);
          await updateDoc(actRef, deletePayload).catch(async () => {
            await setDoc(actRef, deletePayload, { merge: true });
          });
        } catch (err) {
          console.warn('[handleDeleteLog] Direct activity_logs update error, using safeUpdateDoc:', err);
          await safeUpdateDoc('activity_logs', targetLogId, deletePayload).catch(async () => {
            await safeSetDoc('activity_logs', targetLogId, deletePayload, { merge: true });
          });
        }

        try {
          const callRef = doc(db, 'call_logs', targetLogId);
          await updateDoc(callRef, deletePayload).catch(() => {});
        } catch {
          // Optional collection mirror
        }

        // Align local repository and sync engine
        await CallLogRepository.deleteLog(targetLogId, user ? { uid: user.uid, name: user.full_name || user.username || 'Unknown' } : undefined).catch(() => {});
      }

      // Update local component state immediately so the row removes without waiting for network refresh:
      setLogs((prev) => prev.filter((l) => l.id !== targetLogId));
      if (setCallLogs) {
        setCallLogs((prev) => prev.filter((l) => l.id !== targetLogId));
      }

      if (!options?.silentToast) {
        triggerToast(shouldHardDelete ? 'Log permanently deleted' : 'Log entry deleted successfully', 'success');
      }
    } catch (err: any) {
      console.error('[handleDeleteLog] Failed to delete log:', err);
      triggerToast('Failed to delete log entry: ' + (err?.message || err), 'error');
    }
  };

  // Dynamic Statuses and Outcomes
  const activeStatuses = useMemo(() => {
    let raw: string[] = [];
    if (callStatuses && callStatuses.length > 0) {
      raw = callStatuses.map((s) => s.name);
    } else {
      raw = ['Scheduled / Planned', 'Completed', 'No Answer', 'Busy', 'Voicemail', 'Invalid Number', 'Connected'];
    }
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const item of raw) {
      const norm = item.trim().toLowerCase();
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        unique.push(item);
      }
    }
    return unique;
  }, [callStatuses]);

  const activeOutcomes = useMemo(() => {
    let raw: string[] = [];
    if (callOutcomes && callOutcomes.length > 0) {
      raw = callOutcomes.map((o) => o.name);
    } else {
      raw = [
        'Reached – Decision Maker',
        'Reached – Wrong Person',
        'Interested – Follow-up Requested',
        'Forwarded',
        'Not Interested',
        'Already Has Provider / Solution',
        'Language Barrier',
        'Do Not Call (DNC)',
        'Closed – Deal Made'
      ];
    }
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const item of raw) {
      const norm = item.trim().toLowerCase();
      if (norm && !seen.has(norm)) {
        seen.add(norm);
        unique.push(item);
      }
    }
    return unique;
  }, [callOutcomes]);

  // Side Panel & Custom Inline State
  const [isHistorySidePanelExpanded, setIsHistorySidePanelExpanded] = useState(true);

  // Custom Inline Status & Outcome Creation State
  const [showAddCustomStatus, setShowAddCustomStatus] = useState(false);
  const [newCustomStatus, setNewCustomStatus] = useState('');
  const [showAddCustomOutcome, setShowAddCustomOutcome] = useState(false);
  const [newCustomOutcome, setNewCustomOutcome] = useState('');

  // Inline Contact Creation State
  const [showInlineContactCreate, setShowInlineContactCreate] = useState(false);
  const [inlineContactFullName, setInlineContactFullName] = useState('');
  const [inlineContactDesignation, setInlineContactDesignation] = useState('');
  const [inlineContactMobile, setInlineContactMobile] = useState('');
  const [inlineContactEmail, setInlineContactEmail] = useState('');
  const [inlineContactIsPrimary, setInlineContactIsPrimary] = useState(false);
  const [isSavingInlineContact, setIsSavingInlineContact] = useState(false);

  const handleInlineCreateContact = async () => {
    if (!inlineContactFullName.trim()) {
      triggerToast('Please enter full name for the new contact.', 'error');
      return;
    }
    setIsSavingInlineContact(true);
    try {
      const newContactObj: Omit<Contact, 'id'> = {
        workspace_id: activeWorkspace.id,
        company_id: logFormCompanyId || '',
        full_name: inlineContactFullName.trim(),
        designation: inlineContactDesignation.trim() || undefined,
        mobile: inlineContactMobile.trim() || undefined,
        email: inlineContactEmail.trim() || undefined,
        is_primary: inlineContactIsPrimary,
        is_dnc: false,
        createdAt: new Date().toISOString()
      };
      const res = await safeAddDoc('contacts', newContactObj);
      const createdId = res?.id || ('ct_' + Date.now());
      const fullCreatedContact: Contact = {
        ...newContactObj,
        id: createdId
      };

      if (setContacts) {
        setContacts((prev) => [...prev, fullCreatedContact]);
      }

      setLogFormContactId(createdId);
      setLogFormContactName(fullCreatedContact.full_name);
      if (fullCreatedContact.mobile) {
        setLogFormPhone(fullCreatedContact.mobile);
      }

      setShowInlineContactCreate(false);
      setInlineContactFullName('');
      setInlineContactDesignation('');
      setInlineContactMobile('');
      setInlineContactEmail('');
      setInlineContactIsPrimary(false);
      triggerToast(`New contact "${fullCreatedContact.full_name}" created and linked!`, 'success');
    } catch (err: any) {
      triggerToast('Failed to create contact: ' + (err?.message || err), 'error');
    } finally {
      setIsSavingInlineContact(false);
    }
  };

  const handleAddCustomStatus = async () => {
    if (!newCustomStatus.trim()) return;
    const trimmed = newCustomStatus.trim();
    if (activeStatuses.some(s => s.toLowerCase() === trimmed.toLowerCase())) {
      setLogFormStatus(trimmed);
      setShowAddCustomStatus(false);
      setNewCustomStatus('');
      return;
    }
    try {
      const res = await safeAddDoc('dropdown_call_statuses', { name: trimmed });
      const newOpt = { id: res?.id || ('cs_' + Date.now()), name: trimmed };
      if (setCallStatuses) {
        setCallStatuses(prev => [...prev, newOpt]);
      }
      setLogFormStatus(trimmed);
      triggerToast(`Custom status "${trimmed}" added!`, 'success');
    } catch (err) {
      console.error(err);
    } finally {
      setShowAddCustomStatus(false);
      setNewCustomStatus('');
    }
  };

  const handleAddCustomOutcome = async (targetForm: 'log' | 'fast' = 'log') => {
    if (!newCustomOutcome.trim()) return;
    const trimmed = newCustomOutcome.trim();
    if (activeOutcomes.some(o => o.toLowerCase() === trimmed.toLowerCase())) {
      if (targetForm === 'log') setLogFormOutcome(trimmed);
      else setFastOutcome(trimmed);
      setShowAddCustomOutcome(false);
      setNewCustomOutcome('');
      return;
    }
    try {
      const res = await safeAddDoc('dropdown_call_outcomes', { name: trimmed });
      const newOpt = { id: res?.id || ('co_' + Date.now()), name: trimmed };
      if (setCallOutcomes) {
        setCallOutcomes(prev => [...prev, newOpt]);
      }
      if (targetForm === 'log') setLogFormOutcome(trimmed);
      else setFastOutcome(trimmed);
      triggerToast(`Custom outcome "${trimmed}" added!`, 'success');
    } catch (err) {
      console.error(err);
    } finally {
      setShowAddCustomOutcome(false);
      setNewCustomOutcome('');
    }
  };

  // Search & Multi-Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [channelFilter, setChannelFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('all');
  const [datePresetFilter, setDatePresetFilter] = useState<string>('all');
  const [customDateStart, setCustomDateStart] = useState<string>('');
  const [customDateEnd, setCustomDateEnd] = useState<string>('');
  const [agentFilter, setAgentFilter] = useState<string>('all');
  const [industryFilter, setIndustryFilter] = useState<string>('all');
  const [geographyFilter, setGeographyFilter] = useState<string>('all');

  // Reset page to 1 when filters change
  React.useEffect(() => {
    setCurrentPage(1);
  }, [
    searchTerm,
    channelFilter,
    statusFilter,
    outcomeFilter,
    datePresetFilter,
    customDateStart,
    customDateEnd,
    agentFilter,
    industryFilter,
    geographyFilter
  ]);

  // Multi-select & Batch Actions (Marking is optional)
  const [isMarkingMode, setIsMarkingMode] = useState(false);
  const [selectedLogIds, setSelectedLogIds] = useState<string[]>([]);
  const [showLogModal, setShowLogModal] = useState(false);
  const [showFastQueueDrawer, setShowFastQueueDrawer] = useState(false);
  const [selectedEntry, setSelectedEntry] = useState<CallLogEntry | null>(null);
  const [showDiagnosticModal, setShowDiagnosticModal] = useState(false);

  // Header Tools dropdown & Secondary Filters drawer state
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);
  const [showMoreFilters, setShowMoreFilters] = useState(false);

  useEffect(() => {
    if (!showToolsMenu) return;
    const handleOutsideClick = (evt: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(evt.target as Node)) {
        setShowToolsMenu(false);
      }
    };
    const handleKeyDown = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        evt.preventDefault();
        setShowToolsMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showToolsMenu]);

  // New Modals State
  const [selectedDetailEntry, setSelectedDetailEntry] = useState<CallLogEntry | null>(null);
  const [selected360CompanyId, setSelected360CompanyId] = useState<string | null>(null);
  const [showReportExportModal, setShowReportExportModal] = useState(false);

  // Helper Badge Renderers
  const renderStatusBadge = (status: string, channel?: string) => {
    if (!status) return null;
    const normalized = normalizeStatusBadgeLabel(status, channel);
    const s = normalized.toLowerCase();
    const rawLower = status.toLowerCase();

    // Check if there is a custom color from database options
    const customOption = (callStatuses || []).find(
      (opt) => opt.name.toLowerCase() === rawLower || opt.name.toLowerCase() === s
    );
    if (customOption && customOption.color) {
      return (
        <span 
          style={{ backgroundColor: `${customOption.color}15`, color: customOption.color, borderColor: `${customOption.color}40` }}
          className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border"
        >
          <Clock className="w-3 h-3" />
          <span>{normalized}</span>
        </span>
      );
    }

    if (normalized === 'Connected' || normalized === 'Sent' || isSuccessStatus(status) || isSuccessStatus(normalized)) {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <CheckCircle2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
          <span>{normalized}</span>
        </span>
      );
    } else if (normalized === 'Scheduled' || s.includes('scheduled') || s.includes('planned') || s.includes('in progress')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-500/20 text-blue-600 dark:text-blue-400 border border-blue-500/40">
          <Clock className="w-3 h-3 text-blue-500 dark:text-blue-400" />
          <span>{normalized}</span>
        </span>
      );
    } else if (
      normalized === 'Cancelled' ||
      status === 'CANCELLED' ||
      s.includes('cancel') ||
      rawLower.includes('cancel')
    ) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 shadow-2xs">
          <XCircle className="w-3 h-3 text-rose-500" />
          <span>[Cancelled]</span>
        </span>
      );
    } else if (
      normalized === 'Invalid Number' ||
      normalized === 'Failed' ||
      s.includes('invalid') ||
      s.includes('wrong') ||
      s.includes('dnc') ||
      s.includes('blocked') ||
      s.includes('failed') ||
      s.includes('bounced') ||
      s.includes('dead') ||
      s.includes('no show')
    ) {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
          <XCircle className="w-3 h-3 text-rose-600 dark:text-rose-400" />
          <span>{normalized}</span>
        </span>
      );
    } else if (
      normalized === 'No Answer' ||
      normalized === 'Busy' ||
      normalized === 'Call Dropped' ||
      s.includes('no answer') ||
      s.includes('voicemail') ||
      s.includes('busy') ||
      s.includes('unreachable') ||
      s.includes('disconnected') ||
      s.includes('dropped') ||
      s.includes('rescheduled')
    ) {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
          <PhoneOff className="w-3 h-3 text-amber-600 dark:text-amber-400" />
          <span>{normalized}</span>
        </span>
      );
    } else {
      return (
        <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          <Clock className="w-3 h-3 text-slate-500" />
          <span>{normalized}</span>
        </span>
      );
    }
  };

  const renderOutcomeBadge = (outcome?: string) => {
    if (!outcome) return null;
    const oc = outcome.toLowerCase().trim();

    // Check if there is a custom color from database options
    const customOption = (callOutcomes || []).find(
      (opt) => opt.name.toLowerCase().trim() === oc
    );
    if (customOption && customOption.color) {
      return (
        <span 
          style={{ backgroundColor: `${customOption.color}15`, color: customOption.color, borderColor: `${customOption.color}40` }}
          className="inline-block px-2 py-0.5 rounded text-[10px] font-bold border max-w-[200px] truncate"
          title={outcome}
        >
          {outcome}
        </span>
      );
    }

    // Emerald (Positive): 'Meeting Booked', 'Quote / Proposal Requested', 'Interested / Send Info', 'Deal Closed / Won'
    const positiveOutcomes = [
      'meeting booked',
      'quote / proposal requested',
      'interested / send info',
      'deal closed / won'
    ];

    // Blue (Neutral/In-Progress): 'Quote / Info Sent', 'Collateral / Material Left', 'Information Gathered'
    const blueOutcomes = [
      'quote / info sent',
      'collateral / material left',
      'information gathered'
    ];

    // Amber (Neutral/In-Progress): 'Active Negotiation', 'Follow-up Scheduled', 'Requested Call Back'
    const amberOutcomes = [
      'active negotiation',
      'follow-up scheduled',
      'requested call back'
    ];

    // Rose (Negative/Loss): 'No Response / Ghosted', 'Under Contract / Bad Timing', 'Price / Budget Objection', 'Gatekeeper Blocked', 'Not Interested', 'Using Competitor', 'Wrong Person / Unqualified'
    const negativeOutcomes = [
      'no response / ghosted',
      'under contract / bad timing',
      'price / budget objection',
      'gatekeeper blocked',
      'not interested',
      'using competitor',
      'wrong person / unqualified'
    ];

    let color = 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';

    if (positiveOutcomes.includes(oc) || oc.includes('meeting booked') || oc.includes('deal closed') || oc.includes('won')) {
      color = 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
    } else if (blueOutcomes.includes(oc) || oc.includes('info sent') || oc.includes('information gathered')) {
      color = 'bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800';
    } else if (amberOutcomes.includes(oc) || oc.includes('negotiation') || oc.includes('follow-up') || oc.includes('call back')) {
      color = 'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    } else if (
      negativeOutcomes.includes(oc) ||
      oc.includes('not interested') ||
      oc.includes('gatekeeper') ||
      oc.includes('competitor') ||
      oc.includes('wrong person') ||
      oc.includes('budget') ||
      oc.includes('ghosted') ||
      oc.includes('bad timing') ||
      oc.includes('dnc') ||
      oc.includes('invalid') ||
      oc.includes('dead')
    ) {
      color = 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
    }

    return (
      <span
        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold border max-w-[200px] truncate ${color}`}
        title={outcome}
      >
        {outcome}
      </span>
    );
  };

  const renderPurposeBadge = (purpose?: string) => {
    if (!purpose) return null;
    return (
      <span
        className="inline-block px-2 py-0.5 rounded text-[10px] font-bold border max-w-[200px] truncate bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700"
        title={purpose}
      >
        {purpose}
      </span>
    );
  };

  const renderChannelBadge = (channel?: string) => {
    if (!channel) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
          <PhoneCall className="w-3 h-3 text-blue-600 dark:text-blue-400" />
          <span>Phone Call</span>
        </span>
      );
    }
    const ch = channel.trim();
    const norm = ch.toLowerCase();

    // Phone Call / Call: blue badge WITH <PhoneCall> icon
    if (norm === 'phone call' || norm === 'call' || norm.includes('phone') || (norm.includes('call') && !norm.includes('callback') && !norm.includes('call back'))) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
          <PhoneCall className="w-3 h-3 text-blue-600 dark:text-blue-400" />
          <span>{ch === 'Call' ? 'Phone Call' : ch}</span>
        </span>
      );
    }

    // Message (WhatsApp/SMS): emerald badge WITH <MessageSquare> icon
    if (norm.includes('message') || norm.includes('whatsapp') || norm.includes('sms')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/80 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
          <MessageSquare className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
          <span>Message (WhatsApp/SMS)</span>
        </span>
      );
    }

    // Email: purple badge WITH <Mail> icon
    if (norm.includes('email')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-700 dark:bg-purple-950/80 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
          <Mail className="w-3 h-3 text-purple-600 dark:text-purple-400" />
          <span>Email</span>
        </span>
      );
    }

    // Meeting (Virtual/In-Person): amber badge
    if (norm.includes('meeting')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
          <Users className="w-3 h-3 text-amber-600 dark:text-amber-400" />
          <span>Meeting (Virtual/In-Person)</span>
        </span>
      );
    }

    // Site Visit: cyan/teal badge
    if (norm.includes('visit') || norm.includes('site')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-700 dark:bg-teal-950/80 dark:text-teal-300 border border-teal-200 dark:border-teal-800">
          <MapPin className="w-3 h-3 text-teal-600 dark:text-teal-400" />
          <span>Site Visit</span>
        </span>
      );
    }

    // Internal Task / Admin: slate/gray badge
    if (norm.includes('task') || norm.includes('admin')) {
      return (
        <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
          <Briefcase className="w-3 h-3 text-slate-600 dark:text-slate-400" />
          <span>Internal Task / Admin</span>
        </span>
      );
    }

    // Fallback
    return (
      <span className="inline-flex items-center space-x-1 px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/80 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
        <PhoneCall className="w-3 h-3 text-blue-600 dark:text-blue-400" />
        <span>{ch}</span>
      </span>
    );
  };

  // Workspace-scoped lookup maps
  const workspaceCompanies = useMemo(() => {
    return (companies || []).filter(
      (c) => c.workspace_id === activeWorkspace.id || (!c.workspace_id && activeWorkspace.id === 'ws_default')
    );
  }, [companies, activeWorkspace.id]);

  const workspaceContacts = useMemo(() => {
    return (contacts || []).filter(
      (c) => c.workspace_id === activeWorkspace.id || (!c.workspace_id && activeWorkspace.id === 'ws_default')
    );
  }, [contacts, activeWorkspace.id]);

  const workspaceEnquiries = useMemo(() => {
    return (enquiries || []).filter(
      (e) => e.workspace_id === activeWorkspace.id || (!e.workspace_id && activeWorkspace.id === 'ws_default')
    );
  }, [enquiries, activeWorkspace.id]);

  // 1. Strict exclusion of soft-deleted logs from active display (Instruction 1)
  const activeLogs = useMemo(() => {
    return logs.filter((log) => {
      const isDeleted =
        log.is_deleted === true ||
        (log as any).isDeleted === true ||
        log.status === 'DELETED' ||
        (typeof log.status === 'string' && log.status.trim().toUpperCase() === 'DELETED');
      return !isDeleted;
    });
  }, [logs]);

  const workspaceCallLogs = useMemo(() => {
    // Super Admins and Admins ALWAYS bypass attribution filters and see all workspace logs
    const isUserAdmin = Boolean(user && (isSuperAdmin(user) || isAdmin(user, activeWorkspace?.id, activeWorkspace)));

    return activeLogs
      .filter((l) => {
        const matchesWs = l.workspace_id === activeWorkspace.id || (!l.workspace_id && activeWorkspace.id === 'ws_default');
        if (!matchesWs) return false;

        // Only filter by attribution if the user is NOT an Admin or Super Admin
        if (!isUserAdmin) {
          return isActivityAttributedToUser(user, l, salespersons);
        }
        return true;
      })
      .sort((a, b) => {
        const timeA = new Date(a.createdAt || a.date || 0).getTime();
        const timeB = new Date(b.createdAt || b.date || 0).getTime();
        return timeB - timeA;
      });
  }, [activeLogs, activeWorkspace, user, salespersons]);

  // Company and Contact Maps for DNC check
  const companyMap = useMemo(() => {
    const map = new Map<string, Company>();
    workspaceCompanies.forEach((c) => {
      if (c.id) map.set(c.id, c);
    });
    return map;
  }, [workspaceCompanies]);

  const contactMap = useMemo(() => {
    const map = new Map<string, Contact>();
    workspaceContacts.forEach((c) => {
      if (c.id) map.set(c.id, c);
    });
    return map;
  }, [workspaceContacts]);

  // DNC suppression helper: strictly excludes contacts or companies where is_dnc is true or opted-out
  const isEntrySuppressedByDNC = (entry: CallLogEntry): boolean => {
    const comp = entry.company_id ? companyMap.get(entry.company_id) : null;
    const cont = entry.contact_id ? contactMap.get(entry.contact_id) : null;

    const isDirectDnc = Boolean(
      (entry as any).is_dnc === true ||
      (entry as any).dnc === true ||
      (entry as any).dnc_status === 'OPTED_OUT' ||
      (entry as any).company_is_dnc === true ||
      (entry as any).contact_is_dnc === true
    );

    const isCompDnc = Boolean(
      comp?.is_dnc === true ||
      (comp as any)?.dnc === true ||
      (comp as any)?.dnc_status === 'OPTED_OUT' ||
      comp?.temperature === 'DNC'
    );

    const isContDnc = Boolean(
      cont?.is_dnc === true ||
      (cont as any)?.dnc === true ||
      (cont as any)?.dnc_status === 'OPTED_OUT'
    );

    return isDirectDnc || isCompDnc || isContDnc;
  };

  // Helper to identify internal ops / development tasks
  const isInternalTaskLog = (l: Partial<CallLogEntry>): boolean => {
    if (l.isInternalOps) return true;
    const ch = (l.channel || '').toLowerCase().trim();
    return ch === 'internal task' || ch === 'internal ops' || ch === 'task' || ch.includes('internal') || ch === 'internal task / admin' || ch === 'admin';
  };

  // Helper to resolve company name from master record if available
  const getResolvedCompanyName = (entry: Partial<CallLogEntry>): string => {
    if (isInternalTaskLog(entry)) {
      return entry.company_name || 'Internal / Operations';
    }
    if (entry.company_id) {
      const comp = companyMap.get(entry.company_id);
      if (comp) return comp.display_name || comp.canonical_name || entry.company_name || 'Direct Client';
    }
    return entry.company_name || entry.unlinked_name || 'Direct Client';
  };

  // Helper to safely resolve canonical company entity from state
  const resolveCompanyForLog = (entry: Partial<CallLogEntry>): Company | undefined => {
    if (entry.company_id) {
      const found = companies.find((c) => c.id === entry.company_id);
      if (found) return found;
    }
    const rawName = (
      entry.company_name ||
      entry.unlinked_name ||
      (entry.company_id ? companyMap.get(entry.company_id)?.display_name : '') ||
      ''
    ).trim();

    if (rawName && rawName.toLowerCase() !== 'unlinked' && rawName.toLowerCase() !== 'unlinked account' && rawName.toLowerCase() !== 'direct client') {
      const nameToMatch = rawName.toLowerCase();
      return companies.find((c) =>
        (c.display_name || '').trim().toLowerCase() === nameToMatch ||
        (c.canonical_name || '').trim().toLowerCase() === nameToMatch ||
        (c.aliases || []).some((a) => (a || '').trim().toLowerCase() === nameToMatch)
      );
    }
    return undefined;
  };

  const handleOpenCompany360ForLog = (entry: Partial<CallLogEntry>) => {
    const comp = resolveCompanyForLog(entry);
    const targetCompanyId = comp?.id || entry.company_id;
    if (targetCompanyId) {
      if (onOpenCompany360) {
        onOpenCompany360(targetCompanyId);
      } else if (onViewCompany360 && comp) {
        onViewCompany360(comp);
      } else {
        setSelected360CompanyId(targetCompanyId);
      }
    } else if (comp) {
      if (onViewCompany360) {
        onViewCompany360(comp);
      }
    }
  };

  // Helper to render live Company Temperature / DNC pill for call log items
  const renderCompanyTempPill = (entry: Partial<CallLogEntry>) => {
    const liveCompany = entry.company_id
      ? companyMap.get(entry.company_id) || (companies || []).find((c) => c.id === entry.company_id)
      : null;
    const liveContact = entry.contact_id
      ? contactMap.get(entry.contact_id) || (contacts || []).find((c) => c.id === entry.contact_id)
      : null;

    const isDnc = liveCompany
      ? Boolean(liveCompany.is_dnc || liveCompany.temperature === 'DNC')
      : Boolean((entry as any).is_dnc || (entry as any).company_is_dnc || (entry as any).dnc);

    const isContactDnc = liveContact ? Boolean(liveContact.is_dnc) : false;

    const temperature = liveCompany
      ? (liveCompany.temperature || 'Cold')
      : ((entry as any).company_temperature || (entry as any).temperature || 'Cold');

    const targetCompId = liveCompany?.id || entry.company_id;

    return (
      <TemperatureBadge
        companyId={targetCompId}
        temperature={temperature}
        isDnc={isDnc || isContactDnc}
        variant="compact"
        companies={companies}
        setCompanies={setCompanies}
      />
    );
  };

  // Date helper
  const todayStr = new Date().toISOString().split('T')[0];

  // All Scheduled Queue Items (Active Pending tasks only, Single Pending Task per company invariant, NOT DNC suppressed)
  const allScheduledQueueItems = useMemo(() => {
    // 1. Filter only active pending tasks (excluding superseded, cancelled, completed)
    const pendingTasks = workspaceCallLogs.filter((entry) => {
      const isDeleted =
        entry.is_deleted === true ||
        (entry as any).isDeleted === true ||
        entry.status === 'DELETED' ||
        (typeof entry.status === 'string' && entry.status.trim().toUpperCase() === 'DELETED');
      if (isDeleted) return false;
      const s = (entry.status || '').toLowerCase().trim();
      if (
        s === 'superseded' ||
        s === 'cancelled' ||
        s === 'canceled' ||
        s === 'completed' ||
        s === 'completed log' ||
        s.startsWith('completed')
      ) {
        return false;
      }
      if (!isTaskPending(entry)) return false;
      if (isEntrySuppressedByDNC(entry)) return false; // Hard DNC Suppression
      return true;
    });

    // 2. Enforce Single Active Pending Task per company invariant in queue query
    const companyPendingMap = new Map<string, CallLogEntry>();
    const unlinkedTasks: CallLogEntry[] = [];

    for (const task of pendingTasks) {
      const companyId = task.company_id?.trim();
      if (!companyId) {
        unlinkedTasks.push(task);
        continue;
      }
      const existing = companyPendingMap.get(companyId);
      if (!existing) {
        companyPendingMap.set(companyId, task);
      } else {
        // Deterministic deduplication: pick the primary pending task (earliest scheduled date)
        const dateExisting = parseTaskScheduledDate(existing.next_followup_date || existing.date)?.getTime() || 0;
        const dateNew = parseTaskScheduledDate(task.next_followup_date || task.date)?.getTime() || 0;
        if (dateNew > 0 && (dateExisting === 0 || dateNew < dateExisting)) {
          companyPendingMap.set(companyId, task);
        }
      }
    }

    const deduplicatedTasks = [...Array.from(companyPendingMap.values()), ...unlinkedTasks];

    // 3. Sort: overdue first, then chronological
    return deduplicatedTasks.sort((a, b) => {
      const dateA = a.next_followup_date || a.date;
      const dateB = b.next_followup_date || b.date;
      const isAOverdue = isTaskOverdue(dateA);
      const isBOverdue = isTaskOverdue(dateB);
      if (isAOverdue && !isBOverdue) return -1;
      if (!isAOverdue && isBOverdue) return 1;

      const timeA = parseTaskScheduledDate(dateA)?.getTime() || 0;
      const timeB = parseTaskScheduledDate(dateB)?.getTime() || 0;
      return timeA - timeB;
    });
  }, [workspaceCallLogs, companyMap, contactMap, isEntrySuppressedByDNC]);

  // Filtered Queue Items by timeframe toggle & date sort
  const queueTimeframeItems = useMemo(() => {
    let base = allScheduledQueueItems;
    if (queueTimeframe === 'today') {
      base = allScheduledQueueItems.filter((i) => isTaskDueTodayOrOverdue(i.next_followup_date || i.date));
    } else if (queueTimeframe === 'upcoming') {
      base = allScheduledQueueItems.filter((i) => isTaskUpcoming(i.next_followup_date || i.date));
    }
    return [...base].sort((a, b) => {
      const timeA = parseTaskScheduledDate(a.next_followup_date || a.date)?.getTime() || 0;
      const timeB = parseTaskScheduledDate(b.next_followup_date || b.date)?.getTime() || 0;
      if (queueSortOrder === 'oldest') {
        return timeA - timeB;
      } else {
        return timeB - timeA;
      }
    });
  }, [allScheduledQueueItems, queueTimeframe, queueSortOrder]);

  // Real-time live search across Company Name, Ref #, Target Contact Name, Phone, and Follow-up Notes
  const queueItems = useMemo(() => {
    if (!queueSearchTerm.trim()) {
      return queueTimeframeItems;
    }
    const q = queueSearchTerm.toLowerCase().trim();
    return queueTimeframeItems.filter((item) => {
      // 1. Company Name & Canonical Ref
      const comp = item.company_id ? companyMap.get(item.company_id) : null;
      const companyName = (item.company_name || comp?.display_name || item.unlinked_name || '').toLowerCase();
      const compRef = (comp?.ref_id || '').toLowerCase();
      const canonicalRef = getReferenceId('CL', item, logs).toLowerCase();
      const logId = (item.id || '').toLowerCase();

      // 2. Target Contact Name
      const contact = item.contact_id ? contactMap.get(item.contact_id) : null;
      const contactName = (
        item.contact_name ||
        (item as any).target_contact_person ||
        contact?.full_name ||
        ''
      ).toLowerCase();

      // 3. Phone Number / Mainline
      const phone = (
        item.phone_number ||
        item.phone ||
        item.contact_phone ||
        (item as any).contact_mobile ||
        item.unlinked_contact_info ||
        ''
      ).toLowerCase();

      // 4. Interaction Intent / Follow-up Notes
      const notes = (
        item.followup_intent ||
        item.requirement_notes ||
        item.notes ||
        item.purpose ||
        item.outcome ||
        ''
      ).toLowerCase();

      return (
        companyName.includes(q) ||
        compRef.includes(q) ||
        canonicalRef.includes(q) ||
        logId.includes(q) ||
        contactName.includes(q) ||
        phone.includes(q) ||
        notes.includes(q)
      );
    });
  }, [queueTimeframeItems, queueSearchTerm, companyMap, contactMap, logs]);

  // Stats Counters
  const stats = useMemo(() => {
    const scheduledToday = allScheduledQueueItems.filter((i) => isTaskDueToday(i.date)).length;
    const overdueCount = allScheduledQueueItems.filter((i) => isTaskOverdue(i.date)).length;

    const isNonScheduledOrCompleted = (status?: string) => {
      if (!status) return true;
      const s = status.toLowerCase().trim();
      return !(s === 'scheduled' || s === 'scheduled / planned' || s.includes('scheduled') || s === 'cancelled');
    };

    const getLogExecutionDate = (l: CallLogEntry): string | undefined => {
      return (l as any).completed_at || (l as any).completedAt || (l as any).executed_at || l.date || l.updatedAt || l.createdAt;
    };

    const completedToday = workspaceCallLogs.filter((l) => {
      if (isInternalTaskLog(l)) return false;
      if (!isNonScheduledOrCompleted(l.status)) return false;
      const execDate = getLogExecutionDate(l);
      return execDate ? isTaskDueToday(execDate) : false;
    }).length;

    // Start of week (7 days ago)
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    sevenDaysAgo.setHours(0, 0, 0, 0);

    const completedThisWeek = workspaceCallLogs.filter((l) => {
      if (isInternalTaskLog(l)) return false;
      if (!isNonScheduledOrCompleted(l.status)) return false;
      const execDate = getLogExecutionDate(l);
      const t = execDate ? (parseTaskScheduledDate(execDate)?.getTime() || 0) : 0;
      return t >= sevenDaysAgo.getTime();
    }).length;

    return {
      scheduledToday,
      overdueCount,
      completedToday,
      completedThisWeek,
      totalQueue: queueItems.length
    };
  }, [allScheduledQueueItems, queueItems.length, workspaceCallLogs]);

  // Fast In-Queue Logging Form State
  const [fastOutcome, setFastOutcome] = useState<string>('Reached - Interested');
  const [fastNextFollowup, setFastNextFollowup] = useState<string>('');
  const [fastNotes, setFastNotes] = useState<string>('');
  const [fastSaving, setFastSaving] = useState(false);
  const [fastCompanyName, setFastCompanyName] = useState<string>('');
  const [fastContactName, setFastContactName] = useState<string>('');
  const [fastContactPhone, setFastContactPhone] = useState<string>('');

  // Strict Queue Filtering: Overdue + Due Today Only, Upcoming tasks strictly excluded
  // Inherits Single Active Pending Task deduplication and pending-status filtering from allScheduledQueueItems
  // Sorted deterministically: Overdue tasks first (oldest to newest), followed by Today's tasks chronologically
  const getStrictExecutionQueue = useCallback((): CallLogEntry[] => {
    const eligible = allScheduledQueueItems.filter((entry) => {
      if (isEntrySuppressedByDNC(entry)) return false;
      const dateStr = entry.next_followup_date || entry.date;
      // Exclude all items where scheduled date is in the future
      if (isTaskUpcoming(dateStr)) return false;

      // Keep ONLY items where isOverdue === true OR isDueToday === true
      return isTaskOverdue(dateStr) || isTaskDueToday(dateStr);
    });

    const overdueTasks: CallLogEntry[] = [];
    const todayTasks: CallLogEntry[] = [];

    for (const item of eligible) {
      const dateStr = item.next_followup_date || item.date;
      if (isTaskOverdue(dateStr)) {
        overdueTasks.push(item);
      } else {
        todayTasks.push(item);
      }
    }

    overdueTasks.sort((a, b) => {
      const timeA = parseTaskScheduledDate(a.next_followup_date || a.date)?.getTime() || 0;
      const timeB = parseTaskScheduledDate(b.next_followup_date || b.date)?.getTime() || 0;
      return timeA - timeB;
    });

    todayTasks.sort((a, b) => {
      const timeA = parseTaskScheduledDate(a.next_followup_date || a.date)?.getTime() || 0;
      const timeB = parseTaskScheduledDate(b.next_followup_date || b.date)?.getTime() || 0;
      return timeA - timeB;
    });

    return [...overdueTasks, ...todayTasks];
  }, [allScheduledQueueItems]);

  const openFastQueueLogger = (entry: CallLogEntry) => {
    if (isEntrySuppressedByDNC(entry)) {
      triggerToast('Cannot launch execution: Contact or Company is marked as Do Not Call (DNC).', 'error');
      return;
    }
    const strictQueue = getStrictExecutionQueue();
    const entryIdx = strictQueue.findIndex((item) => item.id === entry.id);

    if (entryIdx !== -1) {
      setExecutionModalQueue(strictQueue);
      setExecutionModalInitialIndex(entryIdx);
      setExecutionModalTask(entry);
    } else {
      // If clicked item is not in the strict overdue+today queue (e.g. from upcoming or timeline),
      // launch just that task with a dedicated single-item queue
      setExecutionModalQueue([entry]);
      setExecutionModalInitialIndex(0);
      setExecutionModalTask(entry);
    }
  };

  const handleStartLiveExecutionQueue = () => {
    const strictQueue = getStrictExecutionQueue();
    if (strictQueue.length > 0) {
      setExecutionModalQueue(strictQueue);
      setExecutionModalInitialIndex(0);
      setExecutionModalTask(strictQueue[0]);
    } else {
      triggerToast('No overdue or due today tasks in queue.', 'info');
    }
  };

  const handleEditActivityLog = (entry: CallLogEntry) => {
    setDrawerMode('edit');
    setEditingLog(entry);
    if (onOpenActivityDrawer) {
      onOpenActivityDrawer({
        existingLog: entry,
        logToEdit: entry,
        drawerMode: 'edit',
        companyId: entry.company_id,
        companyName: entry.company_name || entry.unlinked_name,
        contactId: entry.contact_id,
        contactName: entry.contact_name,
        contactPhone: entry.contact_phone,
        enquiryId: entry.enquiry_id,
        channel: entry.channel || 'Call'
      });
    } else {
      setIsActivityDrawerOpen(true);
    }
  };

  const handleSaveFastQueueLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry || !selectedEntry.id) return;

    // Inline Missing Lead Guard Enforcement
    const trimmedComp = fastCompanyName.trim();
    const trimmedContact = fastContactName.trim();
    const hasExistingLead = Boolean(selectedEntry?.company_name || selectedEntry?.unlinked_name || selectedEntry?.contact_name);

    if (!trimmedComp && !trimmedContact && !hasExistingLead) {
      triggerToast('Lead required: Please tag a Company Name or Contact Person before marking completed.', 'info');
      return;
    }

    setFastSaving(true);
    try {
      const nowIso = new Date().toISOString();
      const finalCompanyName = trimmedComp || selectedEntry?.company_name || selectedEntry?.unlinked_name || 'Direct Client';
      const finalContactName = trimmedContact || selectedEntry?.contact_name || '';
      const finalContactPhone = fastContactPhone.trim() || selectedEntry?.contact_phone || selectedEntry?.unlinked_contact_info || '';

      const updatedNotes = fastNotes
        ? combineInteractionNotes(selectedEntry?.requirement_notes, fastNotes)
        : (selectedEntry?.requirement_notes || '');
      
      const updatedPayload = {
        date: nowIso,
        status: 'Completed' as const,
        outcome: fastOutcome,
        requirement_notes: updatedNotes,
        company_name: finalCompanyName,
        contact_name: finalContactName,
        contact_phone: finalContactPhone,
        completed_at: nowIso,
        completedAt: nowIso,
        executed_at: nowIso,
        updatedAt: nowIso
      };

      if (setCallLogs) {
        setCallLogs((prev) =>
          prev.map((l) =>
            l.id === selectedEntry.id
              ? {
                  ...l,
                  ...updatedPayload
                }
              : l
          )
        );
      }

      // 1. Update selected entry to Completed
      await safeUpdateDoc('call_logs', selectedEntry.id, updatedPayload);
      await safeUpdateDoc('activity_logs', selectedEntry.id, updatedPayload);

      // 2. If next follow up date is set, automatically create a new Scheduled Call Log entry
      if (fastNextFollowup) {
        const targetCompany = selectedEntry.company_id ? companies.find((c) => c.id === selectedEntry.company_id) : null;
        let resolvedContactId = selectedEntry.contact_id || '';
        let resolvedContactName = finalContactName;
        let resolvedContactPhone = finalContactPhone;

        if (isContactUnassigned(resolvedContactId, resolvedContactName) && resolvedContactPhone) {
          const autoMatch = resolveContactByPhoneNumber(resolvedContactPhone, contacts, selectedEntry.company_id);
          if (autoMatch) {
            resolvedContactId = autoMatch.contact_id;
            resolvedContactName = autoMatch.contact_name;
            resolvedContactPhone = autoMatch.contact_phone;
          }
        }

        const nextCallObj = {
          workspace_id: activeWorkspace.id,
          date: fastNextFollowup,
          status: 'Scheduled / Planned' as const,
          company_id: selectedEntry.company_id || '',
          company_name: finalCompanyName,
          contact_id: resolvedContactId,
          contact_name: resolvedContactName,
          contact_phone: resolvedContactPhone,
          enquiry_id: selectedEntry.enquiry_id || '',
          enquiry_quote_ref: selectedEntry.enquiry_quote_ref || '',
          logged_by: user.username,
          geography: resolveGeographyFromCompany(targetCompany, activeWorkspace, selectedEntry.geography),
          requirement_notes: `Follow-up from call on ${selectedEntry.date}. Note: ${fastNotes || 'Routine check-in'}`,
          createdAt: nowIso,
          updatedAt: nowIso
        };

        const resDoc = await safeAddDoc('call_logs', nextCallObj);
        await safeAddDoc('activity_logs', nextCallObj);

        if (setCallLogs) {
          const newScheduledEntry: CallLogEntry = {
            id: resDoc?.id || ('local_' + Date.now()),
            ...nextCallObj
          };
          setCallLogs((prev) => [newScheduledEntry, ...prev]);
        }

        // Also update linked enquiry next_followup_date if linked
        if (selectedEntry.enquiry_id) {
          await safeUpdateDoc('enquiries', selectedEntry.enquiry_id, {
            next_followup_date: fastNextFollowup || undefined
          });
          if (setEnquiries) {
            setEnquiries((prev) =>
              prev.map((e) =>
                e.id === selectedEntry.enquiry_id
                  ? { ...e, next_followup_date: fastNextFollowup || undefined }
                  : e
              )
            );
          }
        }
      }

      triggerToast('Call logged successfully!', 'success');
      setShowFastQueueDrawer(false);
      setSelectedEntry(null);
    } catch (err) {
      console.error('Fast queue logging error:', err);
      triggerToast('Failed to log call outcome', 'error');
    } finally {
      setFastSaving(false);
    }
  };

  // Full Call Log Form Modal State (Create / Edit)
  const [logFormInteractionType, setLogFormInteractionType] = useState<'call' | 'email' | 'message'>('call');

  // Contextual Statuses and Outcomes tailored to Interaction Type (Call vs Email vs Message)
  const contextualStatuses = useMemo(() => {
    if (logFormInteractionType === 'email') {
      return ['Sent', 'Received', 'Replied', 'Pending Reply', 'Bounced', 'Scheduled Email'];
    }
    if (logFormInteractionType === 'message') {
      return ['Sent', 'Delivered', 'Read / Seen', 'Replied', 'Pending / Draft'];
    }
    return activeStatuses;
  }, [logFormInteractionType, activeStatuses]);

  const contextualOutcomes = useMemo(() => {
    if (logFormInteractionType === 'email') {
      return [
        'Interested – Follow-up Requested',
        'Information Sent / Received',
        'Quote / Proposal Sent',
        'Awaiting Response',
        'Not Interested',
        'Bounced / Bad Address'
      ];
    }
    if (logFormInteractionType === 'message') {
      return [
        'Interested – Follow-up Requested',
        'Information Sent / Received',
        'Forwarded',
        'Not Interested',
        'Closed – Deal Made'
      ];
    }
    return activeOutcomes;
  }, [logFormInteractionType, activeOutcomes]);
  const [logFormHandledBy, setLogFormHandledBy] = useState<string>('');
  const [logFormHandledByName, setLogFormHandledByName] = useState<string>('');
  const [logFormEmailSubject, setLogFormEmailSubject] = useState<string>('');
  const [logFormEmailAddress, setLogFormEmailAddress] = useState<string>('');
  const [logFormMessagePlatform, setLogFormMessagePlatform] = useState<string>('WhatsApp');
  const [logFormDate, setLogFormDate] = useState(todayStr);
  const [logFormStatus, setLogFormStatus] = useState<string>('Scheduled / Planned');
  const [logFormOutcome, setLogFormOutcome] = useState('');
  const [logFormPhone, setLogFormPhone] = useState('');
  const [logFormCompanyId, setLogFormCompanyId] = useState('');
  const [logFormCompanyName, setLogFormCompanyName] = useState('');
  const [logFormContactId, setLogFormContactId] = useState('');
  const [logFormContactName, setLogFormContactName] = useState('');
  const [logFormEnquiryId, setLogFormEnquiryId] = useState('');
  const [logFormGeography, setLogFormGeography] = useState(activeWorkspace.geography_options?.[0] || 'Dubai, UAE');
  const [logFormPurpose, setLogFormPurpose] = useState('Prospecting / Cold Outreach');
  const [logFormNotes, setLogFormNotes] = useState('');
  const [logFormFollowupDate, setLogFormFollowupDate] = useState('');
  const [formSaving, setFormSaving] = useState(false);

  // Phone Resolution Engine State
  const [resolutionState, setResolutionState] = useState<{
    matchedType: 'exact_contact' | 'exact_company' | 'company_only' | 'conflict' | 'none';
    message: string;
    matchedCompany?: Company;
    matchedContact?: Contact;
    conflictCompanies?: Company[];
  }>({ matchedType: 'none', message: '' });

  // Quick Inline Creation State (1-Click Company/Contact creation right from resolution)
  const [showInlineCompanyCreate, setShowInlineCompanyCreate] = useState(false);
  const [inlineCompName, setInlineCompName] = useState('');
  const [inlineCompSuffix, setInlineCompSuffix] = useState<LegalSuffix>('None / To Be Added Later');
  const [inlineContactName, setInlineContactName] = useState('');
  const [inlineCompContactDesignation, setInlineCompContactDesignation] = useState('');
  const [inlineCity, setInlineCity] = useState('Dubai');
  const [inlineCountry, setInlineCountry] = useState('UAE');
  const [inlineTemperature, setInlineTemperature] = useState<'Hot' | 'Warm' | 'Cold'>('Cold');
  const [inlinePhoneLabel, setInlinePhoneLabel] = useState<'Mobile' | 'Telephone' | 'WhatsApp' | 'Direct'>('Telephone');
  const [inlineGeography, setInlineGeography] = useState<string>(activeWorkspace.geography_options?.[0] || 'Dubai, UAE');

  const resetInlineCompanyForm = () => {
    setInlineCompName('');
    setInlineContactName('');
    setInlineCompContactDesignation('');
    setInlineCity('Dubai');
    setInlineCountry('UAE');
    setInlineTemperature('Cold');
    setInlinePhoneLabel('Telephone');
    setInlineCompSuffix('None / To Be Added Later');
  };

  // Channel Mode Switcher handler (resets status and outcome to channel defaults)
  const handleChannelSwitch = (type: 'call' | 'email' | 'message') => {
    setLogFormInteractionType(type);
    if (type === 'email') {
      setLogFormStatus('Sent');
      setLogFormOutcome('Information Sent / Received');
    } else if (type === 'message') {
      setLogFormStatus('Sent');
      setLogFormOutcome('Information Sent / Received');
      setLogFormMessagePlatform('WhatsApp');
    } else {
      setLogFormStatus('Scheduled');
      setLogFormOutcome('Follow-Up Required');
    }
  };

  // Handle Phone Number Change & Live Resolution Lookup
  const handlePhoneInputChange = (phoneInput: string) => {
    setLogFormPhone(phoneInput);
    const cleaned = phoneInput.replace(/[^\d+]/g, '');

    if (cleaned.length < 4) {
      setResolutionState({ matchedType: 'none', message: '' });
      return;
    }

    // Search contacts by any phone in their saved numbers
    const matchingContacts = workspaceContacts.filter((ct) => {
      const phones = getContactPhones(ct);
      return phones.some((p) => {
        const pNum = p.number || p.value || '';
        return isSamePhoneNumber(pNum, phoneInput) || (cleaned.length >= 6 && pNum.replace(/\D/g, '').includes(cleaned.replace(/\D/g, '')));
      });
    });

    // Search companies by any phone in their general phone or phone list
    const matchingCompanies = workspaceCompanies.filter((comp) => {
      const phones = getCompanyPhones(comp);
      return phones.some((p) => {
        const pNum = p.number || p.value || '';
        return isSamePhoneNumber(pNum, phoneInput) || (cleaned.length >= 6 && pNum.replace(/\D/g, '').includes(cleaned.replace(/\D/g, '')));
      });
    });

    if (matchingContacts.length === 1) {
      const matchedContact = matchingContacts[0];
      const parentComp = companyMap.get(matchedContact.company_id);
      setLogFormContactId(matchedContact.id || '');
      setLogFormContactName(matchedContact.full_name);
      if (parentComp) {
        setLogFormCompanyId(parentComp.id || '');
        setLogFormCompanyName(parentComp.display_name || parentComp.canonical_name);
      }
      setResolutionState({
        matchedType: 'exact_contact',
        message: `Exact Match: Contact "${matchedContact.full_name}" (${parentComp?.display_name || 'Company'})`,
        matchedContact,
        matchedCompany: parentComp
      });
    } else if (matchingContacts.length > 1) {
      setResolutionState({
        matchedType: 'conflict',
        message: `Multiple contacts (${matchingContacts.length}) found for this phone number across workspace!`,
        conflictCompanies: matchingContacts.map((c) => companyMap.get(c.company_id)).filter(Boolean) as Company[]
      });
    } else if (matchingCompanies.length === 1) {
      const comp = matchingCompanies[0];
      setLogFormCompanyId(comp.id || '');
      setLogFormCompanyName(comp.display_name || comp.canonical_name);
      setResolutionState({
        matchedType: 'company_only',
        message: `Company "${comp.display_name}" matches this number, but no contact person is listed. Save as a new contact under this company?`,
        matchedCompany: comp
      });
    } else if (matchingCompanies.length > 1) {
      setResolutionState({
        matchedType: 'conflict',
        message: `Conflict: ${matchingCompanies.length} companies matched this number. Please select one below.`,
        conflictCompanies: matchingCompanies
      });
    } else {
      setResolutionState({
        matchedType: 'none',
        message: 'No existing company or contact matches this phone number in active workspace.'
      });
    }
  };

  const handle1ClickCreateCompany = async () => {
    if (!inlineCompName.trim()) {
      triggerToast('Company name is required', 'error');
      return;
    }
    try {
      // Check for fuzzy-matched duplicates first!
      const duplicateResult = findDuplicateCompany(inlineCompName.trim(), companies);
      if (duplicateResult) {
        const confirmUseExisting = await askConfirm(
          'Fuzzy Duplicate Match',
          `Fuzzy duplicate check matched an existing company:\n\n` +
          `• "${duplicateResult.match.display_name}" (${duplicateResult.reason})\n\n` +
          `Would you like to LINK this call to the existing company instead of creating a duplicate?`,
          false,
          'Link Existing Company',
          'Create Duplicate anyway'
        );
        if (confirmUseExisting) {
          // Instead of creating, select the existing company!
          const existingComp = duplicateResult.match;
          setLogFormCompanyId(existingComp.id || '');
          setLogFormCompanyName(existingComp.display_name || existingComp.canonical_name);
          
          const compGeo = existingComp.city ? `${existingComp.city}, ${existingComp.country || ''}` : existingComp.country || '';
          if (compGeo) {
            setLogFormGeography(compGeo);
          }
          
          // Also check if they want to create a contact under this existing company if one was specified
          let existingContactId = '';
          if (inlineContactName.trim()) {
            const hasExistingContact = workspaceContacts.some(
              (c) => c.company_id === existingComp.id && c.full_name.toLowerCase() === inlineContactName.trim().toLowerCase()
            );
            if (!hasExistingContact) {
              const rawContact: Omit<Contact, 'id'> = {
                workspace_id: activeWorkspace.id,
                company_id: existingComp.id!,
                full_name: inlineContactName.trim(),
                mobile: logFormPhone,
                is_primary: true,
                createdAt: new Date().toISOString()
              };
              const newCont = await safeAddDoc('contacts', rawContact);
              existingContactId = newCont?.id || ('cont_' + Date.now());
              const newContObj: Contact = { id: existingContactId, ...rawContact };
              if (setContacts) {
                setContacts((prev) => [newContObj, ...prev.filter((c) => c.id !== existingContactId)]);
              }
              setLogFormContactId(existingContactId);
              setLogFormContactName(inlineContactName.trim());
            } else {
              const foundC = workspaceContacts.find(
                (c) => c.company_id === existingComp.id && c.full_name.toLowerCase() === inlineContactName.trim().toLowerCase()
              );
              if (foundC) {
                existingContactId = foundC.id || '';
                setLogFormContactId(existingContactId);
                setLogFormContactName(foundC.full_name);
              }
            }
          }
          
          setResolutionState({
            matchedType: 'exact_contact',
            message: `Linked: "${existingComp.display_name}" ${inlineContactName ? `(${inlineContactName.trim()})` : ''}`
          });
          
          triggerToast(`Successfully linked to existing company "${existingComp.display_name}"!`, 'success');
          // Clear form fields
          resetInlineCompanyForm();
          setShowInlineCompanyCreate(false);
          return;
        }
      }

      const rawSuffix = inlineCompSuffix || 'None / To Be Added Later';
      const compDisplayName = (rawSuffix === 'None / To Be Added Later' || rawSuffix === 'None / Other')
        ? inlineCompName.trim()
        : `${inlineCompName.trim()} ${rawSuffix}`;

      const selectedCity = inlineCity.trim() || 'Dubai';
      const selectedCountry = inlineCountry.trim() || 'UAE';

      const rawCompany: Omit<Company, 'id'> = {
        workspace_id: activeWorkspace.id,
        canonical_name: inlineCompName.trim(),
        display_name: compDisplayName,
        legal_suffix: rawSuffix,
        aliases: [],
        country: selectedCountry,
        city: selectedCity,
        general_phone: logFormPhone,
        phones: logFormPhone ? [{ number: logFormPhone, label: inlinePhoneLabel }] : [],
        relationship: 'Prospect',
        temperature: inlineTemperature,
        createdAt: new Date().toISOString()
      };

      // Create Company in Firestore
      const newComp = await safeAddDoc('companies', rawCompany);
      const newCompId = newComp?.id || ('comp_' + Date.now());
      const newCompObj: Company = { id: newCompId, ...rawCompany };

      // Instantly update parent state so Companies tab and dropdowns show it immediately
      if (setCompanies) {
        setCompanies((prev) => [newCompObj, ...prev.filter((c) => c.id !== newCompId)]);
      }

      let newContactId = '';
      if (inlineContactName.trim()) {
        const rawContact: Omit<Contact, 'id'> = {
          workspace_id: activeWorkspace.id,
          company_id: newCompId,
          full_name: inlineContactName.trim(),
          designation: inlineCompContactDesignation.trim() || undefined,
          mobile: logFormPhone,
          phones: logFormPhone ? [{ number: logFormPhone, label: inlinePhoneLabel === 'Telephone' ? 'Mobile' : inlinePhoneLabel }] : [],
          is_primary: true,
          createdAt: new Date().toISOString()
        };
        const newCont = await safeAddDoc('contacts', rawContact);
        newContactId = newCont?.id || ('cont_' + Date.now());
        const newContObj: Contact = { id: newContactId, ...rawContact };

        if (setContacts) {
          setContacts((prev) => [newContObj, ...prev.filter((c) => c.id !== newContactId)]);
        }
      }

      setLogFormCompanyId(newCompId);
      setLogFormCompanyName(compDisplayName);
      const computedGeo = `${selectedCity}, ${selectedCountry}`;
      setLogFormGeography(computedGeo);
      if (newContactId) {
        setLogFormContactId(newContactId);
        setLogFormContactName(inlineContactName.trim());
      }

      setResolutionState({
        matchedType: 'exact_contact',
        message: `Created & Linked: "${compDisplayName}" ${inlineContactName ? `(${inlineContactName.trim()})` : ''}`
      });

      triggerToast(`Company '${compDisplayName}' created & registered!`, 'success');
      setShowInlineCompanyCreate(false);
      resetInlineCompanyForm();
    } catch (err) {
      console.error('1-Click create error:', err);
      triggerToast('Failed to create company/contact', 'error');
    }
  };



  const handleSaveFullLogModal = async (e: React.FormEvent) => {
    e.preventDefault();

    // DNC warning confirmation
    const isCompDNC = logFormCompanyId ? companyMap.get(logFormCompanyId)?.is_dnc : false;
    const isContDNC = logFormContactId ? contactMap.get(logFormContactId)?.is_dnc : false;

    if (isCompDNC || isContDNC) {
      const confirmDNC = await askConfirm(
        'DNC (Do Not Call) Alert',
        'WARNING: This record is marked as DO NOT CALL (DNC). Are you sure you want to log a call entry for it?',
        true,
        'Log Call anyway',
        'Cancel'
      );
      if (!confirmDNC) return;
    }

    setFormSaving(true);
    try {
      const selectedEnquiry = workspaceEnquiries.find((enq) => enq.id === logFormEnquiryId);

      const logData: Partial<CallLogEntry> = {
        workspace_id: activeWorkspace.id,
        date: logFormDate,
        status: logFormStatus,
        outcome: (logFormInteractionType === 'email' || logFormInteractionType === 'message') ? 'Message Sent / Awaiting Reply' : (logFormOutcome || undefined),
        requirement_notes: logFormNotes.trim(),
        next_followup_date: logFormFollowupDate || undefined,
        company_id: logFormCompanyId,
        company_name: logFormCompanyName,
        contact_id: logFormContactId || undefined,
        contact_name: logFormContactName || undefined,
        contact_phone: logFormPhone || undefined,
        enquiry_id: logFormEnquiryId || undefined,
        enquiry_quote_ref: selectedEnquiry?.quote_ref_no || undefined,
        logged_by: user.username,
        handled_by_salesperson_id: logFormHandledBy || undefined,
        handled_by_team_member_name: logFormHandledByName || user.full_name || user.username,
        interaction_type: logFormInteractionType,
        email_subject: logFormInteractionType === 'email' ? logFormEmailSubject.trim() : undefined,
        email_address: logFormInteractionType === 'email' ? logFormEmailAddress.trim() : undefined,
        message_platform: logFormInteractionType === 'message' ? logFormMessagePlatform : undefined,
        geography: logFormGeography,
        purpose: logFormPurpose,
        updatedAt: new Date().toISOString()
      };

      if (selectedEntry && selectedEntry.id) {
        await safeUpdateDoc('call_logs', selectedEntry.id, logData);
        if (setCallLogs) {
          setCallLogs((prev) =>
            prev.map((l) => (l.id === selectedEntry.id ? { ...l, ...logData } as CallLogEntry : l))
          );
        }
        triggerToast('Call log updated', 'success');
      } else {
        const createdIso = new Date().toISOString();
        const resDoc = await safeAddDoc('call_logs', {
          ...logData,
          createdAt: createdIso
        });

        const newEntry: CallLogEntry = {
          id: resDoc?.id || ('log_' + Date.now()),
          ...logData,
          createdAt: createdIso
        } as CallLogEntry;

        if (setCallLogs) {
          setCallLogs((prev) => [newEntry, ...prev.filter((l) => l.id !== newEntry.id)]);
        }
        triggerToast('Call log entry created!', 'success');
      }

      // Sync next_followup_date to linked enquiry
      if (logFormEnquiryId && logFormFollowupDate) {
        await safeUpdateDoc('enquiries', logFormEnquiryId, {
          next_followup_date: logFormFollowupDate
        });
        if (setEnquiries) {
          setEnquiries((prev) =>
            prev.map((e) =>
              e.id === logFormEnquiryId
                ? { ...e, next_followup_date: logFormFollowupDate }
                : e
            )
          );
        }
      }

      setShowLogModal(false);
    } catch (err) {
      console.error('Error saving call log:', err);
      triggerToast('Failed to save call log entry', 'error');
    } finally {
      setFormSaving(false);
    }
  };

  // Helper for Internal Ops Category badge styles
  const getCategoryBadgeStyle = (category?: string) => {
    switch (category) {
      case 'Development':
        return 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800';
      case 'Design / Document Prep':
        return 'bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800';
      case 'Social Media / Marketing':
        return 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
      case 'Executive / Ad-hoc Request':
        return 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
      case 'Operations / Coordination':
      default:
        return 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
    }
  };

  // Base list of completed/historical interaction logs (excluding scheduled tasks, superseded, cancelled, and future scheduled tasks)
  const nonScheduledHistoryLogs = useMemo(() => {
    const now = Date.now();
    return workspaceCallLogs.filter((l) => {
      const isDeleted =
        l.is_deleted === true ||
        (l as any).isDeleted === true ||
        l.status === 'DELETED' ||
        (typeof l.status === 'string' && l.status.trim().toUpperCase() === 'DELETED');
      if (isDeleted) return false;

      const normStatus = (l.status || '').toLowerCase().trim();
      const normOutcome = (l.outcome || '').toLowerCase().trim();

      // 1. Exclude superseded logs
      if (normStatus === 'superseded' || normStatus.includes('superseded')) {
        return false;
      }

      // 2. Ensure cancelled logs are strictly preserved in Activity History (Instruction 3)
      const isCancelledLog =
        l.status === 'CANCELLED' ||
        normStatus === 'cancelled' ||
        normStatus === 'canceled' ||
        l.interaction_type === 'Task Cancelled' ||
        Boolean((l as any).cancellation_reason) ||
        Boolean((l as any).cancelled_at);

      if (isCancelledLog) {
        return true;
      }

      // 3. Exclude pending and scheduled tasks (these belong exclusively in the Activity Queue)
      if (
        isTaskPending(l) ||
        normStatus === 'scheduled' ||
        normStatus === 'scheduled / planned' ||
        normStatus === 'scheduled / draft' ||
        normStatus === 'pending' ||
        normStatus === 'planned' ||
        normStatus === 'draft' ||
        normStatus === 'rescheduled' ||
        normStatus.includes('scheduled') ||
        normStatus.includes('planned') ||
        normStatus.includes('draft')
      ) {
        return false;
      }

      // 4. Exclude scheduled future tasks (where scheduledDate > Date.now())
      const scheduledDateRaw =
        (l as any).scheduledDate ||
        (l as any).scheduled_date ||
        (l as any).scheduled_for ||
        ((normStatus.includes('scheduled') || normStatus === 'pending') ? l.next_followup_date : null);
      if (scheduledDateRaw) {
        const parsedScheduled = parseTaskScheduledDate(scheduledDateRaw);
        if (parsedScheduled && parsedScheduled.getTime() > now) {
          return false;
        }
      }

      // 5. Exclude future dates (interaction dates cannot be in the future)
      const logDate = parseTaskScheduledDate(l.date);
      if (logDate && logDate.getTime() > now) {
        return false;
      }

      return true;
    });
  }, [workspaceCallLogs]);

  const salesHistoryCount = useMemo(() => {
    return nonScheduledHistoryLogs.filter((l) => !isInternalTaskLog(l)).length;
  }, [nonScheduledHistoryLogs]);

  const opsHistoryCount = useMemo(() => {
    return nonScheduledHistoryLogs.filter((l) => isInternalTaskLog(l)).length;
  }, [nonScheduledHistoryLogs]);

  // Derived list of distinct agents/operators for the filter dropdown
  const availableAgents = useMemo(() => {
    const set = new Set<string>();
    (salespersons || []).forEach((s) => {
      const name = s.full_name || '';
      if (name && name.trim()) set.add(name.trim());
    });
    workspaceCallLogs.forEach((l) => {
      if (l.logged_by && l.logged_by.trim()) set.add(l.logged_by.trim());
      if (l.sales_person && l.sales_person.trim()) {
        const resolved = getSalespersonFullName(l.sales_person, salespersons);
        if (resolved && resolved !== 'Unassigned') set.add(resolved);
        else set.add(l.sales_person.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [salespersons, workspaceCallLogs]);

  // Secondary (expandable) filter count for "More Filters" badge
  const secondaryFiltersCount = useMemo(() => {
    let count = 0;
    if (datePresetFilter !== 'all') count++;
    if (industryFilter !== 'all') count++;
    if (geographyFilter !== 'all') count++;
    if (historySortOrder !== 'newest') count++;
    return count;
  }, [datePresetFilter, industryFilter, geographyFilter, historySortOrder]);

  // Active filter count
  const activeFiltersCount = useMemo(() => {
    let count = 0;
    if (searchTerm.trim()) count++;
    if (channelFilter !== 'all') count++;
    if (statusFilter !== 'all') count++;
    if (outcomeFilter !== 'all') count++;
    if (datePresetFilter !== 'all') count++;
    if (agentFilter !== 'all') count++;
    if (industryFilter !== 'all') count++;
    if (geographyFilter !== 'all') count++;
    if (historySortOrder !== 'newest') count++;
    return count;
  }, [searchTerm, channelFilter, statusFilter, outcomeFilter, datePresetFilter, agentFilter, industryFilter, geographyFilter, historySortOrder]);

  // 1-Click Reset All Filters back to defaults
  const handleResetFilters = useCallback(() => {
    setSearchTerm('');
    setChannelFilter('all');
    setStatusFilter('all');
    setOutcomeFilter('all');
    setDatePresetFilter('all');
    setCustomDateStart('');
    setCustomDateEnd('');
    setAgentFilter('all');
    setIndustryFilter('all');
    setGeographyFilter('all');
    setHistorySortOrder('newest');
  }, []);

  // Human-readable labels for active filter chips
  const activeFilterLabels = useMemo(() => {
    const labels: string[] = [];
    if (channelFilter !== 'all') labels.push(`Channel: ${channelFilter}`);
    if (statusFilter !== 'all') labels.push(`Status: ${statusFilter}`);
    if (outcomeFilter !== 'all') labels.push(`Outcome: ${outcomeFilter}`);
    if (datePresetFilter !== 'all') {
      if (datePresetFilter === 'custom') {
        const startLabel = customDateStart || 'any';
        const endLabel = customDateEnd || 'any';
        labels.push(`Date: ${startLabel} → ${endLabel}`);
      } else {
        const presetName =
          datePresetFilter === 'today'
            ? 'Today'
            : datePresetFilter === 'yesterday'
            ? 'Yesterday'
            : datePresetFilter === 'this_week'
            ? 'This Week'
            : datePresetFilter === 'this_month'
            ? 'This Month'
            : datePresetFilter;
        labels.push(`Date: ${presetName}`);
      }
    }
    if (agentFilter !== 'all') labels.push(`Agent: ${agentFilter}`);
    if (industryFilter !== 'all') {
      const pi = PARENT_INDUSTRIES.find((p) => p.id === industryFilter);
      labels.push(`Industry: ${pi?.label || industryFilter}`);
    }
    if (geographyFilter !== 'all') labels.push(`Location: ${geographyFilter}`);
    return labels;
  }, [channelFilter, statusFilter, outcomeFilter, datePresetFilter, customDateStart, customDateEnd, agentFilter, industryFilter, geographyFilter]);

  // Filtered History List
  const filteredHistoryLogs = useMemo(() => {
    const list = nonScheduledHistoryLogs.filter((l) => {
      const isInternal = isInternalTaskLog(l);
      const cf = channelFilter.toLowerCase().trim();
      const isExplicitInternalFilter = cf === 'internal task' || cf.includes('internal') || cf === 'task';

      // Filter by Top-Level Scope View (Sales Outreach vs Internal Ops)
      if (historyActivityType === 'sales') {
        if (isInternal && !isExplicitInternalFilter) return false;
        if (!isInternal && isExplicitInternalFilter) return false;
      } else {
        if (!isInternal) return false;
      }

      // Channel Filter
      if (channelFilter !== 'all') {
        const normChan = (l.channel || l.interaction_type || (isInternal ? 'Internal Task' : 'Phone Call')).toLowerCase().trim();
        if (cf === 'phone call') {
          if (!normChan.includes('call') && !normChan.includes('phone')) return false;
        } else if (cf === 'whatsapp / message' || cf.includes('whatsapp') || cf.includes('message')) {
          if (!normChan.includes('whatsapp') && !normChan.includes('message') && !normChan.includes('sms')) return false;
        } else if (cf === 'email') {
          if (!normChan.includes('email') && !normChan.includes('mail')) return false;
        } else if (cf === 'site visit') {
          if (!normChan.includes('site') && !normChan.includes('visit')) return false;
        } else if (cf === 'meeting') {
          if (!normChan.includes('meeting')) return false;
        } else if (cf === 'internal task') {
          if (!normChan.includes('internal') && !normChan.includes('task') && !isInternal) return false;
        } else {
          if (!normChan.includes(cf)) return false;
        }
      }

      // Status Filter with normalized statuses
      if (statusFilter !== 'all') {
        const normFilter = statusFilter.toLowerCase().trim();
        const normLogStatus = (l.status || '').toLowerCase().trim();

        if (normFilter === 'connected') {
          const isConnected = normLogStatus === 'connected' || normLogStatus === 'completed / connected' || normLogStatus === 'completed';
          if (!isConnected) return false;
        } else if (normFilter === 'scheduled / planned' || normFilter === 'scheduled') {
          const isScheduled = normLogStatus.includes('scheduled') || normLogStatus.includes('planned') || normLogStatus.includes('draft') || normLogStatus === 'pending';
          if (!isScheduled) return false;
        } else if (normFilter === 'no answer / busy') {
          const isNoAnsOrBusy = normLogStatus.includes('no answer') || normLogStatus.includes('busy') || normLogStatus.includes('voicemail');
          if (!isNoAnsOrBusy) return false;
        } else if (normFilter === 'call dropped') {
          const isDropped = normLogStatus.includes('dropped') || normLogStatus.includes('disconnected');
          if (!isDropped) return false;
        } else if (normFilter === 'sent') {
          const isSent = normLogStatus.includes('sent') || normLogStatus.includes('delivered');
          if (!isSent) return false;
        } else if (normFilter === 'invalid number') {
          const isInvalid = normLogStatus.includes('invalid') || normLogStatus.includes('wrong number');
          if (!isInvalid) return false;
        } else {
          if (normLogStatus !== normFilter) return false;
        }
      }

      // Outcome Filter
      if (outcomeFilter !== 'all') {
        const normLogOutcome = (l.outcome || '').toLowerCase().trim();
        const normFilterOutcome = outcomeFilter.toLowerCase().trim();
        if (normLogOutcome !== normFilterOutcome) return false;
      }

      // Date Range / Preset Filter
      if (datePresetFilter !== 'all') {
        const logDateStr = l.date || l.created_at;
        const parsed = parseTaskScheduledDate(logDateStr);
        if (!parsed) return false;

        const now = new Date();
        if (datePresetFilter === 'today') {
          const isToday =
            parsed.getFullYear() === now.getFullYear() &&
            parsed.getMonth() === now.getMonth() &&
            parsed.getDate() === now.getDate();
          if (!isToday) return false;
        } else if (datePresetFilter === 'yesterday') {
          const yesterday = new Date(now);
          yesterday.setDate(yesterday.getDate() - 1);
          const isYesterday =
            parsed.getFullYear() === yesterday.getFullYear() &&
            parsed.getMonth() === yesterday.getMonth() &&
            parsed.getDate() === yesterday.getDate();
          if (!isYesterday) return false;
        } else if (datePresetFilter === 'this_week') {
          const startOfWeek = new Date(now);
          const day = startOfWeek.getDay();
          const diff = startOfWeek.getDate() - day + (day === 0 ? -6 : 1);
          startOfWeek.setDate(diff);
          startOfWeek.setHours(0, 0, 0, 0);

          const endOfWeek = new Date(startOfWeek);
          endOfWeek.setDate(endOfWeek.getDate() + 6);
          endOfWeek.setHours(23, 59, 59, 999);

          if (parsed.getTime() < startOfWeek.getTime() || parsed.getTime() > endOfWeek.getTime()) {
            return false;
          }
        } else if (datePresetFilter === 'this_month') {
          const isThisMonth =
            parsed.getFullYear() === now.getFullYear() &&
            parsed.getMonth() === now.getMonth();
          if (!isThisMonth) return false;
        } else if (datePresetFilter === 'custom') {
          if (customDateStart) {
            const start = parseLocalDateBoundary(customDateStart, false);
            if (start && parsed.getTime() < start.getTime()) return false;
          }
          if (customDateEnd) {
            const end = parseLocalDateBoundary(customDateEnd, true);
            if (end && parsed.getTime() > end.getTime()) return false;
          }
        }
      }

      // Agent / User Filter
      if (agentFilter !== 'all') {
        const normAgent = agentFilter.toLowerCase().trim();
        const logAgent1 = (l.logged_by || '').toLowerCase().trim();
        const logAgent2 = (l.sales_person || '').toLowerCase().trim();
        const logUser = (l.user_name || (l as any).userName || '').toLowerCase().trim();
        if (
          logAgent1 !== normAgent &&
          logAgent2 !== normAgent &&
          logUser !== normAgent &&
          !logAgent1.includes(normAgent) &&
          !logAgent2.includes(normAgent)
        ) {
          return false;
        }
      }

      // Location / Geography Filter
      if (geographyFilter !== 'all' && l.geography !== geographyFilter) return false;

      // Industry Filter
      const comp = l.company_id ? companies.find((c) => c.id === l.company_id) : null;
      if (industryFilter !== 'all') {
        if (!comp || comp.industry_parent !== industryFilter) {
          return false;
        }
      }

      // Search Input: Fast text filtering across company name, contact person, phone number, and interaction notes
      if (searchTerm) {
        const q = searchTerm.toLowerCase().trim();
        const callRefId = getReferenceId('CL', l, logs).toLowerCase();
        const compRefId = l.company_id ? getReferenceId('CMP', { id: l.company_id }, companies).toLowerCase() : '';
        const contRefId = l.contact_id ? getReferenceId('CT', { id: l.contact_id }, contacts).toLowerCase() : '';
        const enqRefId = l.enquiry_id ? getReferenceId('EQ', { id: l.enquiry_id }, enquiries).toLowerCase() : '';
        const indRaw = (comp?.business_type_raw || comp?.industry_type || comp?.industry || '').toLowerCase();
        const indParent = (comp?.industry_parent || '').toLowerCase();
        const resolvedCompName = getResolvedCompanyName(l).toLowerCase();
        const contName = (l.contact_name || '').toLowerCase();
        const contPhone = (l.contact_phone || '').toLowerCase();
        const notes = (l.notes || '').toLowerCase();
        const reqNotes = (l.requirement_notes || '').toLowerCase();

        return (
          callRefId.includes(q) ||
          compRefId.includes(q) ||
          contRefId.includes(q) ||
          enqRefId.includes(q) ||
          resolvedCompName.includes(q) ||
          contName.includes(q) ||
          contPhone.includes(q) ||
          notes.includes(q) ||
          reqNotes.includes(q) ||
          (l.id || '').toLowerCase().includes(q) ||
          (l.title || '').toLowerCase().includes(q) ||
          (l.internalCategory || '').toLowerCase().includes(q) ||
          (l.requester || '').toLowerCase().includes(q) ||
          (l.deliverableUrl || '').toLowerCase().includes(q) ||
          indRaw.includes(q) ||
          indParent.includes(q) ||
          (l.enquiry_quote_ref || '').toLowerCase().includes(q) ||
          (l.logged_by || '').toLowerCase().includes(q) ||
          (l.sales_person || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const dateA = a.created_at || a.date || '';
      const dateB = b.created_at || b.date || '';
      if (historySortOrder === 'newest') {
        return dateB.localeCompare(dateA);
      } else {
        return dateA.localeCompare(dateB);
      }
    });
  }, [
    nonScheduledHistoryLogs,
    historyActivityType,
    channelFilter,
    statusFilter,
    outcomeFilter,
    datePresetFilter,
    customDateStart,
    customDateEnd,
    agentFilter,
    geographyFilter,
    industryFilter,
    searchTerm,
    historySortOrder,
    companies,
    logs,
    contacts,
    enquiries
  ]);

  // Pagination Logic
  const totalItems = filteredHistoryLogs.length;
  const paginatedLogs = useMemo(() => {
    if (itemsPerPage === 'All') return filteredHistoryLogs;
    const start = (currentPage - 1) * itemsPerPage;
    return filteredHistoryLogs.slice(start, start + itemsPerPage);
  }, [filteredHistoryLogs, currentPage, itemsPerPage]);

  // Visual Date Grouping Helpers
  const getDateKey = (dateStr?: string): string => {
    if (!dateStr) return 'unknown';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return String(dateStr).slice(0, 10);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    } catch {
      return 'unknown';
    }
  };

  const formatDateDivider = (dateStr?: string): string => {
    if (!dateStr) return 'Unknown Date';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      const today = new Date();
      const isToday =
        d.getFullYear() === today.getFullYear() &&
        d.getMonth() === today.getMonth() &&
        d.getDate() === today.getDate();

      const yesterday = new Date(today);
      yesterday.setDate(today.getDate() - 1);
      const isYesterday =
        d.getFullYear() === yesterday.getFullYear() &&
        d.getMonth() === yesterday.getMonth() &&
        d.getDate() === yesterday.getDate();

      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const month = months[d.getMonth()];
      const day = d.getDate();
      const year = d.getFullYear();
      const dayOfWeek = days[d.getDay()];

      if (isToday) {
        return `Today • ${month} ${day}, ${year}`;
      }
      if (isYesterday) {
        return `Yesterday • ${month} ${day}, ${year}`;
      }
      return `${dayOfWeek}, ${month} ${day}, ${year}`;
    } catch {
      return dateStr;
    }
  };

  const dayCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const l of paginatedLogs) {
      const k = getDateKey(l.date || l.createdAt);
      counts[k] = (counts[k] || 0) + 1;
    }
    return counts;
  }, [paginatedLogs]);

  return (
    <>
      <PageHeader
        title="Call Center & Activity Logs"
        subtitle="Operator queue, phone-number resolution flow, DNC suppression, and history tracking."
        icon={PhoneCall}
        badge={{ text: `${workspaceCallLogs.length} Logs`, variant: 'blue' }}
        currentUser={user}
        onOpenSidebar={onOpenMobileMenu}
        primaryAction={{
          label: 'Log / Schedule Call',
          icon: Plus,
          onClick: () => {
            setDrawerMode('create');
            setEditingLog(null);
            if (onOpenActivityDrawer) {
              onOpenActivityDrawer({ channel: 'Call', drawerMode: 'create' });
            } else {
              setIsActivityDrawerOpen(true);
            }
          }
        }}
        secondaryActions={[
          {
            label: isMarkingMode ? 'Done Selecting' : 'Select',
            icon: CheckSquare,
            active: isMarkingMode,
            onClick: () => {
              const next = !isMarkingMode;
              setIsMarkingMode(next);
              if (next && subTab !== 'log') {
                setSubTab('log');
              }
              if (!next) {
                setSelectedLogIds([]);
              }
            }
          }
        ]}
        beforePrimaryActions={
          <div ref={toolsMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setShowToolsMenu((prev) => !prev)}
              aria-expanded={showToolsMenu}
              aria-haspopup="menu"
              className={`px-3 py-1.5 sm:px-3.5 sm:py-2 text-xs font-semibold rounded-xl border transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs ${
                showToolsMenu
                  ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 border-slate-400 dark:border-slate-600'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
              <span>Tools</span>
              <ChevronDown className={`w-3.5 h-3.5 text-slate-400 transition-transform ${showToolsMenu ? 'rotate-180' : ''}`} />
            </button>

            {showToolsMenu && (
              <div
                role="menu"
                className="absolute right-0 mt-1.5 w-52 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-lg py-1.5 z-40 animate-in fade-in zoom-in-95 duration-100"
              >
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  Reports &amp; Diagnostics
                </div>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowReportExportModal(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer transition"
                >
                  <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400 shrink-0" />
                  <span>Export Call Report</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowDiagnosticModal(true);
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2.5 cursor-pointer transition"
                >
                  <BarChart2 className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>Readiness Audit</span>
                </button>
              </div>
            )}
          </div>
        }
      />

      <PageBody className="!py-4 sm:!py-5 !space-y-3.5">

      {/* Slim Top 4-Card KPI Summary Strip (Matched to Enquiries & Quotes) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiStatCard
          compact
          label="Scheduled Queue (Today)"
          value={stats.scheduledToday}
          subtext="Due for immediate follow-up"
          icon={<Calendar className="w-4 h-4" />}
          tone="blue"
          onClick={() => {
            setSubTab('queue');
            setQueueTimeframe('today');
          }}
          active={subTab === 'queue' && queueTimeframe === 'today'}
        />

        <KpiStatCard
          compact
          label="Overdue Calls"
          value={stats.overdueCount}
          subtext="Requires priority attention"
          icon={<Clock className="w-4 h-4" />}
          tone={stats.overdueCount > 0 ? 'rose' : 'slate'}
          onClick={() => {
            setSubTab('queue');
            setQueueTimeframe('today');
            setQueueSortOrder('oldest');
          }}
        />

        <KpiStatCard
          compact
          label="Calls Today"
          value={stats.completedToday}
          subtext="Logged & completed today"
          icon={<CheckCircle2 className="w-4 h-4" />}
          tone="emerald"
          onClick={() => {
            setSubTab('log');
            setDatePresetFilter((prev) => (prev === 'today' ? 'all' : 'today'));
          }}
          active={subTab === 'log' && datePresetFilter === 'today'}
        />

        <KpiStatCard
          compact
          label="Completed This Week"
          value={stats.completedThisWeek}
          subtext="Total operator call activity"
          icon={<Zap className="w-4 h-4" />}
          tone="purple"
          onClick={() => {
            setSubTab('log');
            setDatePresetFilter((prev) => (prev === 'this_week' ? 'all' : 'this_week'));
          }}
          active={subTab === 'log' && datePresetFilter === 'this_week'}
        />
      </div>

      {/* Unified Compact Toolbar & Filter Card (Matched to Enquiries & Quotes) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-3 shadow-2xs space-y-2.5">
        {/* Row 1: Primary Tabs + Scope/Timeframe Controls + View/Secondary Toggles */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            {/* Primary Tabs: Activity Queue vs Activity History */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setSubTab('queue')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer whitespace-nowrap ${
                  subTab === 'queue'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent shadow-2xs'
                    : 'bg-slate-50/80 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <PhoneCall className="w-3.5 h-3.5 shrink-0" />
                <span>Activity Queue</span>
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded-full font-bold ${
                    subTab === 'queue'
                      ? 'bg-white/20 text-current'
                      : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700'
                  }`}
                >
                  {queueItems.length}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setSubTab('log')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer whitespace-nowrap ${
                  subTab === 'log'
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-transparent shadow-2xs'
                    : 'bg-slate-50/80 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 border-slate-200/80 dark:border-slate-800 hover:bg-slate-100/70 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <ListFilter className="w-3.5 h-3.5 shrink-0" />
                <span>Activity History</span>
                <span
                  className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded-full font-bold ${
                    subTab === 'log'
                      ? 'bg-white/20 text-current'
                      : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700'
                  }`}
                >
                  {filteredHistoryLogs.length}
                </span>
              </button>
            </div>

            <div className="hidden sm:block h-5 w-px bg-slate-200 dark:bg-slate-700 shrink-0" aria-hidden="true" />

            {/* Contextual Segmented Scope Pills (History) or Timeframe Pills (Queue) */}
            {subTab === 'log' ? (
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/70 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => {
                    setHistoryActivityType('sales');
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    historyActivityType === 'sales'
                      ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <PhoneCall className="w-3 h-3 shrink-0" />
                  <span>Sales Outreach</span>
                  <span className="font-mono tabular-nums text-[10.5px] opacity-75">({salesHistoryCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHistoryActivityType('internal');
                    setCurrentPage(1);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    historyActivityType === 'internal'
                      ? 'bg-white dark:bg-slate-700 text-indigo-700 dark:text-indigo-300 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Briefcase className="w-3 h-3 shrink-0" />
                  <span>Internal Ops</span>
                  <span className="font-mono tabular-nums text-[10.5px] opacity-75">({opsHistoryCount})</span>
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/70 dark:border-slate-700/80">
                <button
                  type="button"
                  onClick={() => setQueueTimeframe('today')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    queueTimeframe === 'today'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Clock className="w-3 h-3 text-blue-500 shrink-0" />
                  <span>Today</span>
                  <span className="font-mono tabular-nums text-[10.5px] opacity-75">
                    ({allScheduledQueueItems.filter((i) => isTaskDueTodayOrOverdue(i.next_followup_date || i.date)).length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setQueueTimeframe('upcoming')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    queueTimeframe === 'upcoming'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <Calendar className="w-3 h-3 text-amber-500 shrink-0" />
                  <span>Upcoming</span>
                  <span className="font-mono tabular-nums text-[10.5px] opacity-75">
                    ({allScheduledQueueItems.filter((i) => isTaskUpcoming(i.next_followup_date || i.date)).length})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setQueueTimeframe('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    queueTimeframe === 'all'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  <span>All</span>
                  <span className="font-mono tabular-nums text-[10.5px] opacity-75">({allScheduledQueueItems.length})</span>
                </button>
              </div>
            )}
          </div>

          {/* Right Controls: Table/Cards + More Filters (History) OR Sort + Live Queue (Queue) */}
          <div className="flex items-center gap-2 shrink-0">
            {subTab === 'log' ? (
              <>
                <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-slate-800/80 rounded-lg border border-slate-200/70 dark:border-slate-700/80">
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('table');
                      localStorage.setItem('callLogViewMode', 'table');
                    }}
                    className={`h-7 px-2.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition cursor-pointer ${
                      viewMode === 'table'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <List className="w-3.5 h-3.5" />
                    <span>Table</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setViewMode('card');
                      localStorage.setItem('callLogViewMode', 'card');
                    }}
                    className={`h-7 px-2.5 text-xs font-semibold rounded-md inline-flex items-center gap-1.5 transition cursor-pointer ${
                      viewMode === 'card'
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-slate-100 shadow-2xs'
                        : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                    }`}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>Cards</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setShowMoreFilters((prev) => !prev)}
                  aria-expanded={showMoreFilters}
                  className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    showMoreFilters || secondaryFiltersCount > 0
                      ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                      : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/60'
                  }`}
                  title="Toggle Time, Industry, Location, and Sort filters"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                  <span>More Filters</span>
                  {secondaryFiltersCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-blue-600 text-white text-[10px] font-mono tabular-nums font-bold leading-tight">
                      {secondaryFiltersCount}
                    </span>
                  )}
                  <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform ${showMoreFilters ? 'rotate-180' : ''}`} />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setQueueSortOrder((prev) => (prev === 'oldest' ? 'newest' : 'oldest'))}
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  title="Toggle Queue Date Sorting"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span>{queueSortOrder === 'oldest' ? 'Oldest First' : 'Newest First'}</span>
                </button>

                <button
                  type="button"
                  id="launch-live-execution-queue-btn"
                  onClick={handleStartLiveExecutionQueue}
                  className="h-8 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer shadow-2xs whitespace-nowrap"
                  title="Start Live Execution Command Center for overdue and due today tasks"
                >
                  <Zap className="w-3.5 h-3.5 text-amber-300 fill-amber-300 shrink-0" />
                  <span>Live Queue ({getStrictExecutionQueue().length})</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: Single-Row Primary Search & Filters (h-9) */}
        {subTab === 'log' ? (
          <>
            <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 w-full">
              {/* Fast Search Input */}
              <div className="relative flex-[2] min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search company, contact, phone, notes..."
                  className="w-full h-9 bg-slate-50/60 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:bg-white dark:focus:bg-slate-950 focus:border-blue-500 rounded-lg py-1.5 pl-9 pr-8 text-[13px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none transition"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                    title="Clear search"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* 1. Channel Dropdown (replaces 7-pill row) */}
              <div className="flex-1 min-w-[132px] lg:max-w-[175px]">
                <select
                  value={channelFilter}
                  onChange={(e) => setChannelFilter(e.target.value)}
                  aria-label="Filter by channel"
                  className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                >
                  <option value="all">All Channels</option>
                  <option value="Phone Call">Phone Call</option>
                  <option value="WhatsApp / Message">WhatsApp / Message</option>
                  <option value="Email">Email</option>
                  <option value="Site Visit">Site Visit</option>
                  <option value="Meeting">Meeting</option>
                  <option value="Internal Task">Internal Task</option>
                </select>
              </div>

              {/* 2. Status Dropdown */}
              <div className="flex-1 min-w-[132px] lg:max-w-[175px]">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  aria-label="Filter by status"
                  className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                >
                  <option value="all">All Statuses</option>
                  <option value="Connected">Connected</option>
                  <option value="Scheduled / Planned">Scheduled / Planned</option>
                  <option value="No Answer / Busy">No Answer / Busy</option>
                  <option value="Call Dropped">Call Dropped</option>
                  <option value="Sent">Sent</option>
                  <option value="Invalid Number">Invalid Number</option>
                  {activeStatuses
                    .filter((s) => {
                      const norm = s.toLowerCase();
                      return ![
                        'connected',
                        'scheduled / planned',
                        'scheduled',
                        'no answer / busy',
                        'no answer',
                        'busy',
                        'voicemail',
                        'call dropped',
                        'dropped',
                        'sent',
                        'invalid number',
                        'invalid / wrong number'
                      ].includes(norm);
                    })
                    .map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                </select>
              </div>

              {/* 3. Outcome Dropdown */}
              <div className="flex-1 min-w-[132px] lg:max-w-[185px]">
                <select
                  value={outcomeFilter}
                  onChange={(e) => setOutcomeFilter(e.target.value)}
                  aria-label="Filter by outcome"
                  className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                >
                  <option value="all">All Outcomes</option>
                  {activeOutcomes.map((oc) => (
                    <option key={oc} value={oc}>
                      {oc}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4. Agent Dropdown */}
              <div className="flex-1 min-w-[132px] lg:max-w-[175px]">
                <select
                  value={agentFilter}
                  onChange={(e) => setAgentFilter(e.target.value)}
                  aria-label="Filter by agent"
                  className="w-full h-9 px-2.5 rounded-lg bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                >
                  <option value="all">All Agents</option>
                  {availableAgents.map((ag, idx) => (
                    <option key={`agent-${ag || idx}`} value={ag}>
                      {ag}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Expandable Row 3: Secondary Filters (Time, Industry, Location, Sort) */}
            {showMoreFilters && (
              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {/* Date Preset */}
                  <select
                    value={datePresetFilter}
                    onChange={(e) => setDatePresetFilter(e.target.value)}
                    aria-label="Filter by time range"
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-950 focus:bg-white border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                  >
                    <option value="all">All Time</option>
                    <option value="today">Today</option>
                    <option value="yesterday">Yesterday</option>
                    <option value="this_week">This Week</option>
                    <option value="this_month">This Month</option>
                    <option value="custom">Custom Range...</option>
                  </select>

                  {/* Industry */}
                  <select
                    value={industryFilter}
                    onChange={(e) => setIndustryFilter(e.target.value)}
                    aria-label="Filter by industry"
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-950 focus:bg-white border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                  >
                    <option value="all">All Industries</option>
                    {PARENT_INDUSTRIES.map((pi) => (
                      <option key={pi.id} value={pi.id}>
                        {pi.label}
                      </option>
                    ))}
                  </select>

                  {/* Location / Geography */}
                  <select
                    value={geographyFilter}
                    onChange={(e) => setGeographyFilter(e.target.value)}
                    aria-label="Filter by location"
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-950 focus:bg-white border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                  >
                    <option value="all">All Locations</option>
                    {(activeWorkspace.geography_options || []).map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>

                  {/* Sort Order */}
                  <select
                    value={historySortOrder}
                    onChange={(e) => setHistorySortOrder(e.target.value as 'newest' | 'oldest')}
                    aria-label="Sort activity history"
                    className="w-full h-9 px-2.5 rounded-lg bg-slate-50/70 dark:bg-slate-950 focus:bg-white border border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-blue-500 transition"
                  >
                    <option value="newest">Sort: Newest First</option>
                    <option value="oldest">Sort: Oldest First</option>
                  </select>
                </div>

                {/* Custom Date Range Row (when "Custom Range..." is selected) */}
                {datePresetFilter === 'custom' && (
                  <div className="flex flex-wrap items-center gap-2.5 px-3 py-2 bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/50 rounded-xl text-xs">
                    <span className="font-semibold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                      <span>Custom Date Range:</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="custom-date-start" className="text-slate-500 dark:text-slate-400 font-medium">From:</label>
                      <input
                        id="custom-date-start"
                        type="date"
                        value={customDateStart}
                        onChange={(e) => setCustomDateStart(e.target.value)}
                        className="px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-1 focus:ring-blue-500 dark:[color-scheme:dark]"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="custom-date-end" className="text-slate-500 dark:text-slate-400 font-medium">To:</label>
                      <input
                        id="custom-date-end"
                        type="date"
                        value={customDateEnd}
                        onChange={(e) => setCustomDateEnd(e.target.value)}
                        className="px-2.5 py-1 text-xs border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 focus:ring-1 focus:ring-blue-500 dark:[color-scheme:dark]"
                      />
                    </div>
                    {(customDateStart || customDateEnd) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomDateStart('');
                          setCustomDateEnd('');
                        }}
                        className="text-xs text-blue-600 dark:text-blue-400 hover:underline font-medium ml-1 cursor-pointer"
                      >
                        Clear dates
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Slim Active Filter Chips & Reset Strip (only rendered when filters/search are active) */}
            {activeFiltersCount > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mr-1">
                    Showing <strong className="text-slate-800 dark:text-slate-200">{filteredHistoryLogs.length}</strong> of{' '}
                    <strong className="text-slate-800 dark:text-slate-200">
                      {historyActivityType === 'internal' ? opsHistoryCount : salesHistoryCount}
                    </strong>
                  </span>
                  {datePresetFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => {
                        setDatePresetFilter('all');
                        setCustomDateStart('');
                        setCustomDateEnd('');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 transition cursor-pointer"
                    >
                      <span>
                        Date:{' '}
                        {datePresetFilter === 'custom'
                          ? `${customDateStart || 'any'} → ${customDateEnd || 'any'}`
                          : datePresetFilter === 'today'
                          ? 'Today'
                          : datePresetFilter === 'yesterday'
                          ? 'Yesterday'
                          : datePresetFilter === 'this_week'
                          ? 'This Week'
                          : datePresetFilter === 'this_month'
                          ? 'This Month'
                          : datePresetFilter}
                      </span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {industryFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setIndustryFilter('all')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
                    >
                      <span>Industry: {PARENT_INDUSTRIES.find((p) => p.id === industryFilter)?.label || industryFilter}</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {geographyFilter !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setGeographyFilter('all')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
                    >
                      <span>Location: {geographyFilter}</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                  {historySortOrder !== 'newest' && (
                    <button
                      type="button"
                      onClick={() => setHistorySortOrder('newest')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-200/70 transition cursor-pointer"
                    >
                      <span>Sort: Oldest First</span>
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 transition cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Filters</span>
                </button>
              </div>
            )}
          </>
        ) : (
          /* Row 2 (Queue Mode): Real-Time Task Queue Search + Results Counter */
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                id="task-queue-search-input"
                value={queueSearchTerm}
                onChange={(e) => setQueueSearchTerm(e.target.value)}
                placeholder="Search queue by company, ref #, contact name, phone, or follow-up notes..."
                className="w-full h-9 pl-9 pr-8 rounded-lg bg-slate-50/60 dark:bg-slate-950 focus:bg-white dark:focus:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[13px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-500 transition font-sans"
              />
              {queueSearchTerm && (
                <button
                  type="button"
                  id="task-queue-clear-search-btn"
                  onClick={() => setQueueSearchTerm('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition cursor-pointer"
                  title="Clear queue search"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              <span
                id="task-queue-results-counter-pill"
                className={`h-9 px-3 rounded-lg text-xs font-semibold border font-mono tabular-nums inline-flex items-center transition-all ${
                  queueSearchTerm.trim()
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                }`}
              >
                {queueSearchTerm.trim()
                  ? `Showing ${queueItems.length} of ${queueTimeframeItems.length} tasks`
                  : `${queueItems.length} ${queueTimeframe === 'today' ? 'Due / Overdue' : queueTimeframe === 'upcoming' ? 'Upcoming' : 'Scheduled'}`}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* VIEW 1: ACTIVITY QUEUE */}
      {subTab === 'queue' && (
        <div className="space-y-3">
          <div className="space-y-3">
            {queueItems.map((item) => {
              const isOverdue = isTaskOverdue(item.date);
              const isToday = isTaskDueToday(item.date);
              const type = (item.interaction_type || '').toLowerCase();

              return (
                <div
                  key={item.id}
                  className={`group p-3.5 sm:p-4 rounded-xl border transition-all flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    isOverdue
                      ? 'bg-rose-50/30 dark:bg-rose-950/20 border-rose-300 dark:border-rose-900/60 shadow-xs ring-1 ring-rose-200 dark:ring-rose-900/40'
                      : isToday
                      ? 'bg-blue-50/30 dark:bg-blue-950/20 border-blue-200 dark:border-blue-900/60 shadow-xs'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 shadow-xs'
                  }`}
                >
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                      <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-blue-700 dark:text-blue-300 border border-slate-200 dark:border-slate-700">
                        {getReferenceId('CL', item, logs)}
                      </span>
                      {renderChannelBadge(item.channel || item.interaction_type)}
                      <span 
                        className="font-black text-slate-900 dark:text-slate-100 text-base hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer"
                        onClick={() => handleOpenCompany360ForLog(item)}
                        title={`View 360° details for ${getResolvedCompanyName(item)}`}
                      >
                        {getResolvedCompanyName(item)}
                      </span>
                      {getResolvedCompanyName(item) && getResolvedCompanyName(item) !== 'Direct Client' && (
                        <GoogleSearchButton
                          companyName={getResolvedCompanyName(item)}
                          location={item.company_id ? companyMap.get(item.company_id)?.city : undefined}
                          size="xs"
                        />
                      )}
                      {renderCompanyTempPill(item)}
                      {item.company_id && (
                        <>
                          {(() => {
                            const compObj = companies.find((c) => c.id === item.company_id);
                            const rel = (compObj?.relationship || '').toLowerCase();
                            const isVend = rel.includes('vendor') || rel.includes('supplier') || rel.includes('both');
                            return isVend ? (
                              <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase tracking-wider">
                                Vendor
                              </span>
                            ) : null;
                          })()}
                          <IndustryBadge company={companies.find((c) => c.id === item.company_id)} size="sm" />
                        </>
                      )}
                      {item.contact_name && (
                        <span className="text-xs font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md border border-slate-200 dark:border-slate-700">
                          Attn: {item.contact_name}
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold font-mono bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                        {formatOverdueDisplayDate(item.date)}
                      </span>
                      {isOverdue && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-rose-600 text-white tracking-wide uppercase shadow-2xs">
                          OVERDUE ({formatOverdueDisplayDate(item.date)})
                        </span>
                      )}
                      {isToday && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-extrabold bg-blue-600 text-white tracking-wide uppercase shadow-2xs">
                          DUE TODAY
                        </span>
                      )}
                    </div>

                    {/* Phone Tap-to-Call & Metadata */}
                      <div className="flex items-center space-x-3 pt-0.5 text-xs flex-wrap gap-y-1">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {formatActivityDate(item.date)} &bull; By <span className="font-bold text-slate-900 dark:text-slate-100">{getWorkspaceInitials(item.handled_by_team_member_name || item.logged_by || item.sales_person, salespersons, user, activeWorkspace)}</span>
                        </span>

                        {item.channel === 'Email' || item.interaction_type === 'email' ? (
                          item.email_address ? (
                            <a
                              href={`mailto:${item.email_address}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center space-x-1.5 text-xs font-mono font-bold text-purple-700 hover:underline bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200"
                            >
                              <Mail className="w-3.5 h-3.5 text-purple-600" />
                              <span>{item.email_address}</span>
                            </a>
                          ) : (
                            <span className="inline-flex items-center space-x-1.5 text-[11px] font-mono font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                               <Mail className="w-3 h-3 text-slate-400" />
                               <span>No email logged</span>
                            </span>
                          )
                        ) : item.channel === 'Message (WhatsApp/SMS)' || item.channel === 'WhatsApp' ? (
                          item.contact_phone ? (
                             <button
                              type="button"
                              onClick={(e) => {
                                handleInitiate({
                                  companyId: item.company_id,
                                  companyName: item.company_name,
                                  contactId: item.contact_id,
                                  contactName: item.contact_name,
                                  contactPhone: item.contact_phone,
                                  enquiryId: item.enquiry_id,
                                  channel: 'WhatsApp',
                                  externalUrl: getWhatsAppUrl(item.contact_phone),
                                  e
                                });
                              }}
                              className="inline-flex items-center space-x-1.5 text-xs font-mono font-bold text-emerald-700 hover:underline bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 cursor-pointer"
                             >
                               <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
                               <span>{item.contact_phone}</span>
                             </button>
                          ) : (
                             <span className="inline-flex items-center space-x-1.5 text-[11px] font-mono font-bold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200">
                               <MessageSquare className="w-3 h-3 text-slate-400" />
                               <span>No phone logged</span>
                            </span>
                          )
                        ) : item.contact_phone ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              handleInitiate({
                                companyId: item.company_id,
                                companyName: item.company_name,
                                contactId: item.contact_id,
                                contactName: item.contact_name,
                                contactPhone: item.contact_phone,
                                enquiryId: item.enquiry_id,
                                channel: 'Call',
                                externalUrl: `tel:${item.contact_phone}`,
                                e
                              });
                            }}
                            className="inline-flex items-center space-x-1.5 text-xs font-mono font-bold text-blue-700 hover:underline bg-blue-50 px-2.5 py-1 rounded-lg border border-blue-200 cursor-pointer"
                          >
                            <PhoneCall className="w-3.5 h-3.5 text-blue-600" />
                            <span>{item.contact_phone}</span>
                          </button>
                        ) : item.email_address ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              handleInitiate({
                                companyId: item.company_id,
                                companyName: item.company_name,
                                contactId: item.contact_id,
                                contactName: item.contact_name,
                                contactEmail: item.email_address,
                                enquiryId: item.enquiry_id,
                                channel: 'Email',
                                externalUrl: `mailto:${item.email_address}`,
                                e
                              });
                            }}
                            className="inline-flex items-center space-x-1.5 text-xs font-mono font-bold text-purple-700 hover:underline bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200 cursor-pointer"
                          >
                            <Mail className="w-3.5 h-3.5 text-purple-600" />
                            <span>{item.email_address}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-amber-600 italic font-medium">
                            No contact info
                          </span>
                        )}

                        {item.geography && (
                          <span className="text-[11px] text-slate-500 font-medium flex items-center space-x-1">
                            <MapPin className="w-3.5 h-3.5 text-slate-400" />
                            <span>{item.geography}</span>
                          </span>
                        )}

                        {item.enquiry_quote_ref && (
                          <span className="text-[11px] text-purple-700 font-bold bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                            Quote: {item.enquiry_quote_ref}
                          </span>
                        )}
                      </div>

                      {item.requirement_notes && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate pt-1 font-sans italic">
                          "{item.requirement_notes}"
                        </p>
                      )}
                  </div>

                  {/* Fast Action Buttons */}
                  <div className="flex items-center gap-1.5 shrink-0 border-t md:border-t-0 pt-2.5 md:pt-0 border-slate-100 dark:border-slate-800">
                    {canUserClickRecord(user, item, salespersons, activeWorkspace?.id) ? (
                      <>
                        {(() => {
                          const chan = (item.channel || '').toLowerCase();
                          const isEmail = chan.includes('email') || chan === 'mail';
                          const isWhatsApp = chan.includes('whatsapp') || chan.includes('message') || chan.includes('sms');
                          const emailTarget = item.email_address || (item.contact_phone && item.contact_phone.includes('@') ? item.contact_phone : '');
                          const phoneTarget = item.contact_phone && !item.contact_phone.includes('@') ? item.contact_phone : '';

                          if (isEmail && emailTarget) {
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  handleInitiate({
                                    companyId: item.company_id,
                                    companyName: item.company_name,
                                    contactId: item.contact_id,
                                    contactName: item.contact_name,
                                    contactEmail: emailTarget,
                                    enquiryId: item.enquiry_id,
                                    channel: 'Email',
                                    externalUrl: `mailto:${emailTarget}`,
                                    e
                                  });
                                }}
                                className="p-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-md transition flex items-center justify-center cursor-pointer shadow-2xs"
                                title={`Send Email (${emailTarget})`}
                              >
                                <Mail className="w-3.5 h-3.5 text-white" />
                              </button>
                            );
                          }

                          if (isWhatsApp && (phoneTarget || item.contact_phone)) {
                            const waPhone = phoneTarget || item.contact_phone;
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  handleInitiate({
                                    companyId: item.company_id,
                                    companyName: item.company_name,
                                    contactId: item.contact_id,
                                    contactName: item.contact_name,
                                    contactPhone: waPhone,
                                    enquiryId: item.enquiry_id,
                                    channel: 'WhatsApp',
                                    externalUrl: getWhatsAppUrl(waPhone),
                                    e
                                  });
                                }}
                                className="p-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md transition flex items-center justify-center cursor-pointer shadow-2xs"
                                title={`Send WhatsApp (${waPhone})`}
                              >
                                <MessageSquare className="w-3.5 h-3.5 text-white" />
                              </button>
                            );
                          }

                          if (item.contact_phone) {
                            return (
                              <button
                                type="button"
                                onClick={(e) => {
                                  handleInitiate({
                                    companyId: item.company_id,
                                    companyName: item.company_name,
                                    contactId: item.contact_id,
                                    contactName: item.contact_name,
                                    contactPhone: item.contact_phone,
                                    enquiryId: item.enquiry_id,
                                    channel: 'Call',
                                    externalUrl: `tel:${item.contact_phone}`,
                                    e
                                  });
                                }}
                                className="p-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-md transition flex items-center justify-center cursor-pointer shadow-2xs"
                                title="Execute Activity (Tap to Open Activity Drawer)"
                              >
                                <PhoneCall className="w-3.5 h-3.5 text-white" />
                              </button>
                            );
                          }

                          return null;
                        })()}

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDetailEntry(item);
                          }}
                          className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                          title="View Call Log"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>

                        {canEditOrDeleteRecord(user, item) && (
                          <button
                            type="button"
                            onClick={() => handleEditActivityLog(item)}
                            className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                            title="Edit Activity Log"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {canEditOrDeleteRecord(user, item) && (
                          <button
                            type="button"
                            onClick={() => {
                              handleDeleteLog(item, {
                                confirmTitle: 'Delete Scheduled Call',
                                confirmMessage: 'Are you sure you want to delete this scheduled call? This action cannot be undone.'
                              });
                            }}
                            className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                            title="Delete Scheduled Call"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => openFastQueueLogger(item)}
                          className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-bold rounded-md shadow-2xs transition flex items-center space-x-1.5 cursor-pointer shrink-0"
                        >
                          <Zap className="w-3.5 h-3.5 text-amber-400 dark:text-amber-500 fill-amber-400 dark:fill-amber-500" />
                          <span>Execute Task</span>
                        </button>
                      </>
                    ) : (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-500 text-[10px] font-semibold border border-slate-200 dark:border-slate-700">
                        🔒 Restricted View
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
            {queueItems.length === 0 && (
              queueSearchTerm.trim() ? (
                <div className="p-10 text-center bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 shadow-2xs space-y-3">
                  <div className="w-12 h-12 rounded-full bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
                    <Search className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">No Matching Scheduled Tasks Found</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    No queued follow-ups match <span className="font-semibold text-slate-700 dark:text-slate-300">"{queueSearchTerm}"</span> in this timeframe. Try broadening your keywords or clearing the filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => setQueueSearchTerm('')}
                    className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/80 dark:hover:bg-blue-900 text-blue-700 dark:text-blue-300 text-xs font-bold transition cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Clear Search Filter</span>
                  </button>
                </div>
              ) : (
                <div className="p-12 text-center bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
                  <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">Queue is Clear!</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                    No scheduled calls are due today or overdue for this workspace. Schedule your next outreach touchpoint or log a completed call.
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setDrawerMode('create');
                        setEditingLog(null);
                        if (onOpenActivityDrawer) {
                          onOpenActivityDrawer({
                            channel: 'Call',
                            drawerMode: 'create'
                          });
                        } else {
                          setIsActivityDrawerOpen(true);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Log / Schedule Call</span>
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: FULL CALL LOG HISTORY & SEARCH */}
      {subTab === 'log' && (
        <div className="space-y-3">
          <div className="space-y-3">
            {/* Conditional Bulk Actions Bar (Only visible when Marking Mode is active) */}
            {isMarkingMode && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200">
                <div className="flex items-center space-x-3">
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={
                        filteredHistoryLogs.length > 0 &&
                        filteredHistoryLogs.every((l) => l.id && selectedLogIds.includes(l.id))
                      }
                      onChange={(e) => {
                        const allIds = filteredHistoryLogs.map((l) => l.id!).filter(Boolean);
                        if (e.target.checked) {
                          setSelectedLogIds((prev) => Array.from(new Set([...prev, ...allIds])));
                        } else {
                          setSelectedLogIds((prev) => prev.filter((id) => !allIds.includes(id)));
                        }
                      }}
                      className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                    />
                    <span>Select All ({filteredHistoryLogs.length})</span>
                  </label>

                  {selectedLogIds.length > 0 && (
                    <span className="text-xs font-bold text-blue-700 dark:text-blue-300 bg-blue-100 dark:bg-blue-900/60 px-2.5 py-0.5 rounded-full font-mono">
                      {selectedLogIds.length} Selected
                    </span>
                  )}
                </div>

                <div className="flex items-center space-x-2">
                  {selectedLogIds.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          triggerToast(`Batch Reassign queued for ${selectedLogIds.length} logs`, 'info');
                        }}
                        className="px-3 py-1 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer"
                      >
                        <Users2 className="w-3.5 h-3.5 text-blue-500" />
                        <span>Reassign ({selectedLogIds.length})</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          if (getUserWorkspaceRole(user, activeWorkspace?.id, activeWorkspace) === 'Viewer') {
                            triggerToast('Read-only viewers cannot delete records.', 'error');
                            return;
                          }
                          const confirmDelete = await askConfirm(
                            'Batch Delete Logs',
                            `Are you sure you want to permanently delete ${selectedLogIds.length} log(s)? This action cannot be undone.`,
                            true,
                            'Delete Logs',
                            'Cancel'
                          );
                          if (!confirmDelete) return;

                          try {
                            for (const id of selectedLogIds) {
                              const targetItem = logs.find((l) => l.id === id) || { id };
                              await handleDeleteLog(targetItem, { hardDelete: true, skipConfirm: true, silentToast: true });
                            }
                            setSelectedLogIds([]);
                            triggerToast(`Successfully deleted ${selectedLogIds.length} interaction log(s)`, 'success');
                          } catch (err: any) {
                            console.error('Error in batch delete:', err);
                            triggerToast('Failed to delete selected logs: ' + (err?.message || err), 'error');
                          }
                        }}
                        className="px-3 py-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold flex items-center space-x-1.5 transition cursor-pointer shadow-xs"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete ({selectedLogIds.length})</span>
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setIsMarkingMode(false);
                      setSelectedLogIds([]);
                    }}
                    className="px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Done
                  </button>
                </div>
              </div>
            )}
            
            {viewMode === 'card' ? (
              paginatedLogs.map((log, index) => {
                const prevLog = index > 0 ? paginatedLogs[index - 1] : null;
                const prevDateKey = prevLog ? getDateKey(prevLog.date || prevLog.createdAt) : null;
                const currentDateKey = getDateKey(log.date || log.createdAt);
                const isFirstInGroup = prevDateKey !== currentDateKey;
                const count = dayCounts[currentDateKey] || 1;

                const isSuppressed = isEntrySuppressedByDNC(log);
                const handledBy = getWorkspaceInitials(
                  log.handled_by_team_member_name || log.logged_by || log.sales_person,
                  salespersons,
                  user,
                  activeWorkspace
                );
                const type = (log.channel || log.interaction_type || 'call').toLowerCase();
                const isSelected = !!(log.id && selectedLogIds.includes(log.id));

                const company = companies?.find(c => c.id === log.company_id);
                const temp = company?.temperature || 'Cold';
                let TempIcon = Snowflake;
                let tempColorClass = 'text-blue-500 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-400';
                if (temp === 'Hot') {
                  TempIcon = Flame;
                  tempColorClass = 'text-orange-500 bg-orange-50 dark:bg-orange-900/30 dark:text-orange-400';
                } else if (temp === 'Warm') {
                  TempIcon = Sun;
                  tempColorClass = 'text-amber-500 bg-amber-50 dark:bg-amber-900/30 dark:text-amber-400';
                }

                let ChannelIcon = Phone;
                let channelColorClass = 'text-blue-500 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-400';
                if (type.includes('email') || type.includes('mail') || (log.contact_phone && log.contact_phone.includes('@'))) {
                  ChannelIcon = Mail;
                  channelColorClass = 'text-purple-500 bg-purple-50 dark:bg-purple-900/30 dark:text-purple-400';
                }
                else if (type.includes('whatsapp') || type.includes('message') || type.includes('sms')) {
                  ChannelIcon = MessageSquare;
                  channelColorClass = 'text-green-500 bg-green-50 dark:bg-green-900/30 dark:text-green-400';
                }
                else if (type.includes('meeting') || type.includes('meet') || type.includes('video') || type.includes('zoom')) {
                  ChannelIcon = Users;
                  channelColorClass = 'text-orange-500 bg-orange-50 dark:bg-orange-900/30 dark:text-orange-400';
                }
                else if (type.includes('site') || type.includes('visit') || type.includes('location')) {
                  ChannelIcon = MapPin;
                  channelColorClass = 'text-teal-500 bg-teal-50 dark:bg-teal-900/30 dark:text-teal-400';
                }
                else if (type.includes('task') || type.includes('admin') || type.includes('internal')) {
                  ChannelIcon = FileText;
                  channelColorClass = 'text-gray-500 bg-gray-50 dark:bg-gray-900/30 dark:text-gray-400';
                }
                else if (type.includes('call') || type.includes('phone') || type.includes('voice')) {
                  ChannelIcon = Phone;
                  channelColorClass = 'text-blue-500 bg-blue-50 dark:bg-blue-900/30 dark:text-blue-400';
                }

                return (
                  <React.Fragment key={log.id || `log-card-${index}`}>
                    {isFirstInGroup && (
                      <div className="flex items-center gap-3 py-2.5 my-1.5 select-none" key={`divider-${currentDateKey}-${index}`}>
                        <div className="h-px bg-slate-200 dark:bg-slate-800 flex-1" />
                        <div className="flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold shadow-2xs border border-slate-200/80 dark:border-slate-700/80">
                          <Calendar className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                          <span>{formatDateDivider(log.date || log.createdAt)}</span>
                          <span className="text-[11px] text-slate-400 font-normal font-mono">
                            ({count} {count === 1 ? 'Log' : 'Logs'})
                          </span>
                        </div>
                        <div className="h-px bg-slate-200 dark:bg-slate-800 flex-1" />
                      </div>
                    )}
                    {log.isInternalOps ? (
                      /* INTERNAL OPS CARD */
                      <div
                        key={log.id}
                        className={`group p-3.5 sm:p-4 rounded-xl border transition-all ${
                          isSelected && isMarkingMode
                            ? 'bg-indigo-50/50 border-indigo-300 dark:bg-indigo-950/20 dark:border-indigo-800 shadow-2xs'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-xs'
                        }`}
                      >
                        {/* Primary Header Row (Single-Line Scan) */}
                        <div className="flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
                          {/* Left: Checkbox, Ops Icon, Task Title, Category Badge, Requester Pill */}
                          <div className="flex items-center space-x-2.5 min-w-0 flex-wrap sm:flex-nowrap">
                            {isMarkingMode && (
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={(chk) => {
                                  if (!log.id) return;
                                  if (chk.target.checked) {
                                    setSelectedLogIds((prev) => [...prev, log.id!]);
                                  } else {
                                    setSelectedLogIds((prev) => prev.filter((id) => id !== log.id));
                                  }
                                }}
                                className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                              />
                            )}

                            <div className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                              <Briefcase className="w-3.5 h-3.5" />
                            </div>

                            <div className="flex items-center gap-2 flex-wrap min-w-0">
                              <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate max-w-[200px] sm:max-w-xs md:max-w-md">
                                {log.title || 'Untitled Internal Task'}
                              </span>

                              {/* Category badge */}
                              {log.internalCategory && (
                                <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold border ${getCategoryBadgeStyle(log.internalCategory)}`}>
                                  {log.internalCategory}
                                </span>
                              )}

                              {/* Requester pill */}
                              {log.requester && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                  <User className="w-2.5 h-2.5 text-slate-400" />
                                  <span>Req: {log.requester}</span>
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Right: Duration, Timestamp, Rep Badge, Action buttons */}
                          <div className="flex items-center space-x-2 shrink-0 ml-auto">
                            {/* Duration / Effort display */}
                            {typeof log.durationMinutes === 'number' && log.durationMinutes > 0 && (
                              <div className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 text-slate-700 dark:text-slate-300 text-[11px] font-mono font-medium">
                                <Clock className="w-3 h-3 text-indigo-500" />
                                <span>
                                  {log.durationMinutes >= 60
                                    ? `${Math.floor(log.durationMinutes / 60)}h ${log.durationMinutes % 60 ? `${log.durationMinutes % 60}m` : ''}`
                                    : `${log.durationMinutes} mins`}
                                </span>
                              </div>
                            )}

                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-xs text-slate-500 dark:text-slate-400 font-medium tabular-nums whitespace-nowrap">
                                {formatActivityDate(log.date || log.createdAt)}
                              </span>
                              {(log.status === 'CANCELLED' || (log.status || '').toLowerCase() === 'cancelled' || (log.status || '').toLowerCase() === 'canceled' || (log.interaction_type || '').toLowerCase().includes('cancel')) && (
                                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 shadow-2xs font-sans">
                                  [Cancelled]
                                </span>
                              )}
                            </div>

                            {/* Rep badge */}
                            <div
                              className="w-6 h-6 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0"
                              title={`Handled by ${handledBy}`}
                            >
                              {handledBy}
                            </div>

                            {/* Actions */}
                            <div className="flex items-center space-x-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedDetailEntry(log);
                                }}
                                title="View Details"
                                className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingLog(log);
                                  setDrawerMode('edit');
                                  if (onOpenActivityDrawer) {
                                    onOpenActivityDrawer({ 
                                      channel: 'Internal Task', 
                                      drawerMode: 'edit',
                                      existingLog: log,
                                      logToEdit: log,
                                      initialIsInternalOps: true
                                    });
                                  } else {
                                    setIsActivityDrawerOpen(true);
                                  }
                                }}
                                title="Edit Internal Task"
                                className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 transition cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              {canEditOrDeleteRecord(user, log, activeWorkspace?.id) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleDeleteLog(log, {
                                      confirmTitle: 'Delete Internal Task',
                                      confirmMessage: 'Are you sure you want to delete this internal task? It will be moved to the Trash Bin.'
                                    });
                                  }}
                                  title="Delete"
                                  className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Secondary Row: Deliverable Link & Notes */}
                        <div className="mt-2 pl-9 space-y-1.5">
                          {log.deliverableUrl && (
                            <div className="flex items-center gap-1.5">
                              <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Deliverable:</span>
                              <a
                                href={log.deliverableUrl.startsWith('http') ? log.deliverableUrl : `https://${log.deliverableUrl}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline max-w-md truncate"
                                title={log.deliverableUrl}
                              >
                                <ExternalLink className="w-3 h-3 shrink-0" />
                                <span className="truncate">{log.deliverableUrl}</span>
                              </a>
                            </div>
                          )}

                          {(log.requirement_notes || log.notes) && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line leading-relaxed bg-slate-50 dark:bg-slate-950/40 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800/60">
                              {log.requirement_notes || log.notes}
                            </p>
                          )}
                        </div>
                      </div>
                    ) : (
                    <div
                      key={log.id}
                    className={`group p-3.5 sm:p-4 rounded-xl border transition-all ${
                      isSelected && isMarkingMode
                        ? 'bg-blue-50/50 border-blue-300 dark:bg-blue-950/20 dark:border-blue-800 shadow-2xs'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:shadow-xs'
                    }`}
                  >
                    {/* Primary Header Row (Single-Line Scan) */}
                    <div className="flex items-center justify-between gap-3 flex-wrap sm:flex-nowrap">
                      {/* Left: Selection checkbox, Company Name, Google Search, Timestamp, DNC / Badges */}
                      <div className="flex items-center space-x-2 min-w-0 flex-wrap sm:flex-nowrap">
                        {isMarkingMode && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={(chk) => {
                              if (!log.id) return;
                              if (chk.target.checked) {
                                setSelectedLogIds((prev) => [...prev, log.id!]);
                              } else {
                                setSelectedLogIds((prev) => prev.filter((id) => id !== log.id));
                              }
                            }}
                            className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                          />
                        )}
                        <span 
                          className={`text-sm font-semibold truncate hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer max-w-[200px] sm:max-w-xs md:max-w-md ${log.company_name || log.company_id ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}
                          onClick={() => handleOpenCompany360ForLog(log)}
                          title={`View 360° details for ${getResolvedCompanyName(log)}`}
                        >
                          {getResolvedCompanyName(log) || 'Unlinked Account'}
                        </span>
                        {getResolvedCompanyName(log) && getResolvedCompanyName(log) !== 'Unlinked Account' && (
                          <GoogleSearchButton
                            companyName={getResolvedCompanyName(log)}
                            location={log.company_id ? companyMap.get(log.company_id)?.city : undefined}
                            size="xs"
                          />
                        )}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs text-slate-500 dark:text-slate-400 font-medium tabular-nums whitespace-nowrap">
                            {formatActivityDate(log.date || log.createdAt)}
                          </span>
                          {(log.status === 'CANCELLED' || (log.status || '').toLowerCase() === 'cancelled' || (log.status || '').toLowerCase() === 'canceled' || (log.interaction_type || '').toLowerCase().includes('cancel')) && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 shadow-2xs font-sans">
                              [Cancelled]
                            </span>
                          )}
                        </div>
                        {isSuppressed && (
                          <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[9px] font-bold bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 shrink-0">
                            <ShieldAlert className="w-2.5 h-2.5 mr-1" />
                            DNC
                          </span>
                        )}
                        {log.company_id && (
                          <>
                            {(() => {
                              const compObj = companies.find((c) => c.id === log.company_id);
                              const rel = (compObj?.relationship || '').toLowerCase();
                              const isVend = rel.includes('vendor') || rel.includes('supplier') || rel.includes('both');
                              return isVend ? (
                                <span className="px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 uppercase tracking-wider shrink-0">
                                  Vendor
                                </span>
                              ) : null;
                            })()}
                            <IndustryBadge company={companies.find((c) => c.id === log.company_id)} size="sm" />
                          </>
                        )}
                      </div>

                      {/* Right: Compact Action Cluster */}
                      <div className="flex items-center space-x-1.5 shrink-0 ml-auto">
                        {/* Rep / Agent badge */}
                        <div
                          className="w-6 h-6 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0"
                          title={`Handled by ${handledBy}`}
                        >
                          {handledBy}
                        </div>

                        {/* Temperature icon */}
                        <TemperatureBadge
                          companyId={log.company_id}
                          temperature={temp}
                          isDnc={company?.is_dnc}
                          variant="icon"
                          size="sm"
                          companies={companies}
                          setCompanies={setCompanies}
                        />

                        {/* Channel indicator */}
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${channelColorClass}`}
                          title={`Channel: ${type}`}
                        >
                          <ChannelIcon className="w-3 h-3" />
                        </div>

                        {/* Quick action buttons */}
                        {canUserClickRecord(user, log, salespersons, activeWorkspace?.id) ? (
                          <div className="flex items-center space-x-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDetailEntry(log);
                              }}
                              title="View Details"
                              className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLog(log);
                                setDrawerMode('edit');
                                if (onOpenActivityDrawer) {
                                  onOpenActivityDrawer({ 
                                    channel: log.channel || 'Call', 
                                    drawerMode: 'edit',
                                    existingLog: log,
                                    logToEdit: log,
                                    companyId: log.company_id
                                  });
                                } else {
                                  setIsActivityDrawerOpen(true);
                                }
                              }}
                              title="Edit"
                              className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {canEditOrDeleteRecord(user, log, activeWorkspace?.id) && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleDeleteLog(log, {
                                    confirmTitle: 'Delete Interaction Log',
                                    confirmMessage: 'Are you sure you want to delete this interaction log? It will be moved to the Trash Bin.'
                                  });
                                }}
                                title="Delete"
                                className="p-1.5 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-400 font-semibold px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700">
                            Restricted
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Secondary Row: Contact Name, Phone/Direct line or Email, Disposition Pill & Note Snippet */}
                    <div className="mt-1.5 pl-6 flex flex-col gap-1">
                      <div className="flex items-center space-x-2 flex-wrap gap-y-1">
                        {(log.contact_name || log.contact_phone || (log as any).email_address) && (() => {
                          const channelLower = (log.channel || log.interaction_type || '').toLowerCase();
                          const isEmail = channelLower.includes('email') || channelLower === 'mail' || Boolean(log.contact_phone && log.contact_phone.includes('@'));
                          const rawEmail = (log as any).email_address || (log.contact_phone && log.contact_phone.includes('@') ? log.contact_phone : '');
                          const rawPhone = log.contact_phone && !log.contact_phone.includes('@') ? log.contact_phone : '';

                          const rawContact = (log.contact_name || (log as any).contactPerson || '').trim();
                          const isMainline = !rawContact ||
                            rawContact.toLowerCase() === 'no contact person' ||
                            rawContact.toLowerCase() === 'company mainline' ||
                            rawContact.toLowerCase() === 'mainline' ||
                            rawContact.toLowerCase() === 'unassigned';

                          const comp = log.company_id ? companyMap.get(log.company_id) : null;
                          const compPhones = comp ? getCompanyPhones(comp) : [];
                          const matchedPhone = compPhones.find((p) => (p.value && rawPhone && isSamePhoneNumber(p.value, rawPhone)) || p.value === rawPhone || p.number === rawPhone);
                          const phoneLabel = matchedPhone?.label || (log as any).phone_label || (log as any).phoneLabel || 'Phone';

                          if (isEmail) {
                            return (
                              <span className="inline-flex items-center space-x-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                                <Mail className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 shrink-0" />
                                {!isMainline ? (
                                  <span>
                                    Contact: {rawContact}{' '}
                                    {rawEmail && (
                                      <span className="font-mono text-[11px] font-normal text-purple-600 dark:text-purple-400">
                                        ({rawEmail})
                                      </span>
                                    )}
                                  </span>
                                ) : (
                                  <span className="font-mono text-[11px] font-medium text-purple-600 dark:text-purple-400">
                                    {rawEmail ? `Mainline (Email: ${rawEmail})` : 'Email Outreach'}
                                  </span>
                                )}
                              </span>
                            );
                          }

                          if (!isMainline) {
                            return (
                              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 inline-flex items-center space-x-1">
                                <User className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                <span>Contact: {rawContact}</span>
                                {rawPhone && (
                                  <span className={`font-mono text-[11px] font-normal text-slate-500 dark:text-slate-400 ${log.status === 'Invalid Number' ? 'line-through text-red-400' : ''}`}>
                                    ({rawPhone})
                                  </span>
                                )}
                              </span>
                            );
                          }

                          return (
                            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center space-x-1">
                              <Building className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              {rawPhone ? (
                                <span className={`font-mono text-slate-700 dark:text-slate-300 ${log.status === 'Invalid Number' ? 'line-through text-red-400' : ''}`}>
                                  Mainline ({phoneLabel || 'Phone'}: {rawPhone})
                                </span>
                              ) : (
                                <span className="text-slate-500 dark:text-slate-400">Company Mainline</span>
                              )}
                            </span>
                          );
                        })()}

                        {/* Disposition Pill */}
                        {(() => {
                          const normStatus = normalizeStatusBadgeLabel(log.status, log.channel || log.interaction_type || 'Phone Call');
                          const isCancelled = log.status === 'CANCELLED' || normStatus === 'Cancelled' || normStatus === 'Canceled' || (log.status || '').toLowerCase() === 'cancelled';
                          if (isCancelled) {
                            return (
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/60 shadow-2xs font-sans">
                                [Cancelled]
                              </span>
                            );
                          }
                          const isConnected = normStatus === 'Connected' || normStatus === 'Sent' || isSuccessStatus(log.status) || isSuccessStatus(normStatus);
                          const isFailed = normStatus === 'Invalid Number' || normStatus === 'Failed';
                          const isDroppedOrBusy = normStatus === 'Call Dropped' || normStatus === 'No Answer' || normStatus === 'Busy';

                          let pillStyle = 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';
                          if (isConnected) {
                            pillStyle = 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
                          } else if (isFailed) {
                            pillStyle = 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
                          } else if (isDroppedOrBusy) {
                            pillStyle = 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
                          }

                          return (
                            <span className={`inline-flex items-center px-2 py-0.2 rounded text-[10px] font-bold border ${pillStyle}`}>
                              {normStatus}
                            </span>
                          );
                        })()}

                        {/* Outcome */}
                        {log.outcome && (
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                            → {log.outcome}
                          </span>
                        )}

                        {/* Follow-up if scheduled */}
                        {log.next_followup_date && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold font-mono text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0.2 rounded border border-amber-200 dark:border-amber-800">
                            <Clock className="w-2.5 h-2.5" />
                            <span>Next: {formatOverdueDisplayDate(log.next_followup_date)}</span>
                          </span>
                        )}
                      </div>

                      {/* Truncated Interaction Note */}
                      {(log.requirement_notes || (log as any).notes) && (
                        <p className="truncate max-w-2xl text-xs text-slate-500 dark:text-slate-400 italic">
                          "{log.requirement_notes || (log as any).notes}"
                        </p>
                      )}
                    </div>
                  </div>
                )}
                </React.Fragment>
              );
              })
            ) : (
              <div className="w-full space-y-2.5">
                {/* MOBILE ACTIVITY CARDS (< 640px) */}
                <div className="block sm:hidden space-y-2.5">
                  {paginatedLogs.map((log, index) => {
                    const { datePart, timePart } = formatActivityDateParts(log.date || log.createdAt);
                    const companyNameStr = log.isInternalOps
                      ? (log.title || 'Internal Task')
                      : (getResolvedCompanyName(log) || 'Unlinked Account');
                    const rawContact = (log.contact_name || (log as any).contactPerson || '').trim();
                    const contactLabel = log.isInternalOps
                      ? (log.requester || 'Internal Ops')
                      : (rawContact && rawContact.toLowerCase() !== 'no contact person' ? rawContact : 'Company Mainline');
                    const rawPhone = log.contact_phone && !log.contact_phone.includes('@') ? log.contact_phone : '';
                    const cleanDigits = rawPhone.replace(/[^\d+]/g, '');
                    const waDigits = rawPhone.replace(/[^\d]/g, '');
                    const normStatus = normalizeStatusBadgeLabel(log.status, log.channel || log.interaction_type || 'Phone Call');
                    const isConnected = normStatus === 'Connected' || normStatus === 'Sent' || isSuccessStatus(log.status) || isSuccessStatus(normStatus);
                    const isFailed = normStatus === 'Invalid Number' || normStatus === 'Failed';
                    const noteText = (log.requirement_notes || (log as any).notes || '').trim();

                    return (
                      <div
                        key={log.id || `mob-log-${index}`}
                        onClick={() => setSelectedDetailEntry(log)}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 shadow-2xs space-y-2.5 active:bg-slate-50 dark:active:bg-slate-800/60 transition cursor-pointer"
                      >
                        {/* Top Row: Channel Badge, Status Badge & Timestamp */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 truncate">
                              {log.isInternalOps ? (log.internalCategory || 'Internal Ops') : (log.channel === 'Message (WhatsApp/SMS)' ? 'WhatsApp' : (log.channel || 'Call'))}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border truncate ${
                                isConnected
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                  : isFailed
                                  ? 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
                                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                              }`}
                            >
                              {normStatus}
                            </span>
                          </div>
                          <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 shrink-0">
                            {datePart}{timePart ? ` · ${timePart}` : ''}
                          </span>
                        </div>

                        {/* Company & Contact Person */}
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug line-clamp-1">
                            {companyNameStr}
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            <span className="truncate font-medium">{contactLabel}</span>
                            {log.outcome && (
                              <span className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 truncate max-w-[160px]">
                                {log.outcome}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* 2-Line Note Preview */}
                        {noteText && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
                            {noteText}
                          </p>
                        )}

                        {/* Next Follow-up Pill if present */}
                        {log.next_followup_date && (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono font-semibold text-amber-700 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/40 px-2.5 py-1 rounded-lg border border-amber-200/80 dark:border-amber-800/60">
                            <Clock className="w-3 h-3 shrink-0" />
                            <span>Follow-up: {formatOverdueDisplayDate(log.next_followup_date)}</span>
                          </div>
                        )}

                        {/* 3 Direct Actions: Call, WhatsApp, Log Follow-up */}
                        <div
                          className="grid grid-cols-3 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {cleanDigits ? (
                            <a
                              href={`tel:${cleanDigits}`}
                              className="h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60 text-[11px] font-bold flex items-center justify-center gap-1"
                            >
                              <PhoneCall className="w-3 h-3 shrink-0" />
                              <span>Call</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled
                              className="h-8 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-slate-300 dark:text-slate-600 border border-slate-200/60 dark:border-slate-800 text-[11px] font-bold flex items-center justify-center gap-1 cursor-not-allowed"
                            >
                              <PhoneCall className="w-3 h-3 shrink-0" />
                              <span>Call</span>
                            </button>
                          )}

                          {waDigits ? (
                            <a
                              href={`https://wa.me/${waDigits}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-8 rounded-lg bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800/60 text-[11px] font-bold flex items-center justify-center gap-1"
                            >
                              <MessageSquare className="w-3 h-3 shrink-0" />
                              <span>WhatsApp</span>
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled
                              className="h-8 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-slate-300 dark:text-slate-600 border border-slate-200/60 dark:border-slate-800 text-[11px] font-bold flex items-center justify-center gap-1 cursor-not-allowed"
                            >
                              <MessageSquare className="w-3 h-3 shrink-0" />
                              <span>WhatsApp</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setEditingLog(null);
                              setDrawerMode('log');
                              if (onOpenActivityDrawer) {
                                onOpenActivityDrawer({
                                  channel: log.channel || 'Phone Call',
                                  drawerMode: 'create',
                                  companyId: log.company_id,
                                  companyName: log.company_name,
                                  contactId: log.contact_id,
                                  contactName: log.contact_name,
                                  contactPhone: log.contact_phone
                                });
                              } else {
                                setIsActivityDrawerOpen(true);
                              }
                            }}
                            className="h-8 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Plus className="w-3 h-3 shrink-0" />
                            <span>Follow-up</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* DESKTOP ACTIVITY TABLE (>= 640px, aligned to Enquiries & Quotes baseline) */}
                {(() => {
                  const isInternalTable =
                    historyActivityType === 'internal' ||
                    channelFilter.toLowerCase().trim() === 'internal task';
                  const tableColCount = isInternalTable ? 8 : 6;
                  return (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800/80 rounded-xl shadow-2xs overflow-hidden">
                  <div className="hidden sm:block w-full overflow-x-auto scrollbar-thin relative border-b border-slate-200 dark:border-slate-800">
                    <table className="w-full min-w-[920px] lg:min-w-0 lg:table-fixed text-left border-collapse text-xs font-sans text-slate-600 dark:text-slate-400">
                      <colgroup>
                        {isInternalTable ? (
                          <>
                            <col className={isMarkingMode ? 'w-[140px]' : 'w-[120px]'} />
                            <col className="w-auto" />
                            <col className="w-[116px]" />
                            <col className="w-[116px]" />
                            <col className="w-[72px]" />
                            <col className="w-[128px]" />
                            <col className="w-[60px]" />
                            <col className="w-[140px]" />
                          </>
                        ) : (
                          <>
                            <col className={isMarkingMode ? 'w-[140px]' : 'w-[120px]'} />
                            <col className="w-auto" />
                            <col className="w-[176px]" />
                            <col className="w-[168px]" />
                            <col className="w-[60px]" />
                            <col className="w-[140px]" />
                          </>
                        )}
                      </colgroup>
                      <thead className="sticky top-0 z-10 bg-slate-50/95 dark:bg-slate-800/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 shadow-[0_1px_0_0_rgba(226,232,240,1)] dark:shadow-[0_1px_0_0_rgba(30,41,59,1)] text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 select-none">
                    {isInternalTable ? (
                      <tr>
                        <th className="py-2 px-3 whitespace-nowrap bg-slate-50 dark:bg-slate-900">
                          <div className="inline-flex items-center gap-2">
                            {isMarkingMode && (
                              <input
                                type="checkbox"
                                checked={paginatedLogs.length > 0 && paginatedLogs.every((l) => l.id && selectedLogIds.includes(l.id))}
                                onChange={(e) => {
                                  const pageIds = paginatedLogs.map((l) => l.id!).filter(Boolean);
                                  if (e.target.checked) {
                                    setSelectedLogIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                                  } else {
                                    setSelectedLogIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                                  }
                                }}
                                className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                                title="Select all on current page"
                                aria-label="Select all on current page"
                              />
                            )}
                            <span>Date</span>
                          </div>
                        </th>
                        <th className="py-2 px-3 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Task Title &amp; Notes</th>
                        <th className="py-2 px-2.5 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Category</th>
                        <th className="py-2 px-2.5 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Requester</th>
                        <th className="py-2 px-2 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Effort</th>
                        <th className="py-2 px-2.5 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Deliverable</th>
                        <th className="py-2 px-2 text-center whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Agent</th>
                        <th className="py-2 pl-2 pr-4 text-right whitespace-nowrap bg-slate-50 dark:bg-slate-900">Actions</th>
                      </tr>
                    ) : (
                      <tr>
                        <th className="py-2 px-3 whitespace-nowrap bg-slate-50 dark:bg-slate-900">
                          <div className="inline-flex items-center gap-2">
                            {isMarkingMode && (
                              <input
                                type="checkbox"
                                checked={paginatedLogs.length > 0 && paginatedLogs.every((l) => l.id && selectedLogIds.includes(l.id))}
                                onChange={(e) => {
                                  const pageIds = paginatedLogs.map((l) => l.id!).filter(Boolean);
                                  if (e.target.checked) {
                                    setSelectedLogIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                                  } else {
                                    setSelectedLogIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                                  }
                                }}
                                className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                title="Select all on current page"
                                aria-label="Select all on current page"
                              />
                            )}
                            <span>Date</span>
                          </div>
                        </th>
                        <th className="py-2 px-3 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Client</th>
                        <th className="py-2 px-3 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Contact</th>
                        <th className="py-2 px-3 whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Status / Outcome</th>
                        <th className="py-2 px-2 text-center whitespace-nowrap truncate bg-slate-50 dark:bg-slate-900">Agent</th>
                        <th className="py-2 pl-2 pr-4 text-right whitespace-nowrap bg-slate-50 dark:bg-slate-900">Actions</th>
                      </tr>
                    )}
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {paginatedLogs.map((log, index) => {
                      const prevLog = index > 0 ? paginatedLogs[index - 1] : null;
                      const prevDateKey = prevLog ? getDateKey(prevLog.date || prevLog.createdAt) : null;
                      const currentDateKey = getDateKey(log.date || log.createdAt);
                      const isFirstInGroup = prevDateKey !== currentDateKey;
                      const count = dayCounts[currentDateKey] || 1;

                      const isSelected = !!(log.id && selectedLogIds.includes(log.id));
                      const handledBy = getWorkspaceInitials(log.handled_by_team_member_name || log.logged_by || log.sales_person, salespersons, user, activeWorkspace);
                      const company = companies?.find(c => c.id === log.company_id);

                      return (
                        <React.Fragment key={log.id || `tr-log-${index}`}>
                          {isFirstInGroup && (
                            <tr key={`divider-row-${currentDateKey}-${index}`} className="bg-slate-50/80 dark:bg-slate-950/60 border-y border-slate-200/80 dark:border-slate-800">
                              <td colSpan={tableColCount} className="px-3 py-1.5">
                                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 select-none">
                                  <Calendar className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                                  <span>{formatDateDivider(log.date || log.createdAt)}</span>
                                  <span className="text-[11px] text-slate-400 font-normal font-mono tabular-nums">
                                    ({count} {count === 1 ? 'Log' : 'Logs'})
                                  </span>
                                </div>
                              </td>
                            </tr>
                          )}
                          <tr
                            key={log.id}
                            className={`group transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/60 ${
                              isSelected && isMarkingMode
                                ? isInternalTable
                                  ? 'bg-indigo-50/60 dark:bg-indigo-950/30'
                                  : 'bg-blue-50/60 dark:bg-blue-950/30'
                                : ''
                            }`}
                          >
                          {isInternalTable ? (
                            <>
                              <td className="py-2.5 px-3 align-middle overflow-hidden">
                                <div className="flex items-center gap-2 min-w-0">
                                  {isMarkingMode && (
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(chk) => {
                                        if (!log.id) return;
                                        if (chk.target.checked) setSelectedLogIds((prev) => [...prev, log.id!]);
                                        else setSelectedLogIds((prev) => prev.filter((id) => id !== log.id));
                                      }}
                                      className="rounded border-slate-300 dark:border-slate-700 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                                      aria-label={`Select internal task ${log.title || ''}`}
                                    />
                                  )}
                                  {(() => {
                                    const { datePart, timePart } = formatActivityDateParts(log.date || log.createdAt);
                                    const isCancelled = log.status === 'CANCELLED' || (log.status || '').toLowerCase() === 'cancelled' || (log.status || '').toLowerCase() === 'canceled' || (log.interaction_type || '').toLowerCase().includes('cancel');
                                    return (
                                      <div className="flex flex-col min-w-0">
                                        <span className="text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap truncate tabular-nums">
                                          {datePart}
                                        </span>
                                        <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                          <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap truncate">
                                            {timePart || '—'}
                                          </span>
                                          {isCancelled && (
                                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 font-sans shrink-0">
                                              Cancelled
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 align-middle overflow-hidden">
                                <HoverScrollText
                                  text={log.title || 'Untitled Internal Task'}
                                  className="font-semibold text-slate-900 dark:text-slate-100 text-[13px]"
                                />
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5" title={log.requirement_notes || log.notes || ''}>
                                  {log.requirement_notes || log.notes || '—'}
                                </div>
                              </td>
                              <td className="py-2.5 px-2.5 align-middle overflow-hidden">
                                {log.internalCategory ? (
                                  <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10.5px] font-semibold border truncate max-w-full ${getCategoryBadgeStyle(log.internalCategory)}`}>
                                    {log.internalCategory}
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-xs">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 align-middle overflow-hidden">
                                {log.requester ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 truncate max-w-full">
                                    <User className="w-2.5 h-2.5 text-slate-400 shrink-0" />
                                    <span className="truncate">{log.requester}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-xs">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 whitespace-nowrap align-middle overflow-hidden">
                                {typeof log.durationMinutes === 'number' && log.durationMinutes > 0 ? (
                                  <span className="inline-flex items-center gap-1 text-xs font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300 truncate">
                                    <Clock className="w-3 h-3 text-indigo-500 shrink-0" />
                                    <span>{log.durationMinutes >= 60 ? `${Math.floor(log.durationMinutes / 60)}h ${log.durationMinutes % 60 ? `${log.durationMinutes % 60}m` : ''}` : `${log.durationMinutes}m`}</span>
                                  </span>
                                ) : (
                                  <span className="text-slate-400 text-xs">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-2.5 align-middle overflow-hidden">
                                {log.deliverableUrl ? (
                                  <a
                                    href={log.deliverableUrl.startsWith('http') ? log.deliverableUrl : `https://${log.deliverableUrl}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline truncate max-w-full"
                                    title={log.deliverableUrl}
                                  >
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{log.deliverableUrl.replace(/^https?:\/\//, '')}</span>
                                  </a>
                                ) : (
                                  <span className="text-slate-400 text-xs">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-2 text-center whitespace-nowrap align-middle overflow-hidden">
                                <span className="inline-flex items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700">
                                  {handledBy}
                                </span>
                              </td>
                              <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap align-middle">
                                <div className="flex w-full items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setSelectedDetailEntry(log)}
                                    title="Open internal task details"
                                    className="h-7 px-2.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-2xs transition inline-flex items-center justify-center cursor-pointer shrink-0"
                                  >
                                    Open
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingLog(log);
                                      setDrawerMode('edit');
                                      if (onOpenActivityDrawer) {
                                        onOpenActivityDrawer({
                                          channel: 'Internal Task',
                                          drawerMode: 'edit',
                                          existingLog: log,
                                          logToEdit: log,
                                          initialIsInternalOps: true
                                        });
                                      } else {
                                        setIsActivityDrawerOpen(true);
                                      }
                                    }}
                                    title="Edit internal task"
                                    aria-label="Edit internal task"
                                    className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 border border-transparent hover:border-indigo-200/80 dark:hover:border-indigo-800/60 transition cursor-pointer shrink-0"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                  {canEditOrDeleteRecord(user, log, activeWorkspace?.id) && (
                                    <span className="inline-flex items-center border-l border-slate-200 dark:border-slate-700/80 pl-2 ml-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          handleDeleteLog(log, {
                                            confirmTitle: 'Delete Internal Task',
                                            confirmMessage: 'Are you sure you want to delete this internal task? It will be moved to the Trash Bin.'
                                          });
                                        }}
                                        title="Delete internal task"
                                        aria-label="Delete internal task"
                                        className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-transparent hover:border-rose-200 dark:hover:border-rose-800/60 transition cursor-pointer shrink-0"
                                      >
                                        <Trash className="w-3.5 h-3.5" />
                                      </button>
                                    </span>
                                  )}
                                </div>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="py-2.5 px-3 align-middle overflow-hidden">
                                <div className="flex items-center gap-2 min-w-0">
                                  {isMarkingMode && (
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={(chk) => {
                                        if (!log.id) return;
                                        if (chk.target.checked) setSelectedLogIds((prev) => [...prev, log.id!]);
                                        else setSelectedLogIds((prev) => prev.filter((id) => id !== log.id));
                                      }}
                                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                                      aria-label={`Select log for ${getResolvedCompanyName(log) || 'client'}`}
                                    />
                                  )}
                                  {(() => {
                                    const { datePart, timePart } = formatActivityDateParts(log.date || log.createdAt);
                                    const isCancelled = log.status === 'CANCELLED' || (log.status || '').toLowerCase() === 'cancelled' || (log.status || '').toLowerCase() === 'canceled' || (log.interaction_type || '').toLowerCase().includes('cancel');
                                    return (
                                      <div className="flex flex-col min-w-0">
                                        <span className="text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap truncate tabular-nums">
                                          {datePart}
                                        </span>
                                        <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                                          <span className="text-[11px] font-mono tabular-nums text-slate-400 dark:text-slate-500 whitespace-nowrap truncate">
                                            {timePart || '—'}
                                          </span>
                                          {isCancelled && (
                                            <span className="inline-flex items-center px-1.5 py-0.2 rounded text-[10px] font-bold bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60 font-sans shrink-0">
                                              Cancelled
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })()}
                                </div>
                              </td>
                              <td
                                className={`py-2.5 px-3 align-middle overflow-hidden cursor-pointer ${log.company_name || log.company_id ? 'text-slate-900 dark:text-slate-100' : 'text-slate-500'}`}
                                onClick={() => handleOpenCompany360ForLog(log)}
                                title={`View 360° details for ${getResolvedCompanyName(log)}`}
                              >
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <HoverScrollText
                                    text={getResolvedCompanyName(log) || 'Unlinked'}
                                    containerClassName="flex-1 min-w-0"
                                    className="font-semibold text-[13.5px] text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition"
                                  />
                                  {(() => {
                                    const rel = (company?.relationship || '').toLowerCase();
                                    const isVend = rel.includes('vendor') || rel.includes('supplier') || rel.includes('both');
                                    return isVend ? (
                                      <span className="px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-amber-50 text-amber-700 border border-amber-200 uppercase tracking-wider shrink-0">
                                        Vendor
                                      </span>
                                    ) : null;
                                  })()}
                                  {getResolvedCompanyName(log) && getResolvedCompanyName(log) !== 'Unlinked' && (
                                    <div className="shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" onClick={(evt) => evt.stopPropagation()}>
                                      <GoogleSearchButton
                                        companyName={getResolvedCompanyName(log)}
                                        location={log.company_id ? companyMap.get(log.company_id)?.city : undefined}
                                        size="xs"
                                      />
                                    </div>
                                  )}
                                </div>
                                {(() => {
                                  const effectiveDnc = Boolean(company?.is_dnc || (company as any)?.dnc || company?.temperature === 'DNC');
                                  const rawTemp = effectiveDnc ? 'DNC' : (company?.temperature || 'Cold');
                                  const tempNorm = rawTemp.toLowerCase() === 'dnc'
                                    ? 'DNC'
                                    : rawTemp.toLowerCase() === 'hot'
                                    ? 'Hot'
                                    : rawTemp.toLowerCase() === 'warm'
                                    ? 'Warm'
                                    : 'Cold';
                                  const tempDotClass = tempNorm === 'DNC'
                                    ? 'bg-rose-600'
                                    : tempNorm === 'Hot'
                                    ? 'bg-rose-500'
                                    : tempNorm === 'Warm'
                                    ? 'bg-amber-500'
                                    : 'bg-sky-400';

                                  const rawIndustry = (company?.business_type_raw || company?.industry || company?.industry_type || '').trim();
                                  const cleanIndustry = rawIndustry && !/^none$/i.test(rawIndustry) && !/to be added later/i.test(rawIndustry) && !/^unspecified$/i.test(rawIndustry)
                                    ? rawIndustry
                                    : '';
                                  const channelFallback = log.channel || log.interaction_type || 'Phone Outreach';
                                  const secondaryLabel = cleanIndustry || channelFallback;

                                  return (
                                    <div className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5 flex items-center gap-1.5 min-w-0">
                                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${tempDotClass}`} />
                                      <span className="font-medium text-slate-600 dark:text-slate-300 shrink-0">{tempNorm}</span>
                                      <span className="text-slate-300 dark:text-slate-600 shrink-0">&middot;</span>
                                      <span className="truncate">{secondaryLabel}</span>
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className={`py-2.5 px-3 align-middle overflow-hidden ${log.status === 'Invalid Number' ? 'line-through text-red-400' : ''}`}>
                                {(() => {
                                  const channelLower = (log.channel || log.interaction_type || '').toLowerCase();
                                  const isEmail = channelLower.includes('email') || channelLower === 'mail' || Boolean(log.contact_phone && log.contact_phone.includes('@'));
                                  const rawEmail = (log as any).email_address || (log.contact_phone && log.contact_phone.includes('@') ? log.contact_phone : '');
                                  const rawPhone = log.contact_phone && !log.contact_phone.includes('@') ? log.contact_phone : '';

                                  const rawContact = (log.contact_name || (log as any).contactPerson || '').trim();
                                  const isMainline = !rawContact ||
                                    rawContact.toLowerCase() === 'no contact person' ||
                                    rawContact.toLowerCase() === 'company mainline' ||
                                    rawContact.toLowerCase() === 'mainline' ||
                                    rawContact.toLowerCase() === 'unassigned';

                                  const primaryContactLabel = !isMainline ? rawContact : 'Company Mainline';
                                  const secondaryDetail = isEmail
                                    ? rawEmail || 'Email Outreach'
                                    : rawPhone || '—';

                                  return (
                                    <div className="flex flex-col min-w-0">
                                      <HoverScrollText
                                        text={primaryContactLabel}
                                        className="font-semibold text-xs text-slate-800 dark:text-slate-200"
                                      />
                                      <HoverScrollText
                                        text={secondaryDetail}
                                        containerClassName="mt-0.5"
                                        className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400"
                                      />
                                    </div>
                                  );
                                })()}
                              </td>
                              <td className="py-2.5 px-3 align-middle overflow-hidden">
                                <div className="flex flex-col items-start gap-1 min-w-0">
                                  {(() => {
                                    const normStatus = normalizeStatusBadgeLabel(log.status, log.channel || log.interaction_type || 'Phone Call');
                                    const isCancelled = log.status === 'CANCELLED' || normStatus === 'Cancelled' || normStatus === 'Canceled' || (log.status || '').toLowerCase() === 'cancelled';
                                    if (isCancelled) {
                                      return (
                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold border bg-rose-50/80 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-900/60 truncate max-w-full">
                                          Cancelled
                                        </span>
                                      );
                                    }
                                    const isConnected = normStatus === 'Connected' || normStatus === 'Sent' || isSuccessStatus(log.status) || isSuccessStatus(normStatus);
                                    const isFailed = normStatus === 'Invalid Number' || normStatus === 'Failed';
                                    const isDroppedOrBusy = normStatus === 'Call Dropped' || normStatus === 'No Answer' || normStatus === 'Busy';

                                    let pillStyle = 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700';
                                    if (isConnected) {
                                      pillStyle = 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
                                    } else if (isFailed) {
                                      pillStyle = 'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
                                    } else if (isDroppedOrBusy) {
                                      pillStyle = 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
                                    }

                                    return (
                                      <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold border truncate max-w-full leading-tight ${pillStyle}`}>
                                        {normStatus}
                                      </span>
                                    );
                                  })()}
                                  <HoverScrollText
                                    text={log.outcome || '—'}
                                    className="text-[11px] text-slate-500 dark:text-slate-400"
                                  />
                                </div>
                              </td>
                              <td className="py-2.5 px-2 text-center whitespace-nowrap align-middle overflow-hidden">
                                <span className="inline-flex items-center justify-center min-w-[28px] px-1.5 py-0.5 rounded-md text-[11px] font-mono font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700">
                                  {handledBy}
                                </span>
                              </td>
                              <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap align-middle">
                                {canUserClickRecord(user, log, salespersons, activeWorkspace?.id) ? (
                                  <div className="flex w-full items-center justify-end gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setSelectedDetailEntry(log);
                                      }}
                                      title="Open activity details"
                                      className="h-7 px-2.5 rounded-lg text-xs font-semibold bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-2xs transition inline-flex items-center justify-center cursor-pointer shrink-0"
                                    >
                                      Open
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingLog(log);
                                        setDrawerMode('edit');
                                        if (onOpenActivityDrawer) {
                                          onOpenActivityDrawer({
                                            channel: log.channel || 'Call',
                                            drawerMode: 'edit',
                                            existingLog: log,
                                            logToEdit: log,
                                            companyId: log.company_id
                                          });
                                        } else {
                                          setIsActivityDrawerOpen(true);
                                        }
                                      }}
                                      title="Edit activity log"
                                      aria-label="Edit activity log"
                                      className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 border border-transparent hover:border-blue-200/80 dark:hover:border-blue-800/60 transition cursor-pointer shrink-0"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                    {canEditOrDeleteRecord(user, log, activeWorkspace?.id) && (
                                      <span className="inline-flex items-center border-l border-slate-200 dark:border-slate-700/80 pl-2 ml-1 shrink-0">
                                        <button
                                          type="button"
                                          onClick={() => {
                                            handleDeleteLog(log, {
                                              confirmTitle: 'Delete Interaction Log',
                                              confirmMessage: 'Are you sure you want to delete this interaction log? It will be moved to the Trash Bin.'
                                            });
                                          }}
                                          title="Delete activity log"
                                          aria-label="Delete activity log"
                                          className="w-7 h-7 rounded-lg inline-flex items-center justify-center text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-transparent hover:border-rose-200 dark:hover:border-rose-800/60 transition cursor-pointer shrink-0"
                                        >
                                          <Trash className="w-3.5 h-3.5" />
                                        </button>
                                      </span>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-slate-400 font-semibold">Restricted</span>
                                )}
                              </td>
                            </>
                          )}
                        </tr>
                        </React.Fragment>
                      );
                    })}
                    </tbody>
                  </table>
                </div>
                {paginatedLogs.length > 0 && (() => {
                  const totalPages = itemsPerPage === 'All' ? 1 : Math.max(1, Math.ceil(totalItems / itemsPerPage));
                  const startIdx = totalItems === 0 ? 0 : Math.min((currentPage - 1) * (itemsPerPage === 'All' ? totalItems : itemsPerPage) + 1, totalItems);
                  const endIdx = Math.min(currentPage * (itemsPerPage === 'All' ? totalItems : itemsPerPage), totalItems);
                  return (
                    <div className="px-4 py-3 bg-slate-50/60 dark:bg-slate-900/60 border-t border-slate-200/80 dark:border-slate-800 rounded-b-2xl flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                      <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                        Showing <span className="font-bold tabular-nums text-slate-900 dark:text-white">{startIdx}</span> to{' '}
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white">{endIdx}</span> of{' '}
                        <span className="font-bold tabular-nums text-slate-900 dark:text-white">{totalItems}</span> logs
                      </div>
                      <div className="flex items-center space-x-4">
                        <div className="flex items-center space-x-2">
                          <span className="text-xs text-slate-500 dark:text-slate-400 font-sans">Rows per page:</span>
                          <select
                            value={itemsPerPage}
                            onChange={(e) => {
                              const val = e.target.value;
                              setItemsPerPage(val === 'All' ? 'All' : Number(val));
                              setCurrentPage(1);
                            }}
                            className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                          >
                            <option value={25}>25</option>
                            <option value={50}>50</option>
                            <option value={100}>100</option>
                            <option value={200}>200</option>
                            <option value={500}>500</option>
                            <option value="All">All</option>
                          </select>
                        </div>
                        <div className="flex items-center space-x-1">
                          <button
                            type="button"
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            disabled={currentPage <= 1}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                            <span>Prev</span>
                          </button>
                          <span className="text-xs font-mono px-2.5 text-slate-600 dark:text-slate-400">
                            Page <span className="font-bold tabular-nums text-slate-900 dark:text-white">{currentPage}</span> of{' '}
                            <span className="font-bold tabular-nums text-slate-900 dark:text-white">{totalPages}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            disabled={itemsPerPage === 'All' || currentPage >= totalPages}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <span>Next</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })()}
                </div>
                  );
                })()}
              </div>
            )}
            
            {paginatedLogs.length === 0 && (
              <div className="py-12 px-4 text-center bg-white dark:bg-slate-800/80 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div className="max-w-md mx-auto space-y-2.5">
                  <div className="w-11 h-11 rounded-2xl bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300 flex items-center justify-center mx-auto">
                    {activeFiltersCount > 0 ? (
                      <Search className="w-5 h-5" />
                    ) : historyActivityType === 'internal' ? (
                      <Briefcase className="w-5 h-5 text-indigo-600" />
                    ) : (
                      <PhoneCall className="w-5 h-5 text-blue-600" />
                    )}
                  </div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    {activeFiltersCount > 0
                      ? historyActivityType === 'internal'
                        ? 'No internal ops tasks match your search or filters'
                        : 'No outreach call logs match your search or filters'
                      : historyActivityType === 'internal'
                      ? 'No internal ops tasks logged yet'
                      : 'No sales outreach calls logged yet'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {activeFiltersCount > 0
                      ? 'Try broadening your search keywords or resetting the active filters to view all logged activities.'
                      : historyActivityType === 'internal'
                      ? 'Record internal coordination tasks, technical handovers, or operational follow-ups.'
                      : 'Log your first client call, WhatsApp outreach, or follow-up schedule to build your workspace activity history.'}
                  </p>
                  <div className="pt-1">
                    {activeFiltersCount > 0 ? (
                      <button
                        type="button"
                        onClick={handleResetFilters}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-xl bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 transition cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Clear Search / Reset Filters</span>
                      </button>
                    ) : historyActivityType === 'internal' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerMode('create');
                          setEditingLog(null);
                          if (onOpenActivityDrawer) {
                            onOpenActivityDrawer({
                              channel: 'Internal Task',
                              drawerMode: 'create',
                              initialIsInternalOps: true
                            });
                          } else {
                            setIsActivityDrawerOpen(true);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white transition cursor-pointer shadow-xs"
                      >
                        <Briefcase className="w-3.5 h-3.5" />
                        <span>Log First Internal Task</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setDrawerMode('create');
                          setEditingLog(null);
                          if (onOpenActivityDrawer) {
                            onOpenActivityDrawer({
                              channel: 'Call',
                              drawerMode: 'create'
                            });
                          } else {
                            setIsActivityDrawerOpen(true);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer shadow-xs"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Log First Call</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
            
            {viewMode === 'card' && paginatedLogs.length > 0 && (() => {
              const totalPages = itemsPerPage === 'All' ? 1 : Math.max(1, Math.ceil(totalItems / itemsPerPage));
              const startIdx = totalItems === 0 ? 0 : Math.min((currentPage - 1) * (itemsPerPage === 'All' ? totalItems : itemsPerPage) + 1, totalItems);
              const endIdx = Math.min(currentPage * (itemsPerPage === 'All' ? totalItems : itemsPerPage), totalItems);
              return (
                <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
                  <div className="px-4 py-3 bg-slate-50/60 dark:bg-slate-900/60 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                    <div className="text-xs font-mono text-slate-600 dark:text-slate-400">
                      Showing <span className="font-bold tabular-nums text-slate-900 dark:text-white">{startIdx}</span> to{' '}
                      <span className="font-bold tabular-nums text-slate-900 dark:text-white">{endIdx}</span> of{' '}
                      <span className="font-bold tabular-nums text-slate-900 dark:text-white">{totalItems}</span> logs
                    </div>
                    <div className="flex items-center space-x-4">
                      <div className="flex items-center space-x-2">
                        <span className="text-xs text-slate-500 dark:text-slate-400 font-sans">Rows per page:</span>
                        <select
                          value={itemsPerPage}
                          onChange={(e) => {
                            const val = e.target.value;
                            setItemsPerPage(val === 'All' ? 'All' : Number(val));
                            setCurrentPage(1);
                          }}
                          className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                        >
                          <option value={25}>25</option>
                          <option value={50}>50</option>
                          <option value={100}>100</option>
                          <option value={200}>200</option>
                          <option value={500}>500</option>
                          <option value="All">All</option>
                        </select>
                      </div>
                      <div className="flex items-center space-x-1">
                        <button
                          type="button"
                          onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                          disabled={currentPage <= 1}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>Prev</span>
                        </button>
                        <span className="text-xs font-mono px-2.5 text-slate-600 dark:text-slate-400">
                          Page <span className="font-bold tabular-nums text-slate-900 dark:text-white">{currentPage}</span> of{' '}
                          <span className="font-bold tabular-nums text-slate-900 dark:text-white">{totalPages}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                          disabled={itemsPerPage === 'All' || currentPage >= totalPages}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <span>Next</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* FLOATING BULK DELETION ACTION BAR FOR CALL LOGS */}
      {isMarkingMode && selectedLogIds.length > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-30 bg-slate-950 text-white rounded-2xl shadow-2xl py-3 px-5 border border-slate-800 flex items-center space-x-6 animate-in slide-in-from-bottom duration-200">
          <div className="flex items-center space-x-2">
            <span className="text-xs font-semibold text-slate-300 font-sans">
              Selected <span className="text-white font-bold bg-slate-800 px-2 py-0.5 rounded font-mono">{selectedLogIds.length}</span> log records
            </span>
          </div>
          <div className="flex items-center space-x-2.5 font-sans">
            <button
              onClick={() => setSelectedLogIds([])}
              className="py-1 px-3 bg-transparent border border-slate-800 hover:border-slate-700 text-slate-300 hover:text-white rounded-lg text-xs font-semibold transition cursor-pointer"
            >
              Clear
            </button>
            <button
              onClick={() => {
                setSelectedLogIds([]);
                setIsMarkingMode(false);
              }}
              className="py-1 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg text-xs font-semibold transition cursor-pointer"
            >
              Done Marking
            </button>
            <button
              onClick={async () => {
                if (getUserWorkspaceRole(user, activeWorkspace?.id, activeWorkspace) === 'Viewer') {
                  triggerToast('Read-only viewers cannot delete records.', 'error');
                  return;
                }
                const confirmDelete = await askConfirm(
                  'Bulk Delete Interaction Records',
                  `Are you sure you want to delete ALL ${selectedLogIds.length} selected interaction records? This is permanent.`,
                  true,
                  'Delete All',
                  'Cancel'
                );
                if (!confirmDelete) return;

                try {
                  for (const id of selectedLogIds) {
                    const targetItem = logs.find((l) => l.id === id) || { id };
                    await handleDeleteLog(targetItem, { skipConfirm: true, silentToast: true });
                  }
                  setSelectedLogIds([]);
                  triggerToast(`Successfully deleted ${selectedLogIds.length} records`, 'success');
                } catch (err: any) {
                  triggerToast(`Bulk delete failed: ${err.message}`, 'error');
                }
              }}
              className="py-1 px-3 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition flex items-center space-x-1 shadow-sm cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Selected</span>
            </button>
          </div>
        </div>
      )}

      {/* FAST IN-QUEUE LOGGING DRAWER / MODAL - DEPRECATED IN FAVOR OF QUICKACTIVITYDRAWER */}

      {/* FULL LOG / SCHEDULE CALL MODAL DEPRECATED IN FAVOR OF QUICK ACTIVITY DRAWER */}
      {false && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className={`bg-white rounded-2xl shadow-2xl border border-slate-200 w-full transition-all duration-200 overflow-hidden flex flex-col max-h-[92vh] ${isHistorySidePanelExpanded ? 'max-w-6xl' : 'max-w-3xl'}`}>
            <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center space-x-3">
                <div className="w-9 h-9 rounded-xl bg-blue-600 flex items-center justify-center text-white font-bold">
                  <PhoneCall className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-base">
                    {selectedEntry ? 'Edit Call Log Entry' : 'Log or Schedule New Call'}
                  </h3>
                  <p className="text-xs text-slate-300">
                    Workspace: {activeWorkspace.name}
                  </p>
                </div>
              </div>
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => setIsHistorySidePanelExpanded(!isHistorySidePanelExpanded)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 hover:bg-slate-700 text-blue-300 border border-slate-700 transition flex items-center space-x-1.5"
                  title={isHistorySidePanelExpanded ? "Hide History Panel" : "Show History Panel"}
                >
                  <History className="w-3.5 h-3.5 text-blue-400" />
                  <span>{isHistorySidePanelExpanded ? 'Hide History' : 'View History'}</span>
                </button>
                <button
                  onClick={() => setShowLogModal(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 flex flex-col md:flex-row overflow-hidden min-h-0">
              <form onSubmit={handleSaveFullLogModal} className="flex-1 p-6 overflow-y-auto space-y-4 font-sans">
              {/* Interaction Type Mode Switcher */}
              <div className="flex items-center space-x-2 bg-slate-100 p-1.5 rounded-xl border border-slate-200">
                <button
                  type="button"
                  onClick={() => handleChannelSwitch('call')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                    logFormInteractionType === 'call'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <PhoneCall className="w-4 h-4" />
                  <span>Phone Call</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChannelSwitch('email')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                    logFormInteractionType === 'email'
                      ? 'bg-purple-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Mail className="w-4 h-4" />
                  <span>Email Log</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleChannelSwitch('message')}
                  className={`flex-1 py-2 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center space-x-1.5 ${
                    logFormInteractionType === 'message'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Message (SMS/WhatsApp)</span>
                </button>
              </div>

              {/* Mode-Specific Header Fields */}
              {logFormInteractionType === 'email' && (
                <div className="p-4 rounded-xl bg-purple-50/60 border border-purple-200 space-y-3">
                  <h4 className="text-xs font-bold text-purple-900 uppercase tracking-wider flex items-center space-x-1.5">
                    <Mail className="w-4 h-4 text-purple-600" />
                    <span>Email Communication Details</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-purple-900 uppercase mb-1">
                        Email Subject Line *
                      </label>
                      <input
                        type="text"
                        required={logFormInteractionType === 'email'}
                        value={logFormEmailSubject}
                        onChange={(e) => setLogFormEmailSubject(e.target.value)}
                        placeholder="e.g. Quotation Request / Price Inquiry..."
                        className="w-full px-3 py-2 text-xs border border-purple-200 rounded-lg bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-purple-900 uppercase mb-1">
                        Recipient / Sender Email Address
                      </label>
                      <input
                        type="email"
                        value={logFormEmailAddress}
                        onChange={(e) => setLogFormEmailAddress(e.target.value)}
                        placeholder="e.g. contact@clientcompany.com"
                        className="w-full px-3 py-2 text-xs border border-purple-200 rounded-lg bg-white font-mono focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {logFormInteractionType === 'message' && (
                <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-3">
                  <h4 className="text-xs font-bold text-emerald-900 uppercase tracking-wider flex items-center space-x-1.5">
                    <MessageSquare className="w-4 h-4 text-emerald-600" />
                    <span>Message Channel & Platform</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-900 uppercase mb-1">
                        Platform / App *
                      </label>
                      <select
                        value={logFormMessagePlatform}
                        onChange={(e) => setLogFormMessagePlatform(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-emerald-200 rounded-lg bg-white font-semibold"
                      >
                        <option value="WhatsApp">WhatsApp</option>
                        <option value="SMS">SMS / Mobile Message</option>
                        <option value="Direct Message">Direct Message (LinkedIn / Web)</option>
                        <option value="WeChat">WeChat</option>
                        <option value="Other">Other Messaging App</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-emerald-900 uppercase mb-1">
                        Target Mobile / Handle
                      </label>
                      <input
                        type="text"
                        value={logFormPhone}
                        onChange={(e) => setLogFormPhone(e.target.value)}
                        placeholder="e.g. +971 50 123 4567"
                        className="w-full px-3 py-2 text-xs border border-emerald-200 rounded-lg bg-white font-mono"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Phone Resolution Engine Input (When Mode is Call or Phone) */}
              {logFormInteractionType === 'call' && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <label className="block text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center space-x-2">
                    <Phone className="w-4 h-4 text-blue-600" />
                    <span>Phone Number Resolution Engine</span>
                  </label>
                  <input
                    type="tel"
                    value={logFormPhone}
                    onChange={(e) => handlePhoneInputChange(e.target.value)}
                    placeholder="Enter phone number (e.g. +971 50 123 4567)..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-sm font-bold focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  {/* Company Lines Selector */}
                  {(() => {
                    const comp = logFormCompanyId ? companyMap.get(logFormCompanyId) : null;
                    const compPhones = comp ? getCompanyPhones(comp) : [];
                    if (compPhones.length === 0) return null;
                    return (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-bold text-slate-500 uppercase">Company Lines:</span>
                        {compPhones.map((p, idx) => (
                          <button
                            key={`cl_cp_${idx}`}
                            type="button"
                            onClick={() => handlePhoneInputChange(p.number)}
                            className="text-[11px] px-2 py-0.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 font-mono border border-blue-200 transition cursor-pointer flex items-center gap-1 font-bold"
                            title={`Set phone number to ${p.number} (${p.label || 'Main'})`}
                          >
                            <span>{p.number}</span>
                            <span className="opacity-70 font-normal">({p.label || 'Main'})</span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                {/* Resolution Engine Banner */}
                {resolutionState.matchedType === 'exact_contact' && (
                  <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center space-x-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{resolutionState.message}</span>
                  </div>
                )}

                {resolutionState.matchedType === 'company_only' && (
                  <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold space-y-2">
                    <div className="flex items-center space-x-2">
                      <Building className="w-4 h-4 text-blue-600 shrink-0" />
                      <span>{resolutionState.message}</span>
                    </div>
                  </div>
                )}

                {resolutionState.matchedType === 'conflict' && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs font-semibold space-y-2">
                    <div className="flex items-center space-x-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span>{resolutionState.message}</span>
                    </div>
                  </div>
                )}

                {resolutionState.matchedType === 'none' && logFormPhone.length >= 4 && (
                  <div className="p-3 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 text-xs flex items-center justify-between">
                    <span>{resolutionState.message}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setInlineCompName('');
                        setInlineContactName('');
                        setShowInlineCompanyCreate(true);
                      }}
                      className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg transition"
                    >
                      + 1-Click Create Company
                    </button>
                  </div>
                )}

                {/* Inline 1-Click Company Creator */}
                {showInlineCompanyCreate && (
                  <div className="p-4 rounded-xl bg-white border border-blue-300 space-y-3 shadow-md animate-fade-in font-sans">
                    <h5 className="text-xs font-bold text-blue-900 uppercase tracking-wider flex items-center space-x-1.5">
                      <Building className="w-3.5 h-3.5 text-blue-600" />
                      <span>Quick Create New Company & Contact</span>
                    </h5>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          Company Name *
                        </label>
                        <input
                          type="text"
                          value={inlineCompName}
                          onChange={(e) => setInlineCompName(e.target.value)}
                          placeholder="e.g. Acme Industrial"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-semibold"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          Legal Suffix
                        </label>
                        <select
                          value={inlineCompSuffix}
                          onChange={(e) => setInlineCompSuffix(e.target.value as LegalSuffix)}
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          {['None / To Be Added Later', 'LLC', 'FZE', 'FZC', 'Co. LLC', 'Ltd', 'W.L.L.', 'Est.', 'None / Other'].map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          Heat Temperature
                        </label>
                        <select
                          value={inlineTemperature}
                          onChange={(e) => setInlineTemperature(e.target.value as any)}
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-semibold text-slate-800"
                        >
                          <option value="Hot">🔥 Hot</option>
                          <option value="Warm">☀️ Warm</option>
                          <option value="Cold">❄️ Cold</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          City / Area
                        </label>
                        <input
                          type="text"
                          value={inlineCity}
                          onChange={(e) => setInlineCity(e.target.value)}
                          placeholder="Dubai"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          Country
                        </label>
                        <input
                          type="text"
                          value={inlineCountry}
                          onChange={(e) => setInlineCountry(e.target.value)}
                          placeholder="UAE"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          Phone Label / Type
                        </label>
                        <select
                          value={inlinePhoneLabel}
                          onChange={(e) => setInlinePhoneLabel(e.target.value as any)}
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="Telephone">Telephone</option>
                          <option value="Mobile">Mobile</option>
                          <option value="WhatsApp">WhatsApp</option>
                          <option value="Direct">Direct</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          Contact Person (Optional)
                        </label>
                        <input
                          type="text"
                          value={inlineContactName}
                          onChange={(e) => setInlineContactName(e.target.value)}
                          placeholder="e.g. John Doe"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                          Designation / Job Title
                        </label>
                        <input
                          type="text"
                          value={inlineCompContactDesignation}
                          onChange={(e) => setInlineCompContactDesignation(e.target.value)}
                          placeholder="e.g. Procurement Manager"
                          className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end space-x-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowInlineCompanyCreate(false);
                          resetInlineCompanyForm();
                        }}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handle1ClickCreateCompany}
                        className="px-4 py-1.5 bg-blue-600 text-white text-xs font-bold rounded-lg hover:bg-blue-700 shadow-sm transition"
                      >
                        Save & Link
                      </button>
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* Performed / Handled By Team Member Dropdown */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 flex items-center space-x-1">
                  <Users2 className="w-3.5 h-3.5 text-blue-600" />
                  <span>Performed / Handled By (Team Member) *</span>
                </label>
                <select
                  value={logFormHandledBy}
                  onChange={(e) => {
                    const val = e.target.value;
                    setLogFormHandledBy(val);
                    if (val === user.username) {
                      setLogFormHandledByName(user.full_name || user.username);
                    } else {
                      const sp = (salespersons || []).find((s) => s.id === val || s.initials === val);
                      if (sp) setLogFormHandledByName(sp.full_name);
                    }
                  }}
                  className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-xl font-semibold bg-white focus:ring-2 focus:ring-blue-500"
                >
                  <option value={user.username}>[Current Logged-in User] {user.full_name || user.username}</option>
                  {(salespersons || []).map((sp, index) => (
                    <option key={sp.id ? `sp-${sp.id}` : (sp.initials ? `sp-${sp.initials}` : `sp-${index}`)} value={sp.id || sp.initials}>
                      Team Member: {sp.full_name} ({sp.initials}) - {sp.role}
                    </option>
                  ))}
                </select>
              </div>

              {/* Company & Contact Selectors */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Target Company
                  </label>
                  <select
                    value={logFormCompanyId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setLogFormCompanyId(cid);
                      const comp = companyMap.get(cid);
                      setLogFormCompanyName(comp?.display_name || comp?.canonical_name || '');
                      setLogFormContactId('');
                      setLogFormContactName('Company Direct / General Line');
                      if (comp) {
                        const phones = getCompanyPhones(comp);
                        if (phones.length > 0) {
                          setLogFormPhone(phones[0].number);
                        } else if (comp.general_phone) {
                          setLogFormPhone(comp.general_phone);
                        }

                        setLogFormGeography(resolveGeographyFromCompany(comp, activeWorkspace));
                      }
                    }}
                    className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-xl font-semibold bg-white"
                  >
                    <option value="">(Unassigned / Link Later)</option>
                    {workspaceCompanies.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.display_name || c.canonical_name} {c.is_dnc ? '(DNC)' : ''}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Contact Person
                  </label>
                  <select
                    value={showInlineContactCreate ? 'ADD_NEW_CONTACT' : (logFormContactId || 'COMPANY_DIRECT')}
                    onChange={(e) => {
                      const ctid = e.target.value;
                      if (ctid === 'ADD_NEW_CONTACT') {
                        setShowInlineContactCreate(true);
                        setInlineContactFullName('');
                        setInlineContactMobile(logFormPhone || '');
                        return;
                      }
                      setShowInlineContactCreate(false);
                      if (!ctid || ctid === 'COMPANY_DIRECT') {
                        setLogFormContactId('');
                        setLogFormContactName('Company Direct / General Line');
                        const comp = companyMap.get(logFormCompanyId);
                        if (comp) {
                          const phones = getCompanyPhones(comp);
                          if (phones.length > 0) setLogFormPhone(phones[0].number);
                          else if (comp.general_phone) setLogFormPhone(comp.general_phone);
                        }
                      } else {
                        setLogFormContactId(ctid);
                        const ct = contactMap.get(ctid);
                        setLogFormContactName(ct?.full_name || '');
                        if (ct?.mobile) setLogFormPhone(ct.mobile);
                        else if (ct?.landline) setLogFormPhone(ct.landline);
                      }
                    }}
                    className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-xl font-semibold bg-white"
                  >
                    <option value="COMPANY_DIRECT">-- Direct Company Line --</option>
                    <option value="ADD_NEW_CONTACT" className="font-bold text-blue-600 bg-blue-50">+ Add New Contact Person...</option>
                    {workspaceContacts
                      .filter((c) => !logFormCompanyId || c.company_id === logFormCompanyId)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} {c.designation ? `(${c.designation})` : ''} {c.mobile ? `- ${c.mobile}` : ''} {c.is_dnc ? '(DNC)' : ''}
                        </option>
                      ))}
                  </select>

                  {/* Inline Contact Creator Panel */}
                  {showInlineContactCreate && (
                    <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-3 mt-2 font-sans animate-fade-in">
                      <div className="flex items-center justify-between">
                        <h5 className="text-xs font-bold text-blue-900 uppercase tracking-wider flex items-center space-x-1">
                          <Users2 className="w-3.5 h-3.5 text-blue-600" />
                          <span>Quick Add New Contact Person</span>
                        </h5>
                        <button
                          type="button"
                          onClick={() => setShowInlineContactCreate(false)}
                          className="text-slate-400 hover:text-slate-600"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                            Full Name *
                          </label>
                          <input
                            type="text"
                            value={inlineContactFullName}
                            onChange={(e) => setInlineContactFullName(e.target.value)}
                            placeholder="e.g. John Smith"
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                            Designation / Job Title
                          </label>
                          <input
                            type="text"
                            value={inlineContactDesignation}
                            onChange={(e) => setInlineContactDesignation(e.target.value)}
                            placeholder="e.g. Procurement Manager"
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                            Mobile / Direct Phone
                          </label>
                          <input
                            type="text"
                            value={inlineContactMobile}
                            onChange={(e) => setInlineContactMobile(e.target.value)}
                            placeholder="e.g. +971 50 123 4567"
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 uppercase mb-0.5">
                            Email Address
                          </label>
                          <input
                            type="email"
                            value={inlineContactEmail}
                            onChange={(e) => setInlineContactEmail(e.target.value)}
                            placeholder="e.g. john@company.com"
                            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1">
                        <label className="flex items-center space-x-2 text-xs font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={inlineContactIsPrimary}
                            onChange={(e) => setInlineContactIsPrimary(e.target.checked)}
                            className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span>Mark as Primary Contact</span>
                        </label>

                        <div className="flex items-center space-x-2">
                          <button
                            type="button"
                            onClick={() => setShowInlineContactCreate(false)}
                            className="px-3 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleInlineCreateContact}
                            disabled={isSavingInlineContact}
                            className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg shadow-sm transition flex items-center space-x-1"
                          >
                            {isSavingInlineContact && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>Save & Link Contact</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* DNC Alert Banner if selected record is DNC */}
              {(companyMap.get(logFormCompanyId)?.is_dnc || contactMap.get(logFormContactId)?.is_dnc) && (
                <div className="p-3.5 rounded-xl bg-rose-600 text-white text-xs font-bold flex items-center space-x-2 animate-pulse">
                  <ShieldAlert className="w-5 h-5 shrink-0" />
                  <span>
                    WARNING: THIS RECORD IS MARKED AS DO NOT CALL (DNC). Queue entries for this contact are suppressed.
                  </span>
                </div>
              )}

              {/* Status, Date, Geography */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {logFormInteractionType === 'email' ? 'Email Date *' : logFormInteractionType === 'message' ? 'Message Date *' : 'Call Date *'}
                  </label>
                  <input
                    type="date"
                    required
                    value={logFormDate}
                    onChange={(e) => setLogFormDate(e.target.value)}
                    max={todayStr}
                    className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-xl font-semibold dark:[color-scheme:dark]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    {logFormInteractionType === 'email' ? 'Email Status *' : logFormInteractionType === 'message' ? 'Delivery Status *' : 'Call Status *'}
                  </label>
                  <select
                    value={logFormStatus}
                    onChange={(e: any) => {
                      if (e.target.value === '___ADD_NEW___') {
                        setShowAddCustomStatus(true);
                      } else {
                        setLogFormStatus(e.target.value);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl font-semibold"
                  >
                    {contextualStatuses.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                    <option value="___ADD_NEW___">+ Add Custom Status...</option>
                  </select>

                  {showAddCustomStatus && (
                    <div className="mt-2 p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex items-center space-x-2 animate-fade-in">
                      <input
                        type="text"
                        value={newCustomStatus}
                        onChange={(e) => setNewCustomStatus(e.target.value)}
                        placeholder="New status name..."
                        className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white font-semibold"
                      />
                      <button
                        type="button"
                        onClick={handleAddCustomStatus}
                        className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddCustomStatus(false)}
                        className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1 truncate" title="Location (Company Registered)">
                    Location
                  </label>
                  <input
                    type="text"
                    value={logFormGeography}
                    onChange={(e) => setLogFormGeography(e.target.value)}
                    placeholder="e.g., Dubai, UAE or Singapore"
                    className="w-full px-3 py-2.5 text-xs border border-slate-300 rounded-xl font-semibold bg-white text-slate-800 focus:outline-none focus:ring-1 focus:ring-blue-500/20 focus:border-blue-500"
                  />
                </div>
              </div>

              {/* Call Purpose / Reason */}
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Call Purpose / Category
                </label>
                <select
                  value={logFormPurpose}
                  onChange={(e) => setLogFormPurpose(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-xl font-semibold bg-white focus:ring-2 focus:ring-blue-500"
                >
                  <option value="Validation">Validation</option>
                  <option value="Prospecting / Cold Outreach">Prospecting / Cold Outreach</option>
                  <option value="Quote / Proposal Follow-Up">Quote / Proposal Follow-Up</option>
                  <option value="Order / PO Confirmation">Order / PO Confirmation</option>
                  <option value="Technical Support / Product Enquiry">Technical Support / Product Enquiry</option>
                  <option value="Payment / Invoice Collection">Payment / Invoice Collection</option>
                  <option value="Relationship Maintenance / Courtesy Call">Relationship Maintenance / Courtesy Call</option>
                  <option value="Complaint / Issue Resolution">Complaint / Issue Resolution</option>
                  <option value="PO Delivery Follow-up">PO Delivery Follow-up</option>
                  <option value="GRN / Discrepancy Resolution">GRN / Discrepancy Resolution</option>
                  <option value="Payment / SOA Reconciliation">Payment / SOA Reconciliation</option>
                  <option value="General Inquiry">General Inquiry</option>
                </select>
              </div>

              {/* Outcome (Preset & Custom) */}
              {!(logFormInteractionType === 'email' || logFormInteractionType === 'message') && (
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                  Call Outcome (1-Click Preset)
                </label>
                
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {contextualOutcomes.map((oc) => {
                    const isRed = oc.toLowerCase().includes('dnc') || oc.toLowerCase().includes('bounced');
                    const isGreen = oc.toLowerCase().includes('interested') || oc.toLowerCase().includes('deal');
                    const isBlue = oc.toLowerCase().includes('quote') || oc.toLowerCase().includes('proposal') || oc.toLowerCase().includes('sent');
                    const isAmber = oc.toLowerCase().includes('follow') || oc.toLowerCase().includes('awaiting');
                    const color = isRed
                      ? 'bg-red-600 text-white border-red-700 hover:bg-red-700'
                      : isGreen
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                      : isBlue
                      ? 'bg-blue-50 text-blue-800 border-blue-300 hover:bg-blue-100'
                      : isAmber
                      ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                      : 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-slate-200';
                    return (
                      <button
                        key={oc}
                        type="button"
                        onClick={() => setLogFormOutcome(oc)}
                        className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition ${color} ${
                          logFormOutcome === oc ? 'ring-2 ring-blue-600 scale-105 shadow-sm' : 'opacity-80'
                        }`}
                      >
                        {oc}
                      </button>
                    );
                  })}
                </div>

                <select
                  value={logFormOutcome}
                  onChange={(e) => {
                    if (e.target.value === '___ADD_NEW___') {
                      setShowAddCustomOutcome(true);
                    } else {
                      setLogFormOutcome(e.target.value);
                    }
                  }}
                  className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-xl font-semibold"
                >
                  <option value="">(None / Select Outcome)</option>
                  {contextualOutcomes.map((oc) => (
                    <option key={oc} value={oc}>
                      {oc}
                    </option>
                  ))}
                  <option value="___ADD_NEW___">+ Add Custom Outcome...</option>
                </select>

                {showAddCustomOutcome && (
                  <div className="mt-2 p-2.5 rounded-xl bg-blue-50 border border-blue-200 flex items-center space-x-2 animate-fade-in">
                    <input
                      type="text"
                      value={newCustomOutcome}
                      onChange={(e) => setNewCustomOutcome(e.target.value)}
                      placeholder="New outcome name..."
                      className="flex-1 px-2.5 py-1 text-xs border border-slate-300 rounded-lg bg-white font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => handleAddCustomOutcome('log')}
                      className="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-lg"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddCustomOutcome(false)}
                      className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
              )}

              {/* Optional Link to Enquiry (if Enquiries Enabled) */}
              {activeWorkspace.modules?.enquiriesEnabled !== false && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Link to Enquiry Proposal (Optional)
                  </label>
                  <select
                    value={logFormEnquiryId}
                    onChange={(e) => setLogFormEnquiryId(e.target.value)}
                    className="w-full px-3.5 py-2 text-xs border border-slate-300 rounded-xl font-semibold"
                  >
                    <option value="">None / Independent Call</option>
                    {workspaceEnquiries.map((enq) => (
                      <option key={enq.id} value={enq.id}>
                        Ref: {enq.quote_ref_no || `SN#${enq.sn}`} - {enq.subject || 'Enquiry'} ({enq.status})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Requirement / Notes
                </label>
                <textarea
                  rows={3}
                  value={logFormNotes}
                  onChange={(e) => setLogFormNotes(e.target.value)}
                  placeholder="Details of customer request or call transcript..."
                  className="w-full p-3 text-xs border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1">
                  {['Scheduled', 'Scheduled / Planned', 'Scheduled / Draft'].includes(logFormStatus) 
                    ? 'Scheduled Target Date *' 
                    : 'Schedule Next Follow-Up Date (Optional)'}
                </label>
                <input
                  type="date"
                  required={['Scheduled', 'Scheduled / Planned', 'Scheduled / Draft'].includes(logFormStatus)}
                  value={logFormFollowupDate}
                  onChange={(e) => setLogFormFollowupDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 rounded-xl font-semibold dark:[color-scheme:dark]"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-3">
                <button
                  type="button"
                  onClick={() => setShowLogModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center space-x-2"
                >
                  <Check className="w-4 h-4" />
                  <span>{formSaving ? 'Saving...' : 'Save Call Entry'}</span>
                </button>
              </div>
            </form>

            {/* SEPARATE SIDE PANEL: Contact History & Duplicate Outreach Check */}
            {isHistorySidePanelExpanded && (
              <div className="w-full md:w-80 xl:w-96 bg-slate-50 border-t md:border-t-0 md:border-l border-slate-200 flex flex-col shrink-0 overflow-hidden font-sans">
                <div className="p-3.5 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between shrink-0">
                  <div className="flex items-center space-x-2">
                    <Zap className="w-4 h-4 text-blue-600" />
                    <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider font-mono">
                      Outreach & History Panel
                    </h4>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsHistorySidePanelExpanded(false)}
                    className="p-1 text-slate-400 hover:text-slate-600 rounded transition"
                    title="Collapse Side Panel"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex-1 p-4 overflow-y-auto space-y-3">
                  {(() => {
                    const isOwnDataOnly = user.role !== 'Admin' && user.dataVisibilityScope === 'OWN_DATA_ONLY';
                    const isBasicTier = user.role !== 'Admin' && user.dataVisibilityTier === 'BASIC';

                    const pastLogs = (workspaceCallLogs || []).filter((cl) => {
                      if (isOwnDataOnly && !isRecordOwner(user, cl)) return false;
                      return (
                        (logFormCompanyId && cl.company_id === logFormCompanyId) ||
                        (logFormContactId && cl.contact_id === logFormContactId) ||
                        (logFormPhone && cl.contact_phone && cl.contact_phone.includes(logFormPhone))
                      );
                    });

                    const pastEnqs = (workspaceEnquiries || []).filter((enq) => {
                      if (isOwnDataOnly && !isRecordOwner(user, enq)) return false;
                      return (
                        (logFormCompanyId && enq.company_id === logFormCompanyId) ||
                        (logFormContactId && enq.contact_id === logFormContactId)
                      );
                    });

                    if (pastLogs.length === 0 && pastEnqs.length === 0) {
                      return (
                        <div className="py-12 text-center text-slate-400 text-xs font-medium space-y-2">
                          <History className="w-8 h-8 text-slate-300 mx-auto" />
                          <p className="font-bold text-slate-600">No Existing History</p>
                          <p className="text-[11px] text-slate-400 leading-relaxed px-2">
                            Select a company, contact, or enter a phone number to view previous outreach and proposal history in real time.
                          </p>
                        </div>
                      );
                    }

                    return (
                      <div className="space-y-4 pt-1">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 bg-white p-2.5 rounded-xl border border-slate-200 shadow-2xs">
                          <span>Linked Account History:</span>
                          <span className="font-bold text-blue-700">{pastLogs.length} Calls • {pastEnqs.length} Proposals</span>
                        </div>

                        {pastLogs.length > 0 && (
                          <div className="space-y-2">
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block font-mono">
                              Call Operations ({pastLogs.length})
                            </span>
                            <div className="space-y-2">
                              {pastLogs.map((pl) => {
                                const canClick = canUserClickRecord(user, pl, salespersons, activeWorkspace?.id);
                                return (
                                  <div
                                    key={pl.id}
                                    onClick={() => {
                                      if (canClick) setSelectedDetailEntry(pl);
                                    }}
                                    className={`p-2.5 rounded-xl bg-white border border-slate-200 text-xs shadow-2xs space-y-1 transition ${
                                      canClick ? 'hover:border-blue-400 hover:shadow-md cursor-pointer group' : 'opacity-90'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-bold text-slate-900 font-mono">{pl.date}</span>
                                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                                        {pl.status}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 font-medium">Logged by: {pl.logged_by || 'Staff'}</p>
                                    {pl.contact_name && <p className="text-[11px] text-slate-500">Contact: {pl.contact_name}</p>}
                                    {pl.notes && <p className="text-[11px] text-slate-500 italic bg-slate-50 p-2 rounded-lg border border-slate-100 mt-1 line-clamp-2">"{pl.notes}"</p>}
                                    {canClick ? (
                                      <div className="text-[10px] font-bold text-blue-600 group-hover:underline flex items-center justify-end space-x-1 pt-1">
                                        <span>View Details</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </div>
                                    ) : (
                                      <div className="text-[10px] font-medium text-slate-400 flex items-center justify-end space-x-1 pt-1">
                                        <span>Restricted View</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {pastEnqs.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-200/60">
                            <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block font-mono">
                              Proposals & Quotes ({pastEnqs.length})
                            </span>
                            <div className="space-y-2">
                              {pastEnqs.map((pe) => {
                                const canClick = canUserClickRecord(user, pe, salespersons, activeWorkspace?.id);
                                const spName = getSalespersonFullName(pe.sales_person, salespersons);
                                return (
                                  <div
                                    key={pe.id}
                                    onClick={() => {
                                      if (canClick && onSelectEnquiry && pe.id) {
                                        onSelectEnquiry(pe.id);
                                      }
                                    }}
                                    className={`p-2.5 rounded-xl bg-white border border-slate-200 text-xs shadow-2xs space-y-1 transition ${
                                      canClick ? 'hover:border-purple-400 hover:shadow-md cursor-pointer group' : 'opacity-90'
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-bold text-slate-900 font-mono">{pe.quote_ref_no || `SN#${pe.sn}`}</span>
                                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200 shrink-0">
                                        {pe.status || 'Active'}
                                      </span>
                                    </div>
                                    {pe.subject && <p className="text-[11px] text-slate-700 font-semibold">{pe.subject}</p>}
                                    <p className="text-[10px] text-slate-500">
                                      Logged by: <strong className="text-slate-800">{spName}</strong> {!isBasicTier && pe.value_aed ? `• AED ${pe.value_aed.toLocaleString()}` : ''}
                                    </p>
                                    {canClick ? (
                                      <div className="text-[10px] font-bold text-purple-600 group-hover:underline flex items-center justify-end space-x-1 pt-1">
                                        <span>Open Proposal</span>
                                        <ExternalLink className="w-3 h-3" />
                                      </div>
                                    ) : (
                                      <div className="text-[10px] font-medium text-slate-400 flex items-center justify-end space-x-1 pt-1">
                                        <span>Restricted View</span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}
            </div>
          </div>
        </div>
      )}

      {/* Historical Data Diagnostic Modal */}
      <PhoneDataDiagnosticModal
        isOpen={showDiagnosticModal}
        onClose={() => setShowDiagnosticModal(false)}
        enquiries={workspaceEnquiries}
        companies={workspaceCompanies}
        contacts={workspaceContacts}
      />

      {/* Call Log Detail Modal */}
      <CallLogDetailModal
        entry={selectedDetailEntry}
        currentUser={user}
        onClose={() => {
          setSelectedDetailEntry(null);
          setShowLogModal(false);
        }}
        onScheduleFollowUp={() => {
          const viewingLog = selectedDetailEntry;
          setSelectedDetailEntry(null);
          setShowLogModal(false);
          setDrawerMode('create');
          setEditingLog(null);
          if (onOpenActivityDrawer) {
            onOpenActivityDrawer({
              companyId: viewingLog?.company_id || undefined,
              contactId: viewingLog?.contact_id || undefined,
              existingLog: null,
              logToEdit: null,
              drawerMode: 'create'
            });
          } else {
            setIsActivityDrawerOpen(true);
          }
        }}
        callLogs={logs}
        activeWorkspace={activeWorkspace}
        triggerToast={triggerToast}
        onLeadConverted={(updatedEntry, newCompany, newContact) => {
          if (setCompanies) {
            setCompanies((prev) => [newCompany, ...prev.filter((c) => c.id !== newCompany.id)]);
          }
          if (setContacts) {
            setContacts((prev) => [newContact, ...prev.filter((c) => c.id !== newContact.id)]);
          }
          if (setCallLogs) {
            setCallLogs((prev) => prev.map((l) => (l.id === updatedEntry.id ? updatedEntry : l)));
          }
          setSelectedDetailEntry(updatedEntry);
          setShowLogModal(false);
        }}
        onEdit={(entry) => {
          setSelectedDetailEntry(null);
          setShowLogModal(false);
          setDrawerMode('edit');
          setEditingLog(entry);
          if (onOpenActivityDrawer) {
            onOpenActivityDrawer({
              existingLog: entry,
              logToEdit: entry,
              drawerMode: 'edit',
              companyId: entry.company_id,
              companyName: entry.company_name || entry.unlinked_name,
              contactId: entry.contact_id,
              contactName: entry.contact_name,
              contactPhone: entry.contact_phone,
              contactEmail: (entry as any).contact_email || (entry as any).email_address || (entry as any).recipient_email,
              enquiryId: entry.enquiry_id,
              initialChannel: entry.channel || (entry.isInternalOps ? 'Internal Task' : 'Call'),
              channel: entry.channel || (entry.isInternalOps ? 'Internal Task' : 'Call'),
              initialStatus: entry.status,
              defaultOutcome: (entry as any).call_outcome || entry.outcome,
              initialIsInternalOps: Boolean(entry.isInternalOps)
            });
          }
          setIsActivityDrawerOpen(true);
        }}
        onDelete={(id) => {
          setLogs((prev) => prev.filter((x) => x.id !== id));
          if (setCallLogs) {
            setCallLogs((prev) => prev.filter((x) => x.id !== id));
          }
          setSelectedDetailEntry(null);
          setShowLogModal(false);
        }}
        onOpenCompany360={(companyId) => {
          setSelectedDetailEntry(null);
          setShowLogModal(false);
          if (onOpenCompany360) {
            onOpenCompany360(companyId);
          } else {
            setSelected360CompanyId(companyId);
          }
        }}
        onLogFollowup={(entry) => {
          setSelectedDetailEntry(null);
          setSelectedEntry(null);
          setLogFormDate(todayStr);
          setLogFormCompanyId(entry.company_id || '');
          setLogFormCompanyName(entry.company_name || '');
          setLogFormContactId(entry.contact_id || '');
          setLogFormContactName(entry.contact_name || '');
          setLogFormPhone(entry.contact_phone || '');
          setLogFormStatus('Scheduled / Planned');
          setLogFormOutcome('Follow-Up Required');
          const targetCompany = entry.company_id ? workspaceCompanies.find((c) => c.id === entry.company_id) : null;
          setLogFormNotes(`Follow-up to previous call on ${entry.date}: ${entry.requirement_notes || ''}`);
          setLogFormGeography(resolveGeographyFromCompany(targetCompany, activeWorkspace, entry.geography));
          setLogFormFollowupDate('');
          setLogFormEnquiryId(entry.enquiry_id || '');
          setResolutionState({ matchedType: 'none', message: '' });
          setShowInlineCompanyCreate(false);
          setShowLogModal(true);
        }}
        companies={workspaceCompanies}
        setCompanies={setCompanies}
        contacts={workspaceContacts}
        enquiries={workspaceEnquiries}
      />

      {/* 360° Company View Modal */}
      {selected360CompanyId && (
        <Suspense fallback={<ModalLoadingFallback />}>
          <Company360Modal
            companyId={selected360CompanyId}
            companies={workspaceCompanies}
            setCompanies={setCompanies}
            contacts={workspaceContacts}
            enquiries={workspaceEnquiries}
            callLogs={callLogs}
            user={user}
            activeWorkspace={activeWorkspace}
            onClose={() => setSelected360CompanyId(null)}
            onEditCompany={(company) => {
              if (onEditCompany) {
                onEditCompany(company);
              } else {
                openEditCompany(company);
              }
            }}
            onOpenActivityDrawer={onOpenActivityDrawer}
            onLogCallForCompany={(company) => {
              setSelectedEntry(null);
              setLogFormDate(todayStr);
              setLogFormStatus('Scheduled');
              setLogFormOutcome('Follow-Up Required');
              setLogFormPhone(company.general_phone || '');
              setLogFormCompanyId(company.id || '');
              setLogFormCompanyName(company.display_name);
              setLogFormContactId('');
              setLogFormContactName('');
              setLogFormEnquiryId('');
              setLogFormNotes('');
              setLogFormFollowupDate('');
              setLogFormGeography(resolveGeographyFromCompany(company, activeWorkspace));
              setResolutionState({ matchedType: 'none', message: '' });
              setShowInlineCompanyCreate(false);
              setShowLogModal(true);
            }}
          />
        </Suspense>
      )}

      {/* Call Operations Report Modal */}
      <CallLogReportModal
        isOpen={showReportExportModal}
        onClose={() => setShowReportExportModal(false)}
        callLogs={workspaceCallLogs}
        activeWorkspace={activeWorkspace}
        callStatuses={callStatuses}
        callOutcomes={callOutcomes}
        triggerToast={triggerToast}
        salespersons={Array.from(
          new Set(
            workspaceCallLogs
              .map((l) => l.logged_by)
              .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          )
        ).map((s: string): Salesperson => ({
          full_name: s,
          role: 'Operator'
        }))}
      />

      {/* Embedded Quick Activity Drawer for in-component direct rendering & fallback */}
      <QuickActivityDrawer
        isOpen={isActivityDrawerOpen}
        onClose={() => {
          setIsActivityDrawerOpen(false);
          setEditingLog(null);
        }}
        drawerMode={drawerMode}
        existingLog={editingLog}
        logToEdit={editingLog}
        companyId={editingLog?.company_id}
        companyName={editingLog?.company_name || editingLog?.unlinked_name}
        contactId={editingLog?.contact_id}
        contactName={editingLog?.contact_name}
        contactPhone={editingLog?.contact_phone}
        contactEmail={editingLog?.contact_email || (editingLog as any)?.email_address}
        enquiryId={editingLog?.enquiry_id}
        initialChannel={editingLog?.channel || (historyActivityType === 'internal' ? 'Internal Task' : undefined)}
        initialIsInternalOps={Boolean(editingLog?.isInternalOps || historyActivityType === 'internal')}
        initialStatus={editingLog?.status}
        defaultOutcome={(editingLog as any)?.call_outcome || editingLog?.outcome}
        activeWorkspaceId={activeWorkspace.id}
        currentSalespersonId={user?.uid || user?.username || ''}
        currentUserInitials={user?.username?.slice(0, 2).toUpperCase() || 'OP'}
        currentUserUid={user?.uid}
        currentUserName={user?.full_name || user?.username || user?.email}
        user={user}
        companies={workspaceCompanies}
        contacts={workspaceContacts}
        enquiries={workspaceEnquiries}
        setCompanies={setCompanies}
        setContacts={setContacts}
        setCallLogs={setCallLogs}
        callStatuses={callStatuses}
        callOutcomes={callOutcomes}
        callPurposes={callPurposes}
        industryTypes={industryTypes}
        onSave={handleLogSaved}
        onUpdate={handleLogSaved}
        onSaveSuccess={() => {
          setIsActivityDrawerOpen(false);
          setEditingLog(null);
          triggerToast(drawerMode === 'execute' ? 'Task executed successfully!' : 'Activity updated successfully!', 'success');
        }}
      />

      {/* Live Execution Command Center Modal */}
      <LiveExecutionModal
        isOpen={Boolean(executionModalTask)}
        onClose={() => {
          setExecutionModalTask(null);
          setExecutionModalQueue([]);
          setExecutionModalInitialIndex(0);
        }}
        task={executionModalTask}
        targetTaskId={executionModalTask?.id}
        targetCompanyId={executionModalTask?.company_id}
        initialTaskId={executionModalTask?.id}
        taskQueue={executionModalQueue}
        queue={executionModalQueue}
        initialIndex={executionModalInitialIndex}
        onSwitchTask={setExecutionModalTask}
        onSuccess={handleLogSaved}
        onCompleteTask={handleCompleteTaskFromModal}
        onRescheduleTask={handleRescheduleTaskFromModal}
        onCancelTask={handleCancelTaskFromModal}
        user={user}
        callLogs={workspaceCallLogs}
        contacts={workspaceContacts}
        companies={workspaceCompanies}
        enquiries={enquiries}
        setCompanies={setCompanies}
        setContacts={setContacts}
        setCallLogs={setCallLogs}
        callStatuses={callStatuses}
        callOutcomes={callOutcomes}
        callPurposes={callPurposes}
      />

      {/* Reusable Confirmation Dialog Overlay */}
      {confirmDialog.isOpen && typeof document !== 'undefined' && createPortal(
        <div className={`fixed inset-0 ${Z_BLOCKING_DIALOG} flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150`}>
          <div className="bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl p-6 overflow-hidden animate-in zoom-in-95 duration-150">
            <h3 className="text-lg font-bold text-slate-900 font-sans mb-2">{confirmDialog.title}</h3>
            <p className="text-sm text-slate-500 font-sans mb-6 whitespace-pre-wrap">{confirmDialog.message}</p>
            <div className="flex items-center justify-end space-x-3 font-sans">
              <button
                type="button"
                onClick={() => {
                  confirmResolver?.(false);
                  setConfirmResolver(null);
                  setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
                }}
                className="py-2 px-4 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 transition cursor-pointer"
              >
                {confirmDialog.cancelText || 'Cancel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmResolver?.(true);
                  setConfirmResolver(null);
                  setConfirmDialog((prev) => ({ ...prev, isOpen: false }));
                }}
                className={`py-2 px-4 rounded-xl text-xs font-bold text-white transition cursor-pointer ${
                  confirmDialog.isDestructive
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                {confirmDialog.confirmText || 'Confirm'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </PageBody>
  </>
);
}
