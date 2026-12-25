import React, { useState, useMemo, useEffect } from 'react';
import {
  Enquiry,
  Company,
  Salesperson,
  CallLogEntry,
  Contact,
  UserProfile,
  Workspace,
  Product,
  Project,
  QuotationDocumentRecord,
  SupplierBill
} from '../types';
import { isTaskPending } from '../services/taskService';
import { CallLogRepository } from '../services/repositories/CallLogRepository';
import { QuotationRepository } from '../services/repositories/QuotationRepository';
import { ProcurementRepository } from '../services/repositories/ProcurementRepository';
import type { ProcurementLaunchContext } from './ProcurementPayablesHub';
import LiveExecutionModal from './LiveExecutionModal';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend
} from 'recharts';
import {
  TrendingUp,
  Award,
  AlertTriangle,
  FolderLock,
  DollarSign,
  Briefcase,
  CheckCircle,
  HelpCircle,
  Calendar,
  Phone,
  MessageSquare,
  Zap,
  Clock,
  Radar,
  Building2,
  User,
  FileText,
  ExternalLink,
  ChevronRight,
  CheckCircle2,
  Activity,
  BarChart3,
  Target,
  Users,
  Mail,
  MapPin,
  Filter,
  Gauge,
  ArrowRight,
  Sparkles,
  Plus,
  ShoppingCart,
  PackageCheck,
  Receipt,
  Boxes,
  Layers,
  Truck,
  ArrowUpRight,
  PhoneCall
} from 'lucide-react';
import { PageHeader, PageBody } from './layout/UiContainer';
import { getWhatsAppUrl } from '../utils/defaults';
import HoverScrollText from './common/HoverScrollText';
import {
  filterActiveCatalogProducts,
  getProductStockOnHand,
  getProductReorderLevel,
  isProductLowStock
} from '../utils/inventoryMetrics';
import { countCatalogVariantFamilies } from '../utils/productVariantFormat';

interface DashboardProps {
  key?: any;
  enquiries: Enquiry[];
  companies: Company[];
  salespersons: Salesperson[];
  onSelectEnquiry: (id: string) => void;
  callLogs?: CallLogEntry[];
  contacts?: Contact[];
  setCallLogs?: React.Dispatch<React.SetStateAction<CallLogEntry[]>>;
  setCompanies?: React.Dispatch<React.SetStateAction<Company[]>>;
  setContacts?: React.Dispatch<React.SetStateAction<Contact[]>>;
  callStatuses?: { name: string }[];
  callOutcomes?: { name: string; sentiment?: string }[];
  callPurposes?: { name: string }[];
  triggerToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  user?: UserProfile | null;
  activeWorkspace?: Workspace;
  products?: Product[];
  projects?: Project[];
  onOpenMobileMenu?: () => void;
  onNavigate?: (tab: string) => void;
  onAddEnquiry?: () => void;
  onOpenCompany360?: (companyId: string) => void;
  onLaunchProcurement?: (ctx: ProcurementLaunchContext) => void;
  onOpenActivityDrawer?: (context: {
    companyId?: string;
    companyName?: string;
    contactId?: string;
    contactName?: string;
    contactPhone?: string;
    enquiryId?: string;
    channel?: 'Call' | 'WhatsApp' | 'Email' | 'Meeting' | 'Site Visit' | string;
    initialStatus?: string;
    existingLog?: any;
    logToEdit?: any;
  }) => void;
}

const ACTIVE_STATUSES = new Set(['Active', 'Sent / Pending Client', 'Revision Requested']);
const WON_STATUSES = new Set(['Won / Approved', 'Order Received', 'Invoiced']);
const LOST_STATUSES = new Set(['Lost / Cancelled', 'Lost', 'Dead', 'Cancelled PO', 'Cancelled']);
const STALLED_STATUSES = new Set(['Hold', 'Delayed']);

// Helpers for Activity Velocity & Performance Analytics
const normalizeChannel = (log: any): 'Call' | 'WhatsApp' | 'Email' | 'Meeting' | 'Site Visit' | null => {
  const raw = (log.channel || log.interaction_type || '').toLowerCase();
  if (raw.includes('phone') || raw === 'call') return 'Call';
  if (raw.includes('whatsapp') || raw.includes('sms') || raw === 'message') return 'WhatsApp';
  if (raw.includes('email') || raw.includes('mail')) return 'Email';
  if (raw.includes('meeting') || raw.includes('virtual')) return 'Meeting';
  if (raw.includes('site') || raw.includes('visit')) return 'Site Visit';
  if (raw.includes('internal')) return null; // Exclude internal tasks from client touchpoints
  return 'Call'; // Fallback
};

const parseLogTime = (log: any): number => {
  const val = log.date || log.createdAt || log.timestamp;
  if (!val) return 0;
  if (val?.seconds) return val.seconds * 1000; // Firestore Timestamp
  if (val instanceof Date) return val.getTime();
  const parsed = new Date(val).getTime();
  return isNaN(parsed) ? 0 : parsed;
};

function formatDisplayDate(dateStr?: string): string {
  if (!dateStr) return '';
  try {
    const cleanStr = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
    const parts = cleanStr.split('-');
    if (parts.length === 3) {
      const year = parseInt(parts[0], 10);
      const month = parseInt(parts[1], 10) - 1;
      const day = parseInt(parts[2], 10);
      const d = new Date(year, month, day);
      if (!isNaN(d.getTime())) {
        return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
      }
    }
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) {
      return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }
    return cleanStr;
  } catch {
    return dateStr.split('T')[0] || '';
  }
}

function parseTaskScheduledDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) return d;
  return null;
}

export default function Dashboard(props: DashboardProps) {
  const {
    enquiries,
    companies,
    salespersons,
    onSelectEnquiry,
    callLogs = [],
    contacts = [],
    setCallLogs,
    setCompanies,
    setContacts,
    callStatuses,
    callOutcomes,
    callPurposes,
    triggerToast,
    user,
    activeWorkspace,
    products = [],
    projects = [],
    onOpenActivityDrawer,
    onOpenMobileMenu,
    onNavigate,
    onAddEnquiry,
    onOpenCompany360,
    onLaunchProcurement
  } = props;

  const [executionModalTask, setExecutionModalTask] = useState<any | null>(null);

  const handleDashboardTaskSuccess = (savedLog: CallLogEntry, spawnedLog?: CallLogEntry) => {
    CallLogRepository.saveLocalOnly(savedLog).catch((err) =>
      console.warn('[Dashboard] Failed to cache savedLog:', err)
    );
    if (spawnedLog) {
      CallLogRepository.saveLocalOnly(spawnedLog).catch((err) =>
        console.warn('[Dashboard] Failed to cache spawnedLog:', err)
      );
    }
    if (setCallLogs) {
      setCallLogs((prev) => {
        let next = prev.map((l) => (l.id === savedLog.id ? { ...l, ...savedLog } : l));
        if (!prev.some((l) => l.id === savedLog.id)) {
          next = [savedLog, ...next];
        }
        if (spawnedLog) {
          next = [spawnedLog, ...next.filter((l) => l.id !== spawnedLog.id)];
        }
        return next;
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

  const handleDashboardCompleteTask = (completedTask: CallLogEntry) => {
    const sourceTaskId = executionModalTask?.id;
    const nowIso = new Date().toISOString();
    CallLogRepository.saveLocalOnly(completedTask).catch((err) =>
      console.warn('[Dashboard] Failed to cache completed task:', err)
    );
    if (setCallLogs) {
      setCallLogs((prev) => {
        let updated = prev.map((l) => {
          if (l.id === completedTask.id) {
            return { ...l, ...completedTask };
          }
          if (sourceTaskId && l.id === sourceTaskId) {
            return {
              ...l,
              next_followup_date: null,
              followup_resolved: true,
              followup_resolved_at: nowIso,
              status: 'Completed' as any
            };
          }
          return l;
        });
        if (!prev.some((l) => l.id === completedTask.id)) {
          updated = [completedTask, ...updated];
        }
        return updated;
      });
    }
    setExecutionModalTask(null);
    triggerToast?.('Follow-up completed and removed from radar.', 'success');
  };

  const handleDashboardRescheduleTask = (rescheduledTask: CallLogEntry, newDate: string) => {
    const nowIso = new Date().toISOString();
    const finalNext = newDate && newDate.trim() !== '' ? newDate.trim() : rescheduledTask.next_followup_date || null;
    CallLogRepository.saveLocalOnly(rescheduledTask).catch((err) =>
      console.warn('[Dashboard] Failed to cache rescheduled task:', err)
    );
    if (setCallLogs) {
      setCallLogs((prev) =>
        prev.map((l) => (l.id === rescheduledTask.id ? { ...l, ...rescheduledTask } : l))
      );
    }
    if (rescheduledTask.company_id && setCompanies) {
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
    setExecutionModalTask(null);
    triggerToast?.(
      `Follow-up rescheduled to ${newDate ? new Date(newDate).toLocaleDateString() : 'new date'}.`,
      'success'
    );
  };

  const handleDashboardCancelTask = (cancelledTask: CallLogEntry) => {
    const sourceTaskId = executionModalTask?.id;
    const nowIso = new Date().toISOString();
    CallLogRepository.saveLocalOnly(cancelledTask).catch((err) =>
      console.warn('[Dashboard] Failed to cache cancelled task:', err)
    );
    if (setCallLogs) {
      setCallLogs((prev) => {
        const updated = prev.map((l) => {
          if (l.id === cancelledTask.id) {
            return { ...l, ...cancelledTask };
          }
          if (sourceTaskId && l.id === sourceTaskId) {
            return {
              ...l,
              next_followup_date: null,
              next_action_status: 'CANCELLED',
              followup_resolved: true,
              followup_resolved_at: nowIso,
              status: 'CANCELLED' as any
            };
          }
          return l;
        });
        return prev.some((l) => l.id === cancelledTask.id)
          ? updated
          : [cancelledTask, ...updated];
      });
    }
    const targetCompanyId = cancelledTask.company_id || executionModalTask?.company_id;
    if (targetCompanyId && setCompanies) {
      setCompanies((prev) =>
        prev.map((c) =>
          c.id === targetCompanyId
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
    setExecutionModalTask(null);
    triggerToast?.('Follow-up cancelled and removed from radar.', 'info');
  };
  const [activeDomainTab, setActiveDomainTab] = useState<'all' | 'sales' | 'procurement' | 'inventory' | 'operations'>('all');
  const [commercialFeedFilter, setCommercialFeedFilter] = useState<'recent' | 'high_value' | 'expiring'>('recent');
  const [opsQueueFilter, setOpsQueueFilter] = useState<'all' | 'grn' | 'bills' | 'stock'>('all');

  const [quotations, setQuotations] = useState<QuotationDocumentRecord[]>([]);
  const [supplierBills, setSupplierBills] = useState<SupplierBill[]>([]);

  useEffect(() => {
    if (!activeWorkspace?.id) return;
    const unsubQuotes = QuotationRepository.subscribeByWorkspace(activeWorkspace.id, setQuotations);
    const unsubBills = ProcurementRepository.subscribeByWorkspace(activeWorkspace.id, setSupplierBills);
    return () => {
      unsubQuotes();
      unsubBills();
    };
  }, [activeWorkspace?.id]);
  // Filter out deleted items and reserved gaps for general analytics
  const validEnquiries = useMemo(() => {
    return enquiries.filter((e) => !e.is_deleted && e.status !== 'Gap / Reserved');
  }, [enquiries]);

  // 1. Pipeline value totals
  const totalPipelineActive = validEnquiries
    .filter((e) => ACTIVE_STATUSES.has(e.status))
    .reduce((sum, e) => sum + (e.value_aed || 0), 0);

  const totalWon = validEnquiries
    .filter((e) => WON_STATUSES.has(e.status))
    .reduce((sum, e) => sum + (e.value_aed || 0), 0);

  const totalLost = validEnquiries
    .filter((e) => LOST_STATUSES.has(e.status))
    .reduce((sum, e) => sum + (e.value_aed || 0), 0);

  const totalAll = validEnquiries.reduce((sum, e) => sum + (e.value_aed || 0), 0);

  // 2. Win rate calculation: Won / (Won + Lost)
  const wonCount = validEnquiries.filter((e) => WON_STATUSES.has(e.status)).length;
  const lostCount = validEnquiries.filter((e) => LOST_STATUSES.has(e.status)).length;
  const closedCount = wonCount + lostCount;
  const winRate = closedCount > 0 ? (Math.round((wonCount / closedCount) * 100) || 0) : 0;

  // 3. Overdue follow-ups
  const today = new Date().toISOString().split('T')[0];

  // Company Map for quick name lookup
  const companyMap = React.useMemo(() => {
    return new Map(companies.map((c) => [c.id, c.display_name]));
  }, [companies]);

  // Follow-Up Data Processing (Synchronized with Call Center Strict Queue Invariants)
  const followUpItems = useMemo(() => {
    // 1. Filter only active pending tasks
    const pendingTasks = (callLogs || []).filter((entry) => {
      if (entry.is_deleted) return false;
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
      const fDate = entry.next_followup_date || (entry as any).next_follow_up || (entry as any).follow_up_date || entry.date;
      return Boolean(fDate);
    });

    // 2. Enforce Single Active Pending Task per company invariant (mirroring CallLogManager.tsx)
    const companyPendingMap = new Map<string, CallLogEntry>();
    const unlinkedTasks: CallLogEntry[] = [];

    for (const task of pendingTasks) {
      const companyKey = task.company_id?.trim() || task.company_name?.trim();
      if (!companyKey) {
        unlinkedTasks.push(task);
        continue;
      }
      const existing = companyPendingMap.get(companyKey);
      if (!existing) {
        companyPendingMap.set(companyKey, task);
      } else {
        // Deterministic deduplication: pick the primary pending task (earliest scheduled date)
        const dateExisting = parseTaskScheduledDate(existing.next_followup_date || existing.date)?.getTime() || 0;
        const dateNew = parseTaskScheduledDate(task.next_followup_date || task.date)?.getTime() || 0;
        if (dateNew > 0 && (dateExisting === 0 || dateNew < dateExisting)) {
          companyPendingMap.set(companyKey, task);
        }
      }
    }

    const deduplicatedTasks = [...Array.from(companyPendingMap.values()), ...unlinkedTasks];

    const items: Array<{
      id: string;
      company_id?: string;
      company_name?: string;
      contact_id?: string;
      contact_name?: string;
      enquiry_id?: string;
      enquiry_quote_ref?: string;
      followup_date: string;
      status: string;
      notes: string;
      sales_person?: string;
      phone?: string;
      originalLog?: CallLogEntry;
    }> = [];

    deduplicatedTasks.forEach((l) => {
      const isCurScheduled = ['Scheduled', 'Scheduled / Planned', 'Scheduled / Draft'].includes(l.status);
      const fDate = l.next_followup_date || (l as any).next_follow_up || (l as any).follow_up_date || (isCurScheduled ? l.date : null);
      if (!fDate) return;

      const compKey = l.company_id || l.company_name || 'Direct Client';
      let compName = l.company_id ? (companyMap.get(l.company_id) || l.company_name) : l.company_name;

      let contName = l.contact_name;
      if (!contName && l.contact_id && contacts) {
        const matchedC = contacts.find((c) => c.id === l.contact_id);
        if (matchedC) contName = matchedC.full_name;
      }

      let phone = l.contact_phone || '';
      if (!phone && l.contact_id && contacts) {
        const matchedC = contacts.find((c) => c.id === l.contact_id);
        if (matchedC) {
          phone = matchedC.mobile || matchedC.landline || (matchedC.phones && matchedC.phones[0]?.number) || '';
        }
      }
      if (!phone && l.company_id && companies) {
        const matchedComp = companies.find((c) => c.id === l.company_id);
        if (matchedComp) {
          phone = matchedComp.general_phone || (matchedComp.phones && matchedComp.phones[0]?.number) || '';
        }
      }

      items.push({
        id: l.id || `task_${compKey}_${fDate}`,
        company_id: l.company_id,
        company_name: compName || 'Direct Client',
        contact_id: l.contact_id,
        contact_name: contName,
        enquiry_id: l.enquiry_id,
        enquiry_quote_ref: l.enquiry_quote_ref,
        followup_date: fDate,
        status: l.status || 'Pending',
        notes: l.requirement_notes || l.outcome || l.purpose || 'Follow-up scheduled from previous engagement.',
        sales_person: l.sales_person || l.handled_by_team_member_name,
        phone,
        originalLog: l
      });
    });

    return items;
  }, [callLogs, companyMap, contacts, companies]);

  const overdueList = useMemo(() => {
    return followUpItems
      .filter((item) => {
        const itemDate = item.followup_date.includes('T') ? item.followup_date.split('T')[0] : item.followup_date;
        return itemDate < today;
      })
      .sort((a, b) => a.followup_date.localeCompare(b.followup_date));
  }, [followUpItems, today]);

  const todayList = useMemo(() => {
    return followUpItems.filter((item) => {
      const itemDate = item.followup_date.includes('T') ? item.followup_date.split('T')[0] : item.followup_date;
      return itemDate === today;
    });
  }, [followUpItems, today]);

  const upcomingList = useMemo(() => {
    return followUpItems
      .filter((item) => {
        const itemDate = item.followup_date.includes('T') ? item.followup_date.split('T')[0] : item.followup_date;
        return itemDate > today;
      })
      .sort((a, b) => a.followup_date.localeCompare(b.followup_date));
  }, [followUpItems, today]);

  const [activeRadarTab, setActiveRadarTab] = useState<'overdue' | 'today' | 'upcoming' | 'awaiting'>('overdue');

  const overdueFollowups = useMemo(() => {
    return validEnquiries
      .filter((e) => ACTIVE_STATUSES.has(e.status) && e.next_followup_date && e.next_followup_date < today)
      .sort((a, b) => (a.next_followup_date || '').localeCompare(b.next_followup_date || ''));
  }, [validEnquiries, today]);

  useEffect(() => {
    if (overdueList.length > 0) {
      setActiveRadarTab('overdue');
    } else if (todayList.length > 0) {
      setActiveRadarTab('today');
    } else if (upcomingList.length > 0) {
      setActiveRadarTab('upcoming');
    } else if (overdueFollowups.length > 0) {
      setActiveRadarTab('awaiting');
    }
  }, [overdueList.length, todayList.length, upcomingList.length, overdueFollowups.length]);

  const activeTabItems = activeRadarTab === 'overdue' ? overdueList : activeRadarTab === 'today' ? todayList : upcomingList;
  const displayedRadarTasks = activeTabItems.slice(0, 3);

  const getRelativeTimeBadge = (dateStr: string) => {
    const cleanStr = dateStr.includes('T') ? dateStr.split('T')[0] : dateStr;
    const targetDate = new Date(cleanStr);
    const todayDate = new Date(today);
    const diffTime = targetDate.getTime() - todayDate.getTime();
    const diffDays = Math.round(diffTime / (1000 * 3600 * 24));

    if (diffDays < 0) {
      const abs = Math.abs(diffDays);
      return {
        text: `${abs} ${abs === 1 ? 'day' : 'days'} overdue`,
        className: 'bg-rose-50 text-rose-700 border-rose-200'
      };
    } else if (diffDays === 0) {
      return {
        text: 'Due Today',
        className: 'bg-amber-50 text-amber-800 border-amber-300 font-bold'
      };
    } else {
      return {
        text: diffDays === 1 ? 'Tomorrow' : `In ${diffDays} days`,
        className: 'bg-blue-50 text-blue-700 border-blue-200'
      };
    }
  };

  // 4. Chart 1: Pipeline value by Status (distinct palette between Active & Sent / Pending Client)
  const statusColors: { [key: string]: string } = {
    Active: '#2563eb', // royal blue
    'Sent / Pending Client': '#06b6d4', // cyan (clearly distinct from Active blue)
    'Revision Requested': '#8b5cf6', // violet
    'Won / Approved': '#10b981', // emerald
    'Order Received': '#059669', // deep emerald
    'Lost / Cancelled': '#ef4444', // red
    Lost: '#ef4444', // red
    Dead: '#6b7280', // gray
    Hold: '#f59e0b', // amber
    Delayed: '#d97706', // dark amber
    'Cancelled PO': '#ec4899', // pink
    Draft: '#94a3b8', // slate
    'Gap / Reserved': '#f59e0b'
  };

  const statusTotalsMap = validEnquiries.reduce((acc, e) => {
    acc[e.status] = (acc[e.status] || 0) + (e.value_aed || 0);
    return acc;
  }, {} as { [key: string]: number });

  const statusChartData = Object.keys(statusTotalsMap).map((status) => ({
    name: status,
    value: statusTotalsMap[status],
    color: statusColors[status] || '#cbd5e1'
  }));

  // 5. Chart 2: Count by Product Type (Physical Equipment Components only)
  const productTypeCountMap: { [key: string]: number } = {};
  enquiries.forEach((e) => {
    (e.line_items || []).forEach((item) => {
      const isCharge = item.item_type === 'charge' || item.item_type === 'discount';
      const isChargeCategory = ['Service / Charge', 'Transportation', 'Freight', 'Services', 'N/A'].includes(item.product_type);
      if (isCharge || isChargeCategory) {
        return; // Exclude non-product fees/transportation from physical equipment volume counts
      }
      productTypeCountMap[item.product_type] = (productTypeCountMap[item.product_type] || 0) + item.quantity;
    });
  });

  const productTypeChartData = Object.keys(productTypeCountMap)
    .map((type) => ({
      name: type,
      count: productTypeCountMap[type]
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8); // Top 8 items

  // 6. Chart 3: Pipeline Value by Salesperson
  const salespersonValueMap = enquiries.reduce((acc, e) => {
    acc[e.sales_person] = (acc[e.sales_person] || 0) + e.value_aed;
    return acc;
  }, {} as { [key: string]: number });

  const salespersonChartData = salespersons.map((s, idx) => ({
    id: s.id || `sp-${idx}-${s.initials || 'UNK'}`,
    initials: s.initials,
    name: s.full_name,
    value: salespersonValueMap[s.initials] || 0
  })).sort((a, b) => b.value - a.value);

  // Utility to format currency in AED
  const formatCurrency = (val: number) => {
    const symbol = 'AED ';
    if (val >= 1000000) {
      return `${symbol}${(val / 1000000).toFixed(2)}M`;
    } else if (val >= 1000) {
      return `${symbol}${(val / 1000).toFixed(1)}k`;
    }
    return `${symbol}${val.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
  };

  const formatYAxis = (v: number) => {
    if (v >= 1000000) {
      return `${(v / 1000000).toFixed(1)}M`;
    }
    return `${(v / 1000).toFixed(0)}k`;
  };

  // 7. Activity Velocity & Performance Analytics Calculations
  const [activityTimeFilter, setActivityTimeFilter] = useState<'this_week' | 'this_month' | 'last_30_days' | 'all'>('this_month');

  const filteredCallLogs = useMemo(() => {
    const nonDeleted = (callLogs || []).filter((l) => !l.is_deleted);
    if (activityTimeFilter === 'all') return nonDeleted;

    const now = new Date();
    let cutoff = new Date();
    if (activityTimeFilter === 'this_week') {
      cutoff.setDate(now.getDate() - 7);
      cutoff.setHours(0, 0, 0, 0);
    } else if (activityTimeFilter === 'this_month') {
      cutoff = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    } else if (activityTimeFilter === 'last_30_days') {
      cutoff.setDate(now.getDate() - 30);
      cutoff.setHours(0, 0, 0, 0);
    }
    const cutoffTime = cutoff.getTime();

    return nonDeleted.filter((l) => {
      const logTime = parseLogTime(l);
      if (!logTime) return true;
      return logTime >= cutoffTime;
    });
  }, [callLogs, activityTimeFilter]);

  const channelDistribution = useMemo(() => {
    const channelsList: Array<{ id: string; label: string; icon: any; color: string; bg: string }> = [
      { id: 'Call', label: 'Call', icon: Phone, color: 'text-emerald-600', bg: 'bg-emerald-500' },
      { id: 'WhatsApp', label: 'WhatsApp', icon: MessageSquare, color: 'text-green-600', bg: 'bg-green-500' },
      { id: 'Email', label: 'Email', icon: Mail, color: 'text-blue-600', bg: 'bg-blue-500' },
      { id: 'Meeting', label: 'Meeting', icon: Users, color: 'text-purple-600', bg: 'bg-purple-500' },
      { id: 'Site Visit', label: 'Site Visit', icon: MapPin, color: 'text-amber-600', bg: 'bg-amber-500' }
    ];

    const counts: Record<string, number> = {
      Call: 0,
      WhatsApp: 0,
      Email: 0,
      Meeting: 0,
      'Site Visit': 0
    };

    filteredCallLogs.forEach((l) => {
      const ch = normalizeChannel(l);
      if (!ch) return; // Skip internal tasks from client touchpoint totals
      counts[ch]++;
    });

    const total = Object.values(counts).reduce((s, v) => s + v, 0);

    return {
      channels: channelsList.map((c) => ({
        ...c,
        count: counts[c.id] || 0,
        pct: total > 0 ? Math.round(((counts[c.id] || 0) / total) * 100) : 0
      })),
      total
    };
  }, [filteredCallLogs]);

  const complianceMetrics = useMemo(() => {
    const scheduled = filteredCallLogs.filter(
      (l) => l.next_followup_date || (l as any).next_follow_up || (l as any).follow_up_date || ['Scheduled', 'Scheduled / Planned', 'Scheduled / Draft'].includes(l.status)
    );
    const totalScheduled = scheduled.length;
    const completedScheduled = scheduled.filter((l) =>
      ['Completed', 'Completed Log', 'Closed', 'Closed - Deal Made'].includes(l.status)
    ).length;

    const isClean = totalScheduled === 0;
    const rate = isClean ? 100 : Math.round((completedScheduled / totalScheduled) * 100);

    return {
      totalScheduled,
      completedScheduled,
      rate,
      isClean
    };
  }, [filteredCallLogs]);

  const salesRepLeaderboard = useMemo(() => {
    const repCounts: Record<string, { id: string; initials: string; fullName: string; count: number; completed: number }> = {};

    filteredCallLogs.forEach((l) => {
      const repKey = l.sales_person || l.handled_by_team_member_name || 'Unassigned';
      const matchedSp = salespersons.find((s) => s.initials === repKey || s.full_name === repKey);
      const name = matchedSp ? matchedSp.full_name : repKey;
      const initials = matchedSp ? matchedSp.initials : repKey.substring(0, 2).toUpperCase();

      if (!repCounts[repKey]) {
        repCounts[repKey] = {
          id: matchedSp?.id || `rep-${repKey}`,
          initials,
          fullName: name,
          count: 0,
          completed: 0
        };
      }
      repCounts[repKey].count++;
      if (['Completed', 'Closed', 'Closed - Deal Made'].includes(l.status)) {
        repCounts[repKey].completed++;
      }
    });

    const list = Object.values(repCounts).sort((a, b) => b.count - a.count);
    const maxCount = list.length > 0 ? Math.max(...list.map((r) => r.count)) : 1;

    return { list, maxCount };
  }, [filteredCallLogs, salespersons]);

  const funnelStats = useMemo(() => {
    const totalCount = validEnquiries.length;
    const totalVal = validEnquiries.reduce((sum, e) => sum + (e.value_aed || 0), 0);

    const activeCount = validEnquiries.filter((e) => ACTIVE_STATUSES.has(e.status)).length;
    const activeVal = validEnquiries.filter((e) => ACTIVE_STATUSES.has(e.status)).reduce((sum, e) => sum + (e.value_aed || 0), 0);

    const wonCount = validEnquiries.filter((e) => WON_STATUSES.has(e.status)).length;
    const wonVal = validEnquiries.filter((e) => WON_STATUSES.has(e.status)).reduce((sum, e) => sum + (e.value_aed || 0), 0);

    const lostCount = validEnquiries.filter((e) => LOST_STATUSES.has(e.status)).length;
    const lostVal = validEnquiries.filter((e) => LOST_STATUSES.has(e.status)).reduce((sum, e) => sum + (e.value_aed || 0), 0);

    const holdCount = validEnquiries.filter((e) => STALLED_STATUSES.has(e.status)).length;
    const holdVal = validEnquiries.filter((e) => STALLED_STATUSES.has(e.status)).reduce((sum, e) => sum + (e.value_aed || 0), 0);

    const conversionRateRaw = totalCount > 0 ? (wonCount / totalCount) * 100 : 0;
    const conversionRate = Math.round(conversionRateRaw);
    const conversionRateLabel =
      conversionRateRaw === 0
        ? '0%'
        : conversionRateRaw < 10 && !Number.isInteger(conversionRateRaw)
        ? `${conversionRateRaw.toFixed(1)}%`
        : `${Math.round(conversionRateRaw)}%`;

    return {
      totalCount,
      totalVal,
      activeCount,
      activeVal,
      wonCount,
      wonVal,
      lostCount,
      lostVal,
      holdCount,
      holdVal,
      conversionRate,
      conversionRateLabel
    };
  }, [validEnquiries]);

  // ---------------------------------------------------------------------------
  // STAGE 2: 4-DOMAIN EXECUTIVE METRICS (Sales, Procurement, Inventory, Ops)
  // ---------------------------------------------------------------------------
  const isAdminOrOwner = useMemo(() => {
    const r = (user?.role || '').toLowerCase();
    return r === 'admin' || r === 'super_admin' || r === 'owner';
  }, [user?.role]);

  const procurementStats = useMemo(() => {
    const supplierPOs = quotations.filter((q) => !q.deleted && q.document_type === 'purchase_order');
    const openPOs = supplierPOs.filter((po) => {
      const st = po.purchase_order_metadata?.receiving_status || 'pending';
      return st !== 'Completed' && st !== 'received';
    });

    let pendingGrnLineCount = 0;
    let committedPoOutflow = 0;
    openPOs.forEach((po) => {
      committedPoOutflow += Number(po.financial_totals?.grand_total ?? po.grand_total ?? 0);
      (po.line_items || []).forEach((li: any) => {
        const ordered = Number(li.qty_ordered ?? li.quantity ?? li.qty) || 0;
        const received = Number(li.qty_received) || 0;
        if (ordered > received) pendingGrnLineCount += 1;
      });
    });

    const unpaidBills = supplierBills.filter(
      (b) => b.status !== 'Paid' && (Number(b.balance_due) || 0) > 0.01
    );
    const totalNetPayables = unpaidBills.reduce((acc, b) => acc + (Number(b.balance_due) || 0), 0);

    const nowMs = Date.now();
    const weekAheadMs = nowMs + 7 * 86400000;
    const dueThisWeekBills = unpaidBills.filter((b) => {
      if (!b.due_date) return false;
      const dueMs = new Date(b.due_date).getTime();
      return !isNaN(dueMs) && dueMs <= weekAheadMs;
    });
    const dueThisWeekAmount = dueThisWeekBills.reduce(
      (acc, b) => acc + (Number(b.balance_due) || 0),
      0
    );

    const varianceOrHoldBills = unpaidBills.filter(
      (b) =>
        b.payment_hold ||
        b.approval_status === 'pending_approval' ||
        b.three_way_match_status === 'price_variance' ||
        b.three_way_match_status === 'qty_variance' ||
        b.three_way_match_status === 'both_variance'
    );

    return {
      supplierPOs,
      openPOs,
      openPOsCount: openPOs.length,
      pendingGrnLineCount,
      committedPoOutflow,
      unpaidBills,
      unpaidBillsCount: unpaidBills.length,
      totalNetPayables,
      dueThisWeekBillsCount: dueThisWeekBills.length,
      dueThisWeekAmount,
      varianceOrHoldBills
    };
  }, [quotations, supplierBills]);

  const inventoryStats = useMemo(() => {
    const activeProducts = filterActiveCatalogProducts(products);
    let totalStockOnHand = 0;
    const lowStockProducts: Product[] = [];

    activeProducts.forEach((p) => {
      totalStockOnHand += getProductStockOnHand(p);
      if (isProductLowStock(p)) {
        lowStockProducts.push(p);
      }
    });

    return {
      totalSkus: activeProducts.length,
      totalStockOnHand,
      lowStockProducts,
      lowStockCount: lowStockProducts.length,
      specVariantFamiliesCount: countCatalogVariantFamilies(activeProducts)
    };
  }, [products]);

  const operationsStats = useMemo(() => {
    const validProjects = projects.filter((p) => !p.deleted);
    const activeProjects = validProjects.filter(
      (p) => p.status !== 'Completed' && p.status !== 'Closed' && p.status !== 'Cancelled'
    );
    let pendingMilestoneDeliveries = 0;
    activeProjects.forEach((proj) => {
      const milestones = proj.milestones || [];
      milestones.forEach((m: any) => {
        if (m.status !== 'Completed' && m.status !== 'Delivered') {
          pendingMilestoneDeliveries += 1;
        }
      });
    });

    const overdueAndTodayCallsCount = overdueList.length + todayList.length;

    return {
      activeProjectsCount: activeProjects.length,
      pendingMilestoneDeliveries,
      overdueAndTodayCallsCount
    };
  }, [projects, overdueList.length, todayList.length]);

  // Dual Live Feed Left Panel: Commercial & Pipeline Items
  const commercialFeedItems = useMemo(() => {
    const getEnqDateMs = (e: Enquiry) => {
      const raw = e.enquiry_date || e.date || '';
      if (!raw) return 0;
      const clean = String(raw).includes('T') ? String(raw).split('T')[0] : String(raw);
      const ms = new Date(clean).getTime();
      return isNaN(ms) ? 0 : ms;
    };
    const getEnqSerial = (e: Enquiry) => {
      const raw = (e as any).serial_number ?? e.sn ?? (e as any).enquiry_number ?? (e as any).enquiry_no ?? 0;
      const parsed = Number(String(raw).replace(/[^0-9.-]/g, ''));
      return isNaN(parsed) ? 0 : parsed;
    };
    const getEnqCreatedMs = (e: Enquiry) => {
      const val: any = (e as any).created_at || (e as any).createdAt || (e as any).updated_at || 0;
      if (!val) return 0;
      if (val?.seconds) return val.seconds * 1000;
      const ms = new Date(val).getTime();
      return isNaN(ms) ? 0 : ms;
    };
    const getEnqVal = (e: Enquiry) => Number(e.value_aed ?? e.amount_aed ?? 0);

    // Sort Recent by date desc, then serial_number desc, then created_at desc
    const sortedRecent = [...validEnquiries].sort((a, b) => {
      const dateDiff = getEnqDateMs(b) - getEnqDateMs(a);
      if (dateDiff !== 0) return dateDiff;
      const snDiff = getEnqSerial(b) - getEnqSerial(a);
      if (snDiff !== 0) return snDiff;
      return getEnqCreatedMs(b) - getEnqCreatedMs(a);
    });
    const highValue = [...validEnquiries]
      .filter((e) => ACTIVE_STATUSES.has(e.status))
      .sort((a, b) => getEnqVal(b) - getEnqVal(a));

    const nowMs = Date.now();
    const expiring = [...validEnquiries]
      .filter((e) => {
        if (!ACTIVE_STATUSES.has(e.status)) return false;
        const dMs = getEnqDateMs(e);
        if (isNaN(dMs) || dMs <= 0) return e.status === 'Sent / Pending Client';
        const ageDays = (nowMs - dMs) / 86400000;
        return ageDays >= 10 || e.status === 'Sent / Pending Client';
      })
      .sort((a, b) => getEnqVal(b) - getEnqVal(a));

    if (commercialFeedFilter === 'high_value') return highValue.slice(0, 6);
    if (commercialFeedFilter === 'expiring') return expiring.slice(0, 6);
    return sortedRecent.slice(0, 6);
  }, [validEnquiries, commercialFeedFilter]);

  return (
    <>
      <PageHeader
        title="Executive Command Center"
        subtitle="Unified commercial sales pipeline, procurement & payables, inventory health, and operations."
        icon={BarChart3}
        badge={{ text: isAdminOrOwner ? 'Workspace Command' : 'Rep Command View', variant: 'blue' }}
        currentUser={user}
        onOpenSidebar={onOpenMobileMenu}
      >
        <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-1.5 flex items-center space-x-2.5 shadow-2xs shrink-0">
          <Calendar className="w-4 h-4 text-blue-600 dark:text-blue-400" />
          <div className="text-right">
            <span className="text-[9px] font-mono text-slate-400 uppercase tracking-widest block leading-tight">System Date</span>
            <span className="text-xs font-semibold font-mono text-slate-800">
              {new Date().toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' })}
            </span>
          </div>
        </div>
      </PageHeader>

      <PageBody className="!py-4 sm:!py-5 !space-y-3.5">
        {/* TOP QUICK ACTIONS TOOLBAR & DOMAIN FILTER TABS (Clean 2-Row Command Bar) */}
        <div className="bg-white border border-slate-200/90 rounded-2xl px-3.5 py-2.5 shadow-2xs">
          {/* Row 1: Domain Filter Switcher */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {[
              { id: 'all', label: 'All Domains', icon: Layers },
              { id: 'sales', label: 'Commercial Sales', icon: Briefcase },
              { id: 'procurement', label: 'Procurement & Payables', icon: ShoppingCart },
              { id: 'inventory', label: 'Inventory Health', icon: Boxes },
              { id: 'operations', label: 'Operations & Execution', icon: Truck }
            ].map((tab) => {
              const IconComp = tab.icon;
              const isActive = activeDomainTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveDomainTab(tab.id as any)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-slate-100/80 hover:bg-slate-200/70 text-slate-700'
                  }`}
                >
                  <IconComp className="w-3.5 h-3.5 shrink-0" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Row 2: 1-Click Quick Launch Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 pt-2.5 mt-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1 hidden sm:inline whitespace-nowrap shrink-0">
              Quick Launch:
            </span>
            <button
              type="button"
              onClick={() => {
                if (onAddEnquiry) onAddEnquiry();
                else onNavigate?.('enquiries');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-2xs transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>New Enquiry</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onLaunchProcurement) onLaunchProcurement({ action: 'create_po' });
                else onNavigate?.('procurement');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
              <span>Supplier PO</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onLaunchProcurement) onLaunchProcurement({ action: 'receive_grn' });
                else onNavigate?.('procurement');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <PackageCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Receive GRN</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onLaunchProcurement) onLaunchProcurement({ action: 'record_bill' });
                else onNavigate?.('procurement');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Receipt className="w-3.5 h-3.5 shrink-0" />
              <span>Record Bill</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (onOpenActivityDrawer) onOpenActivityDrawer({ channel: 'Call' });
                else onNavigate?.('call_center');
              }}
              className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span>Log Call / Task</span>
            </button>
          </div>
        </div>

        {/* MODULAR 4-DOMAIN KPI DECK */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* DOMAIN 1: COMMERCIAL SALES */}
          {(activeDomainTab === 'all' || activeDomainTab === 'sales') && (
            <div
              onClick={() => onNavigate?.('enquiries')}
              className={`bg-white border border-slate-200/90 hover:border-blue-300 rounded-2xl p-4 shadow-2xs transition cursor-pointer flex flex-col justify-between ${
                activeDomainTab === 'sales' ? 'md:col-span-2 xl:col-span-4' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-2.5 min-w-0">
                  <span
                    title="Commercial Sales"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-[10.5px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 max-w-full"
                  >
                    <Briefcase className="w-3 h-3 shrink-0" />
                    <span className="truncate">Commercial</span>
                  </span>
                  <span
                    title="Won / (Won + Lost)"
                    className={`text-[10.5px] font-mono font-bold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${
                      closedCount > 0
                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                        : 'text-slate-500 bg-slate-100 border-slate-200'
                    }`}
                  >
                    {closedCount > 0 ? `${winRate}% Close Rate` : '—'}
                  </span>
                </div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tracking-tight">
                  {formatCurrency(totalPipelineActive)}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Active Pipeline ({funnelStats.activeCount} open enquiries)
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Won Value</div>
                  <div className="font-mono font-bold text-emerald-700 truncate">
                    {formatCurrency(totalWon)}
                  </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Converted Orders</div>
                  <div className="font-mono font-bold text-slate-800">
                    {funnelStats.wonCount} / {funnelStats.totalCount}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* DOMAIN 2: PROCUREMENT & CASH OUTFLOW */}
          {(activeDomainTab === 'all' || activeDomainTab === 'procurement') && (
            <div
              onClick={() => onNavigate?.('procurement')}
              className={`bg-white border border-slate-200/90 hover:border-indigo-300 rounded-2xl p-4 shadow-2xs transition cursor-pointer flex flex-col justify-between ${
                activeDomainTab === 'procurement' ? 'md:col-span-2 xl:col-span-4' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-2.5 min-w-0">
                  <span
                    title="Procurement & Payables"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10.5px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 max-w-full"
                  >
                    <ShoppingCart className="w-3 h-3 shrink-0" />
                    <span className="truncate">Procurement</span>
                  </span>
                  {procurementStats.dueThisWeekBillsCount > 0 ? (
                    <span className="text-[10.5px] font-mono font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                      {procurementStats.dueThisWeekBillsCount} Due This Week
                    </span>
                  ) : (
                    <span className="text-[10.5px] font-mono font-semibold text-slate-500 bg-slate-100 border border-slate-200/80 px-2 py-0.5 rounded-full whitespace-nowrap shrink-0">
                      {procurementStats.openPOsCount} Open POs
                    </span>
                  )}
                </div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tracking-tight">
                  {formatCurrency(procurementStats.totalNetPayables)}
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Net Payables Balance ({procurementStats.unpaidBillsCount} unpaid supplier bills)
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Open Supplier POs</div>
                  <div className="font-mono font-bold text-indigo-700">
                    {procurementStats.openPOsCount} POs
                  </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Pending GRN Lines</div>
                  <div className="font-mono font-bold text-amber-700">
                    {procurementStats.pendingGrnLineCount} Items
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* DOMAIN 3: INVENTORY HEALTH */}
          {(activeDomainTab === 'all' || activeDomainTab === 'inventory') && (
            <div
              onClick={() => onNavigate?.('products')}
              className={`bg-white border border-slate-200/90 hover:border-emerald-300 rounded-2xl p-4 shadow-2xs transition cursor-pointer flex flex-col justify-between ${
                activeDomainTab === 'inventory' ? 'md:col-span-2 xl:col-span-4' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-2.5 min-w-0">
                  <span
                    title="Inventory Health"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10.5px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 max-w-full"
                  >
                    <Boxes className="w-3 h-3 shrink-0" />
                    <span className="truncate">Inventory</span>
                  </span>
                  <span
                    className={`text-[10.5px] font-mono font-bold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${
                      inventoryStats.lowStockCount > 0
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {inventoryStats.lowStockCount} Low Stock
                  </span>
                </div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tracking-tight">
                  {inventoryStats.totalStockOnHand.toLocaleString('en-US')} Units
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Total Stock on Hand across {inventoryStats.totalSkus} catalog SKUs
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Low Stock Alerts</div>
                  <div
                    className={`font-mono font-bold ${
                      inventoryStats.lowStockCount > 0 ? 'text-rose-600' : 'text-slate-600'
                    }`}
                  >
                    {inventoryStats.lowStockCount} SKUs
                  </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Variant Families</div>
                  <div className="font-mono font-bold text-slate-800">
                    {inventoryStats.specVariantFamiliesCount} Families
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* DOMAIN 4: OPERATIONS & EXECUTION */}
          {(activeDomainTab === 'all' || activeDomainTab === 'operations') && (
            <div
              onClick={() => onNavigate?.('projects')}
              className={`bg-white border border-slate-200/90 hover:border-amber-300 rounded-2xl p-4 shadow-2xs transition cursor-pointer flex flex-col justify-between ${
                activeDomainTab === 'operations' ? 'md:col-span-2 xl:col-span-4' : ''
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5 mb-2.5 min-w-0">
                  <span
                    title="Operations & Execution"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 text-[10.5px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 max-w-full"
                  >
                    <Truck className="w-3 h-3 shrink-0" />
                    <span className="truncate">Operations</span>
                  </span>
                  <span
                    className={`text-[10.5px] font-mono font-bold px-2 py-0.5 rounded-full border whitespace-nowrap shrink-0 ${
                      operationsStats.overdueAndTodayCallsCount > 0
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {operationsStats.overdueAndTodayCallsCount} Call Tasks Due
                  </span>
                </div>
                <div className="text-2xl font-extrabold font-mono text-slate-900 tracking-tight">
                  {operationsStats.activeProjectsCount} Active Projects
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Live execution orders & scheduled client touchpoints
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-xs">
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Pending Deliveries</div>
                  <div className="font-mono font-bold text-amber-700">
                    {operationsStats.pendingMilestoneDeliveries} Milestones
                  </div>
                </div>
                <div className="bg-slate-50 rounded-xl p-2 border border-slate-200/60">
                  <div className="text-[10px] font-bold uppercase text-slate-400">Overdue / Today</div>
                  <div className="font-mono font-bold text-rose-600">
                    {overdueList.length} / {todayList.length} Tasks
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* CASH FLOW & COMMERCIAL COMMITMENTS SNAPSHOT BAR */}
        <div className="bg-slate-900 text-white rounded-2xl p-4 shadow-xs grid grid-cols-2 lg:grid-cols-4 gap-4 items-center">
          <div className="border-r border-slate-800 pr-3">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Active Quoted Pipeline (Inflow)
            </div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-emerald-400 mt-0.5">
              {formatCurrency(totalPipelineActive)}
            </div>
          </div>
          <div className="lg:border-r border-slate-800 pr-3">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Committed Open POs (Outflow)
            </div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-indigo-300 mt-0.5">
              {formatCurrency(procurementStats.committedPoOutflow)}
            </div>
          </div>
          <div className="border-r border-slate-800 pr-3">
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Total Unpaid Supplier Bills
            </div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-amber-300 mt-0.5">
              {formatCurrency(procurementStats.totalNetPayables)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
              Payables Due Within 7 Days
            </div>
            <div className="text-base sm:text-lg font-extrabold font-mono text-rose-400 mt-0.5">
              {formatCurrency(procurementStats.dueThisWeekAmount)}{' '}
              <span className="text-xs font-normal text-slate-400">
                ({procurementStats.dueThisWeekBillsCount} bills)
              </span>
            </div>
          </div>
        </div>

        {/* DUAL LIVE FEED PANELS: LEFT (COMMERCIAL & PIPELINE) + RIGHT (PROCUREMENT, INVENTORY & OPS) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
          {/* LEFT PANEL: COMMERCIAL & PIPELINE LIVE FEED */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs h-full flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex flex-col gap-2.5 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-blue-600 shrink-0" />
                    <span className="truncate">Commercial &amp; Pipeline Live Feed</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Click any enquiry row to open its full Commercial &amp; Quotation detail view.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start max-w-full overflow-x-auto">
                  {[
                    { id: 'recent', label: 'Recent', title: 'Most recent enquiries' },
                    { id: 'high_value', label: 'High Value', title: 'Highest value enquiries' },
                    { id: 'expiring', label: 'Expiring', title: 'Expiring / Sent quotations' }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      title={tab.title}
                      onClick={() => setCommercialFeedFilter(tab.id as any)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                        commercialFeedFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {commercialFeedItems.length > 0 ? (
                <div className="divide-y divide-slate-100">
                  {commercialFeedItems.map((enq) => {
                    const compName =
                      enq.company_name ||
                      (enq.company_id ? companyMap.get(enq.company_id) : '') ||
                      'Client';
                    const dealVal = Number(enq.value_aed ?? enq.amount_aed ?? 0);
                    const enqRef = enq.sn || enq.enquiry_number || enq.enquiry_no || 'ENQ';
                    const enqTitle = enq.title || enq.project_name || enq.subject || 'Commercial Enquiry';
                    const enqDate = enq.enquiry_date || enq.date || '';
                    return (
                      <div
                        key={enq.id}
                        onClick={() => onSelectEnquiry(enq.id)}
                        className="py-2.5 px-2 rounded-xl hover:bg-slate-50 transition flex items-center justify-between gap-3 cursor-pointer group"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="font-mono text-xs font-bold text-blue-600 group-hover:underline shrink-0">
                              #{enqRef}
                            </span>
                            {enq.company_id && onOpenCompany360 ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenCompany360(enq.company_id!);
                                }}
                                className="min-w-0 flex-1 text-left text-xs font-bold text-slate-900 hover:text-blue-600 hover:underline cursor-pointer"
                              >
                                <HoverScrollText text={compName} />
                              </button>
                            ) : (
                              <HoverScrollText
                                text={compName}
                                className="text-xs font-bold text-slate-900 min-w-0 flex-1"
                              />
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mt-0.5 min-w-0">
                            <HoverScrollText text={enqTitle} className="min-w-0 flex-1" />
                            {enqDate && (
                              <span className="font-mono shrink-0 whitespace-nowrap text-slate-400">
                                • {enqDate}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="text-right shrink-0 flex items-center gap-2.5">
                          <div>
                            <div className="font-mono text-xs font-bold text-slate-900">
                              {formatCurrency(dealVal)}
                            </div>
                            <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 whitespace-nowrap">
                              {enq.status}
                            </span>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 shrink-0" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-8 px-4 text-center bg-slate-50/60 rounded-xl border border-dashed border-slate-200 space-y-2">
                  {validEnquiries.length === 0 ? (
                    <>
                      <p className="text-xs font-bold text-slate-700">No commercial enquiries in this workspace yet</p>
                      <p className="text-[11px] text-slate-500">Create your first client enquiry to start tracking pipeline value and quotations.</p>
                      <div className="pt-1">
                        <button
                          type="button"
                          onClick={onAddEnquiry}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-2xs transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Create First Enquiry</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-xs font-semibold text-slate-600">No enquiries match this pipeline filter.</p>
                      <button
                        type="button"
                        onClick={() => setCommercialFeedFilter('recent')}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold transition cursor-pointer"
                      >
                        <span>Reset Filter</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <span className="text-slate-500">
                Showing {commercialFeedItems.length} of {validEnquiries.length} accessible enquiries
              </span>
              <button
                type="button"
                onClick={() => onNavigate?.('enquiries')}
                className="font-bold text-blue-600 hover:text-blue-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Enquiries Pipeline</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* RIGHT PANEL: PROCUREMENT, INVENTORY & OPERATIONS ACTIONABLE ALERTS */}
          <div className="bg-white border border-slate-200/90 rounded-2xl p-5 shadow-2xs h-full flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="flex flex-col gap-2.5 border-b border-slate-100 pb-3">
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <ShoppingCart className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span className="truncate">Procurement, Inventory &amp; Ops Alerts</span>
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Open POs awaiting GRN, supplier bills awaiting match/settlement, and low stock SKUs.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start max-w-full overflow-x-auto">
                  {[
                    { id: 'all', label: 'All' },
                    { id: 'grn', label: `PO / GRN (${procurementStats.openPOsCount})` },
                    { id: 'bills', label: `Bills (${procurementStats.unpaidBillsCount})` },
                    { id: 'stock', label: `Low Stock (${inventoryStats.lowStockCount})` }
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setOpsQueueFilter(tab.id as any)}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                        opsQueueFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-[320px] overflow-y-auto overflow-x-hidden pr-1">
                {/* 1. Open POs awaiting GRN */}
                {(opsQueueFilter === 'all' || opsQueueFilter === 'grn') &&
                  procurementStats.openPOs.slice(0, 3).map((po) => {
                    const poRef = po.purchase_order_metadata?.po_ref || po.formatted_quote_ref;
                    const vName =
                      po.purchase_order_metadata?.supplier_name ||
                      po.client_snapshot?.entity_name ||
                      'Vendor';
                    const vId = po.purchase_order_metadata?.vendor_company_id;
                    return (
                      <div
                        key={`po-${po.id}`}
                        onClick={() => {
                          if (onLaunchProcurement) {
                            onLaunchProcurement({
                              action: 'receive_grn',
                              poId: po.id,
                              vendorCompanyId: vId,
                              vendorName: vName
                            });
                          } else {
                            onNavigate?.('procurement');
                          }
                        }}
                        className="py-2.5 px-2 rounded-xl hover:bg-slate-50 transition flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 font-mono text-[10px] font-bold shrink-0">
                              AWAITING GRN
                            </span>
                            <span className="font-mono text-xs font-bold text-slate-900 shrink-0">{poRef}</span>
                            <span className="text-xs font-semibold text-slate-700 truncate min-w-0">{vName}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono truncate">
                            PO Total: {formatCurrency(Number(po.financial_totals?.grand_total ?? po.grand_total ?? 0))}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onLaunchProcurement) {
                              onLaunchProcurement({
                                action: 'receive_grn',
                                poId: po.id,
                                vendorCompanyId: vId,
                                vendorName: vName
                              });
                            } else {
                              onNavigate?.('procurement');
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                        >
                          Receive GRN
                        </button>
                      </div>
                    );
                  })}

                {/* 2. Unpaid / Variance Supplier Bills */}
                {(opsQueueFilter === 'all' || opsQueueFilter === 'bills') &&
                  procurementStats.unpaidBills.slice(0, 3).map((bill) => {
                    const hasVariance =
                      bill.three_way_match_status === 'price_variance' ||
                      bill.three_way_match_status === 'qty_variance' ||
                      bill.three_way_match_status === 'both_variance';
                    return (
                      <div
                        key={`bill-${bill.id}`}
                        onClick={() => {
                          if (onLaunchProcurement) {
                            onLaunchProcurement({
                              action: 'record_payment',
                              billId: bill.id,
                              vendorCompanyId: bill.vendor_company_id,
                              vendorName: bill.vendor_name
                            });
                          } else {
                            onNavigate?.('procurement');
                          }
                        }}
                        className="py-2.5 px-2 rounded-xl hover:bg-slate-50 transition flex items-center justify-between gap-3 cursor-pointer"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold border shrink-0 ${
                                hasVariance
                                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-200'
                              }`}
                            >
                              {hasVariance ? '3-WAY VARIANCE' : 'UNPAID BILL'}
                            </span>
                            <span className="font-mono text-xs font-bold text-slate-900 shrink-0">
                              {bill.bill_number}
                            </span>
                            <span className="text-xs font-semibold text-slate-700 truncate min-w-0">
                              {bill.vendor_name}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5 font-mono truncate">
                            Balance Due: {formatCurrency(Number(bill.balance_due) || 0)} • Due:{' '}
                            {bill.due_date || 'Upon Receipt'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (onLaunchProcurement) {
                              onLaunchProcurement({
                                action: 'record_payment',
                                billId: bill.id,
                                vendorCompanyId: bill.vendor_company_id,
                                vendorName: bill.vendor_name
                              });
                            } else {
                              onNavigate?.('procurement');
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 text-[11px] font-bold shrink-0 cursor-pointer"
                        >
                          Settle Bill
                        </button>
                      </div>
                    );
                  })}

                {/* 3. Low Stock SKUs */}
                {(opsQueueFilter === 'all' || opsQueueFilter === 'stock') &&
                  inventoryStats.lowStockProducts.slice(0, 3).map((prod) => (
                    <div
                      key={`sku-${prod.id}`}
                      onClick={() => onNavigate?.('products')}
                      className="py-2.5 px-2 rounded-xl hover:bg-slate-50 transition flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 font-mono text-[10px] font-bold shrink-0">
                            LOW STOCK
                          </span>
                          <HoverScrollText text={prod.name} className="text-xs font-bold text-slate-900 min-w-0 flex-1" />
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 font-mono truncate">
                          Part #: {prod.part_no || 'N/A'} • On Hand: {getProductStockOnHand(prod)}{' '}
                          {prod.unit || 'Nos'} (Min: {getProductReorderLevel(prod)})
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onLaunchProcurement) {
                            onLaunchProcurement({ action: 'create_po' });
                          } else {
                            onNavigate?.('procurement');
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        Restock PO
                      </button>
                    </div>
                  ))}

                {((opsQueueFilter === 'grn' && procurementStats.openPOsCount === 0) ||
                  (opsQueueFilter === 'bills' && procurementStats.unpaidBillsCount === 0) ||
                  (opsQueueFilter === 'stock' && inventoryStats.lowStockCount === 0) ||
                  (opsQueueFilter === 'all' &&
                    procurementStats.openPOsCount === 0 &&
                    procurementStats.unpaidBillsCount === 0 &&
                    inventoryStats.lowStockCount === 0)) && (
                  <div className="py-8 px-4 text-center bg-slate-50/60 rounded-xl border border-dashed border-slate-200 space-y-2">
                    <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto opacity-85" />
                    <p className="text-xs font-semibold text-slate-700">
                      {opsQueueFilter === 'grn'
                        ? 'No open supplier POs awaiting GRN receipt.'
                        : opsQueueFilter === 'bills'
                        ? 'No unpaid supplier bills awaiting settlement.'
                        : opsQueueFilter === 'stock'
                        ? 'No reorder alerts — configure min stock levels in Products Catalog to enable alerts.'
                        : 'All supplier POs, vendor bills, and reorder thresholds are healthy.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      {opsQueueFilter !== 'all' &&
                        (procurementStats.openPOsCount > 0 ||
                          procurementStats.unpaidBillsCount > 0 ||
                          inventoryStats.lowStockCount > 0) && (
                          <button
                            type="button"
                            onClick={() => setOpsQueueFilter('all')}
                            className="px-2.5 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold transition cursor-pointer"
                          >
                            Show All Alerts
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchProcurement
                            ? onLaunchProcurement({ action: 'create_po' })
                            : onNavigate?.('procurement')
                        }
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold transition cursor-pointer"
                      >
                        Issue Supplier PO
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onLaunchProcurement
                            ? onLaunchProcurement({ action: 'record_bill' })
                            : onNavigate?.('procurement')
                        }
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-bold transition cursor-pointer"
                      >
                        Record Supplier Bill
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => onNavigate?.('products')}
                className="font-bold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Products Catalog</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('procurement')}
                className="font-bold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>Open Procurement & Payables Hub</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

      {/* Follow-Up Radar Command Center Widget (Unified Call Tasks + Awaiting Response Enquiries) */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-xs text-slate-900 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="p-2 bg-blue-50 border border-blue-200 rounded-xl text-blue-600 shadow-2xs shrink-0">
              <Radar className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900 font-sans flex items-center gap-2 flex-wrap">
                <span>Follow-Up Radar</span>
                <span className="text-[10px] font-mono bg-slate-100 border border-slate-200 text-slate-600 px-2 py-0.5 rounded-full font-bold uppercase whitespace-nowrap">
                  {followUpItems.length + overdueFollowups.length} Total Active
                </span>
              </h2>
              <p className="text-xs text-slate-500 font-sans">
                Scheduled client touchpoints, call backs, and overdue enquiries awaiting response.
              </p>
            </div>
          </div>

          {/* Pill Navigation Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0">
            <button
              type="button"
              onClick={() => setActiveRadarTab('overdue')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 border whitespace-nowrap shrink-0 cursor-pointer ${
                activeRadarTab === 'overdue'
                  ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : 'bg-rose-50 text-rose-800 border-rose-200 hover:bg-rose-100'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>Overdue</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeRadarTab === 'overdue' ? 'bg-rose-700 text-white' : 'bg-rose-200 text-rose-900'}`}>
                {overdueList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveRadarTab('today')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 border whitespace-nowrap shrink-0 cursor-pointer ${
                activeRadarTab === 'today'
                  ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                  : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>Due Today</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeRadarTab === 'today' ? 'bg-amber-700 text-white' : 'bg-amber-200 text-amber-900'}`}>
                {todayList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveRadarTab('upcoming')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 border whitespace-nowrap shrink-0 cursor-pointer ${
                activeRadarTab === 'upcoming'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-blue-50 text-blue-800 border-blue-200 hover:bg-blue-100'
              }`}
            >
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              <span>Upcoming</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeRadarTab === 'upcoming' ? 'bg-blue-700 text-white' : 'bg-blue-200 text-blue-900'}`}>
                {upcomingList.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveRadarTab('awaiting')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition inline-flex items-center gap-1.5 border whitespace-nowrap shrink-0 cursor-pointer ${
                activeRadarTab === 'awaiting'
                  ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                  : 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Awaiting Response</span>
              <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono ${activeRadarTab === 'awaiting' ? 'bg-purple-700 text-white' : 'bg-purple-200 text-purple-900'}`}>
                {overdueFollowups.length}
              </span>
            </button>
          </div>
        </div>

        {/* Tab Items Content */}
        {activeRadarTab === 'awaiting' ? (
          overdueFollowups.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50/80 border-b border-slate-200/80 text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="py-2.5 px-3">S/N</th>
                    <th className="py-2.5 px-3">Company Name</th>
                    <th className="py-2.5 px-3">Quote Ref</th>
                    <th className="py-2.5 px-3">Salesperson</th>
                    <th className="py-2.5 px-3">Next Follow-up</th>
                    <th className="py-2.5 px-3 text-right">Value</th>
                    <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/80">
                  {overdueFollowups.slice(0, 5).map((e) => (
                    <tr
                      key={e.id}
                      onClick={() => e.id && onSelectEnquiry(e.id)}
                      className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-3 font-mono text-xs font-bold text-blue-600">#{e.sn}</td>
                      <td className="py-2.5 px-3 font-sans text-xs font-semibold text-slate-800 max-w-[240px]">
                        <HoverScrollText text={companyMap.get(e.company_id) || e.company_name || 'Unknown Company'} />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-600">{e.quote_ref_no || `ENQ-${e.sn}`}</td>
                      <td className="py-2.5 px-3 font-sans text-xs text-slate-500">{e.sales_person || '—'}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-rose-600 font-semibold">{e.next_followup_date}</td>
                      <td className="py-2.5 px-3 font-mono text-xs text-slate-800 text-right font-bold tabular-nums">
                        {formatCurrency(e.value_aed || 0)}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right">
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            if (e.id) onSelectEnquiry(e.id);
                          }}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 shadow-2xs transition inline-flex items-center gap-1 cursor-pointer"
                        >
                          Inspect
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="py-3 px-4 bg-slate-50/70 rounded-xl border border-dashed border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="text-xs font-semibold text-slate-700 truncate">
                  No enquiries awaiting overdue response in this queue.
                </span>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('enquiries')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer shadow-2xs"
                >
                  <Briefcase className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Open Enquiries Pipeline</span>
                </button>
              )}
            </div>
          )
        ) : activeTabItems.length > 0 ? (
          <div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {displayedRadarTasks.map((item) => {
                const relBadge = getRelativeTimeBadge(item.followup_date);
                const hasContact = item.contact_name && item.contact_name.trim() !== '' && item.contact_name.trim() !== '-';
                return (
                  <div
                    key={item.id}
                    className="bg-slate-50/70 hover:bg-white border border-slate-200 hover:border-slate-300 p-4 rounded-xl space-y-3 transition duration-150 shadow-2xs hover:shadow-xs flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      {/* Header Row */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <h3 className="text-sm font-bold text-slate-900 truncate font-sans" title={item.company_name}>
                            {item.company_name}
                          </h3>
                          {hasContact && (
                            <div className="flex items-center space-x-1 text-xs text-slate-500 font-sans mt-0.5">
                              <User className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{item.contact_name}</span>
                            </div>
                          )}
                        </div>

                        <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border shrink-0 ${relBadge.className}`}>
                          {relBadge.text}
                        </span>
                      </div>

                      {/* Meta info */}
                      <div className="flex items-center justify-between text-xs text-slate-500 font-mono pt-1">
                        {item.enquiry_quote_ref ? (
                          <span className="bg-white border border-slate-200 px-2 py-0.5 rounded text-[11px] font-bold text-slate-700">
                            #{item.enquiry_quote_ref}
                          </span>
                        ) : (
                          <span className="bg-white border border-slate-200 px-2 py-0.5 rounded text-[11px] text-slate-500">
                            Scheduled Task
                          </span>
                        )}

                        <span className="text-[11px] text-slate-400 tabular-nums">
                          Date: {formatDisplayDate(item.followup_date)}
                        </span>
                      </div>

                      {/* Note Snippet */}
                      <p className="text-xs text-slate-600 bg-white p-2.5 rounded-lg border border-slate-200/80 line-clamp-2 italic font-sans">
                        "{item.notes}"
                      </p>
                    </div>

                    {/* Action Buttons */}
                    <div className="pt-2 border-t border-slate-200/60 flex items-center gap-1.5">
                      {item.phone ? (
                        <a
                          href={`tel:${item.phone}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 py-1.5 px-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition shadow-2xs cursor-pointer"
                          title={`Call ${item.phone}`}
                        >
                          <Phone className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Call</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenActivityDrawer) {
                              onOpenActivityDrawer({
                                existingLog: item.originalLog,
                                companyId: item.company_id,
                                companyName: item.company_name,
                                contactId: item.contact_id,
                                enquiryId: item.enquiry_id
                              });
                            }
                          }}
                          className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600 rounded-lg text-xs font-medium flex items-center justify-center space-x-1 transition cursor-pointer"
                          title="Log call (No phone on file)"
                        >
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          <span>Call</span>
                        </button>
                      )}

                      {item.phone ? (
                        <a
                          href={getWhatsAppUrl(item.phone)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="flex-1 py-1.5 px-2 bg-green-50 hover:bg-green-100 border border-green-200 text-green-800 rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition shadow-2xs cursor-pointer"
                          title={`WhatsApp ${item.phone}`}
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-green-600" />
                          <span>WhatsApp</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (onOpenActivityDrawer) {
                              onOpenActivityDrawer({
                                existingLog: item.originalLog,
                                companyId: item.company_id,
                                companyName: item.company_name,
                                contactId: item.contact_id,
                                enquiryId: item.enquiry_id
                              });
                            }
                          }}
                          className="flex-1 py-1.5 px-2 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-600 rounded-lg text-xs font-medium flex items-center justify-center space-x-1 transition cursor-pointer"
                          title="Log WhatsApp (No phone on file)"
                        >
                          <MessageSquare className="w-3.5 h-3.5 text-slate-400" />
                          <span>WhatsApp</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => setExecutionModalTask(item.originalLog || item)}
                        className="flex-1 py-1.5 px-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center justify-center space-x-1 transition shadow-2xs cursor-pointer"
                        title="Execute Task in Live Execution Center"
                      >
                        <Zap className="w-3.5 h-3.5 fill-current text-amber-300" />
                        <span>Execute Task</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Footer Bar when queue has more than 3 items */}
            {activeTabItems.length > 3 && (
              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                <span className="text-slate-500 font-medium">
                  Showing top 3 of {activeTabItems.length} tasks in this queue
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (typeof onNavigate === 'function') {
                      onNavigate('call_center');
                    }
                  }}
                  className="text-blue-600 hover:text-blue-700 font-semibold flex items-center gap-1 transition-colors cursor-pointer"
                >
                  View all {activeTabItems.length} in Call Center & Logs →
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="py-3 px-4 bg-slate-50/70 rounded-xl border border-dashed border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="text-xs font-semibold text-slate-700 truncate">
                No {activeRadarTab === 'today' ? 'due-today' : activeRadarTab} follow-ups in this queue.
              </span>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('call_center')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold whitespace-nowrap shrink-0 transition cursor-pointer shadow-2xs"
              >
                <PhoneCall className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                <span>Open Call Center &amp; Schedule Follow-Up</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Performance Analytics & Velocity Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
        {/* Card 1: Activity Velocity & Leaderboard */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs text-slate-900 h-full flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            {/* Stacked Header matching Live Feed pattern */}
            <div className="flex flex-col gap-2.5 border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-blue-50 border border-blue-200 rounded-xl text-blue-600 shrink-0">
                  <Activity className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 font-sans truncate">
                    Activity Velocity &amp; Leaderboard
                  </h2>
                  <p className="text-xs text-slate-500 font-sans truncate">
                    Touchpoint distribution, compliance score &amp; sales rep rankings.
                  </p>
                </div>
              </div>

              {/* Date Filter Pills */}
              <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 self-start max-w-full overflow-x-auto">
                {[
                  { id: 'this_week', label: 'This Week' },
                  { id: 'this_month', label: 'This Month' },
                  { id: 'last_30_days', label: '30 Days' },
                  { id: 'all', label: 'All Time' }
                ].map((filter) => (
                  <button
                    key={filter.id}
                    type="button"
                    onClick={() => setActivityTimeFilter(filter.id as any)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold leading-none whitespace-nowrap shrink-0 transition cursor-pointer ${
                      activityTimeFilter === filter.id
                        ? 'bg-white text-blue-600 shadow-2xs border border-slate-200/80'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Compliance Score Gauge Banner */}
            <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-xl p-4 text-white flex items-center justify-between shadow-xs">
              <div className="flex items-center space-x-3">
                <div className="p-2.5 bg-blue-500/20 border border-blue-400/30 rounded-xl text-blue-300">
                  <Gauge className="w-5 h-5" />
                </div>
                <div>
                  <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">
                    Follow-Up Compliance Score
                  </span>
                  <div className="flex items-baseline space-x-2 mt-0.5">
                    <span className="text-xl font-bold font-mono text-emerald-400">
                      {complianceMetrics.rate}%
                    </span>
                    <span className="text-xs text-slate-300 font-sans">
                      ({complianceMetrics.completedScheduled} of {complianceMetrics.totalScheduled} completed on time)
                    </span>
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className={`px-2.5 py-1 rounded-full text-xs font-bold border inline-flex items-center gap-1 ${
                  complianceMetrics.isClean || complianceMetrics.rate >= 80
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : complianceMetrics.rate >= 50
                    ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                    : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                }`}>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {complianceMetrics.isClean ? 'All Caught Up' : complianceMetrics.rate >= 80 ? 'Optimal' : complianceMetrics.rate >= 50 ? 'Moderate' : 'Needs Focus'}
                </span>
              </div>
            </div>

            {/* Channel Touchpoint Distribution */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
                  <span>Channel Touchpoints ({channelDistribution.total} Total)</span>
                </span>
                <span className="text-[11px] text-slate-400 font-mono uppercase">
                  {activityTimeFilter.replace(/_/g, ' ')}
                </span>
              </div>

              <div className="space-y-2">
                {channelDistribution.channels.map((ch) => {
                  const IconComp = ch.icon;
                  return (
                    <div key={ch.id} className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <div className="flex items-center space-x-1.5">
                          <IconComp className={`w-3.5 h-3.5 ${ch.color}`} />
                          <span className="font-medium text-slate-800">{ch.label}</span>
                        </div>
                        <div className="flex items-center space-x-2 font-mono text-[11px]">
                          <span className="font-bold text-slate-800">{ch.count}</span>
                          <span className="text-slate-400">({ch.pct}%)</span>
                        </div>
                      </div>
                      <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200/60">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${ch.bg}`}
                          style={{ width: `${Math.max(ch.pct, ch.count > 0 ? 4 : 0)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sales Rep Leaderboard */}
            <div className="space-y-2 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-blue-600" />
                  <span>Top Sales Rep Activity</span>
                </span>
                <span className="text-[11px] text-slate-400 font-mono">
                  {salesRepLeaderboard.list.length} Reps Active
                </span>
              </div>

              {salesRepLeaderboard.list.length > 0 ? (
                <div className="space-y-2 max-h-[160px] overflow-y-auto pr-1">
                  {salesRepLeaderboard.list.slice(0, 5).map((rep, idx) => (
                    <div key={rep.id || `${rep.initials}-${rep.fullName}-${idx}`} className="flex items-center justify-between text-xs p-2 bg-slate-50 rounded-xl border border-slate-200/60">
                      <div className="flex items-center space-x-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-blue-100 text-blue-700 text-[10px] font-bold font-mono flex items-center justify-center shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold text-slate-800 truncate font-sans">
                          {rep.fullName}
                        </span>
                      </div>
                      <div className="flex items-center space-x-3 shrink-0 font-mono text-[11px]">
                        <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700 font-bold">
                          {rep.count} activities
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-400 italic py-2 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  No activity logged in this timeframe.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Card 2: Pipeline Conversion Funnel */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs text-slate-900 h-full flex flex-col justify-between space-y-4">
          <div className="space-y-4">
            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 bg-purple-50 border border-purple-200 rounded-xl text-purple-600 shrink-0">
                  <Filter className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-slate-900 font-sans truncate">
                    Pipeline Conversion Funnel
                  </h2>
                  <p className="text-xs text-slate-500 font-sans truncate">
                    Stage counts, conversion percentages &amp; proposal throughput.
                  </p>
                </div>
              </div>

              <span
                title="Overall Conversion: Won / Total Proposals"
                className="px-2.5 py-1 rounded-full text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200 whitespace-nowrap shrink-0"
              >
                {funnelStats.conversionRateLabel} Conv.
              </span>
            </div>

            {/* Funnel Stage Items */}
            <div className="space-y-3">
              {/* Stage 1: Total Enquiries */}
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-slate-600" />
                    1. Total Proposals Logged
                  </span>
                  <div className="flex items-center space-x-2 font-mono text-xs">
                    <span className="font-bold text-slate-900">{funnelStats.totalCount} enquiries</span>
                    <span className="text-slate-500">({formatCurrency(funnelStats.totalVal)})</span>
                  </div>
                </div>
                <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
                  <div className="bg-slate-700 h-full rounded-full" style={{ width: '100%' }} />
                </div>
              </div>

              {/* Stage 2: Active Pipeline */}
              <div className="bg-blue-50/50 p-3 rounded-xl border border-blue-100 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-blue-900 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-blue-500" />
                    2. Active In-Progress Pipeline
                  </span>
                  <div className="flex items-center space-x-2 font-mono text-xs">
                    <span className="font-bold text-blue-900">{funnelStats.activeCount} enquiries</span>
                    <span className="text-blue-600 font-semibold">
                      ({funnelStats.totalCount > 0 ? Math.round((funnelStats.activeCount / funnelStats.totalCount) * 100) : 0}%)
                    </span>
                  </div>
                </div>
                <div className="w-full bg-blue-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-blue-600 h-full rounded-full transition-all duration-500"
                    style={{ width: `${funnelStats.totalCount > 0 ? (funnelStats.activeCount / funnelStats.totalCount) * 100 : 0}%` }}
                  />
                </div>
              </div>

              {/* Stage 3: Orders Won (Converted) */}
              <div className="bg-emerald-50/60 p-3 rounded-xl border border-emerald-200 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                    3. Orders Received (Won)
                  </span>
                  <div className="flex items-center space-x-2 font-mono text-xs">
                    <span className="font-bold text-emerald-900">{funnelStats.wonCount} won</span>
                    <span className="text-emerald-700 font-bold">
                      ({formatCurrency(funnelStats.wonVal)})
                    </span>
                  </div>
                </div>
                <div className="w-full bg-emerald-100 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                    style={{ width: `${funnelStats.totalCount > 0 ? (funnelStats.wonCount / funnelStats.totalCount) * 100 : 0}%` }}
                  />
                </div>
              </div>

              {/* Stage 4: On Hold / Delayed & Lost */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <div className="p-2.5 bg-amber-50/60 rounded-xl border border-amber-200 text-xs">
                  <span className="text-[11px] font-semibold text-amber-800 block">On Hold / Delayed</span>
                  <div className="flex items-baseline justify-between mt-1 font-mono">
                    <span className="font-bold text-amber-900 text-sm">{funnelStats.holdCount}</span>
                    <span className="text-[11px] text-amber-700 font-medium">{formatCurrency(funnelStats.holdVal)}</span>
                  </div>
                </div>

                <div className="p-2.5 bg-rose-50/60 rounded-xl border border-rose-200 text-xs">
                  <span className="text-[11px] font-semibold text-rose-800 block">Lost / Dead</span>
                  <div className="flex items-baseline justify-between mt-1 font-mono">
                    <span className="font-bold text-rose-900 text-sm">{funnelStats.lostCount}</span>
                    <span className="text-[11px] text-rose-700 font-medium">{formatCurrency(funnelStats.lostVal)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Pinned Conversion Efficiency Summary Bar */}
          <div className="bg-slate-900 text-white p-3.5 rounded-xl flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center space-x-2 min-w-0">
              <Sparkles className="w-4 h-4 text-purple-400 shrink-0" />
              <span className="font-sans font-medium text-slate-200 truncate">
                Overall Conversion: <strong className="text-emerald-400">{funnelStats.conversionRateLabel}</strong>
              </span>
            </div>
            <span className="text-[11px] font-mono text-slate-300 whitespace-nowrap shrink-0">
              {funnelStats.wonCount} Won{funnelStats.lostCount > 0 ? ` · ${funnelStats.lostCount} Lost` : ''} · {funnelStats.activeCount} Open
            </span>
          </div>
        </div>
      </div>

      {/* Chart Section - Recharts Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Chart A: Status breakdown */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs text-slate-900 flex flex-col lg:col-span-1">
          <h2 className="text-base font-bold text-slate-900 mb-3 font-sans flex items-center space-x-2">
            <TrendingUp className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="text-slate-900">Pipeline by Status</span>
          </h2>
          <div className="relative flex-1 min-h-[240px] flex items-center justify-center">
            {statusChartData.length > 0 ? (
              <>
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie
                      data={statusChartData}
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={88}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {statusChartData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: number) => formatCurrency(val)}
                      wrapperStyle={{ zIndex: 20 }}
                      contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px' }}
                      itemStyle={{ color: '#1e293b' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-3">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                    Total Pipeline
                  </span>
                  <span className="text-sm font-extrabold font-mono text-slate-900 leading-tight mt-0.5 tabular-nums">
                    {formatCurrency(totalAll)}
                  </span>
                  <span className="text-[10.5px] font-mono text-slate-500 mt-0.5">
                    {validEnquiries.length} {validEnquiries.length === 1 ? 'enquiry' : 'enquiries'}
                  </span>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-400 font-mono">No status data seeded.</div>
            )}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2">
            {statusChartData.map((d) => (
              <div key={d.name} className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center space-x-2 min-w-0">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: d.color }} />
                  <span className="text-slate-600 font-sans truncate">{d.name}</span>
                </div>
                <span className="font-mono text-slate-800 font-semibold tabular-nums shrink-0">{formatCurrency(d.value)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Chart B: Salesperson Breakdown */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs text-slate-900 flex flex-col lg:col-span-1">
          <h2 className="text-base font-bold text-slate-900 mb-3 font-sans flex items-center space-x-2">
            <DollarSign className="w-4 h-4 text-blue-600 shrink-0" />
            <span className="text-slate-900">Value by Salesperson</span>
          </h2>
          <div className="flex-1 min-h-[240px] flex items-center justify-center">
            {salespersonChartData.some((s) => s.value > 0) ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={salespersonChartData.filter((s) => s.value > 0)} margin={{ top: 10, right: 10, left: -16, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis dataKey="initials" stroke="#94a3b8" tick={{ fill: '#64748b', fontSize: 11 }} />
                  <YAxis stroke="#94a3b8" tickFormatter={formatYAxis} tick={{ fill: '#64748b', fontSize: 10 }} />
                  <Tooltip
                    formatter={(val: number) => formatCurrency(val)}
                    contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px' }}
                    itemStyle={{ color: '#1e293b' }}
                    labelStyle={{ color: '#475569', fontWeight: 600 }}
                  />
                  <Bar dataKey="value" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-xs text-slate-400 font-mono">No active sales value found.</div>
            )}
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 max-h-[120px] overflow-y-auto">
            {salespersonChartData.slice(0, 4).map((s, idx) => (
              <div key={s.id || `${s.initials}-${s.name}-${idx}`} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 truncate font-sans">
                  {s.initials} - {s.name}
                </span>
                <span className="font-mono text-slate-800 font-semibold tabular-nums shrink-0">{formatCurrency(s.value)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Chart C: Product line volume distribution */}
        <div className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-xs text-slate-900 flex flex-col lg:col-span-1">
          <h2 className="text-base font-bold text-slate-900 mb-3 font-sans flex items-center space-x-2">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="text-slate-900">Volume by Product Type</span>
          </h2>
          <div className="flex-1 min-h-[240px] flex items-center justify-center">
            {productTypeChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={productTypeChartData} layout="vertical" margin={{ top: 5, right: 14, left: 4, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
                  <XAxis type="number" stroke="#94a3b8" tick={{ fill: '#64748b', fontSize: 10 }} />
                  <YAxis
                    dataKey="name"
                    type="category"
                    stroke="#94a3b8"
                    width={116}
                    interval={0}
                    tick={{ fill: '#475569', fontSize: 10.5 }}
                    tickFormatter={(val: string) =>
                      typeof val === 'string' && val.length > 16 ? `${val.slice(0, 15)}…` : val
                    }
                  />
                  <Tooltip
                    labelFormatter={(label) => String(label)}
                    formatter={(val: number) => [`${val} units`, 'Volume']}
                    contentStyle={{ backgroundColor: '#ffffff', borderColor: '#e2e8f0', borderRadius: '8px', fontSize: '12px' }}
                    itemStyle={{ color: '#1e293b' }}
                    labelStyle={{ color: '#0f172a', fontWeight: 600 }}
                  />
                  <Bar dataKey="count" fill="#10b981" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="text-xs text-slate-400 font-mono">No line item product data found.</div>
            )}
          </div>
        </div>
      </div>

      {/* Live Execution Center Direct Modal */}
      {executionModalTask && (
        <LiveExecutionModal
          isOpen={Boolean(executionModalTask)}
          onClose={() => setExecutionModalTask(null)}
          task={executionModalTask}
          targetTaskId={executionModalTask?.id}
          targetCompanyId={executionModalTask?.company_id}
          initialTaskId={executionModalTask?.id}
          user={user}
          activeWorkspace={activeWorkspace}
          callLogs={callLogs}
          contacts={contacts}
          companies={companies}
          enquiries={enquiries}
          setCallLogs={setCallLogs}
          setCompanies={setCompanies}
          setContacts={setContacts}
          callStatuses={callStatuses}
          callOutcomes={callOutcomes}
          callPurposes={callPurposes}
          onSuccess={handleDashboardTaskSuccess}
          onCompleteTask={handleDashboardCompleteTask}
          onRescheduleTask={handleDashboardRescheduleTask}
          onCancelTask={handleDashboardCancelTask}
        />
      )}
    </PageBody>
  </>
);
}

