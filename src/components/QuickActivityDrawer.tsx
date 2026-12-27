import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Z_STUDIO } from '../constants/zIndex';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { ESCAPE_PRIORITY_STUDIO } from '../utils/escapeStack';
import { DiscardChangesModal } from './common/DiscardChangesModal';
import {
  X,
  Mic,
  MicOff,
  Phone,
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  CheckCircle2,
  Ban,
  MessageSquare,
  Mail,
  Users,
  User,
  MapPin,
  Calendar,
  CalendarClock,
  Send,
  Check,
  Sparkles,
  Clock,
  ShieldAlert,
  Building2,
  FileText,
  Loader2,
  Copy,
  ExternalLink,
  KeyRound,
  AlertCircle,
  Search,
  ChevronDown,
  Plus,
  Trash2,
  Briefcase,
  UserPlus,
  Zap,
  Edit2,
  ScanLine
} from 'lucide-react';
import ScanCompanyModal from './companies/ScanCompanyModal';
import { motion, AnimatePresence } from 'motion/react';
import { useEntityEdit } from '../context/EntityEditContext';
import { safeAddDoc, safeSetDoc, safeUpdateDoc } from '../firebase';
import { quickAssistClientSide } from '../utils/aiExtractionClient';
import {
  Company,
  Contact,
  Salesperson,
  Enquiry,
  CallLogEntry,
  CallStatus,
  ActivityChannel,
  InternalOpsCategory,
  InternalOpsRequester,
  getContactPhones,
  getCompanyPhones,
  getContactEmails,
  getCompanyEmails,
  isSamePhoneNumber,
  QuotationDocumentRecord,
  SupplierBill
} from '../types';
import { CallLogRepository } from '../services/repositories/CallLogRepository';
import { QuotationRepository } from '../services/repositories/QuotationRepository';
import { ProcurementRepository } from '../services/repositories/ProcurementRepository';
import { CompanyRepository } from '../services/repositories/CompanyRepository';
import { findDuplicateCompany } from '../utils/fuzzyMatch';
import { PARENT_INDUSTRIES, getDistinctRawBusinessTypes } from '../utils/taxonomy';
import IndustryTaxonomySelector from './common/IndustryTaxonomySelector';
import { CompanyActivityTimeline } from './common/CompanyActivityTimeline';
import { CreatableCombobox } from './CreatableCombobox';
import { generateNextRefId } from '../utils/refId';
import { CustomLabelSelect, PHONE_LABEL_DEFAULT_OPTIONS, EMAIL_LABEL_DEFAULT_OPTIONS } from './CustomLabelSelect';
import GeminiKeyModal from './GeminiKeyModal';
import { SYSTEM_CALL_PURPOSES, getWhatsAppUrl, sanitizeWhatsAppNumber, UNIFIED_OUTCOME_GROUPS } from '../utils/defaults';
import { normalizeActivityChannel } from '../context/ActivityLauncherContext';
import {
  CHANNELS,
  MasterActivityChannel,
  PURPOSES,
  OUTCOMES,
  POSITIVE_OUTCOMES,
  NEUTRAL_OUTCOMES,
  NEGATIVE_OUTCOMES,
  getStatusesForChannel,
  isSuccessStatus,
  getPurposesForChannel,
  getOutcomesForStatus,
  CALL_OUTCOMES,
  MEETING_OUTCOMES,
  SITE_VISIT_OUTCOMES,
  MESSAGE_OUTCOMES,
  isContactUnassigned,
  resolveContactByPhoneNumber,
  resolveGeographyFromCompany,
  cleanNotePrefix,
  combineInteractionNotes,
  isScheduledTask,
  isTollFreeOrLandline,
  getBestMobileForContact,
  resolveBestCompanyMobile
} from '../utils/activityLogic';

export {
  CHANNELS,
  PURPOSES,
  OUTCOMES,
  getStatusesForChannel,
  isSuccessStatus,
  getPurposesForChannel,
  getOutcomesForStatus,
  CALL_OUTCOMES,
  MEETING_OUTCOMES,
  SITE_VISIT_OUTCOMES,
  MESSAGE_OUTCOMES
};

export interface QuickActivityDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  drawerMode?: 'create' | 'edit' | 'execute';
  targetTaskId?: string;
  targetCompanyId?: string;
  initialTaskId?: string;
  existingLog?: CallLogEntry | null;
  logToEdit?: CallLogEntry | null;
  companyId?: string;
  companyName?: string;
  contactId?: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  contact?: Contact | { id?: string; name?: string; full_name?: string; phone?: string; email?: string; [key: string]: any } | null;
  targetType?: 'contact' | 'company_mainline';
  enquiryId?: string;
  initialChannel?: ActivityChannel | string;
  initialStatus?: CallStatus;
  defaultOutcome?: string;
  messageType?: string;
  hasActiveParentModal?: boolean;
  activeWorkspaceId: string;
  activeWorkspace?: any;
  currentSalespersonId: string;
  currentUserInitials: string;
  currentUserUid?: string;
  currentUserName?: string;
  user?: any;
  onSaveSuccess: () => void;
  triggerToast?: (message: string, type?: 'success' | 'error' | 'info') => void;
  callStatuses?: { name: string }[];
  callOutcomes?: { name: string, sentiment?: string }[];
  callPurposes?: { name: string }[];
  industryTypes?: { name: string }[];
  companies?: Company[];
  contacts?: Contact[];
  salespersons?: Salesperson[];
  enquiries?: Enquiry[];
  callLogs?: CallLogEntry[];
  setCompanies?: React.Dispatch<React.SetStateAction<Company[]>>;
  setContacts?: React.Dispatch<React.SetStateAction<Contact[]>>;
  setCallLogs?: React.Dispatch<React.SetStateAction<CallLogEntry[]>>;
  onUpdateCompany?: (company: Company) => void;
  onUpdateContact?: (contact: Contact) => void;
  onSave?: (log: CallLogEntry) => void;
  onUpdate?: (log: CallLogEntry) => void;
  onOpen360?: (companyId: string) => void;
  onInspectCompany?: (companyId: string) => void;
  onOpenCompanyModal?: (companyId: string) => void;
  initialIsInternalOps?: boolean;
}

export type { ActivityChannel };

export interface ExpressPhoneItem {
  id: string;
  label: string;
  number: string;
}

export interface ExpressEmailItem {
  id: string;
  label: string;
  email: string;
}

export const SYSTEM_CALL_PURPOSES_TAXONOMY = [...SYSTEM_CALL_PURPOSES];

export const channelStatuses: Record<string, string[]> = {
  'Phone Call': getStatusesForChannel('Phone Call'),
  Call: getStatusesForChannel('Phone Call'),
  'Message (WhatsApp/SMS)': getStatusesForChannel('Message (WhatsApp/SMS)'),
  WhatsApp: getStatusesForChannel('Message (WhatsApp/SMS)'),
  Message: getStatusesForChannel('Message (WhatsApp/SMS)'),
  Email: getStatusesForChannel('Email'),
  'Meeting (Virtual/In-Person)': getStatusesForChannel('Meeting (Virtual/In-Person)'),
  Meeting: getStatusesForChannel('Meeting (Virtual/In-Person)'),
  'Site Visit': getStatusesForChannel('Site Visit'),
  'Internal Task / Admin': getStatusesForChannel('Internal Task / Admin'),
  Task: getStatusesForChannel('Internal Task / Admin'),
  internal_task: getStatusesForChannel('Internal Task / Admin')
};

export const isPhoneChannel = (ch?: ActivityChannel | string): boolean => {
  const norm = String(ch || '').toLowerCase();
  return norm.includes('call') || norm.includes('phone');
};

export const isMessageChannel = (ch?: ActivityChannel | string): boolean => {
  const norm = String(ch || '').toLowerCase();
  return norm.includes('message') || norm.includes('whatsapp') || norm.includes('sms');
};

export const isPhoneOrMessageChannel = (ch?: ActivityChannel | string): boolean => {
  return isPhoneChannel(ch) || isMessageChannel(ch);
};

export const isInternalTaskChannel = (ch?: ActivityChannel | string): boolean => {
  const norm = String(ch || '').toLowerCase().trim();
  return norm.includes('internal') || norm.includes('task') || norm.includes('admin');
};

export interface QuickDispositionItem {
  id: string;
  label: string;
  sublabel: string;
  status: CallStatus;
  defaultOutcome: string;
  defaultPreset: 'laterToday' | 'tomorrow' | 'clear';
  defaultIntent: string;
  activeClass: string;
  inactiveClass: string;
  icon: React.ComponentType<{ className?: string }>;
}

export const QUICK_CALL_DISPOSITIONS: QuickDispositionItem[] = [
  {
    id: 'connected',
    label: 'Connected',
    sublabel: 'Spoke with contact',
    status: 'Completed' as CallStatus,
    defaultOutcome: 'Lead Qualified',
    defaultPreset: 'tomorrow',
    defaultIntent: 'Follow-up on discussion',
    activeClass: 'bg-emerald-600 text-white border-emerald-500 shadow-md ring-2 ring-emerald-500/30',
    inactiveClass: 'bg-emerald-50/70 text-emerald-700 border-emerald-200 hover:bg-emerald-100/70',
    icon: CheckCircle2
  },
  {
    id: 'scheduled',
    label: 'Scheduled / Planned',
    sublabel: 'Outreach planned for future',
    status: 'Scheduled' as CallStatus,
    defaultOutcome: '',
    defaultPreset: 'tomorrow',
    defaultIntent: 'Scheduled outreach follow-up',
    activeClass: 'bg-blue-600 text-white border-blue-500 shadow-md ring-2 ring-blue-500/30',
    inactiveClass: 'bg-blue-50/70 text-blue-700 border-blue-200 hover:bg-blue-100/70',
    icon: CalendarClock
  },
  {
    id: 'no_answer_busy',
    label: 'No Answer / Busy',
    sublabel: 'No reply, busy, or voicemail',
    status: 'No Answer' as CallStatus,
    defaultOutcome: '',
    defaultPreset: 'tomorrow',
    defaultIntent: 'Retry call - No answer or line busy',
    activeClass: 'bg-amber-500 text-white border-amber-400 shadow-md ring-2 ring-amber-400/30',
    inactiveClass: 'bg-amber-50/70 text-amber-700 border-amber-200 hover:bg-amber-100/70',
    icon: PhoneMissed
  },
  {
    id: 'call_dropped',
    label: 'Call Dropped',
    sublabel: 'Line cut or abrupt disconnect',
    status: 'Follow-Up Required' as CallStatus,
    defaultOutcome: '',
    defaultPreset: 'laterToday',
    defaultIntent: 'Call dropped / disconnected - Retry callback',
    activeClass: 'bg-amber-600 text-white border-amber-500 shadow-md ring-2 ring-amber-500/30',
    inactiveClass: 'bg-amber-50/70 text-amber-800 border-amber-200 hover:bg-amber-100/70',
    icon: PhoneOff
  },
  {
    id: 'invalid',
    label: 'Invalid Number',
    sublabel: 'Dead line or wrong contact',
    status: 'Invalid Number' as CallStatus,
    defaultOutcome: '',
    defaultPreset: 'clear',
    defaultIntent: '',
    activeClass: 'bg-rose-600 text-white border-rose-500 shadow-md ring-2 ring-rose-500/30',
    inactiveClass: 'bg-rose-50/70 text-rose-700 border-rose-200 hover:bg-rose-100/70',
    icon: Ban
  }
];

const getLocalDateTimeString = (d: Date = new Date()): string => {
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};

const formatToDatetimeLocal = (dateStr?: string): string => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) {
    if (dateStr.length >= 10) {
      return `${dateStr.slice(0, 10)}T09:00`;
    }
    return '';
  }
  return getLocalDateTimeString(d);
};

/**
 * Canonical 2-step contact resolution:
 * Step 1: Exact ID Match (c.id === incoming.id)
 * Step 2: Normalized Name Match (c.name.trim().toLowerCase() === incoming.name.trim().toLowerCase())
 */
export function resolveCanonicalContact(
  incoming: { id?: string; name?: string; full_name?: string; phone?: string; email?: string } | null | undefined,
  companyRoster: Contact[] = [],
  workspaceContacts: Contact[] = []
): Contact | null {
  if (!incoming) return null;
  const incomingId = (incoming.id || '').trim();
  const rawIncomingName = (incoming.name || incoming.full_name || '').trim();
  const incomingNameLower = rawIncomingName.toLowerCase();

  // Step 1: Exact ID Match
  if (incomingId) {
    const idMatchInRoster = companyRoster.find((c) => c && c.id && c.id === incomingId);
    if (idMatchInRoster) return idMatchInRoster;

    const idMatchInWorkspace = workspaceContacts.find((c) => c && c.id && c.id === incomingId);
    if (idMatchInWorkspace) return idMatchInWorkspace;
  }

  // Step 2: Normalized Name Match
  if (incomingNameLower) {
    const nameMatchInRoster = companyRoster.find((c) => {
      if (!c) return false;
      const cName = (c.full_name || (c as any).name || '').trim().toLowerCase();
      return cName === incomingNameLower;
    });
    if (nameMatchInRoster) return nameMatchInRoster;

    const nameMatchInWorkspace = workspaceContacts.find((c) => {
      if (!c) return false;
      const cName = (c.full_name || (c as any).name || '').trim().toLowerCase();
      return cName === incomingNameLower;
    });
    if (nameMatchInWorkspace) return nameMatchInWorkspace;
  }

  return null;
}

export const QuickActivityDrawer: React.FC<QuickActivityDrawerProps> = ({
  isOpen,
  onClose,
  drawerMode,
  targetTaskId,
  targetCompanyId,
  initialTaskId,
  existingLog,
  logToEdit,
  companyId,
  companyName,
  contactId,
  contactName,
  contactPhone,
  contactEmail,
  contact,
  targetType,
  enquiryId,
  initialChannel,
  initialStatus,
  defaultOutcome,
  messageType,
  hasActiveParentModal,
  activeWorkspaceId,
  activeWorkspace,
  callStatuses = [],
  callOutcomes = [],
  callPurposes = [],
  industryTypes = [],
  currentSalespersonId,
  currentUserInitials,
  currentUserUid,
  currentUserName,
  user,
  onSaveSuccess,
  companies = [],
  contacts = [],
  salespersons = [],
  enquiries = [],
  callLogs = [],
  setCompanies,
  setContacts,
  setCallLogs,
  onUpdateCompany,
  onUpdateContact,
  onSave,
  onUpdate,
  onOpen360,
  onInspectCompany,
  onOpenCompanyModal,
  initialIsInternalOps,
  triggerToast
}) => {
  const { openEditCompany, openEditContact } = useEntityEdit();
  const notesTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [showScanCompanyModal, setShowScanCompanyModal] = useState(false);

  // Internal Ops State Hooks
  const [isInternalOps, setIsInternalOps] = useState<boolean>(
    Boolean(initialIsInternalOps || existingLog?.isInternalOps || logToEdit?.isInternalOps)
  );
  const [internalTitle, setInternalTitle] = useState<string>(existingLog?.title || logToEdit?.title || '');
  const [internalCategory, setInternalCategory] = useState<InternalOpsCategory>(
    existingLog?.internalCategory || logToEdit?.internalCategory || 'Development'
  );
  const [internalRequester, setInternalRequester] = useState<InternalOpsRequester>(() => {
    const raw = existingLog?.requester || logToEdit?.requester;
    if (raw === 'Self-Directed') return 'Self';
    if (raw === 'Management / Boss' || raw === 'Team Member') return 'Management / Team';
    return raw || 'Self';
  });
  const isSelf = internalRequester === 'Self' || internalRequester === 'Self-Directed';
  const [internalDurationMinutes, setInternalDurationMinutes] = useState<number>(
    existingLog?.durationMinutes ?? logToEdit?.durationMinutes ?? 30
  );
  const [internalDeliverableUrl, setInternalDeliverableUrl] = useState<string>(
    existingLog?.deliverableUrl || logToEdit?.deliverableUrl || ''
  );
  const [channel, setChannel] = useState<ActivityChannel>(() => {
    const active = existingLog || logToEdit;
    return (active?.channel as ActivityChannel) || initialChannel || (initialIsInternalOps ? ('Internal Task' as any) : 'Call');
  });
  const interactionChannel = channel;
  const isInternalTask = isInternalTaskChannel(interactionChannel);
  const [outcome, setOutcome] = useState<string>(() => {
    const active = existingLog || logToEdit;
    return active?.outcome || defaultOutcome || '';
  });
  const [status, setStatus] = useState<CallStatus>(() => {
    const active = existingLog || logToEdit;
    return active?.status || initialStatus || 'Completed';
  });
  const availablePurposes = useMemo(() => {
    let list: string[] = [];
    if (callPurposes && callPurposes.length > 0) {
      list = Array.from(new Set([
        ...SYSTEM_CALL_PURPOSES,
        ...callPurposes.map(p => p.name === 'Inbound Enquiry' ? 'Inbound' : p.name)
      ]));
    } else {
      list = [...SYSTEM_CALL_PURPOSES];
    }
    // Always place fallback 'General / Other' at the bottom of the list
    if (list.includes('General / Other')) {
      list = list.filter(p => p !== 'General / Other');
      list.push('General / Other');
    }
    return list;
  }, [callPurposes]);

  const [purpose, setPurpose] = useState<string>(() => {
    const active = existingLog || logToEdit;
    const raw = active?.purpose;
    if (raw === 'Discovery / Validation') return 'Discovery / Qualification';
    if (raw === 'Inbound Enquiry') return 'Inbound';
    return raw || 'Discovery / Qualification';
  });

  const isCompletedState = isSuccessStatus(status);
  const isCallChannel = isPhoneChannel(interactionChannel);
  const isAsyncChannel = isMessageChannel(interactionChannel) || interactionChannel.toLowerCase().includes('email');
  const showOutcomeSelector = !isInternalTask && (
    isCallChannel
      ? (isSuccessStatus(status) && status !== 'Scheduled / Planned' && status !== 'Scheduled')
      : (isAsyncChannel
          ? status === 'Received'
          : isSuccessStatus(status))
  );

  const handleChannelSelect = (newChannel: ActivityChannel) => {
    setChannel(newChannel);
    const newChanStr = newChannel as string;
    const isCall = isPhoneChannel(newChanStr);
    const available = (isCall && callStatuses?.length) ? callStatuses.map(s => s.name) : getStatusesForChannel(newChannel);
    let activeStatus = status;

    const isAsync = isMessageChannel(newChanStr) || newChanStr.toLowerCase().includes('email');
    const isInternal = isInternalTaskChannel(newChanStr);
    
    // Check if current status is valid in new channel or map to equivalent
    let isValidInNew = available.includes(status);
    if (!isValidInNew) {
      if (isAsync) {
        if (status === 'Completed' || status === 'Completed / Connected' || status === 'Connected') {
          activeStatus = purpose === 'Inbound' ? ('Received' as CallStatus) : ('Sent' as CallStatus);
          isValidInNew = true;
        } else if (status === 'Scheduled' || status === 'Scheduled / Planned') {
          activeStatus = 'Scheduled / Planned' as CallStatus;
          isValidInNew = true;
        } else if (status === 'Failed' || status === 'Failed / Bounced' || status === 'Invalid Number') {
          activeStatus = 'Failed / Bounced' as CallStatus;
          isValidInNew = true;
        }
      } else if (isCall) {
        if (status === 'Sent' || status === 'Received') {
          activeStatus = 'Completed' as CallStatus;
          isValidInNew = true;
        } else if (status === 'Scheduled / Planned') {
          activeStatus = 'Scheduled' as CallStatus;
          isValidInNew = true;
        } else if (status === 'Failed / Bounced') {
          activeStatus = 'Invalid Number' as CallStatus;
          isValidInNew = true;
        }
      } else if (isInternal) {
        if (status === 'Sent' || status === 'Received' || status === 'Connected') {
          activeStatus = 'Completed' as CallStatus;
          isValidInNew = true;
        } else if (status === 'Scheduled / Planned') {
          activeStatus = 'Scheduled / Planned' as CallStatus;
          isValidInNew = true;
        }
      }
    }

    if (!isValidInNew && available.length > 0) {
      activeStatus = available[0] as CallStatus;
    }
    setStatus(activeStatus);

    if (!availablePurposes.includes(purpose)) {
      setPurpose(availablePurposes[0] || 'Discovery / Qualification');
    }

    const validOutcomes = callOutcomes?.length ? callOutcomes.map(o => o.name) : OUTCOMES;
    if (isInternal || (outcome && (!isSuccessStatus(activeStatus) || !validOutcomes.includes(outcome as any)))) {
      setOutcome('');
    }

    // Reset phone-specific follow-up retry state when switching away from Phone Call to asynchronous or internal channels
    if ((isAsync || isInternal) && !isCall) {
      if (
        followupIntent.toLowerCase().includes('call dropped') ||
        followupIntent.toLowerCase().includes('retry callback') ||
        status === 'Follow-Up Required' ||
        outcome === 'Call Dropped / Disconnected'
      ) {
        setFollowupDate('');
        setFollowupIntent('');
      }
    }
    
    if (newChanStr !== 'Email') setEmailSubject('');
    if (!isMessageChannel(newChanStr)) setWhatsappDraft('');
    if (newChanStr !== 'Meeting' && newChanStr !== 'Site Visit') setLocationOrLink('');

    // Channel-Aware Mobile Phone Selection for WhatsApp / Message:
    // If switching to WhatsApp/Message and current phone is 800 or landline (or empty), auto-switch to valid mobile
    if (isMessageChannel(newChanStr) || newChanStr.toLowerCase().includes('whatsapp')) {
      if (!selectedContactPhone || isTollFreeOrLandline(selectedContactPhone)) {
        const compContacts = (contacts || []).filter(
          (c) => !c.is_deleted && (c.company_id === selectedCompanyId || c.company_ids?.includes(selectedCompanyId))
        );
        const curCt = compContacts.find((c) => c.id === selectedContactId);
        const ctMobile = getBestMobileForContact(curCt);
        if (ctMobile) {
          setSelectedContactPhone(ctMobile);
          setCrmTargetType('contact');
        } else {
          const compBest = resolveBestCompanyMobile(compContacts, curCt);
          if (compBest) {
            setSelectedContactId(compBest.contact.id || '');
            setSelectedContactName(compBest.contact.full_name || (compBest.contact as any).name || '');
            setSelectedContactPhone(compBest.phone);
            setCrmTargetType('contact');
          }
        }
      }
    }
    
    setValidationError(null);
  };

  useEffect(() => {
    if (purpose === 'Discovery / Validation') {
      setPurpose('Discovery / Qualification');
    }

    const isInternal = isInternalTaskChannel(interactionChannel);
    const isEditingRecord = Boolean(existingLog || logToEdit || drawerMode === 'edit');

    if (!isEditingRecord) {
      if (isInternal) {
        if (outcome) setOutcome('');
      } else if (isPhoneChannel(interactionChannel)) {
        // Retain phone call dispositions & outcomes (Call Dropped, No Response, Wrong Person, etc.)
      } else if (outcome && !isSuccessStatus(status)) {
        setOutcome('');
      }
    }
  }, [interactionChannel, purpose, existingLog, logToEdit, drawerMode]);
  const [notes, setNotes] = useState<string>(() => {
    const active = existingLog || logToEdit;
    return active?.requirement_notes || (active as any)?.notes || '';
  });
  const [activityDate, setActivityDate] = useState<string>(() => {
    const active = existingLog || logToEdit;
    if (active?.date) {
      const d = new Date(active.date);
      if (!isNaN(d.getTime())) return getLocalDateTimeString(d);
    }
    return getLocalDateTimeString();
  });
  const [followupDate, setFollowupDate] = useState<string>(() => {
    const active = existingLog || logToEdit;
    if (!active) return '';
    const isSched = ['Scheduled', 'Scheduled / Planned', 'Scheduled / Draft', 'Rescheduled'].includes(active.status as string);
    const dateVal = active.next_followup_date || active.scheduled_for || (isSched ? active.date : '');
    return dateVal ? formatToDatetimeLocal(dateVal) : '';
  });
  const [followUpChannel, setFollowUpChannel] = useState<MasterActivityChannel>('Phone Call');
  const [activeFollowUpPreset, setActiveFollowUpPreset] = useState<'laterToday' | 'thisAfternoon' | 'tomorrow' | '3days' | '1week' | 'custom' | null>(null);
  const [emailSubject, setEmailSubject] = useState<string>('');
  const [locationOrLink, setLocationOrLink] = useState<string>('');
  const [followupIntent, setFollowupIntent] = useState<string>('');

  const applyFollowUpPreset = (preset: 'laterToday' | 'thisAfternoon' | 'tomorrow' | '3days' | '1week' | 'custom' | 'clear', customIntent?: string) => {
    if (preset === 'clear') {
      setFollowupDate('');
      setActiveFollowUpPreset(null);
      if (customIntent !== undefined) {
        setFollowupIntent(customIntent);
      }
      return;
    }

    setActiveFollowUpPreset(preset);
    if (customIntent !== undefined) {
      setFollowupIntent(customIntent);
    }

    if (preset === 'custom') {
      const input = document.getElementById('drawer-next-followup-datetime') as HTMLInputElement;
      if (input) {
        input.focus();
        if (typeof (input as any).showPicker === 'function') {
          try { (input as any).showPicker(); } catch {}
        }
      }
      return;
    }

    let targetDate = new Date();
    if (preset === 'laterToday') {
      targetDate = new Date(Date.now() + 2 * 60 * 60 * 1000);
    } else if (preset === 'thisAfternoon') {
      const current = new Date();
      targetDate = new Date();
      targetDate.setHours(16, 0, 0, 0);
      if (current.getTime() >= targetDate.getTime()) {
        // If current time is already past 16:00, snap to tomorrow at 10:00 AM
        targetDate.setDate(targetDate.getDate() + 1);
        targetDate.setHours(10, 0, 0, 0);
      }
    } else if (preset === 'tomorrow') {
      targetDate.setDate(targetDate.getDate() + 1);
      targetDate.setHours(10, 0, 0, 0);
    } else if (preset === '3days') {
      targetDate.setDate(targetDate.getDate() + 3);
      targetDate.setHours(10, 0, 0, 0);
    } else if (preset === '1week') {
      targetDate.setDate(targetDate.getDate() + 7);
      targetDate.setHours(10, 0, 0, 0);
    }

    const offset = targetDate.getTimezoneOffset() * 60000;
    const localIso = new Date(targetDate.getTime() - offset).toISOString().slice(0, 16);
    setFollowupDate(localIso);
  };

  const handleSelectCallDisposition = (disp: QuickDispositionItem) => {
    setStatus(disp.status);
    if (disp.id !== 'connected') {
      setOutcome('');
    } else {
      setOutcome(disp.defaultOutcome || '');
    }

    if (disp.id === 'call_dropped') {
      const retryDate = new Date(Date.now() + 15 * 60 * 1000);
      const offset = retryDate.getTimezoneOffset() * 60000;
      const localIso = new Date(retryDate.getTime() - offset).toISOString().slice(0, 16);
      setFollowupDate(localIso);
      setActiveFollowUpPreset(null);
      setFollowupIntent('Call dropped / disconnected - Retry callback');
      if (!notes.trim()) {
        setNotes('Call dropped / disconnected mid-conversation. Follow-up retry scheduled for 15 minutes.');
      }
    } else if (disp.id === 'scheduled') {
      if (disp.defaultPreset) {
        applyFollowUpPreset(disp.defaultPreset, disp.defaultIntent);
      }
      setTimeout(() => {
        const input = document.getElementById('drawer-next-followup-datetime') as HTMLInputElement | null;
        if (input) {
          input.focus();
          if (typeof (input as any).showPicker === 'function') {
            try { (input as any).showPicker(); } catch {}
          }
        }
      }, 50);
    } else if (disp.defaultPreset === 'clear') {
      setFollowupDate('');
      setActiveFollowUpPreset(null);
      setFollowupIntent('');
    } else if (disp.defaultPreset) {
      applyFollowUpPreset(disp.defaultPreset, disp.defaultIntent);
    }
  };
  const [isDnc, setIsDnc] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [activeChipId, setActiveChipId] = useState<string | null>(null);

  // Target Context State
  const [linkMode, setLinkMode] = useState<'crm' | 'unsaved'>('crm');
  const [unlinkedName, setUnlinkedName] = useState<string>('');
  const [unlinkedContactInfo, setUnlinkedContactInfo] = useState<string>('');

  // Dual-Level Express Lead Form State
  const makeExpressId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

  const [expressCompanyName, setExpressCompanyName] = useState<string>('');
  const [expressLegalSuffix, setExpressLegalSuffix] = useState<string>('None / To Be Added Later');
  const [expressCity, setExpressCity] = useState<string>('Dubai');
  const [expressIndustryParent, setExpressIndustryParent] = useState<string>('');
  const [expressIndustryType, setExpressIndustryType] = useState<string>('');
  const expressDistinctSubtypes = useMemo(() => getDistinctRawBusinessTypes(companies), [companies]);
  const [expressCountry, setExpressCountry] = useState<string>('United Arab Emirates');
  const [expressCompanyPhones, setExpressCompanyPhones] = useState<ExpressPhoneItem[]>(() => [
    { id: makeExpressId('ecp'), label: 'Main', number: '' }
  ]);
  const [expressCompanyEmails, setExpressCompanyEmails] = useState<ExpressEmailItem[]>(() => [
    { id: makeExpressId('ece'), label: 'Main', email: '' }
  ]);
  const [expressCompanyLinks, setExpressCompanyLinks] = useState<{ id: string; label: string; url: string }[]>(() => [{ id: makeExpressId('ecl'), label: 'Website', url: '' }]);

  const expressCompanyDup = useMemo(() => {
    if (!expressCompanyName || expressCompanyName.trim().length < 2) return null;
    const matchRes = findDuplicateCompany(expressCompanyName.trim(), companies);
    return matchRes ? matchRes.match : null;
  }, [expressCompanyName, companies]);

  const [expressContactName, setExpressContactName] = useState<string>('');
  const [expressContactRole, setExpressContactRole] = useState<string>('');
  const [expressContactPhones, setExpressContactPhones] = useState<ExpressPhoneItem[]>(() => [
    { id: makeExpressId('ctp'), label: 'Direct Line', number: '' }
  ]);
  const [expressContactEmails, setExpressContactEmails] = useState<ExpressEmailItem[]>(() => [
    { id: makeExpressId('cte'), label: 'Direct', email: '' }
  ]);

  const [expressRelationship, setExpressRelationship] = useState<string>('Prospect');
  const [expressTemperature, setExpressTemperature] = useState<'Cold' | 'Warm' | 'Hot'>('Cold');
  const [primaryDialedPhoneId, setPrimaryDialedPhoneId] = useState<string>('');
  const [crmTargetType, setCrmTargetType] = useState<'contact' | 'company_mainline'>('contact');
  const [mainlineTag, setMainlineTag] = useState<string>('Main');

  const handleCycleTemperature = () => {
    setExpressTemperature((prev) => {
      if (prev === 'Cold') return 'Warm';
      if (prev === 'Warm') return 'Hot';
      return 'Cold';
    });
  };

  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(companyId || '');
  const [selectedCompanyName, setSelectedCompanyName] = useState<string>(companyName || '');
  const [selectedContactId, setSelectedContactId] = useState<string>(contactId || '');
  const [selectedContactName, setSelectedContactName] = useState<string>(contactName || '');
  const [newContactDesignation, setNewContactDesignation] = useState<string>('');
  const [newPhoneTag, setNewPhoneTag] = useState<string>('Mobile');
  const [newContactPhoneTag, setNewContactPhoneTag] = useState<string>('Mobile');
  const [selectedContactPhone, setSelectedContactPhone] = useState<string>(contactPhone || '');
  const [selectedContactEmail, setSelectedContactEmail] = useState<string>('');
  const [isAddingNewContact, setIsAddingNewContact] = useState<boolean>(false);
  const [isAddingNewContactPhone, setIsAddingNewContactPhone] = useState<boolean>(false);
  const [isAddingNewCompanyLine, setIsAddingNewCompanyLine] = useState<boolean>(false);
  const [selectedEnquiryId, setSelectedEnquiryId] = useState<string>(enquiryId || '');
  const [selectedEnquiryQuoteRef, setSelectedEnquiryQuoteRef] = useState<string>('');
  const [companySearchQuery, setCompanySearchQuery] = useState<string>('');
  const [isComboboxOpen, setIsComboboxOpen] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  // Retractable Activity History State
  const [isHistoryDrawerOpen, setIsHistoryDrawerOpen] = useState<boolean>(false);

  const drawerBaselineSnapshotRef = useRef<string | null>(null);
  const currentDrawerSnapshotRef = useRef<string>('');
  const needsDrawerBaselineCaptureRef = useRef<boolean>(true);
  const [showDrawerDiscardConfirm, setShowDrawerDiscardConfirm] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) {
      setIsHistoryDrawerOpen(false);
      setShowDrawerDiscardConfirm(false);
      drawerBaselineSnapshotRef.current = null;
      needsDrawerBaselineCaptureRef.current = true;
    } else {
      needsDrawerBaselineCaptureRef.current = true;
      setShowDrawerDiscardConfirm(false);
      const activeLog = existingLog || logToEdit;
      if (activeLog) {
        const isOps = Boolean(activeLog.isInternalOps || isInternalTaskChannel(activeLog.channel));
        setIsInternalOps(isOps);
        if (isOps) {
          setChannel('Internal Task' as any);
        }
        setInternalTitle(activeLog.title || '');
        if (activeLog.internalCategory) setInternalCategory(activeLog.internalCategory);
        if (activeLog.requester) {
          const req = activeLog.requester;
          if (req === 'Self-Directed') {
            setInternalRequester('Self');
          } else if (req === 'Management / Boss' || req === 'Team Member') {
            setInternalRequester('Management / Team');
          } else {
            setInternalRequester(req);
          }
        }
        if (activeLog.durationMinutes !== undefined) setInternalDurationMinutes(activeLog.durationMinutes);
        if (activeLog.deliverableUrl) setInternalDeliverableUrl(activeLog.deliverableUrl);
      } else {
        const isOps = Boolean(initialIsInternalOps);
        setIsInternalOps(isOps);
        if (isOps) {
          setChannel('Internal Task' as any);
        }
        setInternalTitle('');
        setInternalCategory('Development');
        setInternalRequester('Self');
        setInternalDurationMinutes(30);
        setInternalDeliverableUrl('');
      }
    }
  }, [isOpen, existingLog, logToEdit, initialIsInternalOps]);

  const [localCompanyLogs, setLocalCompanyLogs] = useState<CallLogEntry[]>([]);
  const [vendorQuotations, setVendorQuotations] = useState<QuotationDocumentRecord[]>([]);
  const [vendorBills, setVendorBills] = useState<SupplierBill[]>([]);

  useEffect(() => {
    if (!isOpen || !activeWorkspaceId) return;
    const unsubQ = QuotationRepository.subscribeByWorkspace(activeWorkspaceId, setVendorQuotations);
    const unsubB = ProcurementRepository.subscribeByWorkspace(activeWorkspaceId, setVendorBills);
    return () => {
      unsubQ();
      unsubB();
    };
  }, [isOpen, activeWorkspaceId]);

  const vendorSnapshot = useMemo(() => {
    if (!selectedCompanyId) return null;
    const comp = companies.find((c) => c.id === selectedCompanyId);
    if (!comp) return null;
    const cName = (comp.display_name || '').trim().toLowerCase();
    const rel = (comp.relationship || '').toLowerCase();
    const isVendorEntity =
      rel.includes('vendor') || rel.includes('supplier') || rel.includes('both') || rel.includes('partner');

    const poList = vendorQuotations.filter((q) => {
      if (q.deleted || q.document_type !== 'purchase_order') return false;
      const vId = q.purchase_order_metadata?.vendor_company_id;
      const vName = (q.purchase_order_metadata?.supplier_name || q.client_snapshot?.entity_name || '')
        .trim()
        .toLowerCase();
      return vId === comp.id || (cName && vName === cName);
    });

    const openPOs = poList.filter((po) => {
      const st = po.purchase_order_metadata?.receiving_status || 'pending';
      return st !== 'Completed' && st !== 'received';
    });

    const bills = vendorBills.filter((b) => {
      const vName = (b.vendor_name || '').trim().toLowerCase();
      return b.vendor_company_id === comp.id || (cName && vName === cName);
    });

    const unpaidBills = bills.filter(
      (b) => b.status !== 'Paid' && (Number(b.balance_due) || 0) > 0.01
    );
    const netPayable = unpaidBills.reduce((s, b) => s + (Number(b.balance_due) || 0), 0);

    if (!isVendorEntity && poList.length === 0 && bills.length === 0) return null;

    return {
      isVendorEntity,
      poList,
      openPOs,
      bills,
      unpaidBills,
      netPayable
    };
  }, [selectedCompanyId, companies, vendorQuotations, vendorBills]);

  useEffect(() => {
    if (!selectedCompanyId) {
      setLocalCompanyLogs([]);
      return;
    }
    let active = true;
    CallLogRepository.getAllLocal()
      .then((all) => {
        if (active) {
          const match = all.filter((l) => l.company_id === selectedCompanyId);
          setLocalCompanyLogs(match);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedCompanyId]);

  const activeCompanyLogs = useMemo(() => {
    if (callLogs && callLogs.length > 0 && selectedCompanyId) {
      const match = callLogs.filter((l) => l.company_id === selectedCompanyId);
      if (match.length > 0) {
        return [...match].sort(
          (a, b) => new Date(b.date || (b as any).createdAt || 0).getTime() - new Date(a.date || (a as any).createdAt || 0).getTime()
        );
      }
    }
    return [...localCompanyLogs].sort(
      (a, b) => new Date(b.date || (b as any).createdAt || 0).getTime() - new Date(a.date || (a as any).createdAt || 0).getTime()
    );
  }, [callLogs, selectedCompanyId, localCompanyLogs]);

  const historyLogsCount = activeCompanyLogs.length;

  const activeCompanyEnquiries = useMemo(() => {
    if (!selectedCompanyId || !enquiries) return [];
    return enquiries.filter((e) => e.company_id === selectedCompanyId);
  }, [selectedCompanyId, enquiries]);

  const combinedHistoryCount = activeCompanyLogs.length + activeCompanyEnquiries.length;

  // Voice Dictation State
  const [isListening, setIsListening] = useState<boolean>(false);
  const recognitionRef = useRef<any>(null);

  // --- Express Phone & Email Handlers ---
  const handleAddCompanyPhone = () => {
    setExpressCompanyPhones((prev) => [
      ...prev,
      { id: `ecp_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`, label: 'Main', number: '' }
    ]);
  };

  const handleRemoveCompanyPhone = (id: string) => {
    setExpressCompanyPhones((prev) => (prev.length > 1 ? prev.filter((p) => p.id !== id) : prev));
  };

  const handleCompanyPhoneChange = (id: string, field: 'label' | 'number', value: string) => {
    setExpressCompanyPhones((prev) =>
      prev.map((p) => (p.id === id ? { ...p, [field]: value } : p))
    );
  };

  const handleAddCompanyEmail = () => {
    setExpressCompanyEmails((prev) => [
      ...prev,
      { id: `ece_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`, label: 'Main', email: '' }
    ]);
  };

  const handleRemoveCompanyEmail = (id: string) => {
    setExpressCompanyEmails((prev) => (prev.length > 1 ? prev.filter((e) => e.id !== id) : prev));
  };

  const handleCompanyEmailChange = (id: string, field: 'label' | 'email', value: string) => {
    setExpressCompanyEmails((prev) =>
      prev.map((e) => (e.id === id ? { ...e, [field]: value } : e))
    );
  };

  const handleAddCompanyLink = () => setExpressCompanyLinks(prev => [...prev, { id: makeExpressId('ecl'), label: 'Website', url: '' }]);
  const handleRemoveCompanyLink = (id: string) => setExpressCompanyLinks(prev => prev.length > 1 ? prev.filter(l => l.id !== id) : prev);
  const handleCompanyLinkChange = (id: string, field: 'label' | 'url', value: string) => setExpressCompanyLinks(prev => prev.map(l => l.id === id ? { ...l, [field]: value } : l));

  const handleAddContactPhone = () => {
    setExpressContactPhones((prev) => [
      ...prev,
      { id: `ctp_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`, label: 'Direct Line', number: '' }
    ]);
  };

  const handleRemoveContactPhone = (id: string) => {
    setExpressContactPhones((prev) => (prev.length > 1 ? prev.filter((p) => p.id !== id) : prev));
  };

  const handleContactPhoneChange = (id: string, field: 'label' | 'number', value: string) => {
    setExpressContactPhones((prev) =>
      prev.map((p) => (p.id === id ? { ...p, [field]: value } : p))
    );
  };

  const handleAddContactEmail = () => {
    setExpressContactEmails((prev) => [
      ...prev,
      { id: `cte_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`, label: 'Direct', email: '' }
    ]);
  };

  const handleRemoveContactEmail = (id: string) => {
    setExpressContactEmails((prev) => (prev.length > 1 ? prev.filter((e) => e.id !== id) : prev));
  };

  const handleContactEmailChange = (id: string, field: 'label' | 'email', value: string) => {
    setExpressContactEmails((prev) =>
      prev.map((e) => (e.id === id ? { ...e, [field]: value } : e))
    );
  };

  // Context Cleanup & Initialization on Open or Prop Change
  useEffect(() => {
    if (isOpen) {
      needsDrawerBaselineCaptureRef.current = true;
      const activeLog = existingLog || logToEdit;
      if (activeLog) {
        if (activeLog.unlinked_name || activeLog.unlinked_contact_info) {
          setLinkMode('unsaved');
          setUnlinkedName(activeLog.unlinked_name || '');
          setUnlinkedContactInfo(activeLog.unlinked_contact_info || '');

          setExpressCompanyName(activeLog.unlinked_name || '');
          const info = activeLog.unlinked_contact_info || '';
          if (info.includes('@')) {
            setExpressCompanyEmails([{ id: makeExpressId('ece'), label: 'Main', email: info }]);
            setExpressCompanyPhones([{ id: makeExpressId('ecp'), label: 'Main', number: '' }]);
          } else {
            setExpressCompanyPhones([{ id: makeExpressId('ecp'), label: 'Main', number: info }]);
            setExpressCompanyEmails([{ id: makeExpressId('ece'), label: 'Main', email: '' }]);
          }
          setExpressContactName('');
          setExpressContactRole('');
          setExpressContactPhones([{ id: makeExpressId('ctp'), label: 'Direct Line', number: '' }]);
          setExpressContactEmails([{ id: makeExpressId('cte'), label: 'Direct', email: '' }]);

          setSelectedCompanyId('');
          setSelectedCompanyName('');
          setSelectedContactId('');
          setSelectedContactName('');
          setSelectedContactPhone('');
          setSelectedEnquiryId('');
          setSelectedEnquiryQuoteRef('');
        } else {
          setLinkMode('crm');
          setUnlinkedName('');
          setUnlinkedContactInfo('');
          const targetCompId = activeLog.company_id || companyId || '';
          prevSelectedCompanyIdRef.current = targetCompId;
          const matchedCompany = targetCompId && companies ? companies.find((c) => c.id === targetCompId) : null;
          const resolvedCompName = matchedCompany
            ? (matchedCompany.display_name || matchedCompany.canonical_name)
            : (activeLog.company_name || companyName || '');
          setSelectedCompanyId(targetCompId);
          setSelectedCompanyName(resolvedCompName);
          setSelectedContactId(activeLog.contact_id || contactId || '');
          setSelectedContactName(activeLog.contact_name || contactName || '');
          setSelectedContactPhone(activeLog.contact_phone || contactPhone || '');
          setSelectedContactEmail(activeLog.contact_email || activeLog.email_address || (activeLog as any).recipient_email || contactEmail || '');
          setSelectedEnquiryId(activeLog.enquiry_id || enquiryId || '');
          setSelectedEnquiryQuoteRef(activeLog.enquiry_quote_ref || '');

          const isMainline =
            (activeLog as any).target_type === 'company_mainline' ||
            (activeLog as any).targetType === 'company_mainline' ||
            (!activeLog.contact_id && (activeLog.contact_phone || (activeLog as any).contact_email || activeLog.email_address) && (!activeLog.contact_name || isContactUnassigned(activeLog.contact_id, activeLog.contact_name))) ||
            (!activeLog.contact_id && !activeLog.contact_name && (activeLog.contact_phone || (activeLog as any).contact_email || activeLog.email_address));
          if (isMainline) {
            setCrmTargetType('company_mainline');
          } else {
            setCrmTargetType('contact');
          }
        }

        setChannel((activeLog.channel as ActivityChannel) || initialChannel || 'Call');
        setStatus(activeLog.status || initialStatus || 'Completed');
        setOutcome(activeLog.outcome || defaultOutcome || '');
        const normalizedPurp = activeLog.purpose === 'Discovery / Validation'
          ? 'Discovery / Qualification'
          : (activeLog.purpose === 'Inbound Enquiry' ? 'Inbound' : (activeLog.purpose || 'Discovery / Qualification'));
        setPurpose(normalizedPurp);
        setNotes(activeLog.requirement_notes || (activeLog as any).notes || '');
        setWhatsappDraft(activeLog.whatsapp_draft || '');
        setEmailSubject(activeLog.email_subject || '');
        setLocationOrLink(activeLog.location_or_link || '');
        setFollowupIntent(activeLog.followup_intent || '');

        const logDateObj = activeLog.date ? new Date(activeLog.date) : new Date();
        setActivityDate(getLocalDateTimeString(isNaN(logDateObj.getTime()) ? new Date() : logDateObj));

        const isSched = ['Scheduled', 'Scheduled / Planned', 'Scheduled / Draft', 'Rescheduled'].includes(activeLog.status as string);
        const nextDateVal = activeLog.next_followup_date || activeLog.scheduled_for || (isSched ? activeLog.date : '');
        setFollowupDate(nextDateVal ? formatToDatetimeLocal(nextDateVal) : '');
        setFollowUpChannel('Phone Call');
        setActiveFollowUpPreset(null);
        setIsDnc(Boolean((activeLog as any).dnc || activeLog.is_dnc || (activeLog as any).opt_out));
        setActiveChipId(null);
        setAiError(null);
        setValidationError(null);
        setCompanySearchQuery('');
        setIsComboboxOpen(false);

        if (drawerMode === 'execute') {
          const now = new Date();
          const offset = now.getTimezoneOffset() * 60000;
          const localISOTime = (new Date(now.getTime() - offset)).toISOString().slice(0, 16);
          setActivityDate(localISOTime);
        }
      } else {
        setLinkMode('crm');
        setUnlinkedName('');
        setUnlinkedContactInfo('');

        setExpressCompanyName('');
        setExpressCompanyPhones([{ id: makeExpressId('ecp'), label: 'Main', number: '' }]);
        setExpressCompanyEmails([{ id: makeExpressId('ece'), label: 'Main', email: '' }]);
        setExpressCompanyLinks([{ id: makeExpressId('ecl'), label: 'Website', url: '' }]);
        setExpressContactName('');
        setExpressContactRole('');
        setExpressContactPhones([{ id: makeExpressId('ctp'), label: 'Direct Line', number: '' }]);
        setExpressContactEmails([{ id: makeExpressId('cte'), label: 'Direct', email: '' }]);

        const effChannel = normalizeActivityChannel(initialChannel || (messageType === 'whatsapp' ? 'WhatsApp' : 'Call'));
        setChannel(effChannel);
        setStatus(initialStatus || 'Completed');
        setOutcome(defaultOutcome || '');
        setPurpose('Discovery / Qualification');
        setNotes('');
        setActivityDate(getLocalDateTimeString());
        setFollowupDate('');
        setFollowUpChannel('Phone Call');
        setActiveFollowUpPreset(null);
        setEmailSubject('');
        setLocationOrLink('');
        setFollowupIntent('');
        setIsDnc(false);
        setActiveChipId(null);
        setWhatsappDraft('');
        setAiError(null);
        setValidationError(null);
        setCompanySearchQuery('');
        setIsComboboxOpen(false);

        prevSelectedCompanyIdRef.current = companyId || '';
        const effTargetType = targetType || (contactId || contact ? 'contact' : (contactPhone ? 'company_mainline' : 'contact'));
        setCrmTargetType(effTargetType);

        setSelectedCompanyId(companyId || '');
        setSelectedCompanyName(companyName || '');

        const targetComp = companyId ? (companies || []).find((c) => c.id === companyId) || null : null;
        const compRoster = targetComp
          ? [
              ...(Array.isArray((targetComp as any)?.contacts) ? (targetComp as any).contacts.filter((c: any) => c && !c.is_deleted) : []),
              ...(contacts || []).filter((c) => !c.is_deleted && (c.company_id === companyId || c.company_ids?.includes(companyId)))
            ]
          : [];

        const incomingContact = contact || {
          id: contactId,
          name: contactName,
          phone: contactPhone,
          email: contactEmail
        };

        const matchedCanonical = resolveCanonicalContact(incomingContact, compRoster, contacts);

        if (matchedCanonical) {
          setSelectedContactId(matchedCanonical.id || '');
          setSelectedContactName(matchedCanonical.full_name || (matchedCanonical as any).name || '');
          const phones = getContactPhones(matchedCanonical);
          const isMsgChan = isMessageChannel(channel as string) || (channel as string).toLowerCase().includes('whatsapp');
          let firstPhone = '';
          if (isMsgChan) {
            const bestMobile = getBestMobileForContact(matchedCanonical);
            firstPhone = bestMobile || (!isTollFreeOrLandline(contactPhone) ? contactPhone : '') || matchedCanonical.mobile || phones[0]?.number || contactPhone || '';
          } else {
            firstPhone = contactPhone || matchedCanonical.mobile || matchedCanonical.landline || phones[0]?.number || (matchedCanonical as any).phone || '';
          }
          setSelectedContactPhone(firstPhone);
          const emails = getContactEmails(matchedCanonical);
          const firstEmail = contactEmail || matchedCanonical.email || emails[0]?.email || (matchedCanonical as any).email || '';
          setSelectedContactEmail(firstEmail);
          setCrmTargetType('contact');
        } else {
          setSelectedContactId(contactId || '');
          setSelectedContactName(contactName || '');
          setSelectedContactPhone(contactPhone || '');
          setSelectedContactEmail(contactEmail || '');
        }

        setSelectedEnquiryId(enquiryId || '');
        setSelectedEnquiryQuoteRef('');
        setNewContactDesignation('');
        setNewPhoneTag('Mobile');
        setNewContactPhoneTag('Mobile');
      }
    }
  }, [
    isOpen,
    existingLog,
    logToEdit,
    drawerMode,
    companyId,
    companyName,
    contactId,
    contactName,
    contactPhone,
    contactEmail,
    contact,
    targetType,
    enquiryId,
    initialChannel,
    initialStatus,
    defaultOutcome,
    messageType,
    companies,
    contacts
  ]);

  // Auto-focus the activity notes textarea when drawer opens after slide-in completes
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => {
        notesTextareaRef.current?.focus({ preventScroll: true });
      }, 280);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Resolve Company Name if companyId is set
  useEffect(() => {
    if (!isOpen || !selectedCompanyId) return;
    const matchComp = (companies || []).find((c) => c.id === selectedCompanyId);
    if (matchComp) {
      if (
        drawerBaselineSnapshotRef.current === null ||
        drawerBaselineSnapshotRef.current === currentDrawerSnapshotRef.current
      ) {
        needsDrawerBaselineCaptureRef.current = true;
      }
      setSelectedCompanyName(matchComp.display_name || matchComp.canonical_name);
    }
  }, [isOpen, selectedCompanyId, companies]);

  // Strict target company switch tracking to prevent zombie contact state
  const prevSelectedCompanyIdRef = useRef<string>(selectedCompanyId);
  useEffect(() => {
    if (!isOpen) {
      prevSelectedCompanyIdRef.current = selectedCompanyId;
      return;
    }
    // Only wipe if user actively switches from one existing company to another while open
    if (prevSelectedCompanyIdRef.current && prevSelectedCompanyIdRef.current !== selectedCompanyId) {
      setSelectedContactId('');
      setSelectedContactName('');
      setSelectedContactPhone('');
      setSelectedContactEmail('');
      setSelectedEnquiryId('');
      setSelectedEnquiryQuoteRef('');
      setIsAddingNewContact(false);
      setIsAddingNewContactPhone(false);
      setIsAddingNewCompanyLine(false);
      setNewContactDesignation('');
      setNewPhoneTag('Mobile');
      setNewContactPhoneTag('Mobile');
    }
    prevSelectedCompanyIdRef.current = selectedCompanyId;
  }, [isOpen, selectedCompanyId]);

  const selectedCompanyObj = useMemo(() => {
    if (!selectedCompanyId) return null;
    return companies.find((c) => c.id === selectedCompanyId) || null;
  }, [companies, selectedCompanyId]);

  const availableCompanyContacts = useMemo(() => {
    if (!selectedCompanyId) return [];
    const directContacts = (contacts || []).filter(
      (c) => !c.is_deleted && (c.company_id === selectedCompanyId || c.company_ids?.includes(selectedCompanyId))
    );

    const embeddedContacts: Contact[] = Array.isArray((selectedCompanyObj as any)?.contacts)
      ? (selectedCompanyObj as any).contacts.filter((c: any) => c && !c.is_deleted)
      : [];

    const seenIds = new Set<string>();
    const seenNames = new Set<string>();
    const combined: Contact[] = [];

    for (const c of [...embeddedContacts, ...directContacts]) {
      const id = c.id;
      const normName = (c.full_name || (c as any).name || '').trim().toLowerCase();
      if (id && seenIds.has(id)) continue;
      if (normName && seenNames.has(normName)) continue;
      if (id) seenIds.add(id);
      if (normName) seenNames.add(normName);
      combined.push(c);
    }

    // If this is an internal company, sync/mirror salespersons/team members as contacts
    if (selectedCompanyObj?.isInternalCompany && salespersons && salespersons.length > 0) {
      const existingEmails = new Set(combined.map((c) => (c.email || '').toLowerCase().trim()).filter(Boolean));
      const existingNames = new Set(combined.map((c) => (c.full_name || (c as any).name || '').toLowerCase().trim()).filter(Boolean));

      const teamContacts: Contact[] = salespersons
        .filter((sp) => {
          const spEmail = (sp.email || '').toLowerCase().trim();
          const spName = (sp.full_name || '').toLowerCase().trim();
          return !existingEmails.has(spEmail) && !existingNames.has(spName);
        })
        .map((sp) => ({
          id: `ct_sp_${sp.id}`,
          company_id: selectedCompanyId,
          full_name: sp.full_name || sp.email || 'Team Member',
          email: sp.email || '',
          mobile: sp.phone || sp.mobile || '',
          designation: sp.title || sp.designation || 'Team Member / Staff',
          is_primary: false,
          workspace_id: activeWorkspaceId,
          search_terms: [(sp.full_name || '').toLowerCase(), (sp.email || '').toLowerCase()],
          createdAt: sp.createdAt || new Date().toISOString(),
          updatedAt: sp.updatedAt || new Date().toISOString()
        } as Contact));

      return [...combined, ...teamContacts];
    }

    return combined;
  }, [contacts, selectedCompanyId, selectedCompanyObj, salespersons, activeWorkspaceId]);

  // Automatic Canonical Contact & Phone Lookup
  useEffect(() => {
    if (!isOpen || !selectedCompanyId) {
      if (!companyId) {
        setSelectedContactId('');
        setSelectedContactName('');
        setSelectedContactPhone('');
        setSelectedContactEmail('');
      }
      return;
    }

    // Do not force contact lookup if targeting company mainline directly
    if (crmTargetType === 'company_mainline') {
      return;
    }

    const companyContacts = availableCompanyContacts;

    if (companyContacts.length > 0) {
      const incoming = contact || {
        id: selectedContactId || contactId,
        name: selectedContactName || contactName,
        phone: selectedContactPhone || contactPhone,
        email: selectedContactEmail || contactEmail
      };

      // 2-Step Canonical Lookup
      const matchedCanonical = resolveCanonicalContact(incoming, companyContacts, contacts);

      if (matchedCanonical) {
        // Bind selectedContactId directly to matched canonical contact's id
        if (selectedContactId !== matchedCanonical.id) {
          setSelectedContactId(matchedCanonical.id || '');
        }
        const canonicalName = matchedCanonical.full_name || (matchedCanonical as any).name || '';
        if (selectedContactName !== canonicalName) {
          setSelectedContactName(canonicalName);
        }
        const isMsgChan = isMessageChannel(channel as string) || (channel as string).toLowerCase().includes('whatsapp');
        if (!selectedContactPhone) {
          const phones = getContactPhones(matchedCanonical);
          if (isMsgChan) {
            const bestMobile = getBestMobileForContact(matchedCanonical);
            setSelectedContactPhone(bestMobile || (!isTollFreeOrLandline(contactPhone) ? contactPhone : '') || matchedCanonical.mobile || phones[0]?.number || contactPhone || '');
          } else {
            setSelectedContactPhone(contactPhone || matchedCanonical.mobile || matchedCanonical.landline || phones[0]?.number || (matchedCanonical as any).phone || '');
          }
        } else if (isMsgChan && isTollFreeOrLandline(selectedContactPhone)) {
          const bestMobile = getBestMobileForContact(matchedCanonical);
          if (bestMobile) {
            setSelectedContactPhone(bestMobile);
          }
        }
        if (!selectedContactEmail) {
          const emails = getContactEmails(matchedCanonical);
          setSelectedContactEmail(contactEmail || matchedCanonical.email || emails[0]?.email || (matchedCanonical as any).email || '');
        }
      } else if (!contactId && !contactPhone && !selectedContactName && !selectedContactId) {
        const primary = companyContacts.find((c) => c.is_primary) || companyContacts[0];
        if (primary) {
          setSelectedContactId(primary.id || '');
          setSelectedContactName(primary.full_name || (primary as any).name || '');
          const phones = getContactPhones(primary);
          const isMsgChan = isMessageChannel(channel as string) || (channel as string).toLowerCase().includes('whatsapp');
          let primaryPhone = '';
          if (isMsgChan) {
            primaryPhone = getBestMobileForContact(primary) || primary.mobile || phones[0]?.number || primary.landline || '';
          } else {
            primaryPhone = primary.mobile || primary.landline || phones[0]?.number || '';
          }
          setSelectedContactPhone(primaryPhone);
          const emails = getContactEmails(primary);
          setSelectedContactEmail(primary.email || emails[0]?.email || '');
        } else {
          setSelectedContactId('');
          setSelectedContactName('');
          setSelectedContactPhone('');
          setSelectedContactEmail('');
        }
      }
    } else {
      // Company has no contacts: strictly clear zombie contact selection!
      const isEditing = Boolean(existingLog || logToEdit);
      if (!isEditing && !isAddingNewContact && !contactName && !contactId) {
        setSelectedContactId('');
        setSelectedContactName('');
        setSelectedContactPhone('');
        setSelectedContactEmail('');
      }
    }
  }, [
    isOpen,
    selectedCompanyId,
    availableCompanyContacts,
    crmTargetType,
    selectedContactId,
    selectedContactName,
    contactId,
    contactName,
    contactPhone,
    contactEmail,
    contact,
    contacts,
    existingLog,
    logToEdit
  ]);

  // Automatic Quote Reference Resolution
  useEffect(() => {
    if (!isOpen) return;
    if (selectedEnquiryId) {
      const enq = (enquiries || []).find((e) => e.id === selectedEnquiryId);
      if (enq) {
        setSelectedEnquiryQuoteRef(enq.quote_ref_no || '');
        if (!selectedCompanyId && enq.company_id) {
          setSelectedCompanyId(enq.company_id);
        }
      }
    } else {
      setSelectedEnquiryQuoteRef('');
    }
  }, [isOpen, selectedEnquiryId, enquiries, selectedCompanyId]);

  // Fast memoized lookup of contacts by company ID for instant deep search
  const contactsByCompany = useMemo(() => {
    const map = new Map<string, Contact[]>();
    (contacts || []).forEach((ct) => {
      if (ct.is_deleted || (ct as any).deleted) return;
      if (ct.company_id) {
        const arr = map.get(ct.company_id) || [];
        arr.push(ct);
        map.set(ct.company_id, arr);
      }
      if (Array.isArray(ct.company_ids)) {
        ct.company_ids.forEach((cid) => {
          const arr = map.get(cid) || [];
          if (!arr.includes(ct)) arr.push(ct);
          map.set(cid, arr);
        });
      }
    });

    // Also mirror team members for internal companies
    if (salespersons && salespersons.length > 0) {
      const internalCompanies = (companies || []).filter((c) => c.isInternalCompany);
      internalCompanies.forEach((ic) => {
        const existingList = map.get(ic.id) || [];
        const existingEmails = new Set(existingList.map((c) => (c.email || '').toLowerCase().trim()).filter(Boolean));
        const existingNames = new Set(existingList.map((c) => (c.full_name || '').toLowerCase().trim()).filter(Boolean));

        const teamContacts: Contact[] = salespersons
          .filter((sp) => {
            const spEmail = (sp.email || '').toLowerCase().trim();
            const spName = (sp.full_name || '').toLowerCase().trim();
            return !existingEmails.has(spEmail) && !existingNames.has(spName);
          })
          .map((sp) => ({
            id: `ct_sp_${sp.id}`,
            company_id: ic.id,
            full_name: sp.full_name || sp.email || 'Team Member',
            email: sp.email || '',
            mobile: sp.phone || sp.mobile || '',
            designation: sp.title || sp.designation || 'Team Member / Staff',
            is_primary: false,
            workspace_id: activeWorkspaceId,
            search_terms: [(sp.full_name || '').toLowerCase(), (sp.email || '').toLowerCase()],
            createdAt: sp.createdAt || new Date().toISOString(),
            updatedAt: sp.updatedAt || new Date().toISOString()
          } as Contact));

        if (teamContacts.length > 0) {
          map.set(ic.id, [...existingList, ...teamContacts]);
        }
      });
    }

    return map;
  }, [contacts, salespersons, companies, activeWorkspaceId]);

  interface CompanySearchResult {
    company: Company;
    matchedContact?: Contact;
    contactMatchSnippet?: string;
  }

  const internalCompaniesList = useMemo(() => {
    return (companies || []).filter((c) => !c.is_deleted && !(c as any).deleted && c.isInternalCompany);
  }, [companies]);

  // Filtered companies for uncontextualized global flow with deep contact index
  const filteredCompanyResults = useMemo<CompanySearchResult[]>(() => {
    const activeComps = (companies || []).filter((c) => !c.is_deleted && !(c as any).deleted);
    const isInternalMode = isInternalTaskChannel(channel);

    if (!companySearchQuery.trim()) {
      if (isInternalMode) {
        const internal = activeComps.filter((c) => c.isInternalCompany);
        const external = activeComps.filter((c) => !c.isInternalCompany);
        return [
          ...internal.map((c) => ({ company: c })),
          ...external.slice(0, 8).map((c) => ({ company: c }))
        ];
      }
      return activeComps.slice(0, 8).map((c) => ({ company: c }));
    }

    const q = companySearchQuery.toLowerCase().trim();
    const cleanQ = q.replace(/[\s\-\(\)\+]/g, '');
    const results: CompanySearchResult[] = [];

    for (const c of activeComps) {
      const name = (c.display_name || c.canonical_name || c.legal_name || c.name || '').toLowerCase();
      const aliases = (c.aliases || []).join(' ').toLowerCase();
      const city = (c.city || '').toLowerCase();
      const compPhones = (c.general_phone || '') + ' ' + (Array.isArray(c.phones) ? c.phones.map((p: any) => p.number || '').join(' ') : '');
      const compPhonesClean = compPhones.replace(/[\s\-\(\)\+]/g, '');

      const nameMatch = name.includes(q);
      const aliasMatch = aliases.includes(q);
      const cityMatch = city.includes(q);
      const phoneMatch = compPhones.toLowerCase().includes(q) || (cleanQ.length >= 3 && compPhonesClean.includes(cleanQ));

      // Check contacts of this company with context-aware match tracking
      const compContacts = contactsByCompany.get(c.id) || [];
      let matchedCt: Contact | undefined;
      let matchedSnippet: string | undefined;

      for (const ct of compContacts) {
        const ctName = (ct.full_name || '').trim();
        const ctDesig = (ct.designation || '').trim();
        const ctEmail = (ct.email || '').trim();
        const ctEmails = getContactEmails(ct);
        const ctPhones = getContactPhones(ct);

        // 1. Check contact email
        let matchingEmail = '';
        if (ctEmail && ctEmail.toLowerCase().includes(q)) {
          matchingEmail = ctEmail;
        } else {
          const foundEmail = ctEmails.find((e) => (e.email || (e as any).value || '').toLowerCase().includes(q));
          if (foundEmail) {
            matchingEmail = foundEmail.email || (foundEmail as any).value || '';
          }
        }

        // 2. Check contact phone
        let matchingPhone = '';
        let matchingPhoneLabel = '';
        for (const p of ctPhones) {
          const pNum = p.number || (p as any).value || '';
          const pDigits = pNum.replace(/[\s\-\(\)\+]/g, '');
          if (pNum.toLowerCase().includes(q) || (cleanQ.length >= 3 && pDigits.includes(cleanQ))) {
            matchingPhone = pNum;
            matchingPhoneLabel = p.label || 'Phone';
            break;
          }
        }
        if (!matchingPhone && ct.mobile) {
          const mobDigits = ct.mobile.replace(/[\s\-\(\)\+]/g, '');
          if (ct.mobile.toLowerCase().includes(q) || (cleanQ.length >= 3 && mobDigits.includes(cleanQ))) {
            matchingPhone = ct.mobile;
            matchingPhoneLabel = 'Mobile';
          }
        }
        if (!matchingPhone && ct.landline) {
          const llDigits = ct.landline.replace(/[\s\-\(\)\+]/g, '');
          if (ct.landline.toLowerCase().includes(q) || (cleanQ.length >= 3 && llDigits.includes(cleanQ))) {
            matchingPhone = ct.landline;
            matchingPhoneLabel = 'Landline';
          }
        }

        // 3. Check designation / role
        const desigMatch = Boolean(ctDesig && ctDesig.toLowerCase().includes(q));

        // 4. Check contact name
        const contactNameMatch = Boolean(ctName && ctName.toLowerCase().includes(q));

        if (matchingEmail) {
          matchedCt = ct;
          matchedSnippet = `(Email: ${matchingEmail})`;
          break;
        } else if (matchingPhone) {
          matchedCt = ct;
          matchedSnippet = `(${matchingPhoneLabel || 'Phone'}: ${matchingPhone})`;
          break;
        } else if (desigMatch) {
          matchedCt = ct;
          matchedSnippet = `(Role: ${ctDesig})`;
          break;
        } else if (contactNameMatch) {
          matchedCt = ct;
          matchedSnippet = `(${ctDesig || 'Contact'})`;
          break;
        }
      }

      if (nameMatch || aliasMatch || cityMatch || phoneMatch || matchedCt) {
        results.push({
          company: c,
          matchedContact: matchedCt,
          contactMatchSnippet: matchedSnippet
        });
      }
    }

    // Pin internal companies to the top (especially critical when logging internal tasks)
    results.sort((a, b) => {
      const aInt = a.company.isInternalCompany ? 1 : 0;
      const bInt = b.company.isInternalCompany ? 1 : 0;
      if (aInt !== bInt) return bInt - aInt;
      return 0;
    });

    return results.slice(0, 16);
  }, [companies, companySearchQuery, contactsByCompany, channel]);

  const filteredCompanies = useMemo(() => {
    return filteredCompanyResults.map((r) => r.company);
  }, [filteredCompanyResults]);

  const handleSelectCompany = (comp: Company, matchedContact?: Contact) => {
    setSelectedCompanyId(comp.id || '');
    setSelectedCompanyName(comp.display_name || comp.canonical_name);
    setCompanySearchQuery('');
    setIsComboboxOpen(false);
    setValidationError(null);

    // Sync ref immediately to prevent zombie contact wiping effect from triggering
    prevSelectedCompanyIdRef.current = comp.id || '';

    if (matchedContact) {
      setSelectedContactId(matchedContact.id || '');
      setSelectedContactName(matchedContact.full_name || '');
      const phones = getContactPhones(matchedContact);
      const phoneNum = matchedContact.mobile || matchedContact.landline || phones[0]?.number || '';
      setSelectedContactPhone(phoneNum);
      setSelectedContactEmail(matchedContact.email || '');
      setCrmTargetType('contact');
      setIsAddingNewContact(false);
      setIsAddingNewContactPhone(false);
      setIsAddingNewCompanyLine(false);
      setNewContactDesignation('');
    } else {
      setSelectedContactId('');
      setSelectedContactName('');
      setSelectedContactPhone('');
      setSelectedContactEmail('');
      setIsAddingNewContact(false);
      setIsAddingNewContactPhone(false);
      setIsAddingNewCompanyLine(false);
      setNewContactDesignation('');
      setNewPhoneTag('Mobile');
      setNewContactPhoneTag('Mobile');
    }

    setSelectedEnquiryId('');
    setSelectedEnquiryQuoteRef('');
  };

  const selectedContactObj = useMemo(() => {
    if (!selectedContactId) return null;
    return availableCompanyContacts.find((c) => c.id === selectedContactId) || null;
  }, [availableCompanyContacts, selectedContactId]);

  const selectedContactSavedNumbers = useMemo(() => {
    if (!selectedContactObj) return [];
    const list: Array<{ number: string; label: string }> = [];
    const cPhones = getContactPhones(selectedContactObj);
    if (selectedContactObj.mobile) {
      list.push({ number: selectedContactObj.mobile, label: 'Mobile' });
    }
    if (selectedContactObj.landline) {
      list.push({ number: selectedContactObj.landline, label: 'Landline' });
    }
    cPhones.forEach((p) => {
      if (p.number && !list.some((existing) => isSamePhoneNumber(existing.number, p.number))) {
        list.push({ number: p.number, label: p.label || 'Direct' });
      }
    });
    return list;
  }, [selectedContactObj]);

  const handleUpdateCompanyTemperature = async (newTemp: 'Cold' | 'Warm' | 'Hot' | 'DNC') => {
    const targetId = selectedCompanyId || companyId;
    if (!targetId) return;
    const comp = selectedCompanyObj || (companies || []).find((c) => c.id === targetId);
    if (!comp) return;

    const isDnc = newTemp === 'DNC';
    const updatedComp: Company = {
      ...comp,
      temperature: isDnc ? 'DNC' : newTemp,
      is_dnc: isDnc,
      updatedAt: new Date().toISOString()
    };

    if (setCompanies) {
      setCompanies((prev) => prev.map((c) => (c.id === targetId ? updatedComp : c)));
    }
    if (onUpdateCompany) {
      onUpdateCompany(updatedComp);
    }
    await safeSetDoc('companies', targetId, updatedComp);
    await CompanyRepository.saveCompanyLocalOnly(updatedComp);
  };

  const companyMainlines = useMemo(() => {
    if (!selectedCompanyObj) return [];
    const list: Array<{ number: string; label: string }> = [];
    const compPhones = getCompanyPhones(selectedCompanyObj);
    if (selectedCompanyObj.general_phone) {
      list.push({ number: selectedCompanyObj.general_phone, label: 'Main' });
    }
    compPhones.forEach((p) => {
      if (p.number && !list.some((existing) => isSamePhoneNumber(existing.number, p.number))) {
        // Exclude mobile and direct line labels for company mainline
        const lbl = (p.label || '').toLowerCase();
        if (lbl.includes('mobile') || lbl.includes('direct') || lbl.includes('personal')) {
          return;
        }
        list.push({ number: p.number, label: p.label || 'Main' });
      }
    });
    return list;
  }, [selectedCompanyObj]);

  const handleSelectContact = (cId: string) => {
    setSelectedContactId(cId);
    const found = availableCompanyContacts.find((c) => c.id === cId);
    if (found) {
      setSelectedContactName(found.full_name || '');
      const phones = getContactPhones(found);
      const firstPhone = found.mobile || found.landline || phones[0]?.number || '';
      setSelectedContactPhone(firstPhone);
      setSelectedContactEmail(found.email || '');
      setIsAddingNewContactPhone(false);
      setIsAddingNewContact(false);
      setNewContactDesignation('');
    } else {
      setSelectedContactName('');
      setSelectedContactPhone('');
      setSelectedContactEmail('');
      setIsAddingNewContactPhone(false);
      setIsAddingNewContact(false);
      setNewContactDesignation('');
    }
  };

  const availableCompanyEnquiries = useMemo(() => {
    if (!selectedCompanyId) return [];
    return (enquiries || []).filter((e) => e.company_id === selectedCompanyId);
  }, [enquiries, selectedCompanyId]);

  const handleSelectEnquiry = (eId: string) => {
    setSelectedEnquiryId(eId);
    const enq = availableCompanyEnquiries.find((e) => e.id === eId);
    if (enq) {
      setSelectedEnquiryQuoteRef(enq.quote_ref_no || '');
    } else {
      setSelectedEnquiryQuoteRef('');
    }
  };

  const renderPhoneActionButton = (phoneNumber: string) => {
    const trimmed = (phoneNumber || '').trim();
    if (!trimmed) return null;

    const isMsg = isMessageChannel(channel);
    const sanitizedNumber = trimmed.replace(/[^\d+]/g, '');

    const handleAction = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (isMsg) {
        window.open(getWhatsAppUrl(trimmed), '_blank', 'noopener,noreferrer');
      } else {
        window.location.href = `tel:${sanitizedNumber}`;
      }
    };

    return (
      <button
        type="button"
        onClick={handleAction}
        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
        title={isMsg ? `WhatsApp ${trimmed}` : `Call ${trimmed}`}
      >
        {isMsg ? (
          <MessageSquare className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        ) : (
          <Phone className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        )}
        <span>{isMsg ? 'WhatsApp' : 'Call'}</span>
      </button>
    );
  };

  // AI Assist State
  const [isSummarizing, setIsSummarizing] = useState<boolean>(false);
  const [isDraftingWhatsapp, setIsDraftingWhatsapp] = useState<boolean>(false);
  const [whatsappDraft, setWhatsappDraft] = useState<string>('');
  const [showGeminiKeyModal, setShowGeminiKeyModal] = useState<boolean>(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copiedWhatsapp, setCopiedWhatsapp] = useState<boolean>(false);

  // Web Speech API Voice Dictation Setup
  useEffect(() => {
    if (typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      recognitionRef.current = new SpeechRecognition();
      recognitionRef.current.continuous = true;
      recognitionRef.current.interimResults = true;

      recognitionRef.current.onresult = (event: any) => {
        let currentTranscript = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          currentTranscript += event.results[i][0].transcript;
        }
        if (currentTranscript) {
          setNotes((prev) => (prev ? `${prev} ${currentTranscript}` : currentTranscript));
        }
      };

      recognitionRef.current.onerror = (err: any) => {
        console.warn('Speech recognition error:', err);
        setIsListening(false);
      };

      recognitionRef.current.onend = () => {
        setIsListening(false);
      };
    }
  }, []);

  const handleAiAssist = async (action: 'summarize_notes' | 'draft_whatsapp') => {
    if (action === 'summarize_notes') setIsSummarizing(true);
    if (action === 'draft_whatsapp') setIsDraftingWhatsapp(true);
    setAiError(null);

    const assistParams = {
      apiKey: localStorage.getItem('omni_user_gemini_api_key')?.trim() || undefined,
      companyName: selectedCompanyName || companyName || expressCompanyName,
      contactName: selectedContactName || contactName || expressContactName,
      channel,
      outcome,
      purpose,
      notes,
      salespersonName: currentUserInitials
    };

    try {
      const resultText = await quickAssistClientSide(action, assistParams);

      if (action === 'summarize_notes' && resultText) {
        setNotes(resultText);
      } else if (action === 'draft_whatsapp' && resultText) {
        setWhatsappDraft(resultText);
      }
    } catch (err: any) {
      console.error('Error during AI Assist:', err);
      const msg = String(err?.message || '');
      if (msg.includes('GEMINI_API_KEY_MISSING') || msg.includes('QUOTA_OR_KEY_NEEDED') || msg.includes('429')) {
        setAiError('Gemini API key required or quota depleted. Please configure a personal API key.');
        setShowGeminiKeyModal(true);
      } else {
        setAiError(err?.message || 'AI request failed. Please try again.');
      }
    } finally {
      setIsSummarizing(false);
      setIsDraftingWhatsapp(false);
    }
  };

  const handleCopyAndSendWhatsapp = () => {
    if (!whatsappDraft) return;
    navigator.clipboard.writeText(whatsappDraft);
    setCopiedWhatsapp(true);
    setTimeout(() => setCopiedWhatsapp(false), 2500);

    const rawTargetPhone = selectedContactPhone || expressContactPhones[0]?.number || expressCompanyPhones[0]?.number || '';
    const targetUrl = getWhatsAppUrl(rawTargetPhone, whatsappDraft);
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  };

  const toggleListening = () => {
    if (!recognitionRef.current) return;
    if (isListening) {
      recognitionRef.current.stop();
      setIsListening(false);
    } else {
      try {
        recognitionRef.current.start();
        setIsListening(true);
      } catch (err) {
        console.warn('Failed to start recognition:', err);
      }
    }
  };

  const handleReset = () => {
    needsDrawerBaselineCaptureRef.current = true;
    setShowDrawerDiscardConfirm(false);
    setLinkMode('crm');
    setUnlinkedName('');
    setUnlinkedContactInfo('');

    setExpressCompanyName('');
    setExpressCompanyPhones([{ id: makeExpressId('ecp'), label: 'Main', number: '' }]);
    setExpressCompanyEmails([{ id: makeExpressId('ece'), label: 'Main', email: '' }]);
    setExpressCompanyLinks([{ id: makeExpressId('ecl'), label: 'Website', url: '' }]);
    setExpressContactName('');
    setExpressContactRole('');
    setExpressContactPhones([{ id: makeExpressId('ctp'), label: 'Direct Line', number: '' }]);
    setExpressContactEmails([{ id: makeExpressId('cte'), label: 'Direct', email: '' }]);

    setChannel('Call');
    setOutcome('');
    setStatus('Completed');
    setPurpose('Discovery / Qualification');
    setNotes('');
    setActivityDate(new Date().toISOString().slice(0, 16));
    setFollowupDate('');
    setIsDnc(false);
    setActiveChipId(null);
    setWhatsappDraft('');
    setAiError(null);
    setValidationError(null);
    setCompanySearchQuery('');
    setIsComboboxOpen(false);

    setSelectedCompanyId(companyId || '');
    setSelectedCompanyName(companyName || '');
    setSelectedContactId(contactId || '');
    setSelectedContactName(contactName || '');
    setSelectedContactPhone(contactPhone || '');
    setSelectedEnquiryId(enquiryId || '');
    setSelectedEnquiryQuoteRef('');
    setIsAddingNewContact(false);
    setIsAddingNewContactPhone(false);
    setIsAddingNewCompanyLine(false);
    setNewContactDesignation('');
    setNewPhoneTag('Mobile');
    setNewContactPhoneTag('Mobile');
    setInternalTitle('');
    setInternalCategory('Development');
    setInternalRequester('Self');
    setInternalDurationMinutes(30);
    setInternalDeliverableUrl('');

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    // Direct Bypass & Save for Internal Ops Mode
    if (isInternalOps) {
      if (!internalTitle.trim()) {
        setValidationError('Task Summary / Title is required for internal operations.');
        return;
      }
      setValidationError(null);
      setIsSubmitting(true);
      try {
        const nowIso = new Date().toISOString();
        const activityIsoDate = activityDate ? new Date(activityDate).toISOString() : nowIso;
        const userUid = currentUserUid || user?.uid || '';
        const userName = currentUserName || user?.full_name || user?.username || user?.email || currentUserInitials || 'System';
        const logEntryId = (existingLog && existingLog.id) || (logToEdit && logToEdit.id) || `ops_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        const cleanedNotes = cleanNotePrefix(notes);
        const opsEntry: CallLogEntry = {
          id: logEntryId,
          workspace_id: activeWorkspaceId,
          date: activityIsoDate,
          status: 'Completed',
          channel: 'Internal Task',
          isInternalOps: true,
          company_name: 'Internal / Operations',
          title: internalTitle.trim(),
          internalCategory,
          requester: internalRequester,
          durationMinutes: Number(internalDurationMinutes) || 0,
          deliverableUrl: internalDeliverableUrl.trim() || undefined,
          requirement_notes: cleanedNotes || undefined,
          notes: cleanedNotes || undefined,
          logged_by: userName,
          sales_person: userName,
          sales_person_id: currentSalespersonId || userUid || undefined,
          handled_by_team_member_name: userName,
          handled_by_salesperson_id: currentSalespersonId || userUid || undefined,
          interaction_type: undefined,
          createdAt: existingLog?.createdAt || logToEdit?.createdAt || nowIso,
          updatedAt: nowIso
        };

        await CallLogRepository.logInternalOps(opsEntry);

        if (setCallLogs) {
          setCallLogs((prev) => {
            const idx = prev.findIndex((l) => l.id === opsEntry.id);
            if (idx >= 0) {
              const cp = [...prev];
              cp[idx] = opsEntry;
              return cp;
            }
            return [opsEntry, ...prev];
          });
        }

        if (onSave) onSave(opsEntry);
        if (onUpdate && (existingLog || logToEdit)) onUpdate(opsEntry);
        onSaveSuccess();
        handleReset();
        onClose();
      } catch (err: any) {
        console.error('Failed to save internal ops task:', err);
        const errMsg = err?.message || 'Failed to save internal operations task.';
        setValidationError(errMsg);
        triggerToast?.(errMsg, 'error');
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (linkMode === 'crm') {
      if (!selectedCompanyId) {
        setValidationError('Please select a company or CRM contact before saving an activity.');
        return;
      }
      const hasContactSelection = Boolean(selectedContactId || selectedContactName);
      if (!hasContactSelection && !selectedCompanyName) {
        setValidationError('Lead required: Please select a CRM Contact or enter an Unsaved Lead Name before scheduling or saving.');
        return;
      }
    } else {
      // Express / Unsaved Lead Validation
      const hasCompName = Boolean(expressCompanyName.trim());
      const hasContactName = Boolean(expressContactName.trim());
      const hasCompPhone = expressCompanyPhones.some((p) => p.number.trim() !== '');
      const hasCompEmail = expressCompanyEmails.some((e) => e.email.trim() !== '');
      const hasContactPhone = expressContactPhones.some((p) => p.number.trim() !== '');
      const hasContactEmail = expressContactEmails.some((e) => e.email.trim() !== '');
      const hasLegacy = Boolean(unlinkedName.trim() || unlinkedContactInfo.trim());

      if (!hasCompName && !hasContactName && !hasCompPhone && !hasCompEmail && !hasContactPhone && !hasContactEmail && !hasLegacy) {
        setValidationError('Lead required: Please enter Company Name, Contact Person Name, or Phone/Email before saving.');
        return;
      }
    }

    const isInternalTask = isInternalTaskChannel(channel);
    const normChan = channel.toLowerCase();
    const isAsyncChannel = !!normChan.match(/email|message|whatsapp|sms/);
    const isOutcomeRequired = !isAsyncChannel && !isInternalTask;

    if (isCompletedState && isOutcomeRequired && (!outcome || !outcome.trim())) {
      setValidationError('Please select an outcome for this completed activity.');
      return;
    }

    setValidationError(null);

    setIsSubmitting(true);
    try {
      const nowIso = new Date().toISOString();
      const interactionTypeMap: Record<string, 'call' | 'email' | 'message'> = {
        Call: 'call',
        'Phone Call': 'call',
        WhatsApp: 'message',
        Message: 'message',
        'Message (WhatsApp/SMS)': 'message',
        Email: 'email',
        Meeting: 'call',
        'Meeting (Virtual/In-Person)': 'call',
        'Site Visit': 'call',
        'Internal Task / Admin': 'call',
        Task: 'call',
        internal_task: 'call'
      };

      const isInvalidNumberCall =
        isPhoneChannel(channel) &&
        (status === 'Invalid Number' ||
         status === 'Dead / Invalid Number' ||
         status?.toLowerCase().includes('invalid number') ||
         status?.toLowerCase() === 'invalid' ||
         outcome === 'Dead / Invalid Number' ||
         outcome === 'Wrong Number / Invalid' ||
         outcome?.toLowerCase().includes('invalid number') ||
         outcome?.toLowerCase().includes('invalid'));

      const isDncOptOut =
        !isInvalidNumberCall &&
        (isDnc ||
        status === ('dnc_opt_out' as any) ||
        outcome === 'dnc_opt_out' ||
        (Boolean(outcome) && (
          outcome.toLowerCase().includes('dnc') ||
          outcome.toLowerCase().includes('opt-out') ||
          outcome.toLowerCase().includes('opt_out')
        )));

      const userUid = currentUserUid || user?.uid || '';
      const userName = currentUserName || user?.full_name || user?.username || user?.email || currentUserInitials || 'System';

      const activityIsoDate = activityDate ? new Date(activityDate).toISOString() : nowIso;
      const followupIsoDate = followupDate ? new Date(followupDate).toISOString() : undefined;

      if (!activeWorkspaceId) {
        setIsSubmitting(false);
        throw new Error("Critical Error: Active workspace context lost. Cannot save record.");
      }

      // --- Seamless Auto-CRM Generation & Linking Logic ---
      let resolvedCompanyId: string | undefined = undefined;
      let resolvedCompanyName: string | undefined = undefined;
      let resolvedContactId: string | undefined = undefined;
      let resolvedContactName: string | undefined = undefined;
      let resolvedContactPhone: string | undefined = undefined;
      let resolvedContactEmail: string | undefined = undefined;
      let resolvedUnlinkedName: string | undefined = undefined;
      let resolvedUnlinkedInfo: string | undefined = undefined;

      if (linkMode === 'crm') {
        resolvedCompanyId = selectedCompanyId || undefined;
        resolvedCompanyName = selectedCompanyName || undefined;

        if (crmTargetType === 'company_mainline') {
          // Strict decoupling: bypass contact creation / updating entirely
          resolvedContactId = undefined;
          resolvedContactName = undefined;
          resolvedContactPhone = selectedContactPhone ? selectedContactPhone.trim() : undefined;

          if (selectedCompanyId) {
            let targetComp = companies.find((c) => c.id === selectedCompanyId);
            if (targetComp) {
              let compUpdated = false;
              let updatedComp = { ...targetComp };

              // 1. Append/enrich phone on company
              if (selectedContactPhone && selectedContactPhone.trim()) {
                const phoneTrim = selectedContactPhone.trim();
                if (!updatedComp.general_phone) {
                  updatedComp.general_phone = phoneTrim;
                  compUpdated = true;
                }
                const existingPhones = getCompanyPhones(targetComp);
                if (!existingPhones.some((p) => isSamePhoneNumber(p.number || p.value, phoneTrim))) {
                  const tagLabel = mainlineTag.trim() || 'Main';
                  const newPhoneObj = {
                    id: `phone_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                    label: tagLabel,
                    number: phoneTrim,
                    value: phoneTrim
                  };
                  updatedComp.phones = [...(updatedComp.phones || []), newPhoneObj];
                  updatedComp.general_phones = [...(updatedComp.general_phones || []), newPhoneObj];
                  compUpdated = true;
                }
              }

              // 2. Append/enrich email on company
              if (selectedContactEmail && selectedContactEmail.trim()) {
                const emailTrim = selectedContactEmail.trim().toLowerCase();
                if (!updatedComp.general_email) {
                  updatedComp.general_email = emailTrim;
                  compUpdated = true;
                }
                const existingEmails = getCompanyEmails(targetComp);
                if (!existingEmails.some((e) => (e.email || e.value || '').toLowerCase() === emailTrim)) {
                  const newEmailObj = {
                    id: `email_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                    label: 'Main',
                    email: selectedContactEmail.trim(),
                    value: selectedContactEmail.trim()
                  };
                  updatedComp.emails = [...(updatedComp.emails || []), newEmailObj];
                  updatedComp.general_emails = [...(updatedComp.general_emails || []), newEmailObj];
                  compUpdated = true;
                }
              }

              if (isInvalidNumberCall && selectedContactPhone && selectedContactPhone.trim()) {
                const phoneTrim = selectedContactPhone.trim();
                updatedComp.restricted_lines = {
                  ...(updatedComp.restricted_lines || {}),
                  [phoneTrim]: 'Invalid'
                };
                compUpdated = true;
              }

              if (compUpdated) {
                updatedComp.updatedAt = nowIso;
                await safeSetDoc('companies', selectedCompanyId, updatedComp);
                await CompanyRepository.saveCompanyLocalOnly(updatedComp);
                if (setCompanies) {
                  setCompanies((prev) => prev.map((c) => (c.id === selectedCompanyId ? updatedComp : c)));
                }
                if (onUpdateCompany) {
                  onUpdateCompany(updatedComp);
                }
              }
            }
          }
        } else {
          // crmTargetType === 'contact'
          resolvedContactId = selectedContactId || undefined;
          resolvedContactName = selectedContactName || undefined;
          resolvedContactPhone = selectedContactPhone || undefined;

          // Auto-append new contact/phone/email to master company if provided
          if (selectedCompanyId) {
            let targetComp = companies.find((c) => c.id === selectedCompanyId);
            if (targetComp) {
              let compUpdated = false;
              let updatedComp = { ...targetComp };

              // 1. Append phone if new
              if (selectedContactPhone && selectedContactPhone.trim()) {
                const phoneTrim = selectedContactPhone.trim();
                const existingPhones = getCompanyPhones(targetComp);
                if (!existingPhones.some((p) => isSamePhoneNumber(p.number || p.value, phoneTrim))) {
                  const tagLabel = isAddingNewCompanyLine ? (mainlineTag.trim() || 'Main') : 'Direct Line';
                  const newPhoneObj = {
                    id: `phone_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                    label: tagLabel,
                    number: phoneTrim,
                    value: phoneTrim
                  };
                  updatedComp.phones = [...(updatedComp.phones || []), newPhoneObj];
                  updatedComp.general_phones = [...(updatedComp.general_phones || []), newPhoneObj];
                  compUpdated = true;
                }
              }

              // 2. Append email if new
              if (selectedContactEmail && selectedContactEmail.trim()) {
                const emailTrim = selectedContactEmail.trim().toLowerCase();
                const existingEmails = getCompanyEmails(targetComp);
                if (!existingEmails.some((e) => (e.email || e.value || '').toLowerCase() === emailTrim)) {
                  const newEmailObj = {
                    id: `email_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                    label: 'Direct',
                    email: selectedContactEmail.trim(),
                    value: selectedContactEmail.trim()
                  };
                  updatedComp.emails = [...(updatedComp.emails || []), newEmailObj];
                  updatedComp.general_emails = [...(updatedComp.general_emails || []), newEmailObj];
                  compUpdated = true;
                }
              }

              if (isInvalidNumberCall && selectedContactPhone && selectedContactPhone.trim()) {
                const phoneTrim = selectedContactPhone.trim();
                updatedComp.restricted_lines = {
                  ...(updatedComp.restricted_lines || {}),
                  [phoneTrim]: 'Invalid'
                };
                compUpdated = true;
              }

              if (compUpdated) {
                updatedComp.updatedAt = nowIso;
                await safeSetDoc('companies', selectedCompanyId, updatedComp);
                await CompanyRepository.saveCompanyLocalOnly(updatedComp);
                if (setCompanies) {
                  setCompanies((prev) => prev.map((c) => (c.id === selectedCompanyId ? updatedComp : c)));
                }
                if (onUpdateCompany) {
                  onUpdateCompany(updatedComp);
                }
              }

              // 3. Append contact person or upstream sync to existing contact
              const hasContactInput = Boolean(
                selectedContactId ||
                isAddingNewContact ||
                (selectedContactName && selectedContactName.trim())
              );

              if (hasContactInput) {
                const contactTrim = (selectedContactName || '').trim();
                const newPhone = (selectedContactPhone || '').trim();

                // Check if the selected contact is a team member (salesperson)
                const isTeamMemberContact = Boolean(
                  (selectedContactId && selectedContactId.startsWith('ct_sp_')) ||
                  (salespersons && salespersons.some((sp) => `ct_sp_${sp.id}` === selectedContactId || sp.id === selectedContactId))
                );

                if (isTeamMemberContact) {
                  const spObj = salespersons?.find((sp) => `ct_sp_${sp.id}` === selectedContactId || sp.id === selectedContactId);
                  resolvedContactId = selectedContactId;
                  resolvedContactName = contactTrim || spObj?.full_name || spObj?.name || 'Team Member';
                  resolvedContactPhone = newPhone || spObj?.phone || spObj?.mobile || '';
                  resolvedContactEmail = (selectedContactEmail || '').trim() || spObj?.email || '';
                  // Pure reference linkage: NEVER mutate contacts collection for team members
                } else {
                  // Determine if this is an existing contact or a brand new contact
                  let existingContact: Contact | null = null;
                  if (selectedContactId) {
                    const localContacts = await CompanyRepository.getContactsLocal();
                    existingContact = localContacts.find((ct) => ct.id === selectedContactId) ||
                      (contacts || []).find((ct) => ct.id === selectedContactId) || null;
                  } else if (!isAddingNewContact && contactTrim) {
                    const localContacts = await CompanyRepository.getContactsLocal();
                    existingContact = localContacts.find(
                      (ct) => (ct.company_id === selectedCompanyId || (ct as any).company_ids?.includes(selectedCompanyId)) &&
                              (ct.full_name || '').toLowerCase() === contactTrim.toLowerCase()
                    ) || (contacts || []).find(
                      (ct) => (ct.company_id === selectedCompanyId || (ct as any).company_ids?.includes(selectedCompanyId)) &&
                              (ct.full_name || '').toLowerCase() === contactTrim.toLowerCase()
                    ) || null;
                  }

                  if (!existingContact && isAddingNewContact) {
                    // SCENARIO A: Brand New Contact Creation (ONLY when user explicitly toggled isAddingNewContact)
                    const newContactId = `cont_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
                    const isInvalid = isInvalidNumberCall || status === 'Invalid Number';
                    const initialPhoneObj = newPhone ? [{
                      id: `phone_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                      number: newPhone,
                      value: newPhone,
                      tag: newPhoneTag || 'Mobile',
                      label: newPhoneTag || 'Mobile',
                      isInvalid: isInvalid,
                      is_invalid: isInvalid
                    }] : [];

                    const newContact: Contact = {
                      id: newContactId,
                      company_id: selectedCompanyId,
                      workspace_id: activeWorkspaceId,
                      full_name: contactTrim || `${targetComp.display_name || targetComp.canonical_name} Representative`,
                      designation: newContactDesignation.trim() ? newContactDesignation.trim() : undefined,
                      mobile: newPhone,
                      phone: newPhone,
                      phones: initialPhoneObj,
                      email: selectedContactEmail ? selectedContactEmail.trim() : '',
                      emails: selectedContactEmail ? [{ id: `email_${Date.now()}`, label: 'Direct', email: selectedContactEmail.trim() }] : [],
                      is_primary: false,
                      is_dnc: isDnc || isDncOptOut,
                      dnc: isDnc || isDncOptOut,
                      ...(isDnc || isDncOptOut ? { dnc_reason: 'Opt-Out from Activity Log' } : {}),
                      createdAt: nowIso,
                      updatedAt: nowIso,
                      ...(isInvalid && newPhone ? {
                        restricted_lines: { [newPhone]: 'Invalid' }
                      } : {})
                    };

                    await safeSetDoc('contacts', newContactId, newContact);
                    await CompanyRepository.saveContactLocalOnly(newContact);
                    resolvedContactId = newContactId;
                    resolvedContactName = newContact.full_name;
                    resolvedContactPhone = newPhone;

                    if (setContacts) {
                      setContacts((prev) => [newContact, ...prev.filter((c) => c.id !== newContactId)]);
                    }
                    if (onUpdateContact) {
                      onUpdateContact(newContact);
                    }
                  } else if (existingContact) {
                    // SCENARIO B & C: Existing Contact (Pure Reference Linkage)
                    // CRITICAL: Activity metadata must NEVER mutate underlying contact profile details (designation, role, title, department)
                    let updatedCt: Contact = { ...existingContact };
                    let ctChanged = false;
                    const isInvalid = isInvalidNumberCall || status === 'Invalid Number';

                    if (isAddingNewContactPhone) {
                      // Scenario B: Append new manual phone number if explicitly requested
                      if (newPhone) {
                        const existingPhones = getContactPhones(updatedCt);
                        const exists = existingPhones.some((p) => isSamePhoneNumber(p.number || p.value, newPhone));
                        if (!exists) {
                          const newPhoneObj = {
                            id: `phone_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                            number: newPhone,
                            value: newPhone,
                            tag: newPhoneTag || 'Mobile',
                            label: newPhoneTag || 'Mobile',
                            isInvalid: isInvalid,
                            is_invalid: isInvalid
                          };
                          updatedCt.phones = [...(updatedCt.phones || []), newPhoneObj];
                          if (!updatedCt.mobile) updatedCt.mobile = newPhone;
                          ctChanged = true;
                        } else {
                          if (isInvalid) {
                            updatedCt.phones = (updatedCt.phones || []).map((p: any) => {
                              if (isSamePhoneNumber(p.number || p.value, newPhone)) {
                                return { ...p, isInvalid: true, is_invalid: true };
                              }
                              return p;
                            });
                            ctChanged = true;
                          }
                        }
                      }
                    } else {
                      // Scenario C: Using an existing number
                      if (isInvalid && newPhone) {
                        let matchedInArray = false;
                        if (updatedCt.phones && updatedCt.phones.length > 0) {
                          updatedCt.phones = updatedCt.phones.map((p: any) => {
                            if (isSamePhoneNumber(p.number || p.value, newPhone)) {
                              matchedInArray = true;
                              return { ...p, isInvalid: true, is_invalid: true };
                            }
                            return p;
                          });
                          ctChanged = true;
                        }
                        if (!matchedInArray && (isSamePhoneNumber(updatedCt.mobile, newPhone) || isSamePhoneNumber(updatedCt.landline, newPhone))) {
                          updatedCt.phones = [
                            ...(updatedCt.phones || []),
                            {
                              id: `phone_${Date.now()}`,
                              number: newPhone,
                              value: newPhone,
                              tag: 'Mobile',
                              label: 'Mobile',
                              isInvalid: true,
                              is_invalid: true
                            }
                          ];
                          ctChanged = true;
                        }
                      }
                    }

                    // Restricted lines sync for invalid number
                    if (isInvalid && newPhone) {
                      updatedCt.restricted_lines = {
                        ...(updatedCt.restricted_lines || {}),
                        [newPhone]: 'Invalid'
                      };
                      ctChanged = true;
                    }

                    // DNC CHECK: Regardless of whether the phone is new or existing
                    if (isDnc || isDncOptOut) {
                      updatedCt.is_dnc = true;
                      updatedCt.dnc = true;
                      updatedCt.dnc_reason = updatedCt.dnc_reason || 'Opt-Out from Activity Log';
                      ctChanged = true;
                    }

                    // CRITICAL: We DO NOT mutate designation, role, or title here.
                    // Activity metadata strictly belongs to the activity log payload!

                    // Upstream sync to database ONLY if phone/DNC actually changed
                    if (ctChanged) {
                      updatedCt.updatedAt = nowIso;
                      await safeSetDoc('contacts', updatedCt.id!, updatedCt);
                      await CompanyRepository.saveContactLocalOnly(updatedCt);
                      if (setContacts) {
                        setContacts((prev) => prev.map((c) => (c.id === updatedCt.id ? updatedCt : c)));
                      }
                      if (onUpdateContact) {
                        onUpdateContact(updatedCt);
                      }
                    }

                    resolvedContactId = updatedCt.id;
                    resolvedContactName = updatedCt.full_name;
                    resolvedContactPhone = newPhone || updatedCt.mobile || (updatedCt.phones && updatedCt.phones[0]?.number);
                  } else {
                    // Contact not in database and user did not toggle isAddingNewContact
                    resolvedContactId = undefined;
                    resolvedContactName = contactTrim || undefined;
                    resolvedContactPhone = newPhone || undefined;
                    resolvedContactEmail = selectedContactEmail ? selectedContactEmail.trim() : undefined;
                  }
                }
              }
            }
          }
        }
      } else {
        const compName = expressCompanyName.trim();
        const validCompPhones = expressCompanyPhones.filter((p) => p.number.trim() !== '');
        const validCompEmails = expressCompanyEmails.filter((e) => e.email.trim() !== '');
        const validCompLinks = expressCompanyLinks.filter((l) => l.url.trim() !== '');

        const cName = expressContactName.trim();
        const cRole = expressContactRole.trim();
        const validContactPhones = expressContactPhones.filter((p) => p.number.trim() !== '');
        const validContactEmails = expressContactEmails.filter((e) => e.email.trim() !== '');

        // Determine dialed phone based on explicit primaryDialedPhoneId selection
        const allPhones = [...expressCompanyPhones, ...expressContactPhones];
        const selectedDialedObj = allPhones.find((p) => p.id === primaryDialedPhoneId && p.number.trim());

        // Strictly isolate company payload from contact person payload
        const primaryCompPhone = validCompPhones[0]?.number.trim() || '';
        const primaryCompEmail = validCompEmails[0]?.email.trim() || '';

        const primaryContactPhone = validContactPhones[0]?.number.trim() || '';
        const primaryContactEmail = validContactEmails[0]?.email.trim() || '';

        const dialedPhone = selectedDialedObj
          ? selectedDialedObj.number.trim()
          : primaryContactPhone || primaryCompPhone;

        if (compName) {
          // 1. Check or Create Company
          let targetComp: Company | null = null;
          const dupMatch = findDuplicateCompany(compName, companies);
          if (dupMatch) {
            targetComp = dupMatch.match;
          } else {
            targetComp = companies.find(
              (c) => (c.display_name || c.canonical_name || '').toLowerCase() === compName.toLowerCase()
            ) || null;
          }

          let targetCompId = targetComp?.id;

          if (!targetComp) {
            targetCompId = `comp_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
            const newComp: Company = {
              id: targetCompId,
              workspace_id: activeWorkspaceId,
              canonical_name: compName,
              display_name: compName,
              legal_suffix: expressLegalSuffix || 'None / To Be Added Later',
              aliases: [],
              country: expressCountry || 'United Arab Emirates',
              city: expressCity || 'Dubai',
              general_phone: primaryCompPhone,
              general_email: primaryCompEmail,
              phones: validCompPhones.map((p) => ({ id: p.id, label: p.label || 'Main', number: p.number.trim() })),
              emails: validCompEmails.map((e) => ({ id: e.id, label: e.label || 'Main', email: e.email.trim() })),
              links: validCompLinks.map(l => ({ id: l.id, label: l.label || 'Website', url: l.url.trim() })),
              industry_parent: expressIndustryParent || undefined,
              business_type_raw: expressIndustryType.trim() || undefined,
              industry: expressIndustryType.trim() || undefined,
              industry_type: expressIndustryType.trim() || undefined,
              relationship: expressRelationship || 'Prospect',
              temperature: expressTemperature || 'Cold',
              createdAt: nowIso,
              updatedAt: nowIso
            };

            if (isInvalidNumberCall && dialedPhone) {
              newComp.restricted_lines = {
                ...(newComp.restricted_lines || {}),
                [dialedPhone]: 'Invalid'
              };
            }

            await safeSetDoc('companies', targetCompId, newComp);
            await CompanyRepository.saveCompanyLocalOnly(newComp);
            targetComp = newComp;

            if (setCompanies) {
              setCompanies((prev) => [newComp, ...prev.filter((c) => c.id !== targetCompId)]);
            }
            if (onUpdateCompany) {
              onUpdateCompany(newComp);
            }
          } else {
            // Existing company found: auto-enrich phones/emails even if Contact Person is left blank
            const allPhonesToAppend = [
              ...validCompPhones.map((p) => ({ id: p.id, label: p.label || 'Main', number: p.number.trim() })),
              ...validContactPhones.map((p) => ({ id: p.id, label: p.label || 'Direct', number: p.number.trim() }))
            ];
            const allEmailsToAppend = [
              ...validCompEmails.map((e) => ({ id: e.id, label: e.label || 'Main', email: e.email.trim() })),
              ...validContactEmails.map((e) => ({ id: e.id, label: e.label || 'Direct', email: e.email.trim() }))
            ];

            const enrichedComp = await CompanyRepository.appendPhonesAndEmails(
              targetCompId!,
              allPhonesToAppend,
              allEmailsToAppend
            );
            if (enrichedComp) {
              const newLinksToAppend = validCompLinks.filter(vl => !(enrichedComp.links || []).some(el => el.url === vl.url.trim()));
              if (newLinksToAppend.length > 0) {
                enrichedComp.links = [...(enrichedComp.links || []), ...newLinksToAppend.map(l => ({ id: l.id, label: l.label || 'Website', url: l.url.trim() }))];
              }
              if (expressRelationship || expressTemperature) {
                enrichedComp.relationship = expressRelationship || enrichedComp.relationship || 'Prospect';
                enrichedComp.temperature = expressTemperature || enrichedComp.temperature || 'Cold';
              }
              if (isInvalidNumberCall && dialedPhone) {
                enrichedComp.restricted_lines = {
                  ...(enrichedComp.restricted_lines || {}),
                  [dialedPhone]: 'Invalid'
                };
              }
              await CompanyRepository.saveCompany(enrichedComp);
              targetComp = enrichedComp;

              if (setCompanies) {
                setCompanies((prev) => prev.map((c) => (c.id === targetCompId ? enrichedComp : c)));
              }
              if (onUpdateCompany) {
                onUpdateCompany(enrichedComp);
              }
            }
          }

          resolvedCompanyId = targetCompId;
          resolvedCompanyName = compName;

          // 2. Nest/Create Contact Person if provided
          if (cName || validContactPhones.length > 0 || validContactEmails.length > 0) {
            const contactFullName = cName || `${compName} Representative`;
            let targetContact: Contact | null = null;

            if (contacts && contacts.length > 0) {
              targetContact = contacts.find(
                (ct) => ct.company_id === targetCompId && (ct.full_name || '').toLowerCase() === contactFullName.toLowerCase()
              ) || null;
            }

            let targetContactId = targetContact?.id;

            if (!targetContact) {
              targetContactId = `cont_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
              const newContact: Contact = {
                id: targetContactId,
                workspace_id: activeWorkspaceId,
                company_id: targetCompId,
                full_name: contactFullName,
                designation: cRole || undefined,
                mobile: primaryContactPhone,
                email: primaryContactEmail,
                phones: validContactPhones.map((p) => ({
                  id: p.id,
                  label: p.label || 'Direct Line',
                  tag: p.label || 'Direct Line',
                  number: p.number.trim(),
                  isInvalid: isInvalidNumberCall,
                  is_invalid: isInvalidNumberCall
                })),
                emails: validContactEmails.map((e) => ({ id: e.id, label: e.label || 'Direct', email: e.email.trim() })),
                is_primary: true,
                is_dnc: isDnc || isDncOptOut,
                dnc: isDnc || isDncOptOut,
                ...(isDnc || isDncOptOut ? { dnc_reason: 'Opt-Out from Activity Log' } : {}),
                createdAt: nowIso,
                updatedAt: nowIso,
                ...(isInvalidNumberCall && primaryContactPhone ? {
                  restricted_lines: { [primaryContactPhone]: 'Invalid' }
                } : {})
              };

              await safeSetDoc('contacts', targetContactId, newContact);
              await CompanyRepository.saveContactLocalOnly(newContact);

              if (setContacts) {
                setContacts((prev) => [newContact, ...prev.filter((c) => c.id !== targetContactId)]);
              }
              if (onUpdateContact) {
                onUpdateContact(newContact);
              }
            } else {
              let updatedCt = { ...targetContact };
              let ctChanged = false;

              const existingCPhones = getContactPhones(targetContact);
              validContactPhones.forEach((p) => {
                if (!existingCPhones.some((ep) => isSamePhoneNumber(ep.number || ep.value, p.number))) {
                  const newPhoneObj = {
                    id: p.id,
                    label: p.label || 'Direct Line',
                    tag: p.label || 'Direct Line',
                    number: p.number.trim(),
                    isInvalid: isInvalidNumberCall,
                    is_invalid: isInvalidNumberCall
                  };
                  updatedCt.phones = [...(updatedCt.phones || []), newPhoneObj];
                  ctChanged = true;
                } else if (isInvalidNumberCall) {
                  updatedCt.phones = (updatedCt.phones || []).map((ep: any) => {
                    if (isSamePhoneNumber(ep.number || ep.value, p.number)) {
                      return { ...ep, isInvalid: true, is_invalid: true };
                    }
                    return ep;
                  });
                  ctChanged = true;
                }
              });

              if (isInvalidNumberCall && primaryContactPhone) {
                updatedCt.restricted_lines = {
                  ...(updatedCt.restricted_lines || {}),
                  [primaryContactPhone]: 'Invalid'
                };
                ctChanged = true;
              }

              if (isDnc || isDncOptOut) {
                updatedCt.is_dnc = true;
                updatedCt.dnc = true;
                updatedCt.dnc_reason = updatedCt.dnc_reason || 'Opt-Out from Activity Log';
                ctChanged = true;
              }

              if (ctChanged) {
                updatedCt.updatedAt = nowIso;
                await safeSetDoc('contacts', targetContactId, updatedCt);
                await CompanyRepository.saveContactLocalOnly(updatedCt);

                if (setContacts) {
                  setContacts((prev) => prev.map((c) => (c.id === targetContactId ? updatedCt : c)));
                }
                if (onUpdateContact) {
                  onUpdateContact(updatedCt);
                }
              }
            }

            resolvedContactId = targetContactId;
            resolvedContactName = contactFullName;
            resolvedContactPhone = primaryContactPhone || primaryCompPhone;
          } else {
            resolvedContactPhone = primaryCompPhone;
          }
        } else if (cName) {
          resolvedUnlinkedName = cName;
          resolvedUnlinkedInfo = primaryContactPhone || primaryContactEmail || primaryCompPhone || primaryCompEmail;
        } else {
          // Fall back to standard unlinked log if ONLY phone/email provided
          resolvedUnlinkedName = unlinkedName.trim() || undefined;
          resolvedUnlinkedInfo = primaryCompPhone || primaryCompEmail || primaryContactPhone || primaryContactEmail || unlinkedContactInfo.trim() || undefined;
        }
      }

      // Universal post-resolution auto-flagging for Invalid Number calls
      if (isInvalidNumberCall) {
        const interactionPhone = (resolvedContactPhone || selectedContactPhone || unlinkedContactInfo || '').trim();
        if (interactionPhone) {
          if (resolvedContactId) {
            const targetCt = (contacts || []).find((c) => c.id === resolvedContactId);
            if (targetCt) {
              const currentRestrictions = targetCt.restricted_lines || {};
              if (currentRestrictions[interactionPhone] !== 'Invalid') {
                const updatedCt: Contact = {
                  ...targetCt,
                  restricted_lines: {
                    ...currentRestrictions,
                    [interactionPhone]: 'Invalid'
                  },
                  updatedAt: nowIso
                };
                await safeSetDoc('contacts', resolvedContactId, updatedCt);
                await CompanyRepository.saveContactLocalOnly(updatedCt);
                if (setContacts) {
                  setContacts((prev) => prev.map((c) => (c.id === resolvedContactId ? updatedCt : c)));
                }
                if (onUpdateContact) {
                  onUpdateContact(updatedCt);
                }
              }
            }
          }

          if (resolvedCompanyId) {
            const targetComp = (companies || []).find((c) => c.id === resolvedCompanyId);
            if (targetComp) {
              const currentRestrictions = targetComp.restricted_lines || {};
              if (currentRestrictions[interactionPhone] !== 'Invalid') {
                const updatedComp: Company = {
                  ...targetComp,
                  restricted_lines: {
                    ...currentRestrictions,
                    [interactionPhone]: 'Invalid'
                  },
                  updatedAt: nowIso
                };
                await safeSetDoc('companies', resolvedCompanyId, updatedComp);
                await CompanyRepository.saveCompanyLocalOnly(updatedComp);
                if (setCompanies) {
                  setCompanies((prev) => prev.map((c) => (c.id === resolvedCompanyId ? updatedComp : c)));
                }
                if (onUpdateCompany) {
                  onUpdateCompany(updatedComp);
                }
              }
            }
          }
        }
      }

      const activeLog = existingLog || logToEdit;

      // Flexible dropped calls & status normalization:
      // If the user selects 'Call Dropped' (or outcome is Call Dropped / Disconnected) but clears the follow-up date,
      // save the task status as 'Completed' with outcome 'Call Dropped / Disconnected' and do not generate a follow-up task.
      const isCallDropped = (status === 'Follow-Up Required' || outcome === 'Call Dropped / Disconnected');
      const isDateCleared = !followupDate || followupDate.trim() === '';
      const isCurScheduled = status === 'Scheduled' || status === 'Scheduled / Planned' || status?.toLowerCase().includes('scheduled');

      let finalStatus: CallStatus;
      let finalOutcome = outcome;
      let completedAtIso: string | undefined = undefined;

      if (isCallDropped && isDateCleared) {
        finalStatus = 'Completed';
        finalOutcome = 'Call Dropped / Disconnected';
        completedAtIso = nowIso;
      } else {
        if (!isCurScheduled && (drawerMode === 'execute' || status === 'Completed' || drawerMode !== 'edit')) {
          finalStatus = (status && status !== 'Scheduled / Planned' && status !== 'Scheduled' && !status.toLowerCase().includes('scheduled')) ? status : 'Completed';
          completedAtIso = nowIso;
        } else {
          finalStatus = status || 'Completed';
        }
      }

      // Auto-resolve contact person from dialed/selected phone number if contact is unassigned
      const interactionTargetPhone = (resolvedContactPhone || selectedContactPhone || unlinkedContactInfo || '').trim();
      let resolvedContactDesignation: string | undefined = undefined;
      let effectiveContactEmail = selectedContactEmail;

      if (isContactUnassigned(resolvedContactId, resolvedContactName) && interactionTargetPhone) {
        const autoMatch = resolveContactByPhoneNumber(
          interactionTargetPhone,
          contacts,
          resolvedCompanyId || selectedCompanyId
        );
        if (autoMatch) {
          resolvedContactId = autoMatch.contact_id;
          resolvedContactName = autoMatch.contact_name;
          resolvedContactPhone = interactionTargetPhone;
          resolvedContactDesignation = autoMatch.contact_designation;
          if (!effectiveContactEmail && autoMatch.contact_email) {
            effectiveContactEmail = autoMatch.contact_email;
          }
        }
      }

      // Geography / Region inheritance from target company
      const targetCompanyRecord = resolvedCompanyId
        ? (companies || []).find((c) => c.id === resolvedCompanyId)
        : (selectedCompanyId ? (companies || []).find((c) => c.id === selectedCompanyId) : null);

      const resolvedGeography = resolveGeographyFromCompany(
        targetCompanyRecord,
        activeWorkspace,
        (activeLog as any)?.geography
      );

      const isCompleted = isSuccessStatus(finalStatus || status);

      const payload: Omit<CallLogEntry, 'id'> = {
        workspace_id: activeWorkspaceId,
        date: activityIsoDate,
        status: finalStatus,
        outcome: (isInternalTask || !isCompleted || finalStatus === 'Scheduled / Planned' || finalStatus === 'Scheduled' || isCurScheduled)
          ? undefined
          : (isCallDropped
              ? (finalOutcome || 'Call Dropped / Disconnected')
              : ((channel === 'Email' || isMessageChannel(channel)) && finalStatus === 'Sent'
                  ? 'Message Sent / Awaiting Reply'
                  : (finalStatus === 'Received'
                      ? (finalOutcome || 'Enquiry Received')
                      : (finalStatus === 'Sent'
                          ? (finalOutcome || 'Message Sent / Awaiting Reply')
                          : (finalOutcome || ''))))),
        channel: channel,
        category: isInternalTask ? 'Internal Task / Admin' : (channel || 'General'),
        department: isInternalTask ? 'Administration' : undefined,
        interaction_purpose: isInternalTask ? (purpose || 'Administration') : (purpose || undefined),
        purpose: isInternalTask ? (purpose || 'Administration') : (purpose || undefined),
        geography: resolvedGeography,
        ...(resolvedContactDesignation ? { contact_designation: resolvedContactDesignation, designation: resolvedContactDesignation } : {}),
        requirement_notes: cleanNotePrefix(notes),
        whatsapp_draft: whatsappDraft ? whatsappDraft.trim() : undefined,
        next_followup_date: followupIsoDate,
        followup_intent: followupDate ? (cleanNotePrefix(followupIntent) || undefined) : undefined,
        email_subject: channel === 'Email' ? (emailSubject.trim() || undefined) : undefined,
        email_address: channel === 'Email' ? (effectiveContactEmail.trim() || undefined) : undefined,
        location_or_link: (channel === 'Meeting' || channel === 'Site Visit') ? (locationOrLink.trim() || undefined) : undefined,
        company_id: resolvedCompanyId,
        company_name: resolvedCompanyName,
        contact_id: resolvedContactId,
        contact_name: resolvedContactName,
        contact_phone: resolvedContactPhone,
        unlinked_name: resolvedUnlinkedName,
        unlinked_contact_info: resolvedUnlinkedInfo,
        enquiry_id: linkMode === 'crm' ? (selectedEnquiryId || undefined) : undefined,
        enquiry_quote_ref: linkMode === 'crm' ? (selectedEnquiryQuoteRef || undefined) : undefined,
        logged_by: currentUserInitials || 'System',
        sales_person_id: currentSalespersonId || undefined,
        sales_person: currentUserInitials || undefined,
        handled_by_salesperson_id: currentSalespersonId || undefined,
        handled_by_team_member_name: currentUserInitials || undefined,
        interaction_type: interactionTypeMap[channel] || 'call',
        created_by_uid: userUid,
        created_by_name: userName,
        last_modified_by_uid: userUid,
        last_modified_by_name: userName,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...(completedAtIso && !isCurScheduled ? { completedAt: completedAtIso, completed_at: completedAtIso, executed_at: completedAtIso } : {}),
        ...(isDncOptOut ? { dnc: true, opt_out: true, is_dnc: true } : { dnc: false, opt_out: false, is_dnc: false }) as any
      };

      if (drawerMode === 'execute' && activeLog && activeLog.id) {
        // Track 1: Live Execution Mode
        // 1. Update the existingLog with the active status, outcome, purpose, and notes using snapped activityDate
        const updatedExistingLog: CallLogEntry = {
          ...activeLog,
          ...payload,
          id: activeLog.id,
          date: activityIsoDate,
          status: finalStatus as any,
          outcome: (isInternalTask || !isCompleted || finalStatus === 'Scheduled / Planned' || finalStatus === 'Scheduled')
            ? undefined
            : (isCallDropped
                ? (finalOutcome || 'Call Dropped / Disconnected')
                : ((channel === 'Email' || isMessageChannel(channel)) && finalStatus === 'Sent'
                    ? 'Message Sent / Awaiting Reply'
                    : (finalStatus === 'Received'
                        ? (finalOutcome || 'Enquiry Received')
                        : (finalStatus === 'Sent'
                            ? (finalOutcome || 'Message Sent / Awaiting Reply')
                            : (finalOutcome || outcome || ''))))),
          purpose: isInternalTask ? (purpose || activeLog.purpose || 'Administration') : (purpose || (activeLog.purpose === 'Discovery / Validation' ? 'Discovery / Qualification' : activeLog.purpose) || 'Discovery / Qualification'),
          category: isInternalTask ? 'Internal Task / Admin' : (channel || activeLog.category || 'General'),
          department: isInternalTask ? 'Administration' : (activeLog.department || undefined),
          interaction_purpose: isInternalTask ? (purpose || activeLog.interaction_purpose || 'Administration') : (purpose || activeLog.interaction_purpose || undefined),
          requirement_notes: notes.trim(),
          completed_at: nowIso,
          completedAt: nowIso,
          executed_at: nowIso,
          updatedAt: nowIso,
          last_modified_by_uid: userUid,
          last_modified_by_name: userName
        };

        if (isInternalTask || !isCompleted || finalStatus === 'Scheduled / Planned' || finalStatus === 'Scheduled') {
          delete (updatedExistingLog as any).outcome;
        }

        let spawnedFollowUpLog: CallLogEntry | null = null;
        // The Spawner: IF nextFollowUpDate has a value, explicitly construct a linked scheduled activity log
        if (followupIsoDate && followupIsoDate.trim() !== '') {
          const newFollowUpId = `act_${Date.now()}_fup_${Math.random().toString(36).substring(2, 7)}`;
          spawnedFollowUpLog = {
            id: newFollowUpId,
            workspace_id: activeWorkspaceId || payload.workspace_id || 'ws_default',
            date: followupIsoDate,
            status: 'Scheduled / Planned',
            outcome: isInternalTask ? undefined : 'Follow-Up Scheduled',
            channel: followUpChannel || 'Phone Call',
            category: followUpChannel || 'Phone Call',
            department: isInternalTask ? 'Administration' : undefined,
            interaction_purpose: isInternalTask ? (purpose || 'Administration') : (purpose || 'Follow-up / Check-in'),
            interaction_type: interactionTypeMap[followUpChannel || 'Phone Call'] || 'call',
            purpose: isInternalTask ? (purpose || 'Administration') : (purpose || 'Follow-up / Check-in'),
            requirement_notes: followupIntent.trim() || '',
            followup_intent: followupIntent.trim() || undefined,
            company_id: resolvedCompanyId || activeLog.company_id,
            company_name: resolvedCompanyName || activeLog.company_name,
            contact_id: resolvedContactId || activeLog.contact_id,
            contact_name: resolvedContactName || activeLog.contact_name,
            contact_phone: resolvedContactPhone || activeLog.contact_phone,
            unlinked_name: resolvedUnlinkedName || activeLog.unlinked_name,
            unlinked_contact_info: resolvedUnlinkedInfo || activeLog.unlinked_contact_info,
            enquiry_id: linkMode === 'crm' ? (selectedEnquiryId || activeLog.enquiry_id) : undefined,
            enquiry_quote_ref: linkMode === 'crm' ? (selectedEnquiryQuoteRef || activeLog.enquiry_quote_ref) : undefined,
            logged_by: currentUserInitials || 'System',
            sales_person_id: currentSalespersonId || undefined,
            sales_person: currentUserInitials || undefined,
            handled_by_salesperson_id: currentSalespersonId || undefined,
            handled_by_team_member_name: currentUserInitials || undefined,
            created_by_uid: userUid,
            created_by_name: userName,
            last_modified_by_uid: userUid,
            last_modified_by_name: userName,
            createdAt: nowIso,
            updatedAt: nowIso
          };

          // Explicitly strip any completed markers from spawned follow-up task
          delete (spawnedFollowUpLog as any).completedAt;
          delete (spawnedFollowUpLog as any).completed_at;
          delete (spawnedFollowUpLog as any).executed_at;
          delete (spawnedFollowUpLog as any).completedAtIso;

          if (isInternalTask) {
            delete (spawnedFollowUpLog as any).outcome;
          }
        }

        // Single atomic consolidated write path
        await CallLogRepository.logInteractionWithTask({
          interaction: updatedExistingLog,
          followupTask: spawnedFollowUpLog,
          mode: 'execute'
        });

        if (setCallLogs) {
          setCallLogs((prev) => {
            const updatedList = prev.map((log) => (log.id === activeLog.id ? updatedExistingLog : log));
            if (spawnedFollowUpLog) {
              return [spawnedFollowUpLog, ...updatedList.filter((l) => l.id !== spawnedFollowUpLog!.id)];
            }
            return updatedList;
          });
        }
        if (onSave) {
          onSave(updatedExistingLog, spawnedFollowUpLog || undefined);
        } else if (onUpdate) {
          onUpdate(updatedExistingLog, spawnedFollowUpLog || undefined);
        }
      } else if ((drawerMode === 'edit' || (drawerMode !== 'execute' && activeLog && activeLog.id)) && activeLog && activeLog.id) {
        // Track 2: Edit Mode
        // Standard in-place update on existingLog targeting existing ID without creating a duplicate record.
        const updatedEntry: CallLogEntry = {
          ...activeLog,
          ...payload,
          id: activeLog.id,
          date: activityIsoDate || activeLog.date,
          status: finalStatus as any,
          outcome: (isInternalTask || !isCompleted || finalStatus === 'Scheduled / Planned' || finalStatus === 'Scheduled')
            ? undefined
            : ((channel === 'Email' || isMessageChannel(channel)) && finalStatus === 'Sent'
                ? 'Message Sent / Awaiting Reply'
                : (finalStatus === 'Received'
                    ? (outcome || activeLog.outcome || 'Enquiry Received')
                    : (outcome || activeLog.outcome || undefined))),
          purpose: isInternalTask ? (purpose || activeLog.purpose || 'Administration') : (purpose || activeLog.purpose || undefined),
          category: isInternalTask ? 'Internal Task / Admin' : (channel || activeLog.category || 'General'),
          department: isInternalTask ? 'Administration' : (activeLog.department || undefined),
          interaction_purpose: isInternalTask ? (purpose || activeLog.interaction_purpose || 'Administration') : (purpose || activeLog.interaction_purpose || undefined),
          requirement_notes: notes.trim(),
          updatedAt: nowIso,
          last_modified_by_uid: userUid,
          last_modified_by_name: userName
        };

        if (isInternalTask || !isCompleted || finalStatus === 'Scheduled / Planned' || finalStatus === 'Scheduled') {
          delete (updatedEntry as any).outcome;
        }

        // Dedicated in-place update targeting activity_logs and call_logs
        await CallLogRepository.updateLog(updatedEntry);

        if (setCallLogs) {
          setCallLogs((prev) => prev.map((log) => (log.id === activeLog.id ? updatedEntry : log)));
        }
        if (onUpdate) {
          onUpdate(updatedEntry);
        } else if (onSave) {
          onSave(updatedEntry);
        }
      } else {
        // Track 3: Create Mode (ONLY when there is no existingLog / logToEdit ID)
        const newId = `act_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

        // Check if the activity itself is directly a scheduled task
        if (isCurScheduled) {
          // Exactly ONE scheduled task document is created - no secondary duplicate task
          const scheduledTaskEntry: CallLogEntry = {
            ...payload,
            id: newId,
            date: followupIsoDate || activityIsoDate,
            status: 'Scheduled / Planned',
            outcome: undefined,
            purpose: isInternalTask ? (purpose || 'Administration') : (purpose || 'Follow-up / Check-in'),
            category: isInternalTask ? 'Internal Task / Admin' : (channel || 'General'),
            department: isInternalTask ? 'Administration' : undefined,
            interaction_purpose: isInternalTask ? (purpose || 'Administration') : (purpose || undefined),
            requirement_notes: (notes || followupIntent).trim(),
            followup_intent: followupIntent.trim() || undefined,
            next_followup_date: undefined
          };

          // Strictly strip any completed markers from scheduled task entry
          delete (scheduledTaskEntry as any).completedAt;
          delete (scheduledTaskEntry as any).completed_at;
          delete (scheduledTaskEntry as any).executed_at;
          delete (scheduledTaskEntry as any).completedAtIso;
          delete (scheduledTaskEntry as any).outcome;

          // Single atomic consolidated write path
          await CallLogRepository.logInteractionWithTask({
            interaction: scheduledTaskEntry,
            followupTask: null,
            mode: 'create'
          });

          if (setCallLogs) {
            setCallLogs((prev) => [scheduledTaskEntry, ...prev.filter((log) => log.id !== newId)]);
          }
          if (onSave) {
            onSave(scheduledTaskEntry);
          } else if (onUpdate) {
            onUpdate(scheduledTaskEntry);
          }
        } else {
          // Standard creation of an interaction log (e.g. Completed call/visit/email)
          const newEntry: CallLogEntry = {
            ...payload,
            id: newId
          };

          if (isInternalTask || !isCompleted || finalStatus === 'Scheduled / Planned' || finalStatus === 'Scheduled') {
            delete (newEntry as any).outcome;
          }

          // If a follow-up date was set, spawn exactly ONE linked follow-up task
          let spawnedFollowUpLog: CallLogEntry | null = null;
          if (followupIsoDate && followupIsoDate.trim() !== '') {
            const scheduledLogId = `act_${Date.now()}_fup_${Math.random().toString(36).substring(2, 7)}`;
            spawnedFollowUpLog = {
              ...payload,
              id: scheduledLogId,
              workspace_id: activeWorkspaceId || payload.workspace_id || 'ws_default',
              company_id: resolvedCompanyId || payload.company_id,
              company_name: resolvedCompanyName || payload.company_name,
              date: followupIsoDate,
              status: 'Scheduled / Planned' as CallStatus,
              outcome: isInternalTask ? undefined : 'Follow-Up Scheduled',
              channel: followUpChannel || 'Phone Call',
              category: followUpChannel || 'Phone Call',
              department: isInternalTask ? 'Administration' : payload.department,
              interaction_purpose: isInternalTask ? (purpose || 'Administration') : (purpose || 'Follow-up / Check-in'),
              interaction_type: interactionTypeMap[followUpChannel || 'Phone Call'] || 'call',
              purpose: isInternalTask ? (purpose || 'Administration') : (purpose || 'Follow-up / Check-in'),
              requirement_notes: followupIntent.trim() || '',
              followup_intent: followupIntent.trim() || undefined,
              next_followup_date: undefined,
              createdAt: nowIso,
              updatedAt: nowIso
            };

            // Explicitly strip any completed markers from spawned follow-up task
            delete (spawnedFollowUpLog as any).completedAt;
            delete (spawnedFollowUpLog as any).completed_at;
            delete (spawnedFollowUpLog as any).executed_at;
            delete (spawnedFollowUpLog as any).completedAtIso;

            if (isInternalTask) {
              delete (spawnedFollowUpLog as any).outcome;
            }
          }

          // Single atomic consolidated write path for both interaction and followup task
          await CallLogRepository.logInteractionWithTask({
            interaction: newEntry,
            followupTask: spawnedFollowUpLog,
            mode: 'create'
          });

          if (setCallLogs) {
            setCallLogs((prev) => {
              const list = [newEntry, ...prev.filter((log) => log.id !== newId)];
              if (spawnedFollowUpLog) {
                return [spawnedFollowUpLog, ...list.filter((l) => l.id !== spawnedFollowUpLog!.id)];
              }
              return list;
            });
          }
          if (onSave) {
            onSave(newEntry, spawnedFollowUpLog || undefined);
          } else if (onUpdate) {
            onUpdate(newEntry, spawnedFollowUpLog || undefined);
          }
        }
      }

      // Auto-DNC Suppression Trigger
      if (isDncOptOut) {
        if (resolvedContactId && !resolvedContactId.startsWith('ct_sp_')) {
          await safeUpdateDoc('contacts', resolvedContactId, {
            is_dnc: true,
            dnc_reason: 'Opt-Out from Activity Log',
            last_modified_by_uid: userUid,
            last_modified_by_name: userName,
            updatedAt: nowIso
          });
          if (setContacts) {
            setContacts((prev) =>
              prev.map((c) =>
                c.id === resolvedContactId
                  ? { ...c, is_dnc: true, dnc_reason: 'Opt-Out from Activity Log', updatedAt: nowIso }
                  : c
              )
            );
          }
        }
        if (resolvedCompanyId) {
          await safeUpdateDoc('companies', resolvedCompanyId, {
            is_dnc: true,
            last_modified_by_uid: userUid,
            last_modified_by_name: userName,
            updatedAt: nowIso
          });
          if (setCompanies) {
            setCompanies((prev) =>
              prev.map((c) => (c.id === resolvedCompanyId ? { ...c, is_dnc: true, updatedAt: nowIso } : c))
            );
          }
        }
      }

      onSaveSuccess();
      handleReset();
      onClose();
    } catch (error: any) {
      console.error('Error logging activity:', error);
      const errMsg = error?.message
        ? `Failed to save activity: ${error.message}`
        : 'Failed to save activity. Please try again.';
      setValidationError(errMsg);
      triggerToast?.(errMsg, 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isLayeredAboveModal = Boolean(
    hasActiveParentModal ||
    companyId ||
    contactId ||
    enquiryId ||
    existingLog ||
    logToEdit
  );

  // 80/20 Progressive Disclosure Toggles
  const [showMetaCustomize, setShowMetaCustomize] = useState(false);
  const [showLinkedEnquiryToggle, setShowLinkedEnquiryToggle] = useState(false);
  const [showDraftAndPurposeToggle, setShowDraftAndPurposeToggle] = useState(false);
  const [showGovernanceToggle, setShowGovernanceToggle] = useState(false);

  // Normalized dirty snapshot covering editable activity fields so clean closes bypass confirmation
  const drawerDirtySnapshot = useMemo(() => {
    return JSON.stringify({
      isInternalOps,
      internalTitle: internalTitle.trim(),
      internalCategory,
      internalRequester,
      internalDurationMinutes: Number(internalDurationMinutes) || 0,
      internalDeliverableUrl: internalDeliverableUrl.trim(),
      channel,
      status,
      outcome,
      purpose,
      notes: notes.trim(),
      whatsappDraft: whatsappDraft.trim(),
      activityDate,
      followupDate,
      followUpChannel,
      emailSubject: emailSubject.trim(),
      locationOrLink: locationOrLink.trim(),
      followupIntent: followupIntent.trim(),
      isDnc,
      linkMode,
      unlinkedName: unlinkedName.trim(),
      unlinkedContactInfo: unlinkedContactInfo.trim(),
      expressCompanyName: expressCompanyName.trim(),
      expressLegalSuffix,
      expressCity: expressCity.trim(),
      expressIndustryParent,
      expressIndustryType,
      expressCountry,
      expressCompanyPhones: expressCompanyPhones.map((p) => ({ label: p.label, number: p.number.trim() })),
      expressCompanyEmails: expressCompanyEmails.map((e) => ({ label: e.label, email: e.email.trim() })),
      expressCompanyLinks: expressCompanyLinks.map((l) => ({ label: l.label, url: l.url.trim() })),
      expressContactName: expressContactName.trim(),
      expressContactRole: expressContactRole.trim(),
      expressContactPhones: expressContactPhones.map((p) => ({ label: p.label, number: p.number.trim() })),
      expressContactEmails: expressContactEmails.map((e) => ({ label: e.label, email: e.email.trim() })),
      expressRelationship,
      expressTemperature,
      crmTargetType,
      selectedCompanyId,
      selectedCompanyName: selectedCompanyName.trim(),
      selectedContactId,
      selectedContactName: selectedContactName.trim(),
      selectedContactPhone: selectedContactPhone.trim(),
      selectedContactEmail: selectedContactEmail.trim(),
      selectedEnquiryId,
      newContactDesignation: newContactDesignation.trim(),
      isAddingNewContact,
      isAddingNewContactPhone,
      isAddingNewCompanyLine
    });
  }, [
    isInternalOps,
    internalTitle,
    internalCategory,
    internalRequester,
    internalDurationMinutes,
    internalDeliverableUrl,
    channel,
    status,
    outcome,
    purpose,
    notes,
    whatsappDraft,
    activityDate,
    followupDate,
    followUpChannel,
    emailSubject,
    locationOrLink,
    followupIntent,
    isDnc,
    linkMode,
    unlinkedName,
    unlinkedContactInfo,
    expressCompanyName,
    expressLegalSuffix,
    expressCity,
    expressIndustryParent,
    expressIndustryType,
    expressCountry,
    expressCompanyPhones,
    expressCompanyEmails,
    expressCompanyLinks,
    expressContactName,
    expressContactRole,
    expressContactPhones,
    expressContactEmails,
    expressRelationship,
    expressTemperature,
    crmTargetType,
    selectedCompanyId,
    selectedCompanyName,
    selectedContactId,
    selectedContactName,
    selectedContactPhone,
    selectedContactEmail,
    selectedEnquiryId,
    newContactDesignation,
    isAddingNewContact,
    isAddingNewContactPhone,
    isAddingNewCompanyLine
  ]);

  currentDrawerSnapshotRef.current = drawerDirtySnapshot;

  useEffect(() => {
    if (!isOpen) return;
    if (needsDrawerBaselineCaptureRef.current || drawerBaselineSnapshotRef.current === null) {
      drawerBaselineSnapshotRef.current = drawerDirtySnapshot;
      needsDrawerBaselineCaptureRef.current = false;
    }
  }, [isOpen, drawerDirtySnapshot]);

  const isDrawerDirty =
    isOpen &&
    !needsDrawerBaselineCaptureRef.current &&
    drawerBaselineSnapshotRef.current !== null &&
    drawerDirtySnapshot !== drawerBaselineSnapshotRef.current;

  const requestDrawerClose = () => {
    if (isSubmitting) return;
    if (isDrawerDirty) {
      setShowDrawerDiscardConfirm(true);
      return;
    }
    onClose();
  };

  useEscapeLayer(
    isOpen,
    () => {
      if (isSubmitting) return false;
      if (isComboboxOpen) {
        setIsComboboxOpen(false);
        return true;
      }
      if (isHistoryDrawerOpen) {
        setIsHistoryDrawerOpen(false);
        return true;
      }
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.getAttribute('aria-expanded') === 'true' ||
          activeEl.closest('[role="listbox"], [role="menu"], [data-dropdown-open="true"]'))
      ) {
        return false;
      }
      if (isDrawerDirty) {
        setShowDrawerDiscardConfirm(true);
        return true;
      }
      onClose();
    },
    ESCAPE_PRIORITY_STUDIO
  );

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        className={`fixed inset-0 w-screen h-screen min-h-[100dvh] ${Z_STUDIO} overflow-hidden ${
          isLayeredAboveModal
            ? 'bg-slate-950/30 backdrop-blur-[1px]'
            : 'bg-slate-950/40 backdrop-blur-xs'
        } flex justify-end items-end sm:items-start`}
      >
        {/* Backdrop click to close */}
        <div className="absolute inset-0 w-screen h-screen min-h-[100dvh]" onClick={requestDrawerClose} />

        <motion.div
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className={`relative w-full ${
            isHistoryDrawerOpen ? 'max-w-5xl' : 'max-w-xl'
          } bg-white border-l border-slate-200 text-slate-900 shadow-2xl flex flex-col h-[90vh] sm:h-full max-h-[90vh] sm:max-h-full rounded-t-2xl sm:rounded-none ${Z_STUDIO} transform-gpu will-change-transform`}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className={`p-2.5 rounded-xl border ${
                isInternalOps
                  ? 'bg-indigo-50 border-indigo-200/80 text-indigo-600'
                  : 'bg-blue-50 border-blue-200/80 text-blue-600'
              }`}>
                {isInternalOps ? <Briefcase className="h-5 w-5" /> : <PhoneCall className="h-5 w-5" />}
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {isInternalOps
                    ? (existingLog || logToEdit ? 'Edit Internal Ops Task' : 'Internal Ops Task Logger')
                    : (existingLog || logToEdit ? 'Edit Activity Log' : 'Activity Logger')}
                </h2>
                <p className="text-xs text-slate-500">
                  {isInternalOps
                    ? 'Log administrative, development, design, and internal tasks'
                    : 'Record calls, emails, or visits with instant CRM auto-registration'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {!isInternalOps && selectedCompanyId && (
                <button
                  type="button"
                  onClick={() => setIsHistoryDrawerOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-700 hover:text-blue-800 border border-blue-200 transition shadow-2xs whitespace-nowrap shrink-0 cursor-pointer"
                  title={isHistoryDrawerOpen ? 'Close past activity timeline' : 'View past activity timeline'}
                >
                  <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                  <span>Activity History</span>
                  <span className="font-mono tabular-nums font-bold">({combinedHistoryCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={requestDrawerClose}
                aria-label="Close Activity Logger"
                title="Close (Esc)"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Form & Retractable History Side-by-Side Area */}
          <div className="flex-1 flex flex-col sm:flex-row overflow-hidden relative min-h-0">
            {/* Form Body */}
            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-6 space-y-4 min-w-0">
            {drawerMode === 'execute' && (
              <div className="mb-5 p-3 bg-rose-50 border border-rose-200 rounded-xl flex items-center space-x-3">
                <span className="relative flex h-3 w-3">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-3 w-3 bg-rose-500"></span>
                </span>
                <span className="text-rose-700 text-xs font-bold tracking-wider uppercase">Live Execution Mode</span>
              </div>
            )}

            {/* Validation Error Alert */}
            {validationError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center gap-2.5 text-xs text-rose-700"
              >
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600" />
                <span>{validationError}</span>
              </div>
            )}

            {/* Quiet Context & Timestamp Bar (80/20 Progressive Disclosure) */}
            <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 font-semibold text-slate-700">
                  <User className="w-3 h-3 text-blue-600" />
                  <span>{user?.full_name || user?.name || user?.email?.split('@')[0] || 'Operator'}</span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-slate-200 font-mono text-slate-600">
                  <Clock className="w-3 h-3 text-slate-400" />
                  <span>
                    {activityDate
                      ? new Date(activityDate).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
                      : 'Now'}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 border border-blue-200 text-blue-700 font-semibold">
                  <span>{isInternalOps ? 'Internal Ops' : (channel === 'Message (WhatsApp/SMS)' ? 'WhatsApp / SMS' : channel)}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowMetaCustomize((prev) => !prev)}
                className="text-[11px] font-bold text-blue-600 hover:text-blue-800 px-2 py-0.5 rounded-md hover:bg-blue-50 transition cursor-pointer"
              >
                {showMetaCustomize ? 'Hide Options' : '[Customize]'}
              </button>
            </div>

            {showMetaCustomize && (
              <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-3 animate-in fade-in duration-150">
                {/* Primary Mode Toggle: Sales & CRM Activity vs Internal Ops Task */}
                <div className="bg-slate-200/70 p-1 rounded-xl border border-slate-200">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsInternalOps(false);
                        setValidationError(null);
                      }}
                      className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        !isInternalOps
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      <span>Sales & CRM Activity</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsInternalOps(true);
                        setValidationError(null);
                      }}
                      className={`py-1.5 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        isInternalOps
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Briefcase className="w-3.5 h-3.5" />
                      <span>Internal Ops Task</span>
                    </button>
                  </div>
                </div>

                {/* Activity Date & Time Override */}
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    Activity Timestamp Override
                  </label>
                  <input
                    type="datetime-local"
                    value={activityDate}
                    onChange={(e) => setActivityDate(e.target.value)}
                    max={getLocalDateTimeString()}
                    className="w-full bg-white border border-slate-300 text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-1.5 text-xs focus:outline-hidden font-mono"
                  />
                </div>
              </div>
            )}

            {isInternalOps ? (
              <div className="space-y-4 pt-1">
                {/* Task Summary / Title (Required) */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    Task Summary / Title <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={internalTitle}
                    onChange={(e) => {
                      setInternalTitle(e.target.value);
                      if (validationError) setValidationError(null);
                    }}
                    placeholder="e.g. Design Proposal Deck, Fix CRM Pagination Bug, Prepare Social Post..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-sm font-semibold focus:outline-none"
                    autoFocus
                  />
                </div>

                {/* Category & Requester */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Category dropdown */}
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                      Category <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={internalCategory}
                      onChange={(e) => setInternalCategory(e.target.value as InternalOpsCategory)}
                      className="w-full px-3 py-2.5 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs font-semibold focus:outline-none cursor-pointer"
                    >
                      <option value="Development">💻 Development</option>
                      <option value="Design / Document Prep">🎨 Design / Document Prep</option>
                      <option value="Social Media / Marketing">📣 Social Media / Marketing</option>
                      <option value="Executive / Ad-hoc Request">⚡ Executive / Ad-hoc Request</option>
                      <option value="Operations / Coordination">⚙️ Operations / Coordination</option>
                    </select>
                  </div>

                  {/* Requester Selector Pills & Team Member Dropdown */}
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                      Requester <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setInternalRequester('Self')}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer border ${
                          isSelf
                            ? 'bg-indigo-600 text-white border-indigo-500 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        Self
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isSelf) {
                            setInternalRequester('Management / Team');
                          }
                        }}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold transition cursor-pointer border ${
                          !isSelf
                            ? 'bg-indigo-600 text-white border-indigo-500 shadow-2xs'
                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50 hover:text-slate-900'
                        }`}
                      >
                        Assigned
                      </button>

                      {!isSelf && (
                        <select
                          value={['Management / Team', 'Management / Boss', 'Team Member', 'Assigned'].includes(internalRequester) ? 'Management / Team' : internalRequester}
                          onChange={(e) => setInternalRequester(e.target.value)}
                          className="bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs px-2.5 py-1.5 focus:outline-none cursor-pointer flex-1 min-w-[180px]"
                        >
                          <option value="Management / Team">Management / Team (General)</option>
                          {salespersons && salespersons.length > 0 && (
                            <optgroup label="Team Members">
                              {salespersons.map((sp) => {
                                const name = sp.name || sp.full_name || sp.email;
                                return (
                                  <option key={sp.id || name} value={name}>
                                    {name}
                                  </option>
                                );
                              })}
                            </optgroup>
                          )}
                        </select>
                      )}
                    </div>
                  </div>
                </div>

                {/* Time Spent / Effort Duration */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    Time Spent / Effort
                  </label>
                  <div className="flex items-center gap-2 flex-wrap bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3">
                    <input
                      type="number"
                      min="1"
                      step="5"
                      value={internalDurationMinutes}
                      onChange={(e) => setInternalDurationMinutes(Math.max(1, parseInt(e.target.value) || 0))}
                      className="w-20 px-3 py-1.5 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-sm font-semibold focus:outline-none text-center"
                    />
                    <span className="text-xs text-slate-500 font-medium">Minutes</span>
                    <div className="flex items-center gap-1.5 flex-wrap ml-auto">
                      {[15, 30, 45, 60, 90, 120].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => setInternalDurationMinutes(mins)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                            internalDurationMinutes === mins
                              ? 'bg-indigo-600 text-white'
                              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                          }`}
                        >
                          {mins >= 60 ? `${mins / 60}h` : `${mins}m`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Deliverable / Reference Link */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    Deliverable / Reference Link <span className="text-slate-400 font-normal lowercase">(optional)</span>
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="url"
                      value={internalDeliverableUrl}
                      onChange={(e) => setInternalDeliverableUrl(e.target.value)}
                      placeholder="https://github.com/... or Figma, Canva, Drive link"
                      className="w-full pl-3.5 pr-20 py-2.5 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs font-mono focus:outline-none"
                    />
                    {internalDeliverableUrl && (
                      <a
                        href={internalDeliverableUrl.startsWith('http') ? internalDeliverableUrl : `https://${internalDeliverableUrl}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="absolute right-2 px-2 py-1 rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold flex items-center gap-1 border border-indigo-200 transition cursor-pointer"
                      >
                        <span>Open</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Detailed Notes / Description */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Detailed Notes / Task Findings
                    </label>
                    <button
                      type="button"
                      onClick={toggleListening}
                      className={`flex items-center gap-1 text-xs px-2 py-0.5 rounded-lg border transition cursor-pointer ${
                        isListening
                          ? 'bg-rose-50 text-rose-700 border-rose-200 animate-pulse'
                          : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {isListening ? <MicOff className="w-3 h-3 text-rose-500" /> : <Mic className="w-3 h-3 text-blue-600" />}
                      <span>{isListening ? 'Stop' : 'Voice'}</span>
                    </button>
                  </div>
                  <textarea
                    ref={notesTextareaRef}
                    rows={4}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Provide details, blockers, technical context, or deliverables accomplished..."
                    className="w-full p-3 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs focus:outline-none resize-y"
                  />
                </div>

                {/* Task Execution Date & Time */}
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    Task Date & Time
                  </label>
                  <input
                    type="datetime-local"
                    value={activityDate}
                    onChange={(e) => setActivityDate(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl text-xs font-semibold focus:outline-none dark:[color-scheme:dark]"
                  />
                </div>
              </div>
            ) : (
              <>
            {/* Target Link Mode Toggle */}
            {!companyId && (
              <div className="space-y-2">
                <div className="bg-slate-100 p-1 rounded-xl border border-slate-200/80">
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setLinkMode('crm');
                        setValidationError(null);
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        linkMode === 'crm'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Existing CRM Profile</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkMode('unsaved');
                        setValidationError(null);
                      }}
                      className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                        linkMode === 'unsaved'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>Express Lead Entry (Auto-CRM)</span>
                    </button>
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setIsComboboxOpen(false);
                      setShowScanCompanyModal(true);
                    }}
                    className="px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                    title="Scan business card, UAE trade license, or email signature to register and select company"
                  >
                    <ScanLine className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Scan Card / License</span>
                  </button>
                </div>
              </div>
            )}

            {/* Target Company / Contact Context (CRM Mode) */}
            {linkMode === 'crm' || companyId ? (
              <>
                {companyId ? (
                  <div className="bg-slate-50/70 border border-slate-200/80 rounded-2xl p-3.5 space-y-2">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-500 uppercase tracking-wider">
                      <span>Target Account</span>
                      <span className="text-[10px] text-blue-600 font-mono">Fixed Context</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 font-bold text-sm text-slate-900">
                        <Building2 className="h-4 w-4 text-blue-600 shrink-0" />
                        <span>{selectedCompanyName || companyName || 'Company Account'}</span>
                        <a href={`https://www.google.com/search?q=${encodeURIComponent(selectedCompanyName || companyName || '')}`} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-md text-[10px] font-bold flex items-center gap-1 transition cursor-pointer" title="Search Company on Google"><Search className="w-3 h-3" /><span>Google Search</span></a>
                      </div>
                      {selectedEnquiryQuoteRef && (
                        <div className="flex items-center gap-1.5 text-xs text-purple-700 bg-purple-50 px-2.5 py-1 rounded-md border border-purple-200 font-mono">
                          <FileText className="h-3.5 w-3.5 text-purple-600" />
                          <span>Quote Ref: <strong>{selectedEnquiryQuoteRef}</strong></span>
                        </div>
                      )}
                    </div>

                    {/* Company Temperature Control */}
                    <div className="flex items-center justify-end flex-wrap gap-2 pt-1 border-t border-slate-200/80">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Temp:</span>
                        <select
                          value={selectedCompanyObj?.is_dnc ? 'DNC' : (selectedCompanyObj?.temperature || 'Cold')}
                          onChange={(e) => handleUpdateCompanyTemperature(e.target.value as any)}
                          className="px-2 py-0.5 text-[11px] font-bold rounded-xl bg-white border border-slate-300 text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-hidden cursor-pointer"
                        >
                          <option value="Cold">Cold ❄️</option>
                          <option value="Warm">Warm 🌤️</option>
                          <option value="Hot">Hot 🔥</option>
                          <option value="DNC">DNC 🚫</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2 relative">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Target Company <span className="text-rose-500">*</span>
                    </label>

                    {selectedCompanyId ? (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between bg-slate-50/70 p-3 rounded-2xl border border-slate-200/80 text-xs">
                          <div className="flex items-center gap-2">
                            <Building2 className="h-4 w-4 text-blue-600 shrink-0" />
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-slate-900">{selectedCompanyName}</span>
                                <a href={`https://www.google.com/search?q=${encodeURIComponent(selectedCompanyName || '')}`} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-md text-[10px] font-bold flex items-center gap-1 transition cursor-pointer" title="Search Company on Google"><Search className="w-3 h-3" /><span>Google Search</span></a>
                              </div>
                              <p className="text-[10px] text-slate-500 font-mono">Selected Account</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {selectedCompanyId && (
                              <button
                                type="button"
                                onClick={() => openEditCompany(selectedCompanyId)}
                                className="px-2.5 py-1 text-[11px] font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-lg transition-colors flex items-center gap-1 cursor-pointer shadow-2xs"
                                title="Edit Company Profile & Contacts"
                              >
                                <Edit2 className="w-3 h-3 text-indigo-600" />
                                <span>Edit</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedCompanyId('');
                                setSelectedCompanyName('');
                                setSelectedContactId('');
                                setSelectedContactName('');
                                setSelectedContactPhone('');
                                setSelectedEnquiryId('');
                                setSelectedEnquiryQuoteRef('');
                                setIsComboboxOpen(true);
                              }}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                            >
                              Change
                            </button>
                          </div>
                        </div>

                        {/* Context Link & Company Temperature Control */}
                        <div className="flex items-center justify-between flex-wrap gap-2 px-1">
                          <div className="flex items-center gap-3">
                            {selectedCompanyId && (
                              <button
                                type="button"
                                onClick={() => openEditCompany(selectedCompanyId)}
                                className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-700 hover:underline transition cursor-pointer"
                                title="Edit Company Profile in Universal Modal"
                              >
                                <Edit2 className="w-3 h-3" />
                                <span>[Edit Profile]</span>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Temp:</span>
                            <select
                              value={selectedCompanyObj?.is_dnc ? 'DNC' : (selectedCompanyObj?.temperature || 'Cold')}
                              onChange={(e) => handleUpdateCompanyTemperature(e.target.value as any)}
                              className="px-2 py-0.5 text-[11px] font-bold rounded-xl bg-white border border-slate-300 text-slate-900 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-hidden cursor-pointer"
                            >
                              <option value="Cold">Cold ❄️</option>
                              <option value="Warm">Warm 🌤️</option>
                              <option value="Hot">Hot 🔥</option>
                              <option value="DNC">DNC 🚫</option>
                            </select>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="relative">
                        {isInternalTaskChannel(channel) && internalCompaniesList.length > 0 && (
                          <div className="mb-2 p-2.5 rounded-2xl bg-purple-50/80 border border-purple-200/80 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 flex items-center gap-1">
                                <span>🏢</span>
                                <span>Quick Select Internal Entity:</span>
                              </span>
                              <span className="text-[10px] text-purple-600 font-mono">1-Click</span>
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {internalCompaniesList.map((ic) => (
                                <button
                                  key={ic.id}
                                  type="button"
                                  onClick={() => handleSelectCompany(ic)}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white hover:bg-purple-100 border border-purple-200 text-xs font-semibold text-purple-800 transition cursor-pointer shadow-2xs"
                                >
                                  <span>🏢</span>
                                  <span>{ic.display_name || ic.canonical_name}</span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="relative flex items-center">
                          <Search className="absolute left-3 h-4 w-4 text-slate-400 pointer-events-none" />
                          <input
                            type="text"
                            value={companySearchQuery}
                            onChange={(e) => {
                              setCompanySearchQuery(e.target.value);
                              setIsComboboxOpen(true);
                              setValidationError(null);
                            }}
                            onFocus={() => setIsComboboxOpen(true)}
                            placeholder="Search company name, alias, contact person, or phone..."
                            className="w-full rounded-xl bg-white border border-slate-300 pl-9 pr-3 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 focus:outline-hidden"
                          />
                        </div>

                        {isComboboxOpen && (
                          <div className="absolute z-30 left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-xl p-1 space-y-0.5">
                            {filteredCompanyResults.length > 0 ? (
                              filteredCompanyResults.map(({ company: c, matchedContact, contactMatchSnippet }, idx) => {
                                const snippetToDisplay = contactMatchSnippet || (matchedContact ? (matchedContact.designation ? `(${matchedContact.designation})` : `(Contact)`) : '');

                                const isFirstInternal = idx === 0 && c.isInternalCompany;
                                const isFirstNonInternalAfterInternal =
                                  idx > 0 && !c.isInternalCompany && filteredCompanyResults[idx - 1]?.company.isInternalCompany;

                                return (
                                  <React.Fragment key={c.id ? `${c.id}_${idx}` : `comp_${idx}`}>
                                    {isFirstInternal && (
                                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-purple-700 flex items-center gap-1.5 bg-purple-50 border border-purple-200 rounded-lg mb-1">
                                        <span>🏢</span>
                                        <span>Our Internal Companies</span>
                                      </div>
                                    )}
                                    {isFirstNonInternalAfterInternal && (
                                      <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-lg my-1">
                                        <Building2 className="w-3 h-3 text-slate-400" />
                                        <span>Other Accounts</span>
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleSelectCompany(c, matchedContact)}
                                      className={`w-full text-left p-2.5 rounded-lg border transition-colors flex items-start justify-between cursor-pointer group ${
                                        c.isInternalCompany
                                          ? 'hover:bg-purple-50 hover:border-purple-300 border-purple-200/80 bg-purple-50/40'
                                          : 'hover:bg-blue-50/80 hover:border-blue-200 border-transparent'
                                      }`}
                                    >
                                      <div className="flex items-start gap-2.5 min-w-0">
                                        <Building2 className={`h-4 w-4 shrink-0 mt-0.5 ${c.isInternalCompany ? 'text-purple-600' : 'text-blue-600'}`} />
                                        <div className="min-w-0">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="text-xs font-semibold text-slate-900 truncate">
                                              {c.display_name || c.canonical_name}
                                            </span>
                                            {c.isInternalCompany && (
                                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-100 border border-purple-200 text-purple-700 shrink-0">
                                                <span>🏢</span>
                                                <span>Our Company</span>
                                              </span>
                                            )}
                                          </div>
                                          {(c.city || c.country) && (
                                            <span className="text-[10px] text-slate-500 block font-mono mt-0.5">
                                              {[c.city, c.country].filter(Boolean).join(', ')}
                                            </span>
                                          )}
                                          {matchedContact && (
                                            <div className="mt-1">
                                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-medium">
                                                <span>👤</span>
                                                <span>
                                                  Matched Contact: <strong className="text-emerald-900">{matchedContact.full_name}</strong>
                                                  {snippetToDisplay ? ` ${snippetToDisplay}` : ''}
                                                </span>
                                              </span>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                      <Check className="h-3.5 w-3.5 text-slate-300 group-hover:text-blue-600 transition shrink-0 ml-2 mt-1" />
                                    </button>
                                  </React.Fragment>
                                );
                              })
                            ) : (
                              <div className="p-3 text-center text-xs text-slate-500 italic">
                                No matching companies or contacts found
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Target Selection Toggle (Contact Person vs. Company Mainline) */}
                {selectedCompanyId && (
                  <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200/80 my-1">
                    <button
                      type="button"
                      onClick={() => {
                        setCrmTargetType('contact');
                        setIsAddingNewCompanyLine(false);
                        setSelectedContactPhone('');
                        setSelectedContactEmail('');
                      }}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        crmTargetType === 'contact'
                          ? 'bg-blue-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <User className="w-3.5 h-3.5" />
                      <span>Contact Person</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCrmTargetType('company_mainline');
                        setIsAddingNewContact(false);
                        setIsAddingNewContactPhone(false);
                        setSelectedContactId('');
                        setSelectedContactName('');
                        setSelectedContactEmail('');
                        const selComp = companies.find((c) => c.id === selectedCompanyId);
                        if (selComp) {
                          const compPhones = getCompanyPhones(selComp);
                          if (compPhones.length > 0) {
                            setSelectedContactPhone(compPhones[0].number);
                            setMainlineTag(compPhones[0].label || 'Main');
                          } else if (selComp.general_phone) {
                            setSelectedContactPhone(selComp.general_phone);
                            setMainlineTag('Main');
                          }
                        }
                      }}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                        crmTargetType === 'company_mainline'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Company Mainline</span>
                    </button>
                  </div>
                )}

                {/* Contact & Phone Dropdowns */}
                {selectedCompanyId && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {crmTargetType === 'contact' ? (
                        <div>
                          {isAddingNewContact ? (
                            <div className="space-y-2.5 p-3.5 rounded-2xl bg-slate-50/70 border border-slate-200/80">
                              <div className="flex items-center justify-between">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700">
                                  <UserPlus className="w-3.5 h-3.5 text-blue-600" />
                                  <span>New Contact Person</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setIsAddingNewContact(false);
                                    setSelectedContactId('');
                                    setSelectedContactName('');
                                    setSelectedContactPhone('');
                                  }}
                                  className="text-[10px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                                >
                                  &larr; Select Existing
                                </button>
                              </div>

                              <div className="flex flex-col gap-2.5 pt-1">
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Full Name <span className="text-blue-600">*</span>
                                  </label>
                                  <input
                                    type="text"
                                    value={selectedContactName}
                                    onChange={(e) => {
                                      setSelectedContactName(e.target.value);
                                      setSelectedContactId('');
                                    }}
                                    placeholder="Enter full name..."
                                    className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Designation / Role
                                  </label>
                                  <input
                                    type="text"
                                    value={newContactDesignation}
                                    onChange={(e) => setNewContactDesignation(e.target.value)}
                                    placeholder="e.g. Procurement Manager, General Manager..."
                                    className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Phone Number
                                  </label>
                                  <input
                                    type="text"
                                    value={selectedContactPhone}
                                    onChange={(e) => setSelectedContactPhone(e.target.value)}
                                    placeholder="+971 50 123 4567"
                                    className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs font-mono focus:outline-hidden"
                                  />
                                </div>

                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Contact Tag / Label
                                  </label>
                                  <select
                                    value={newPhoneTag}
                                    onChange={(e) => {
                                      setNewPhoneTag(e.target.value);
                                      setNewContactPhoneTag(e.target.value);
                                    }}
                                    className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden cursor-pointer"
                                  >
                                    <option value="Mobile">Mobile</option>
                                    <option value="Work">Work</option>
                                    <option value="Direct Line">Direct Line</option>
                                    <option value="Home">Home</option>
                                    <option value="Other">Other</option>
                                  </select>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <label className="block text-xs font-medium text-slate-600">
                                  Contact Person
                                </label>
                                <div className="flex items-center gap-2">
                                  {selectedContactId && (
                                    <button
                                      type="button"
                                      onClick={() => openEditContact(selectedCompanyId, selectedContactId)}
                                      className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer"
                                      title="Edit Contact Person Details"
                                    >
                                      <Edit2 className="w-3 h-3" />
                                      <span>[Edit Contact]</span>
                                    </button>
                                  )}
                                  {selectedCompanyId && (
                                    <button
                                      type="button"
                                      onClick={() => openEditContact(selectedCompanyId)}
                                      className="text-[10px] font-semibold text-blue-600 hover:text-blue-700 hover:underline flex items-center gap-1 cursor-pointer"
                                      title="Add New Contact Person via Modal"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>[Add Contact]</span>
                                    </button>
                                  )}
                                </div>
                              </div>
                              <select
                                value={
                                  selectedContactId ||
                                  availableCompanyContacts.find((c) => (c.full_name || (c as any).name || '').trim().toLowerCase() === (selectedContactName || '').trim().toLowerCase())?.id ||
                                  (selectedContactName && !availableCompanyContacts.some((c) => (c.full_name || (c as any).name || '').trim().toLowerCase() === selectedContactName.trim().toLowerCase()) ? 'CUSTOM' : '')
                                }
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === 'CREATE_NEW') {
                                    setIsAddingNewContact(true);
                                    setSelectedContactId('');
                                    setSelectedContactName('');
                                    setSelectedContactPhone('');
                                    setSelectedContactEmail('');
                                    setIsAddingNewContactPhone(true);
                                  } else if (val && val !== 'CUSTOM') {
                                    setIsAddingNewContact(false);
                                    handleSelectContact(val);
                                  } else if (!val) {
                                    setIsAddingNewContact(false);
                                    setSelectedContactId('');
                                    setSelectedContactName('');
                                    setSelectedContactPhone('');
                                    setSelectedContactEmail('');
                                  }
                                }}
                                className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden cursor-pointer"
                              >
                                <option value="">-- Select Contact Person --</option>
                                {availableCompanyContacts.map((c) => {
                                  const selComp = companies.find((comp) => comp.id === selectedCompanyId);
                                  const rawMobile = (c.mobile || '').trim();
                                  let cleanMobile = rawMobile.replace(/^(mobile|direct line|work|phone|tel)[:\s-]+/i, '').trim();
                                  if (cleanMobile) {
                                    const parts = cleanMobile.split(/\s*[\(\)\/,-]\s*/).map((s) => s.trim()).filter(Boolean);
                                    if (parts.length > 1 && parts.every((p) => p === parts[0])) {
                                      cleanMobile = parts[0];
                                    }
                                  }
                                  const mobTrim = cleanMobile || rawMobile;
                                  const res = (mobTrim && (c.restricted_lines?.[c.mobile] || c.restricted_lines?.[mobTrim] || selComp?.restricted_lines?.[c.mobile] || selComp?.restricted_lines?.[mobTrim])) || (c.is_dnc ? 'DNC' : undefined);
                                  const badge = res === 'DNC' ? ' 🚫 [DNC]' : res === 'Invalid' ? ' ⚠️ [Invalid]' : res ? ` ⚠️ [${res}]` : '';
                                  const desigPart = c.designation ? ` (${c.designation.trim()})` : '';
                                  return (
                                    <option key={c.id} value={c.id}>
                                      {c.full_name}{desigPart}{badge}
                                    </option>
                                  );
                                })}
                                {/* STRICT GUARD: Do NOT push a new ad-hoc custom contact or render "(custom/unsaved)" if the contact name already exists in the company's roster. */}
                                {selectedContactName &&
                                  !availableCompanyContacts.some((c) => c.id === selectedContactId) &&
                                  !availableCompanyContacts.some((c) => (c.full_name || (c as any).name || '').trim().toLowerCase() === selectedContactName.trim().toLowerCase()) && (
                                  <option value="CUSTOM">{selectedContactName} (Custom/Unsaved)</option>
                                )}
                                <option value="CREATE_NEW" className="font-bold text-blue-600">+ Create New Contact Person</option>
                              </select>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="col-span-full">
                          {isAddingNewCompanyLine ? (
                            <div className="space-y-2 p-3.5 rounded-2xl bg-slate-50/70 border border-slate-200/80">
                              <div className="flex items-center justify-between">
                                <label className="block text-xs font-semibold text-amber-700">New Company Line Details</label>
                                <button
                                  type="button"
                                  onClick={() => setIsAddingNewCompanyLine(false)}
                                  className="text-[10px] text-amber-600 hover:underline cursor-pointer"
                                >
                                  &larr; Select Saved Line
                                </button>
                              </div>
                              <div className="flex flex-col gap-2.5">
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Line Phone Number <span className="text-amber-600">*</span>
                                  </label>
                                  <div className="flex items-center gap-1.5 w-full">
                                    <input
                                      type="text"
                                      value={selectedContactPhone}
                                      onChange={(e) => setSelectedContactPhone(e.target.value)}
                                      placeholder="Enter line phone number (e.g. +971 4 123 4567)..."
                                      className="flex-1 min-w-0 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs font-mono focus:outline-hidden"
                                    />
                                    {renderPhoneActionButton(selectedContactPhone)}
                                  </div>
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-slate-600 mb-1">
                                    Line Tag / Label
                                  </label>
                                  <input
                                    type="text"
                                    value={mainlineTag}
                                    onChange={(e) => setMainlineTag(e.target.value)}
                                    placeholder="Line tag (e.g. Main, Front Desk, Switchboard, Reception)..."
                                    className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                                  />
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                                Company Line
                              </label>
                              <div className="flex items-center gap-1.5 w-full">
                                <select
                                  value={selectedContactPhone}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === 'ADD_NEW_LINE') {
                                      setIsAddingNewCompanyLine(true);
                                      setSelectedContactPhone('');
                                      setMainlineTag('Main');
                                    } else {
                                      setIsAddingNewCompanyLine(false);
                                      setSelectedContactPhone(val);
                                      const matched = companyMainlines.find((m) => m.number === val);
                                      if (matched) {
                                        setMainlineTag(matched.label || 'Main');
                                      }
                                    }
                                  }}
                                  className="flex-1 min-w-0 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs font-mono focus:outline-hidden cursor-pointer"
                                >
                                  <option value="">-- Select Company Line --</option>
                                  {companyMainlines.map((m, idx) => {
                                    const selComp = companies.find((c) => c.id === selectedCompanyId);
                                    const numTrim = (m.number || '').trim();
                                    const res = selComp?.restricted_lines?.[m.number] || selComp?.restricted_lines?.[numTrim] || (selComp?.is_dnc ? 'DNC' : undefined);
                                    const badge = res === 'DNC' ? ' 🚫 [DNC]' : res === 'Invalid' ? ' ⚠️ [Invalid]' : res ? ` ⚠️ [${res}]` : '';
                                    return (
                                      <option key={`m_${idx}`} value={m.number}>
                                        {m.number} ({m.label || 'Main'}){badge}
                                      </option>
                                    );
                                  })}
                                  {selectedContactPhone && !companyMainlines.some((m) => m.number === selectedContactPhone) && (
                                    <option value={selectedContactPhone}>
                                      {selectedContactPhone} ({mainlineTag || 'Main'}){(() => {
                                        const selComp = companies.find((c) => c.id === selectedCompanyId);
                                        const pTrim = selectedContactPhone.trim();
                                        const res = selComp?.restricted_lines?.[selectedContactPhone] || selComp?.restricted_lines?.[pTrim];
                                        return res === 'DNC' ? ' 🚫 [DNC]' : res === 'Invalid' ? ' ⚠️ [Invalid]' : res ? ` ⚠️ [${res}]` : '';
                                      })()}
                                    </option>
                                  )}
                                  <option value="ADD_NEW_LINE" className="font-bold text-amber-600">+ Add New Company Line</option>
                                </select>
                                {renderPhoneActionButton(selectedContactPhone)}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Phone Detail Field for Contact Person Mode */}
                      {crmTargetType === 'contact' && isPhoneOrMessageChannel(channel) && (
                        <div>
                          {isAddingNewContactPhone || isAddingNewContact ? (
                            <div className="space-y-2">
                              <div className="flex items-center justify-between">
                                <label className="block text-xs font-semibold text-slate-600">New Phone Number / Contact Detail</label>
                                {!isAddingNewContact && (
                                  <button
                                    type="button"
                                    onClick={() => setIsAddingNewContactPhone(false)}
                                    className="text-[10px] text-blue-600 hover:underline cursor-pointer"
                                  >
                                    &larr; Select Saved Number
                                  </button>
                                )}
                              </div>
                              <div className="flex flex-col gap-2">
                                <label className="block text-[11px] font-medium text-slate-600 mb-0.5">
                                  Phone Number
                                </label>
                                <div className="flex items-center gap-1.5 w-full">
                                  <input
                                    type="text"
                                    value={selectedContactPhone}
                                    onChange={(e) => setSelectedContactPhone(e.target.value)}
                                    placeholder="Enter phone number (e.g. +971 50 123 4567)..."
                                    className="flex-1 min-w-0 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs font-mono focus:outline-hidden"
                                    autoFocus={isAddingNewContactPhone}
                                  />
                                  <select
                                    value={newPhoneTag}
                                    onChange={(e) => setNewPhoneTag(e.target.value)}
                                    className="shrink-0 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-2 text-xs font-medium focus:outline-hidden cursor-pointer"
                                  >
                                    <option value="Mobile">Mobile</option>
                                    <option value="Work">Work</option>
                                    <option value="Direct Line">Direct Line</option>
                                    <option value="Home">Home</option>
                                    <option value="Other">Other</option>
                                  </select>
                                  {renderPhoneActionButton(selectedContactPhone)}
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                                Contact Detail / Phone
                              </label>
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={selectedContactPhone}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    if (val === 'ADD_NEW_DETAIL') {
                                      setIsAddingNewContactPhone(true);
                                      setSelectedContactPhone('');
                                    } else {
                                      setIsAddingNewContactPhone(false);
                                      setSelectedContactPhone(val);
                                    }
                                  }}
                                  className="flex-1 min-w-0 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs font-mono focus:outline-hidden cursor-pointer"
                                >
                                  <option value="">-- Select Phone Number --</option>
                                  {selectedContactSavedNumbers.map((p, idx) => {
                                    const selCt = contacts.find((c) => c.id === selectedContactId);
                                    const selComp = companies.find((c) => c.id === selectedCompanyId);
                                    const numTrim = (p.number || '').trim();
                                    const res = selCt?.restricted_lines?.[p.number] || selCt?.restricted_lines?.[numTrim] || selComp?.restricted_lines?.[p.number] || selComp?.restricted_lines?.[numTrim] || (selCt?.is_dnc ? 'DNC' : undefined);
                                    const badge = res === 'DNC' ? ' 🚫 [DNC]' : res === 'Invalid' ? ' ⚠️ [Invalid]' : res ? ` ⚠️ [${res}]` : '';
                                    return (
                                      <option key={`p_${idx}`} value={p.number}>
                                        {p.number} — {p.label}{badge}
                                      </option>
                                    );
                                  })}
                                  {selectedContactPhone && !selectedContactSavedNumbers.some((p) => p.number === selectedContactPhone) && (
                                    <option value={selectedContactPhone}>
                                      {selectedContactPhone} (Current){(() => {
                                        const selCt = contacts.find((c) => c.id === selectedContactId);
                                        const selComp = companies.find((c) => c.id === selectedCompanyId);
                                        const pTrim = selectedContactPhone.trim();
                                        const res = selCt?.restricted_lines?.[selectedContactPhone] || selCt?.restricted_lines?.[pTrim] || selComp?.restricted_lines?.[selectedContactPhone] || selComp?.restricted_lines?.[pTrim];
                                        return res === 'DNC' ? ' 🚫 [DNC]' : res === 'Invalid' ? ' ⚠️ [Invalid]' : res ? ` ⚠️ [${res}]` : '';
                                      })()}
                                    </option>
                                  )}
                                  <option value="ADD_NEW_DETAIL" className="font-bold text-blue-600">+ Add New Contact Detail</option>
                                </select>
                                {renderPhoneActionButton(selectedContactPhone)}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {channel === 'Email' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 col-span-full">
                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">
                              Email Address
                            </label>
                            <input
                              type="email"
                              list="crm-email-suggestions"
                              value={selectedContactEmail}
                              onChange={(e) => setSelectedContactEmail(e.target.value)}
                              placeholder="Type or select Email..."
                              className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs font-mono focus:outline-hidden"
                            />
                            <datalist id="crm-email-suggestions">
                              {(() => {
                                const selComp = companies.find((c) => c.id === selectedCompanyId);
                                const emails = selComp ? getCompanyEmails(selComp) : [];
                                return emails.map((e, idx) => (
                                  <option key={`e_${idx}`} value={e.email}>
                                    {e.email} {e.label ? `(${e.label})` : ''}
                                  </option>
                                ));
                              })()}
                            </datalist>
                          </div>

                          <div>
                            <label className="block text-xs font-medium text-slate-600 mb-1.5">
                              Email Subject
                            </label>
                            <input
                              type="text"
                              value={emailSubject}
                              onChange={(e) => setEmailSubject(e.target.value)}
                              placeholder="e.g. Revised Quotation for Ref #1234..."
                              className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                            />
                          </div>
                        </div>
                      )}

                      {(channel === 'Meeting' || channel === 'Site Visit') && (
                        <div className="col-span-full">
                          <label className="block text-xs font-medium text-slate-600 mb-1.5">
                            Location / Meeting Link
                          </label>
                          <input
                            type="text"
                            value={locationOrLink}
                            onChange={(e) => setLocationOrLink(e.target.value)}
                            placeholder="e.g. Client HQ / Google Meet link..."
                            className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                          />
                        </div>
                      )}
                  </div>

                  {/* Inline New Contact Creation banner (without duplicate designation input) */}
                  {crmTargetType === 'contact' &&
                    selectedContactName.trim() &&
                    !availableCompanyContacts.some(
                      (c) =>
                        c.id === selectedContactId ||
                        (c.full_name || (c as any).name || '').trim().toLowerCase() === selectedContactName.trim().toLowerCase()
                    ) &&
                    !isAddingNewContact && (
                    <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800 flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2">
                        <UserPlus className="w-4 h-4 text-blue-600 shrink-0" />
                        <div>
                          <span className="font-bold text-slate-900">New Contact Detected:</span>{" "}
                          <span className="font-semibold text-blue-700">{selectedContactName.trim()}</span> will be created and assigned to company.
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* Linked Enquiry / Quote Reference Selector (Collapsed behind + toggle unless populated) */}
                {selectedCompanyId && (showLinkedEnquiryToggle || Boolean(selectedEnquiryId)) && (
                  <div className="p-3 rounded-xl bg-slate-50/70 border border-slate-200/80">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center justify-between">
                      <span>Linked Proposal / Enquiry</span>
                      {selectedEnquiryQuoteRef && (
                        <span className="text-[10px] text-blue-600 font-mono">
                          Ref: {selectedEnquiryQuoteRef}
                        </span>
                      )}
                    </label>
                    <select
                      value={selectedEnquiryId}
                      onChange={(e) => handleSelectEnquiry(e.target.value)}
                      disabled={availableCompanyEnquiries.length === 0}
                      className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer font-medium"
                    >
                      {availableCompanyEnquiries.length > 0 ? (
                        <>
                          <option value="">-- Select Linked Proposal / Enquiry --</option>
                          {availableCompanyEnquiries.map((e, idx) => (
                            <option key={e.id ? `${e.id}_${idx}` : `enq_${idx}`} value={e.id}>
                              {e.quote_ref_no || `Enquiry #${e.sn}`} ({e.status}) {e.value_aed ? `- AED ${e.value_aed.toLocaleString()}` : ''}
                            </option>
                          ))}
                        </>
                      ) : (
                        <option value="" disabled>
                          No active enquiries found
                        </option>
                      )}
                    </select>
                  </div>
                )}
              </>
            ) : (
              /* Express Dual-Level Lead Form Inputs */
              <div className="space-y-3.5">
                {/* Data List Suggestions for Phone and Email Custom Tags */}
                <datalist id="express-phone-tags">
                  <option value="Main" />
                  <option value="Direct Line" />
                  <option value="Mobile" />
                  <option value="Reception" />
                  <option value="Engineering Dept" />
                  <option value="Sales Desk" />
                  <option value="HQ Switchboard" />
                  <option value="After Hours" />
                  <option value="Work" />
                </datalist>

                <datalist id="express-email-tags">
                  <option value="Main" />
                  <option value="Direct" />
                  <option value="Sales" />
                  <option value="Inquiries" />
                  <option value="Support" />
                  <option value="Finance" />
                  <option value="Personal" />
                </datalist>

                {/* SECTION 1: COMPANY INFORMATION */}
                <div className="p-3.5 bg-slate-50/70 border border-slate-200/80 rounded-2xl space-y-3">
                  <div className="flex items-center gap-2 pb-1 border-b border-slate-200/80">
                    <Building2 className="h-4 w-4 text-amber-600 shrink-0" />
                    <span className="text-xs font-bold text-amber-700 uppercase tracking-wider">
                      1. Company Information
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-semibold text-slate-600">Company Name <span className="text-amber-600">*</span></label>
                      {expressCompanyName.trim() && (
                        <a href={`https://www.google.com/search?q=${encodeURIComponent(expressCompanyName.trim())}`} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-md text-[10px] font-bold flex items-center gap-1 transition cursor-pointer" title="Search Company on Google"><Search className="w-3 h-3" /><span>Google Search</span></a>
                      )}
                    </div>
                    <input
                      type="text"
                      value={expressCompanyName}
                      onChange={(e) => {
                        setExpressCompanyName(e.target.value);
                        setValidationError(null);
                      }}
                      placeholder="e.g. Acme Industrial Solutions FZE"
                      className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                    />
                    {expressCompanyDup && (
                      <div className="mt-2 p-2 rounded-xl bg-amber-50 border border-amber-200 flex items-center gap-2 text-xs text-amber-800">
                        <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                        <span>⚠️ Existing Company Detected: <strong>{expressCompanyDup.canonical_name || expressCompanyDup.display_name}</strong> - Log details will append to this record</span>
                      </div>
                    )}
                  </div>

                  {/* Legal Suffix, City, Country Grid */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Legal Suffix
                      </label>
                      <select
                        value={expressLegalSuffix}
                        onChange={(e) => setExpressLegalSuffix(e.target.value)}
                        className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none"
                      >
                        <option value="None / To Be Added Later">None / To Be Added Later</option>
                        <option value="LLC">LLC</option>
                        <option value="FZE">FZE</option>
                        <option value="FZC">FZC</option>
                        <option value="Inc">Inc</option>
                        <option value="Ltd">Ltd</option>
                        <option value="PJSC">PJSC</option>
                        <option value="WLL">WLL</option>
                        <option value="Branch">Branch</option>
                        <option value="Group">Group</option>
                        <option value="None / To Be Added Later">None / To Be Added Later</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        City
                      </label>
                      <input
                        type="text"
                        value={expressCity}
                        onChange={(e) => setExpressCity(e.target.value)}
                        placeholder="e.g. Dubai"
                        className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Country
                      </label>
                      <input
                        type="text"
                        value={expressCountry}
                        onChange={(e) => setExpressCountry(e.target.value)}
                        placeholder="e.g. United Arab Emirates"
                        className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Two-Tier Industry Taxonomy Row */}
                  <IndustryTaxonomySelector
                    parentSectorId={expressIndustryParent}
                    onParentSectorChange={setExpressIndustryParent}
                    subTypeValue={expressIndustryType}
                    onSubTypeChange={setExpressIndustryType}
                    userIdentifier={user?.email || user?.full_name || 'Operator'}
                    variant="light"
                    size="sm"
                    idPrefix="express-lead-ind"
                    className="pt-1"
                  />

                  {/* Relationship and Temperature Row */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Relationship
                      </label>
                      <select
                        value={expressRelationship}
                        onChange={(e) => setExpressRelationship(e.target.value)}
                        className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none font-semibold"
                      >
                        <option value="Prospect">Prospect</option>
                        <option value="Client">Client</option>
                        <option value="Partner">Partner</option>
                        <option value="Vendor">Vendor</option>
                        <option value="Contractor">Contractor</option>
                        <option value="Competitor">Competitor</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Temperature (Click to Cycle)
                      </label>
                      <button
                        type="button"
                        onClick={handleCycleTemperature}
                        className={`w-full py-1.5 px-3 rounded-xl border text-xs font-bold transition flex items-center justify-between cursor-pointer shadow-2xs ${
                          expressTemperature === 'Cold'
                            ? 'bg-cyan-50 text-cyan-700 border-cyan-200 hover:bg-cyan-100'
                            : expressTemperature === 'Warm'
                            ? 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                            : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                        }`}
                        title="Click to cycle Lead Temperature: Cold -> Warm -> Hot"
                      >
                        <span className="flex items-center gap-1.5">
                          <span className="text-sm leading-none">
                            {expressTemperature === 'Cold' ? '❄️' : expressTemperature === 'Warm' ? '🌤️' : '🔥'}
                          </span>
                          <span>{expressTemperature} Lead</span>
                        </span>
                        <span className="text-[10px] font-normal opacity-70 underline">Cycle ↺</span>
                      </button>
                    </div>
                  </div>

                  {/* Company Phones */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-slate-600">
                      Company Phone Numbers
                    </label>
                    {expressCompanyPhones.map((phoneItem, idx) => (
                      <div key={phoneItem.id ? `${phoneItem.id}_${idx}` : `ecp_${idx}`} className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
                        <CustomLabelSelect
                          value={phoneItem.label}
                          onChange={(val) => handleCompanyPhoneChange(phoneItem.id, 'label', val)}
                          options={PHONE_LABEL_DEFAULT_OPTIONS}
                          className="w-28 sm:w-32"
                        />
                        <input
                          type="text"
                          value={phoneItem.number}
                          onChange={(e) => handleCompanyPhoneChange(phoneItem.id, 'number', e.target.value)}
                          placeholder="+971 4 123 4567"
                          className="flex-1 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs font-mono focus:outline-hidden"
                        />
                        {/* Primary Dialed Radio Toggle */}
                        <button
                          type="button"
                          onClick={() => setPrimaryDialedPhoneId(phoneItem.id)}
                          className={`shrink-0 flex items-center gap-1 px-2 py-1.5 rounded-xl border text-[10px] font-bold transition cursor-pointer ${
                            primaryDialedPhoneId === phoneItem.id
                              ? 'bg-blue-50 text-blue-700 border-blue-300 font-extrabold shadow-2xs'
                              : 'bg-white text-slate-500 border-slate-200 hover:text-slate-800 hover:border-slate-300'
                          }`}
                          title="Set as primary dialed target number for this activity log"
                        >
                          <span className={`w-2.5 h-2.5 rounded-full border flex items-center justify-center shrink-0 ${
                            primaryDialedPhoneId === phoneItem.id ? 'border-blue-600 bg-blue-600' : 'border-slate-400'
                          }`}>
                            {primaryDialedPhoneId === phoneItem.id && <span className="w-1 h-1 rounded-full bg-white" />}
                          </span>
                          <span>{primaryDialedPhoneId === phoneItem.id ? '🎯 Dialed' : 'Set Dialed'}</span>
                        </button>
                        {renderPhoneActionButton(phoneItem.number)}
                        {expressCompanyPhones.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCompanyPhone(phoneItem.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Remove Phone"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={handleAddCompanyPhone}
                      className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-600 hover:text-amber-700 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>+ Add Company Phone</span>
                    </button>
                  </div>

                  {/* Company Emails */}
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs font-medium text-slate-600">
                      Company Emails
                    </label>
                    {expressCompanyEmails.map((emailItem, idx) => (
                      <div key={emailItem.id ? `${emailItem.id}_${idx}` : `ece_${idx}`} className="flex items-center gap-1.5">
                        <CustomLabelSelect
                          value={emailItem.label}
                          onChange={(val) => handleCompanyEmailChange(emailItem.id, 'label', val)}
                          options={EMAIL_LABEL_DEFAULT_OPTIONS}
                          className="w-28 sm:w-32"
                        />
                        <input
                          type="email"
                          value={emailItem.email}
                          onChange={(e) => handleCompanyEmailChange(emailItem.id, 'email', e.target.value)}
                          placeholder="info@company.com"
                          className="flex-1 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs font-mono focus:outline-hidden"
                        />
                        {expressCompanyEmails.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCompanyEmail(emailItem.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Remove Email"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={handleAddCompanyEmail}
                      className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-600 hover:text-amber-700 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>+ Add Company Email</span>
                    </button>
                  </div>

                  {/* Company Links */}
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs font-medium text-slate-600">Company Portals & Links</label>
                    <datalist id="express-link-tags">
                      <option value="Website" />
                      <option value="LinkedIn" />
                      <option value="Facebook" />
                      <option value="Instagram" />
                      <option value="Twitter" />
                      <option value="Portal" />
                    </datalist>
                    {expressCompanyLinks.map((linkItem, idx) => (
                      <div key={linkItem.id || `ecl_${idx}`} className="flex items-center gap-1.5">
                        <input
                          list="express-link-tags"
                          value={linkItem.label}
                          onChange={(e) => handleCompanyLinkChange(linkItem.id, 'label', e.target.value)}
                          placeholder="Tag (e.g. Website)"
                          className="w-28 sm:w-32 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs focus:outline-none shrink-0"
                        />
                        <input
                          type="url"
                          value={linkItem.url}
                          onChange={(e) => handleCompanyLinkChange(linkItem.id, 'url', e.target.value)}
                          placeholder="https://..."
                          className="flex-1 min-w-0 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs font-mono focus:outline-none"
                        />
                        {expressCompanyLinks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveCompanyLink(linkItem.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5"/>
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={handleAddCompanyLink}
                      className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-amber-600 hover:text-amber-700 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3"/>
                      <span>+ Add Link</span>
                    </button>
                  </div>
                </div>

                {/* SECTION 2: CONTACT PERSON DETAILS */}
                <div className="p-3.5 bg-slate-50/70 border border-slate-200/80 rounded-2xl space-y-3">
                  <div className="flex items-center gap-2 pb-1 border-b border-slate-200/80">
                    <User className="h-4 w-4 text-blue-600 shrink-0" />
                    <span className="text-xs font-bold text-blue-700 uppercase tracking-wider">
                      2. Contact Person Info (Optional)
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Person Name
                      </label>
                      <input
                        type="text"
                        value={expressContactName}
                        onChange={(e) => setExpressContactName(e.target.value)}
                        placeholder="e.g. John Doe"
                        className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 mb-1">
                        Designation / Role
                      </label>
                      <input
                        type="text"
                        value={expressContactRole}
                        onChange={(e) => setExpressContactRole(e.target.value)}
                        placeholder="e.g. Procurement Manager"
                        className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden"
                      />
                    </div>
                  </div>

                  {/* Direct Phones */}
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs font-medium text-slate-600">
                      Direct Phones
                    </label>
                    {expressContactPhones.map((phoneItem, idx) => (
                      <div key={phoneItem.id ? `${phoneItem.id}_${idx}` : `ctp_${idx}`} className="flex items-center gap-1.5 flex-wrap sm:flex-nowrap">
                        <CustomLabelSelect
                          value={phoneItem.label}
                          onChange={(val) => handleContactPhoneChange(phoneItem.id, 'label', val)}
                          options={PHONE_LABEL_DEFAULT_OPTIONS}
                          className="w-28 sm:w-32"
                        />
                        <input
                          type="text"
                          value={phoneItem.number}
                          onChange={(e) => handleContactPhoneChange(phoneItem.id, 'number', e.target.value)}
                          placeholder="+971 50 123 4567"
                          className="flex-1 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs font-mono focus:outline-hidden"
                        />
                        {/* Primary Dialed Radio Toggle */}
                        <button
                          type="button"
                          onClick={() => setPrimaryDialedPhoneId(phoneItem.id)}
                          className={`shrink-0 flex items-center gap-1 px-2 py-1.5 rounded-xl border text-[10px] font-bold transition cursor-pointer ${
                            primaryDialedPhoneId === phoneItem.id
                              ? 'bg-blue-50 text-blue-700 border-blue-300 font-extrabold shadow-2xs'
                              : 'bg-white text-slate-500 border-slate-200 hover:text-slate-800 hover:border-slate-300'
                          }`}
                          title="Set as primary dialed target number for this activity log"
                        >
                          <span className={`w-2.5 h-2.5 rounded-full border flex items-center justify-center shrink-0 ${
                            primaryDialedPhoneId === phoneItem.id ? 'border-blue-600 bg-blue-600' : 'border-slate-400'
                          }`}>
                            {primaryDialedPhoneId === phoneItem.id && <span className="w-1 h-1 rounded-full bg-white" />}
                          </span>
                          <span>{primaryDialedPhoneId === phoneItem.id ? '🎯 Dialed' : 'Set Dialed'}</span>
                        </button>
                        {renderPhoneActionButton(phoneItem.number)}
                        {expressContactPhones.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveContactPhone(phoneItem.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Remove Phone"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={handleAddContactPhone}
                      className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>+ Add Direct Phone</span>
                    </button>
                  </div>

                  {/* Direct Emails */}
                  <div className="space-y-1.5 pt-1">
                    <label className="block text-xs font-medium text-slate-600">
                      Direct Emails
                    </label>
                    {expressContactEmails.map((emailItem, idx) => (
                      <div key={emailItem.id ? `${emailItem.id}_${idx}` : `cte_${idx}`} className="flex items-center gap-1.5">
                        <CustomLabelSelect
                          value={emailItem.label}
                          onChange={(val) => handleContactEmailChange(emailItem.id, 'label', val)}
                          options={EMAIL_LABEL_DEFAULT_OPTIONS}
                          className="w-28 sm:w-32"
                        />
                        <input
                          type="email"
                          value={emailItem.email}
                          onChange={(e) => handleContactEmailChange(emailItem.id, 'email', e.target.value)}
                          placeholder="direct@company.com"
                          className="flex-1 bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-2.5 py-1.5 text-xs font-mono focus:outline-hidden"
                        />
                        {expressContactEmails.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveContactEmail(emailItem.id)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Remove Email"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={handleAddContactEmail}
                      className="mt-1 flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-700 transition-colors cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>+ Add Direct Email</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Channel Selector */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                Interaction Channel
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
                {CHANNELS.map((ch) => {
                  const isSelected =
                    channel === ch ||
                    (isPhoneChannel(ch) && isPhoneChannel(channel)) ||
                    (isMessageChannel(ch) && isMessageChannel(channel)) ||
                    (ch.toLowerCase().includes('meeting') && String(channel).toLowerCase().includes('meeting')) ||
                    (isInternalTaskChannel(ch) && isInternalTaskChannel(channel));

                  const renderIcon = () => {
                    const norm = ch.toLowerCase();
                    if (norm.includes('call') || norm.includes('phone')) return <Phone className="h-4 w-4 shrink-0" />;
                    if (norm.includes('message') || norm.includes('whatsapp') || norm.includes('sms')) return <MessageSquare className="h-4 w-4 shrink-0" />;
                    if (norm.includes('email')) return <Mail className="h-4 w-4 shrink-0" />;
                    if (norm.includes('meeting')) return <Users className="h-4 w-4 shrink-0" />;
                    if (norm.includes('visit') || norm.includes('site')) return <MapPin className="h-4 w-4 shrink-0" />;
                    if (norm.includes('task') || norm.includes('admin')) return <Briefcase className="h-4 w-4 shrink-0" />;
                    return null;
                  };

                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => handleChannelSelect(ch as any)}
                      className={`flex items-center justify-center space-x-1.5 py-2.5 px-2 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                      }`}
                    >
                      {renderIcon()}
                      <span className="text-center leading-tight whitespace-normal text-[11px] font-bold">{ch === "Message (WhatsApp/SMS)" ? "Message" : ch}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Dynamic Status / Disposition Toggle */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {(isMessageChannel(interactionChannel) ? "MESSAGE" : isInternalTask ? "TASK" : interactionChannel.toUpperCase())} STATUS / DISPOSITION
                </label>
                {isPhoneChannel(interactionChannel) && (
                  <span className="text-[10px] text-slate-500 font-medium">
                    1-Click Next-Step Defaults
                  </span>
                )}
              </div>

              {isPhoneChannel(interactionChannel) ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                  {QUICK_CALL_DISPOSITIONS.map((disp) => {
                    const isActive =
                      (disp.id === 'call_dropped' && (status === 'Follow-Up Required' || outcome === 'Call Dropped / Disconnected')) ||
                      (disp.id === 'connected' && (status === 'Completed' || status === 'Completed / Connected') && outcome !== 'Call Dropped / Disconnected') ||
                      (disp.id === 'scheduled' && (status === 'Scheduled' || status === 'Scheduled / Planned')) ||
                      (disp.id === 'no_answer_busy' && (status === 'No Answer' || status === 'Busy')) ||
                      (disp.id === 'invalid' && (status === 'Invalid Number' || status === 'Invalid'));
                    const IconComp = disp.icon;

                    return (
                      <button
                        key={disp.id}
                        type="button"
                        id={`drawer-disposition-btn-${disp.id}`}
                        onClick={() => handleSelectCallDisposition(disp)}
                        className={`p-2.5 rounded-xl text-left border transition-all cursor-pointer flex flex-col justify-between min-h-[72px] ${
                          isActive ? disp.activeClass : disp.inactiveClass
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <IconComp className="w-4 h-4 shrink-0" />
                          {isActive && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                        </div>
                        <div>
                          <div className="font-bold text-xs leading-tight">
                            {disp.label}
                          </div>
                          <div className={`text-[10px] mt-0.5 leading-tight ${isActive ? 'text-white/80' : 'text-slate-500'}`}>
                            {disp.sublabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="flex flex-wrap gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
                  {getStatusesForChannel(interactionChannel).map((st) => {
                    const isActive =
                      status === st ||
                      (st === 'Received' && (status === 'Received' || status === 'Received / Inbound')) ||
                      (st === 'Sent' && (status === 'Completed' || status === 'Sent' || status === 'Sent / Completed')) ||
                      (st === 'Completed' && (status === 'Completed' || status === 'Completed / Conducted' || status === 'Completed / Connected')) ||
                      (st === 'Scheduled / Planned' && (status === 'Scheduled' || status === 'Scheduled / Planned' || status === 'Scheduled / Draft')) ||
                      (st === 'Failed / Bounced' && (status === 'Failed' || status === 'Failed / Bounced')) ||
                      (st === 'Cancelled' && (status === 'Cancelled' || status === 'Cancelled / Declined')) ||
                      (st === 'In Progress' && status === 'In Progress');

                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          const newStatus: CallStatus = st as CallStatus;
                          setStatus(newStatus);
                          if (!isSuccessStatus(newStatus)) {
                            setOutcome('');
                          } else if (newStatus === 'Received' && (!outcome || outcome === 'Message Sent / Awaiting Reply')) {
                            setOutcome('Enquiry Received');
                          } else if (newStatus === 'Sent') {
                            setOutcome('Message Sent / Awaiting Reply');
                          }
                          if (st === 'Scheduled / Planned') {
                            if (!followupDate) {
                              applyFollowUpPreset('tomorrow');
                            }
                            setTimeout(() => {
                              const input = document.getElementById('drawer-next-followup-datetime') as HTMLInputElement | null;
                              if (input) {
                                input.focus();
                                if (typeof (input as any).showPicker === 'function') {
                                  try { (input as any).showPicker(); } catch {}
                                }
                              }
                            }, 50);
                          }
                        }}
                        className={`flex-1 min-w-[100px] py-2 px-2 rounded-lg text-xs font-medium transition-all text-center cursor-pointer ${
                          isActive
                            ? 'bg-white text-blue-700 border border-blue-200 shadow-2xs font-semibold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/60'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* VENDOR PROCUREMENT SNAPSHOT BANNER (When Selected Company is a Vendor / Supplier) */}
            {!isInternalTask && vendorSnapshot && (
              <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded bg-indigo-600 text-white text-[10px] font-bold uppercase tracking-wider">
                      Vendor 360° Context
                    </span>
                    <span className="text-xs font-bold text-indigo-950">
                      {vendorSnapshot.openPOs.length} Open POs • {vendorSnapshot.unpaidBills.length} Unpaid Bills
                    </span>
                  </div>
                  <span className="font-mono text-xs font-extrabold text-amber-800 bg-amber-100/80 border border-amber-200 px-2 py-0.5 rounded-lg">
                    Payable: AED {vendorSnapshot.netPayable.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {(vendorSnapshot.openPOs.length > 0 || vendorSnapshot.unpaidBills.length > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 mr-1">
                      Tag Reference:
                    </span>
                    {vendorSnapshot.openPOs.slice(0, 4).map((po) => {
                      const poRef = po.purchase_order_metadata?.po_ref || po.formatted_quote_ref;
                      return (
                        <button
                          key={po.id}
                          type="button"
                          onClick={() => {
                            const tag = `[Ref: ${poRef}]`;
                            setNotes((prev) => (prev.includes(tag) ? prev : prev ? `${tag} ${prev}` : `${tag} `));
                            setPurpose('PO Delivery Follow-up');
                          }}
                          className="px-2 py-0.5 rounded-md bg-white hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-mono text-[10.5px] font-bold transition cursor-pointer"
                        >
                          {poRef}
                        </button>
                      );
                    })}
                    {vendorSnapshot.unpaidBills.slice(0, 4).map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          const tag = `[Ref: ${b.bill_number} / Inv ${b.vendor_invoice_no}]`;
                          setNotes((prev) => (prev.includes(tag) ? prev : prev ? `${tag} ${prev}` : `${tag} `));
                          setPurpose('Payment / SOA Reconciliation');
                        }}
                        className="px-2 py-0.5 rounded-md bg-white hover:bg-amber-100 text-amber-800 border border-amber-200 font-mono text-[10.5px] font-bold transition cursor-pointer"
                      >
                        {b.bill_number}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Outcome & Purpose Grid */}
            {!isInternalTask && (
              <div className={`grid gap-3 ${showOutcomeSelector ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                {showOutcomeSelector && (
                  <div>
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                      {interactionChannel.toUpperCase()} OUTCOME
                    </label>
                    <select
                      value={outcome}
                      onChange={(e) => {
                        setOutcome(e.target.value);
                        setValidationError(null);
                      }}
                      className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden font-semibold cursor-pointer"
                    >
                      <option value="" disabled>
                        Select an outcome...
                      </option>
                      {(() => {
                        const allKnownOptions = new Set(UNIFIED_OUTCOME_GROUPS.flatMap((g) => g.options));
                        const legacyOption = outcome && !allKnownOptions.has(outcome) ? outcome : null;

                        return (
                          <>
                            {UNIFIED_OUTCOME_GROUPS.map((group) => {
                              const emoji = group.sentiment === 'positive' ? '🟢' : group.sentiment === 'neutral' ? '🟡' : '🔴';
                              return (
                                <optgroup key={group.label} label={`${emoji} ${group.label}`}>
                                  {group.options.map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            })}
                            {legacyOption && (
                              <optgroup label="⚪ LEGACY OUTCOME">
                                <option value={legacyOption}>{legacyOption}</option>
                              </optgroup>
                            )}
                          </>
                        );
                      })()}
                    </select>
                  </div>
                )}

                <div>
                  <label htmlFor="quick-activity-purpose-select" className="block text-xs font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                    {interactionChannel.toUpperCase()} PURPOSE
                  </label>
                  <select
                    id="quick-activity-purpose-select"
                    value={purpose}
                    onChange={(e) => {
                      const newPurpose = e.target.value;
                      setPurpose(newPurpose);
                      const normChan = interactionChannel.toLowerCase();
                      const isAsync = normChan.includes('email') || normChan.includes('message') || normChan.includes('whatsapp') || normChan.includes('sms');
                      if (newPurpose === 'Inbound' && isAsync && (status === 'Sent' || status === 'Completed')) {
                        setStatus('Received');
                        if (!outcome || outcome === 'Message Sent / Awaiting Reply') {
                          setOutcome('Enquiry Received');
                        }
                      }
                    }}
                    className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl px-3 py-2 text-xs focus:outline-hidden font-semibold cursor-pointer"
                  >
                    {(() => {
                      const procurementPurposes = [
                        'PO Delivery Follow-up',
                        'GRN / Discrepancy Resolution',
                        'Payment / SOA Reconciliation'
                      ];
                      const combinedPurposes = Array.from(
                        new Set([...availablePurposes, ...procurementPurposes])
                      );
                      const legacyOption =
                        purpose && !combinedPurposes.includes(purpose) ? purpose : null;
                      return (
                        <>
                          {combinedPurposes.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                          {legacyOption && (
                            <option key={legacyOption} value={legacyOption}>
                              {legacyOption}
                            </option>
                          )}
                        </>
                      );
                    })()}
                  </select>
                </div>
              </div>
            )}

            {/* Requirement Notes & Voice Dictation */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  {isInternalTask ? 'Task Details & Requirement Notes' : 'Interaction Notes / Summary'}
                </label>
                <div className="flex items-center gap-2">
                  {recognitionRef.current && (
                    <button
                      type="button"
                      onClick={toggleListening}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
                        isListening
                          ? 'bg-rose-600 text-white animate-pulse'
                          : 'bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200'
                      }`}
                    >
                      {isListening ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                      <span>{isListening ? 'Listening...' : 'Dictate'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleAiAssist('summarize_notes')}
                    disabled={isSummarizing || !notes.trim()}
                    className="px-2 py-1 rounded-md bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-700 text-[11px] font-semibold flex items-center gap-1 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isSummarizing ? (
                      <Loader2 className="h-3 w-3 animate-spin text-purple-600" />
                    ) : (
                      <Sparkles className="h-3 w-3 text-purple-600" />
                    )}
                    <span>AI Polish</span>
                  </button>
                </div>
              </div>

              <textarea
                ref={notesTextareaRef}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={isInternalTask ? 5 : 3}
                placeholder={isInternalTask ? "Document task details, internal checklist, admin progress, or deliverables..." : "Log discussion points, customer feedback, project specifications..."}
                className={`w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl p-3 text-xs focus:outline-hidden transition-all ${
                  isInternalTask ? 'min-h-[120px]' : 'min-h-[80px]'
                }`}
              />
            </div>

            {/* Rich Follow-Up Scheduling Widget */}
            {(() => {
              const isCurScheduled = status === 'Scheduled' || status === 'Scheduled / Planned' || status === 'Scheduled / Draft';
              const isFollowupEncouraged =
                isCurScheduled ||
                status === 'No Answer' ||
                status === 'Busy' ||
                outcome === 'Call Back Later' ||
                outcome === 'Line Busy' ||
                outcome === 'No Answer' ||
                outcome === 'Follow-Up Scheduled';
              const isFollowupMissing = isFollowupEncouraged && !followupDate;

              return (
                <div className="p-3.5 bg-slate-50/70 border border-slate-200/80 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                      <CalendarClock className="w-4 h-4 text-blue-600" />
                      <span>{isCurScheduled ? 'Scheduled Date & Time *' : 'Next Follow-Up Scheduling'}</span>
                    </label>
                    {followupDate && (
                      <button
                        type="button"
                        id="drawer-clear-followup-button"
                        onClick={() => {
                          setFollowupDate('');
                          setActiveFollowUpPreset(null);
                        }}
                        className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 cursor-pointer"
                      >
                        Clear Schedule
                      </button>
                    )}
                  </div>

                  {isFollowupMissing && (
                    <div className="w-full">
                      <span className="text-[10px] font-bold text-amber-800 inline-flex items-center gap-1.5 bg-amber-50 px-2.5 py-1 rounded-md border border-amber-200 animate-pulse">
                        <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>Required for {isCurScheduled ? 'Scheduled tasks' : status === 'Busy' || status === 'No Answer' ? status : outcome || 'this disposition'}</span>
                      </span>
                    </div>
                  )}

                  {/* Target Channel Selector */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[11px] font-semibold text-slate-600">
                        Follow-up via:
                      </span>
                      <span className="text-[10px] text-slate-500">
                        Target interaction channel
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {(
                        [
                          { channel: 'Phone Call' as MasterActivityChannel, label: 'Phone Call', icon: PhoneCall },
                          { channel: 'Message (WhatsApp/SMS)' as MasterActivityChannel, label: 'WhatsApp', icon: MessageSquare },
                          { channel: 'Email' as MasterActivityChannel, label: 'Email', icon: Mail },
                          { channel: 'Meeting (Virtual/In-Person)' as MasterActivityChannel, label: 'Meeting', icon: Users }
                        ] as const
                      ).map((item) => {
                        const isSelected = followUpChannel === item.channel;
                        const IconComp = item.icon;
                        return (
                          <button
                            key={item.channel}
                            type="button"
                            id={`drawer-followup-channel-btn-${item.label.toLowerCase().replace(/[^a-z0-9]/g, '-')}`}
                            onClick={() => setFollowUpChannel(item.channel)}
                            className={`flex items-center justify-center space-x-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold transition cursor-pointer border ${
                              isSelected
                                ? 'bg-blue-600 text-white border-blue-500 shadow-xs ring-1 ring-blue-400/40'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <IconComp className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preset Buttons Row */}
                  <div>
                    <div className="text-[11px] font-semibold text-slate-600 mb-1.5">
                      Quick Date Presets:
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        id="drawer-preset-later-today-button"
                        onClick={() => applyFollowUpPreset('laterToday')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          activeFollowUpPreset === 'laterToday'
                            ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        Later Today (+2h)
                      </button>
                      <button
                        type="button"
                        id="drawer-preset-this-afternoon-button"
                        onClick={() => applyFollowUpPreset('thisAfternoon')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          activeFollowUpPreset === 'thisAfternoon'
                            ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        This Afternoon (4:00 PM)
                      </button>
                      <button
                        type="button"
                        id="drawer-preset-tomorrow-button"
                        onClick={() => applyFollowUpPreset('tomorrow')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          activeFollowUpPreset === 'tomorrow'
                            ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        +1 Day
                      </button>
                      <button
                        type="button"
                        id="drawer-preset-3days-button"
                        onClick={() => applyFollowUpPreset('3days')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          activeFollowUpPreset === '3days'
                            ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        +3 Days
                      </button>
                      <button
                        type="button"
                        id="drawer-preset-1week-button"
                        onClick={() => applyFollowUpPreset('1week')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          activeFollowUpPreset === '1week'
                            ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        +1 Week
                      </button>
                      <button
                        type="button"
                        id="drawer-preset-custom-button"
                        onClick={() => applyFollowUpPreset('custom')}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer border ${
                          activeFollowUpPreset === 'custom'
                            ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        Custom
                      </button>
                      {followupDate && (
                        <button
                          type="button"
                          id="drawer-preset-clear-button"
                          onClick={() => {
                            setFollowupDate('');
                            setActiveFollowUpPreset(null);
                          }}
                          className="px-2.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 flex items-center justify-center gap-1"
                        >
                          <X className="w-3 h-3" />
                          <span>Clear</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Scheduled Date & Time picker + Follow-Up Intent Input */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label htmlFor="drawer-next-followup-datetime" className="block text-[11px] font-semibold text-slate-600">
                          Scheduled Date & Time
                        </label>
                        {followupDate && (
                          <button
                            type="button"
                            id="drawer-clear-datetime-btn"
                            onClick={() => {
                              setFollowupDate('');
                              setActiveFollowUpPreset(null);
                            }}
                            className="text-[10px] font-medium text-rose-600 hover:text-rose-700 transition-colors cursor-pointer flex items-center gap-1"
                          >
                            <X className="w-3 h-3" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>
                      <input
                        type="datetime-local"
                        id="drawer-next-followup-datetime"
                        value={followupDate}
                        onChange={(e) => {
                          setFollowupDate(e.target.value);
                          setActiveFollowUpPreset('custom');
                        }}
                        className={`w-full px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono transition-all focus:outline-hidden dark:[color-scheme:dark] ${
                          isFollowupMissing
                            ? 'border-2 border-amber-400 ring-2 ring-amber-500/20'
                            : followupDate
                            ? 'border-2 border-blue-500 text-blue-900 dark:text-blue-300 font-bold'
                            : 'border border-slate-300 dark:border-slate-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20'
                        }`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Follow-Up Intent / Next Step
                      </label>
                      <input
                        type="text"
                        id="drawer-next-followup-intent"
                        value={followupIntent}
                        onChange={(e) => setFollowupIntent(e.target.value)}
                        placeholder="e.g. Call back regarding quote revisions..."
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl focus:outline-hidden font-medium transition"
                      />
                    </div>
                  </div>

                  {/* Persistent Selected Date & Channel Confirmation Badge */}
                  {followupDate && (
                    <div className="flex items-center justify-between px-3 py-2 rounded-xl bg-blue-50 border border-blue-200 text-blue-800 text-xs font-mono font-bold shadow-2xs">
                      <div className="flex items-center gap-2">
                        <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                        <span>Scheduled: {new Date(followupDate).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })} via {followUpChannel}</span>
                      </div>
                      <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    </div>
                  )}
                </div>
              );
            })()}

            {/* On-Demand + Toggles for Secondary Activity Context */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex flex-wrap gap-2">
                {selectedCompanyId && (
                  <button
                    type="button"
                    onClick={() => setShowLinkedEnquiryToggle((prev) => !prev)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition flex items-center gap-1 cursor-pointer ${
                      showLinkedEnquiryToggle || selectedEnquiryId
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <span>{showLinkedEnquiryToggle || selectedEnquiryId ? '−' : '+'} Link to Specific Enquiry / Quote</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowDraftAndPurposeToggle((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition flex items-center gap-1 cursor-pointer ${
                    showDraftAndPurposeToggle || whatsappDraft
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{showDraftAndPurposeToggle || whatsappDraft ? '−' : '+'} WhatsApp Draft</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowGovernanceToggle((prev) => !prev)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition flex items-center gap-1 cursor-pointer ${
                    showGovernanceToggle || isDnc
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <span>{showGovernanceToggle || isDnc ? '−' : '+'} Governance / DNC</span>
                </button>
              </div>
            </div>

            {/* DNC Opt-Out Checkbox (Collapsed behind + Governance / DNC toggle unless checked) */}
            {(showGovernanceToggle || isDnc) && (
              <div className="pt-1">
                <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-slate-50/70 border border-slate-200/80 cursor-pointer hover:bg-slate-100/70 transition-colors">
                  <input
                    type="checkbox"
                    checked={isDnc}
                    onChange={(e) => setIsDnc(e.target.checked)}
                    className="rounded-md border-slate-300 bg-white text-rose-600 focus:ring-rose-500 h-4 w-4"
                  />
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
                    <div>
                      <span className="text-xs font-bold text-rose-700 block">
                        Mark as Do-Not-Contact (DNC) / Opt-Out
                      </span>
                      <span className="text-[10px] text-slate-500 block">
                        Suppresses contact from future dialer queues and outreach lists
                      </span>
                    </div>
                  </div>
                </label>
              </div>
            )}

            {/* AI WhatsApp Draft Generator Section (Collapsed behind + WhatsApp Draft toggle unless populated) */}
            {(showDraftAndPurposeToggle || Boolean(whatsappDraft)) && (
              <div className="p-3.5 rounded-2xl bg-slate-50/70 border border-slate-200/80 space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="h-4 w-4 text-emerald-600" />
                    <span className="text-xs font-bold text-slate-800">
                      WhatsApp Follow-Up Draft
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleAiAssist('draft_whatsapp')}
                    disabled={isDraftingWhatsapp || !notes.trim()}
                    className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    {isDraftingWhatsapp ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                    )}
                    <span>Generate Draft</span>
                  </button>
                </div>

                {whatsappDraft ? (
                  <div className="space-y-2 pt-1">
                    <textarea
                      value={whatsappDraft}
                      onChange={(e) => setWhatsappDraft(e.target.value)}
                      rows={3}
                      className="w-full bg-white border border-slate-300 text-slate-900 placeholder-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20 rounded-xl p-2.5 text-xs focus:outline-hidden font-sans"
                    />
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={handleCopyAndSendWhatsapp}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition-colors shadow-xs cursor-pointer"
                      >
                        {copiedWhatsapp ? <Check className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
                        <span>{copiedWhatsapp ? 'Copied & Opening...' : 'Send via WhatsApp'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500 italic">
                    Click 'Generate Draft' to create a personalized WhatsApp follow-up based on your notes.
                  </p>
                )}
              </div>
            )}

            {aiError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 flex items-center justify-between text-xs text-rose-700">
                <span>{aiError}</span>
                <button
                  type="button"
                  onClick={() => setShowGeminiKeyModal(true)}
                  className="px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-semibold flex items-center gap-1 transition-colors shrink-0 ml-2 cursor-pointer"
                >
                  <KeyRound className="h-3 w-3" />
                  <span>Config Key</span>
                </button>
              </div>
            )}
            </>
            )}
          </form>

          {/* Retractable Activity History Timeline (side-by-side on sm+, slide-over on mobile) */}
          {isHistoryDrawerOpen && (
            <div className="w-full sm:w-[480px] lg:w-[520px] border-t sm:border-t-0 sm:border-l border-slate-200 flex flex-col h-full bg-white shrink-0 absolute sm:relative inset-0 sm:inset-auto z-20">
              <CompanyActivityTimeline
                historyLogs={activeCompanyLogs}
                enquiries={activeCompanyEnquiries}
                companyName={selectedCompanyName || 'Selected Account'}
                companyId={selectedCompanyId}
                contacts={contacts}
                salespersons={salespersons}
                onClose={() => setIsHistoryDrawerOpen(false)}
                onSelectCallLog={(log) => {
                  if (onInspectCompany && log.company_id) {
                    onInspectCompany(log.company_id);
                  }
                }}
                user={user}
                showHeader={true}
              />
            </div>
          )}
        </div>

          {/* Drawer Footer Actions */}
          <div className="bg-slate-50/90 border-t border-slate-200 px-6 py-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleReset}
              className="px-3 py-2 text-xs font-semibold text-slate-500 hover:text-slate-800 transition-colors cursor-pointer"
            >
              Reset Form
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={requestDrawerClose}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className={`px-5 py-2 rounded-xl text-white text-xs font-bold shadow-lg flex items-center gap-2 transition-all disabled:opacity-50 cursor-pointer ${
                  isInternalOps
                    ? 'bg-indigo-600 hover:bg-indigo-500 shadow-indigo-600/20'
                    : 'bg-blue-600 hover:bg-blue-500 shadow-blue-600/20'
                }`}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-white" />
                    <span>{isInternalOps ? 'Saving Task...' : 'Saving Activity...'}</span>
                  </>
                ) : (
                  <>
                    {isInternalOps ? <Briefcase className="h-4 w-4 text-white" /> : <Check className="h-4 w-4 text-white" />}
                    <span>
                      {isInternalOps
                        ? (existingLog || logToEdit ? 'Update Internal Task' : 'Save Internal Task')
                        : (existingLog || logToEdit ? 'Update Log' : 'Save Activity Log')}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Gemini API Key Modal */}
      {showGeminiKeyModal && (
        <GeminiKeyModal
          isOpen={showGeminiKeyModal}
          onClose={() => setShowGeminiKeyModal(false)}
        />
      )}

      <DiscardChangesModal
        isOpen={showDrawerDiscardConfirm}
        onKeepEditing={() => setShowDrawerDiscardConfirm(false)}
        onDiscard={() => {
          setShowDrawerDiscardConfirm(false);
          onClose();
        }}
        title="Discard unsaved activity?"
        message="You have unsaved notes or details in this activity log. Closing now will discard them."
      />

      {showScanCompanyModal && (
        <ScanCompanyModal
          isOpen={showScanCompanyModal}
          onClose={() => setShowScanCompanyModal(false)}
          workspaceId={activeWorkspaceId || activeWorkspace?.id || 'ws_default'}
          companies={companies}
          contacts={contacts}
          industryOptions={industryTypes
            .map((opt: any) => (typeof opt === 'string' ? opt : opt?.name))
            .filter(Boolean)}
          triggerToast={(msg, type) => triggerToast?.(msg, type === 'warning' ? 'info' : type)}
          onComplete={({ company, contacts: addedContacts }) => {
            if (setCompanies) {
              setCompanies((prev) =>
                prev.some((c) => c.id === company.id)
                  ? prev.map((c) => (c.id === company.id ? company : c))
                  : [company, ...prev]
              );
            }
            if (onUpdateCompany) {
              onUpdateCompany(company);
            }
            if (addedContacts.length > 0) {
              if (setContacts) {
                setContacts((prev) => {
                  const existingIds = new Set(prev.map((c) => c.id));
                  const next = [...prev];
                  for (const ct of addedContacts) {
                    if (ct.id && existingIds.has(ct.id)) {
                      const idx = next.findIndex((x) => x.id === ct.id);
                      if (idx >= 0) next[idx] = ct;
                    } else {
                      next.unshift(ct);
                      if (ct.id) existingIds.add(ct.id);
                    }
                  }
                  return next;
                });
              }
              if (onUpdateContact) {
                addedContacts.forEach((ct) => onUpdateContact(ct));
              }
            }
            setLinkMode('crm');
            const chosenContact =
              addedContacts.find((c) => c.is_primary) ||
              addedContacts[0] ||
              contacts.find((ct) => !ct.is_deleted && ct.company_id === company.id && ct.is_primary) ||
              contacts.find((ct) => !ct.is_deleted && ct.company_id === company.id);
            handleSelectCompany(company, chosenContact);
            setShowScanCompanyModal(false);
          }}
        />
      )}
    </AnimatePresence>
  );
};

export default QuickActivityDrawer;
