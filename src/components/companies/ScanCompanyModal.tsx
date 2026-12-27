import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Camera,
  Upload,
  Sparkles,
  X,
  FileText,
  Image as ImageIcon,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Building2,
  UserPlus,
  Users,
  Trash2,
  Plus,
  Loader2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  RotateCcw,
  GitMerge,
  ShieldCheck,
  Phone,
  Mail,
  Globe,
  MapPin,
  StopCircle,
  Star,
} from 'lucide-react';
import { Z_NESTED_MODAL } from '../../constants/zIndex';
import { useEscapeLayer } from '../../hooks/useEscapeLayer';
import { ESCAPE_PRIORITY_NESTED_MODAL } from '../../utils/escapeStack';
import { DiscardChangesModal } from '../common/DiscardChangesModal';
import { sanitizeCompanyNameAndSuffix } from './CreateCompanyModal';
import {
  type Company,
  type Contact,
  type ContactMethod,
  type LabeledHandle,
  type LegalSuffix,
  getCompanyPhones,
  getCompanyEmails,
  isSamePhoneNumber,
  resolveCountryCode,
} from '../../types';
import {
  type NormalizedCompanyScanResult,
  type CompanyScanSourceType,
  type CompanyScanConfidence,
  type CompanyScanDuplicateReason,
  normalizeUaeTrn,
  normalizeWebsiteUrl,
  normalizeUaeEmirate,
  normalizeTradeLicenseExpiry,
  findCompanyScanDuplicates,
} from '../../utils/companyScanNormalizer';
import {
  scanCompanyWithAI,
  MAX_COMPANY_SCAN_ATTACHMENTS,
  MAX_COMPANY_SCAN_BASE64_BYTES,
} from '../../utils/aiExtractionClient';
import { findDuplicateContact } from '../../utils/fuzzyMatch';
import {
  computeCanonicalName,
  generateCompanySearchTerms,
  generateContactSearchTerms,
} from '../../utils/defaults';
import { safeAddDoc, safeUpdateDoc } from '../../firebase';
import { CompanyRepository } from '../../services/repositories/CompanyRepository';

export type ScanCompanySaveMode = 'created' | 'merged' | 'contact_added';

export interface ScanCompanyModalCompleteResult {
  company: Company;
  contacts: Contact[];
  mode: ScanCompanySaveMode;
}

export interface ScanCompanyModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  companies: Company[];
  contacts: Contact[];
  industryOptions?: string[];
  onComplete: (result: ScanCompanyModalCompleteResult) => void;
  triggerToast?: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
  initialFiles?: File[];
  initialText?: string;
}

interface StagedFileItem {
  id: string;
  file: File;
  previewUrl?: string;
}

interface EditableContactRow {
  id: string;
  full_name: string;
  designation: string;
  mobile: string;
  landline: string;
  email: string;
  whatsapp: string;
  is_primary: boolean;
}

const LEGAL_SUFFIX_SELECT_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'None', value: '' },
  { label: 'LLC', value: 'LLC' },
  { label: 'FZE', value: 'FZE' },
  { label: 'FZC', value: 'FZC' },
  { label: 'Co. LLC', value: 'Co. LLC' },
  { label: 'Ltd', value: 'Ltd' },
  { label: 'W.L.L.', value: 'W.L.L.' },
  { label: 'Est.', value: 'Est.' },
  { label: 'PJSC', value: 'PJSC' },
  { label: 'PrJSC', value: 'PrJSC' },
];

const UAE_EMIRATE_SUGGESTIONS = [
  'Dubai',
  'Abu Dhabi',
  'Sharjah',
  'Ajman',
  'Ras Al Khaimah',
  'Fujairah',
  'Umm Al Quwain',
];

const SOURCE_TYPE_LABELS: Record<CompanyScanSourceType, string> = {
  business_card: 'Business Card',
  trade_license: 'UAE Trade License',
  trn_certificate: 'VAT / TRN Certificate',
  letterhead: 'Company Letterhead',
  email_signature: 'Email Signature',
  other: 'Scanned Document',
};

const DUPLICATE_REASON_SHORT_LABELS: Record<CompanyScanDuplicateReason, string> = {
  trn: 'TRN',
  trade_license: 'Trade License',
  domain: 'Domain',
  phone: 'Phone',
  name_fuzzy: 'Name',
};

const ACCEPTED_MIME_OR_EXT_REGEX =
  /\.(png|jpe?g|webp|bmp|gif|heic|heif|pdf|docx|eml|txt)$/i;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function stripUndefined<T extends Record<string, any>>(obj: T): T {
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

function createEmptyContactRow(isPrimary = false): EditableContactRow {
  return {
    id: `ct_row_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    full_name: '',
    designation: '',
    mobile: '',
    landline: '',
    email: '',
    whatsapp: '',
    is_primary: isPrimary,
  };
}

function isSupportedIntakeFile(file: File): boolean {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  if (
    mime === 'application/pdf' ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mime === 'message/rfc822' ||
    mime === 'text/plain'
  ) {
    return true;
  }
  return ACCEPTED_MIME_OR_EXT_REGEX.test(file.name || '');
}

interface TagListInputProps {
  id: string;
  label: string;
  icon: React.ReactNode;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder: string;
  inputType?: 'text' | 'email';
}

const TagListInput: React.FC<TagListInputProps> = ({
  id,
  label,
  icon,
  values,
  onChange,
  placeholder,
  inputType = 'text',
}) => {
  const [draft, setDraft] = useState('');

  const commitDraft = (raw: string) => {
    const parts = raw
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length === 0) {
      setDraft('');
      return;
    }
    const existingLower = new Set(values.map((v) => v.toLowerCase()));
    const next = [...values];
    for (const part of parts) {
      if (!existingLower.has(part.toLowerCase())) {
        existingLower.add(part.toLowerCase());
        next.push(part);
      }
    }
    onChange(next);
    setDraft('');
  };

  return (
    <div>
      <label
        htmlFor={id}
        className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 mb-1.5"
      >
        {icon}
        <span>{label}</span>
      </label>
      <div className="min-h-[42px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-500 transition flex flex-wrap items-center gap-1.5">
        {values.map((val, idx) => (
          <span
            key={`${val}-${idx}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-xs font-medium text-slate-800 max-w-full"
          >
            <span className="truncate max-w-[200px]">{val}</span>
            <button
              type="button"
              onClick={() => onChange(values.filter((_, i) => i !== idx))}
              aria-label={`Remove ${val}`}
              className="text-slate-400 hover:text-rose-600 transition cursor-pointer shrink-0"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          type={inputType}
          value={draft}
          onChange={(e) => {
            const val = e.target.value;
            if (val.includes(',')) {
              commitDraft(val);
            } else {
              setDraft(val);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              commitDraft(draft);
            } else if (e.key === 'Backspace' && !draft && values.length > 0) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={() => {
            if (draft.trim()) commitDraft(draft);
          }}
          placeholder={values.length === 0 ? placeholder : 'Add another...'}
          className="flex-1 min-w-[130px] text-sm text-slate-900 placeholder-slate-400 bg-transparent outline-none py-0.5 px-1"
        />
      </div>
    </div>
  );
};

export const ScanCompanyModal: React.FC<ScanCompanyModalProps> = ({
  isOpen,
  onClose,
  workspaceId,
  companies,
  contacts,
  industryOptions = [],
  onComplete,
  triggerToast,
  initialFiles,
  initialText,
}) => {
  // Stage: 'intake' -> 'review'
  const [stage, setStage] = useState<'intake' | 'review'>('intake');

  // Intake state
  const [stagedFiles, setStagedFiles] = useState<StagedFileItem[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const [scanMode, setScanMode] = useState<'fast' | 'deep'>('fast');
  const [isScanning, setIsScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);

  // Scan metadata
  const [sourceType, setSourceType] = useState<CompanyScanSourceType>('other');
  const [confidence, setConfidence] = useState<CompanyScanConfidence>('medium');
  const [warnings, setWarnings] = useState<string[]>([]);
  const [warningsExpanded, setWarningsExpanded] = useState(false);
  const [aiModelUsed, setAiModelUsed] = useState<string | undefined>(undefined);

  // Editable Company review fields
  const [displayName, setDisplayName] = useState('');
  const [legalSuffix, setLegalSuffix] = useState<string>('');
  const [aliases, setAliases] = useState<string[]>([]);
  const [industryType, setIndustryType] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('UAE');
  const [countryCode, setCountryCode] = useState('');
  const [website, setWebsite] = useState('');
  const [address, setAddress] = useState('');
  const [trn, setTrn] = useState('');
  const [tradeLicenseNo, setTradeLicenseNo] = useState('');
  const [tradeLicenseExpiry, setTradeLicenseExpiry] = useState('');
  const [tradeLicenseAuthority, setTradeLicenseAuthority] = useState('');
  const [generalPhones, setGeneralPhones] = useState<string[]>([]);
  const [generalEmails, setGeneralEmails] = useState<string[]>([]);
  const [notes, setNotes] = useState('');

  // Editable Contacts review rows
  const [contactRows, setContactRows] = useState<EditableContactRow[]>([]);

  // Duplicate resolution state
  const [selectedMatchId, setSelectedMatchId] = useState<string>('');
  const [saveMode, setSaveMode] = useState<ScanCompanySaveMode>('created');
  const [userChoseSaveMode, setUserChoseSaveMode] = useState(false);

  // Save & dirty-close state
  const [isSaving, setIsSaving] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [hasEdits, setHasEdits] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const stagedFilesRef = useRef<StagedFileItem[]>([]);
  stagedFilesRef.current = stagedFiles;

  const revokePreviews = useCallback((items: StagedFileItem[]) => {
    for (const item of items) {
      if (item.previewUrl) {
        try {
          URL.revokeObjectURL(item.previewUrl);
        } catch {
          // ignore
        }
      }
    }
  }, []);

  const resetAllState = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    revokePreviews(stagedFilesRef.current);

    const initItems: StagedFileItem[] = (initialFiles || [])
      .filter(isSupportedIntakeFile)
      .slice(0, MAX_COMPANY_SCAN_ATTACHMENTS)
      .map((file, idx) => ({
        id: `file_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      }));

    setStage('intake');
    setStagedFiles(initItems);
    setPastedText(initialText || '');
    setIsDragging(false);
    setScanMode('fast');
    setIsScanning(false);
    setScanStatus('');
    setErrorBanner(null);
    setInfoBanner(null);

    setSourceType('other');
    setConfidence('medium');
    setWarnings([]);
    setWarningsExpanded(false);
    setAiModelUsed(undefined);

    setDisplayName('');
    setLegalSuffix('');
    setAliases([]);
    setIndustryType('');
    setCity('');
    setCountry('UAE');
    setCountryCode('');
    setWebsite('');
    setAddress('');
    setTrn('');
    setTradeLicenseNo('');
    setTradeLicenseExpiry('');
    setTradeLicenseAuthority('');
    setGeneralPhones([]);
    setGeneralEmails([]);
    setNotes('');
    setContactRows([]);

    setSelectedMatchId('');
    setSaveMode('created');
    setUserChoseSaveMode(false);
    setIsSaving(false);
    setShowDiscardConfirm(false);
    setHasEdits(false);
  }, [initialFiles, initialText, revokePreviews]);

  // Reset cleanly whenever modal opens, and revoke object URLs on close/unmount
  useEffect(() => {
    if (isOpen) {
      resetAllState();
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      revokePreviews(stagedFilesRef.current);
      setStagedFiles([]);
    }
  }, [isOpen, resetAllState, revokePreviews]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      revokePreviews(stagedFilesRef.current);
    };
  }, [revokePreviews]);

  // Add files helper (enforces MAX_COMPANY_SCAN_ATTACHMENTS = 3)
  const addIncomingFiles = useCallback((incoming: FileList | File[]) => {
    const arr = Array.from(incoming || []);
    if (arr.length === 0) return;

    const unsupported: string[] = [];
    const valid: File[] = [];
    for (const f of arr) {
      if (isSupportedIntakeFile(f)) {
        valid.push(f);
      } else {
        unsupported.push(f.name || 'file');
      }
    }

    if (unsupported.length > 0) {
      setErrorBanner(
        `Unsupported file type skipped (${unsupported.join(', ')}). Accepted formats: images, PDF, DOCX, EML, TXT.`
      );
    } else {
      setErrorBanner(null);
    }

    if (valid.length === 0) return;

    setStagedFiles((prev) => {
      const remainingSlots = Math.max(0, MAX_COMPANY_SCAN_ATTACHMENTS - prev.length);
      if (remainingSlots === 0) {
        setErrorBanner(
          `Maximum ${MAX_COMPANY_SCAN_ATTACHMENTS} attachments allowed per scan. Remove a file first to add another.`
        );
        return prev;
      }

      const toAdd = valid.slice(0, remainingSlots).map((file, idx) => ({
        id: `file_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
      }));

      if (valid.length > remainingSlots) {
        setInfoBanner(
          `Added ${toAdd.length} file(s); scans are capped at ${MAX_COMPANY_SCAN_ATTACHMENTS} attachments (e.g., front + back card + license).`
        );
      }

      return [...prev, ...toAdd];
    });
  }, []);

  const removeStagedFile = useCallback((id: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // ignore
        }
      }
      return prev.filter((item) => item.id !== id);
    });
    setErrorBanner(null);
  }, []);

  // Global Ctrl+V clipboard paste listener for images/files while on intake stage
  useEffect(() => {
    if (!isOpen || stage !== 'intake' || isScanning) return;

    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items || items.length === 0) return;

      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) {
            const namedFile =
              f.name && f.name !== 'image.png'
                ? f
                : new File([f], `pasted_card_${Date.now()}.png`, {
                    type: f.type || 'image/png',
                  });
            pastedFiles.push(namedFile);
          }
        }
      }

      if (pastedFiles.length > 0) {
        e.preventDefault();
        addIncomingFiles(pastedFiles);
        setInfoBanner(`Pasted ${pastedFiles.length} image/file from clipboard.`);
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen, stage, isScanning, addIncomingFiles]);

  // Live UAE TRN check
  const liveTrnCheck = useMemo(() => normalizeUaeTrn(trn), [trn]);

  // Construct reactive NormalizedCompanyScanResult snapshot for live duplicate matching
  const currentReviewScanSnapshot = useMemo<NormalizedCompanyScanResult>(() => {
    return {
      source_type: sourceType,
      confidence,
      warnings,
      company: {
        display_name: displayName.trim(),
        legal_suffix: (legalSuffix as LegalSuffix) || '',
        aliases,
        industry_type: industryType.trim(),
        website: normalizeWebsiteUrl(website) || website.trim(),
        address: address.trim(),
        city: normalizeUaeEmirate(city) || city.trim(),
        country: country.trim(),
        country_code: countryCode.trim().toUpperCase(),
        trn: liveTrnCheck.trn,
        trn_valid: liveTrnCheck.isValidUaeTrn,
        trade_license_no: tradeLicenseNo.trim(),
        trade_license_expiry: normalizeTradeLicenseExpiry(tradeLicenseExpiry),
        trade_license_authority: tradeLicenseAuthority.trim(),
        general_phones: generalPhones,
        general_emails: generalEmails,
        notes: notes.trim(),
      },
      contacts: contactRows.map((row) => ({
        full_name: row.full_name.trim(),
        designation: row.designation.trim(),
        mobile: row.mobile.trim(),
        landline: row.landline.trim(),
        email: row.email.trim(),
        whatsapp: row.whatsapp.trim(),
        is_primary: row.is_primary,
      })),
    };
  }, [
    sourceType,
    confidence,
    warnings,
    displayName,
    legalSuffix,
    aliases,
    industryType,
    website,
    address,
    city,
    country,
    countryCode,
    liveTrnCheck,
    tradeLicenseNo,
    tradeLicenseExpiry,
    tradeLicenseAuthority,
    generalPhones,
    generalEmails,
    notes,
    contactRows,
  ]);

  // Reactive multi-signal duplicate detection against workspace companies
  const duplicateMatches = useMemo(() => {
    if (stage !== 'review') return [];
    return findCompanyScanDuplicates(currentReviewScanSnapshot, companies);
  }, [stage, currentReviewScanSnapshot, companies]);

  const activeDuplicateMatch = useMemo(() => {
    if (duplicateMatches.length === 0) return null;
    if (selectedMatchId) {
      const found = duplicateMatches.find((m) => m.company.id === selectedMatchId);
      if (found) return found;
    }
    return duplicateMatches[0];
  }, [duplicateMatches, selectedMatchId]);

  const validContactRows = useMemo(
    () =>
      contactRows.filter(
        (row) =>
          row.full_name.trim() ||
          row.mobile.trim() ||
          row.landline.trim() ||
          row.email.trim() ||
          row.whatsapp.trim()
      ),
    [contactRows]
  );

  // Sync default selectedMatchId and default saveMode whenever duplicateMatches change
  useEffect(() => {
    if (stage !== 'review') return;
    if (duplicateMatches.length === 0) {
      setSelectedMatchId('');
      setSaveMode('created');
      setUserChoseSaveMode(false);
      return;
    }

    const topId = duplicateMatches[0].company.id || '';
    setSelectedMatchId((prev) =>
      prev && duplicateMatches.some((m) => m.company.id === prev) ? prev : topId
    );

    if (!userChoseSaveMode) {
      // Default to 'contact_added' when matched and we have contact(s); else 'merged'
      setSaveMode(validContactRows.length > 0 ? 'contact_added' : 'merged');
    }
  }, [stage, duplicateMatches, userChoseSaveMode, validContactRows.length]);

  // Existing contacts scoped to the currently matched company (for duplicate-contact skipping)
  const matchedCompanyContacts = useMemo(() => {
    if (!activeDuplicateMatch?.company.id) return [];
    const targetId = activeDuplicateMatch.company.id;
    return (contacts || []).filter(
      (c) => c && !c.is_deleted && !c.deleted && c.company_id === targetId
    );
  }, [activeDuplicateMatch, contacts]);

  // Compute which missing fields would be merged onto the matched existing company
  const mergePreviewFields = useMemo(() => {
    if (!activeDuplicateMatch) return [] as string[];
    const existing = activeDuplicateMatch.company;
    const fields: string[] = [];

    if (!existing.trn && !existing.tax_registration_no && liveTrnCheck.trn) {
      fields.push('UAE TRN');
    }
    if (!existing.trade_license_no && tradeLicenseNo.trim()) {
      fields.push('Trade License No.');
    }
    if (!existing.trade_license_expiry && tradeLicenseExpiry.trim()) {
      fields.push('License Expiry');
    }
    if (!existing.trade_license_authority && tradeLicenseAuthority.trim()) {
      fields.push('License Authority');
    }
    if (!existing.website && website.trim()) {
      fields.push('Website');
    }
    if (!existing.address && address.trim()) {
      fields.push('Address');
    }
    if (!existing.industry_type && !existing.industry && industryType.trim()) {
      fields.push('Industry');
    }
    if (!existing.city && city.trim()) {
      fields.push('City / Emirate');
    }
    if (!existing.country && country.trim()) {
      fields.push('Country');
    }

    const existingPhones = getCompanyPhones(existing);
    const newPhones = generalPhones.filter(
      (p) => p.trim() && !existingPhones.some((ep) => isSamePhoneNumber(ep.value || ep.number, p))
    );
    if (newPhones.length > 0) {
      fields.push(`+${newPhones.length} Phone${newPhones.length > 1 ? 's' : ''}`);
    }

    const existingEmails = getCompanyEmails(existing);
    const newEmails = generalEmails.filter(
      (em) =>
        em.trim() &&
        !existingEmails.some(
          (ee) => (ee.value || ee.email || '').toLowerCase() === em.trim().toLowerCase()
        )
    );
    if (newEmails.length > 0) {
      fields.push(`+${newEmails.length} Email${newEmails.length > 1 ? 's' : ''}`);
    }

    return fields;
  }, [
    activeDuplicateMatch,
    liveTrnCheck.trn,
    tradeLicenseNo,
    tradeLicenseExpiry,
    tradeLicenseAuthority,
    website,
    address,
    industryType,
    city,
    country,
    generalPhones,
    generalEmails,
  ]);

  const isDirty = useMemo(() => {
    if (stage === 'review') return true;
    if (stagedFiles.length > 0) return true;
    if (pastedText.trim().length > 0) return true;
    if (hasEdits) return true;
    return false;
  }, [stage, stagedFiles.length, pastedText, hasEdits]);

  const handleAbortScan = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsScanning(false);
    setScanStatus('');
    setInfoBanner('Scan cancelled. You can adjust your files or text and try again.');
  }, []);

  const handleRequestClose = useCallback(() => {
    if (isSaving) return;
    if (isScanning) {
      handleAbortScan();
      return;
    }
    if (isDirty) {
      setShowDiscardConfirm(true);
      return;
    }
    onClose();
  }, [isSaving, isScanning, isDirty, handleAbortScan, onClose]);

  useEscapeLayer(
    isOpen,
    () => {
      if (isSaving) return false;
      if (isScanning) {
        handleAbortScan();
        return false;
      }
      if (showDiscardConfirm) return false;
      handleRequestClose();
    },
    ESCAPE_PRIORITY_NESTED_MODAL
  );

  // Trigger AI scan
  const handleRunScan = async () => {
    if (isScanning) return;
    if (stagedFiles.length === 0 && !pastedText.trim()) {
      setErrorBanner(
        'Upload at least one photo/file (business card, trade license, TRN certificate) or paste an email signature first.'
      );
      return;
    }

    setErrorBanner(null);
    setInfoBanner(null);
    setIsScanning(true);
    setScanStatus('Preparing files for AI extraction...');

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const normalized = await scanCompanyWithAI({
        files: stagedFiles.map((item) => item.file),
        rawText: pastedText,
        industryOptions,
        scanMode,
        signal: controller.signal,
        onStatusUpdate: (msg) => setScanStatus(msg),
      });

      if (controller.signal.aborted) return;

      // Hydrate editable review form from normalized result
      setSourceType(normalized.source_type);
      setConfidence(normalized.confidence);
      setWarnings(normalized.warnings || []);
      setWarningsExpanded((normalized.warnings || []).length > 0);
      setAiModelUsed(normalized._ai_model_used);

      setDisplayName(normalized.company.display_name || '');
      setLegalSuffix(normalized.company.legal_suffix || '');
      setAliases(normalized.company.aliases || []);
      setIndustryType(normalized.company.industry_type || '');
      setCity(normalized.company.city || '');
      setCountry(normalized.company.country || 'UAE');
      setCountryCode(normalized.company.country_code || '');
      setWebsite(normalized.company.website || '');
      setAddress(normalized.company.address || '');
      setTrn(normalized.company.trn || '');
      setTradeLicenseNo(normalized.company.trade_license_no || '');
      setTradeLicenseExpiry(normalized.company.trade_license_expiry || '');
      setTradeLicenseAuthority(normalized.company.trade_license_authority || '');
      setGeneralPhones(normalized.company.general_phones || []);
      setGeneralEmails(normalized.company.general_emails || []);
      setNotes(normalized.company.notes || '');

      const mappedContacts: EditableContactRow[] = (normalized.contacts || []).map((c, idx) => ({
        id: `ct_scan_${Date.now()}_${idx}`,
        full_name: c.full_name || '',
        designation: c.designation || '',
        mobile: c.mobile || '',
        landline: c.landline || '',
        email: c.email || '',
        whatsapp: c.whatsapp || '',
        is_primary: Boolean(c.is_primary),
      }));
      setContactRows(mappedContacts);

      setUserChoseSaveMode(false);
      setHasEdits(true);
      setStage('review');
    } catch (err: any) {
      if (err?.name === 'AbortError' || controller.signal.aborted) {
        return;
      }
      const message =
        err?.message || 'Failed to scan company document. Please check your file and try again.';
      setErrorBanner(message);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsScanning(false);
      setScanStatus('');
    }
  };

  // Contact row mutation helpers
  const updateContactRow = (id: string, patch: Partial<EditableContactRow>) => {
    setHasEdits(true);
    setContactRows((prev) =>
      prev.map((row) => {
        if (patch.is_primary === true) {
          return row.id === id ? { ...row, ...patch, is_primary: true } : { ...row, is_primary: false };
        }
        return row.id === id ? { ...row, ...patch } : row;
      })
    );
  };

  const handleAddContactRow = () => {
    setHasEdits(true);
    setContactRows((prev) => [...prev, createEmptyContactRow(prev.length === 0)]);
  };

  const handleRemoveContactRow = (id: string) => {
    setHasEdits(true);
    setContactRows((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (next.length > 0 && !next.some((r) => r.is_primary)) {
        next[0] = { ...next[0], is_primary: true };
      }
      return next;
    });
  };

  // Build Contact payload adhering to CRM schema conventions
  const buildContactPayload = (
    row: EditableContactRow,
    targetCompanyId: string,
    nowIso: string
  ): Omit<Contact, 'id'> => {
    const phonesList: Array<{ id: string; label: string; number: string; value: string }> = [];
    if (row.mobile.trim()) {
      phonesList.push({
        id: `cph_${Date.now()}_m_${Math.random().toString(36).slice(2, 5)}`,
        label: 'Mobile',
        number: row.mobile.trim(),
        value: row.mobile.trim(),
      });
    }
    if (row.landline.trim() && !isSamePhoneNumber(row.landline, row.mobile)) {
      phonesList.push({
        id: `cph_${Date.now()}_l_${Math.random().toString(36).slice(2, 5)}`,
        label: 'Landline',
        number: row.landline.trim(),
        value: row.landline.trim(),
      });
    }

    const emailsList = row.email.trim()
      ? [
          {
            id: `cem_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
            label: 'Work',
            email: row.email.trim().toLowerCase(),
            value: row.email.trim().toLowerCase(),
          },
        ]
      : [];

    const handles: LabeledHandle[] = row.whatsapp.trim()
      ? [{ platform: 'WhatsApp', handle: row.whatsapp.trim() }]
      : [];

    const cleanName = row.full_name.trim() || row.email.trim() || row.mobile.trim();

    return stripUndefined({
      workspace_id: workspaceId,
      company_id: targetCompanyId,
      full_name: cleanName,
      name: cleanName,
      designation: row.designation.trim() || undefined,
      mobile: row.mobile.trim() || undefined,
      landline: row.landline.trim() || undefined,
      phone: row.mobile.trim() || row.landline.trim() || undefined,
      email: row.email.trim().toLowerCase() || undefined,
      phones: phonesList as any,
      emails: emailsList as any,
      handles: handles.length > 0 ? handles : undefined,
      is_primary: Boolean(row.is_primary),
      is_deleted: false,
      search_terms: generateContactSearchTerms(
        cleanName,
        row.email.trim().toLowerCase(),
        phonesList
      ),
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  };

  // Safe persistence handler (Track U16B-2: safeAddDoc/safeUpdateDoc paired ONLY with *LocalOnly)
  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const effectiveMode: ScanCompanySaveMode = activeDuplicateMatch ? saveMode : 'created';
    setErrorBanner(null);

    if (effectiveMode === 'created' && !displayName.trim()) {
      setErrorBanner('Company Display Name is required before creating a new company.');
      return;
    }

    if ((effectiveMode === 'contact_added' || effectiveMode === 'merged') && !activeDuplicateMatch?.company?.id) {
      setErrorBanner('Selected existing company is missing an ID. Choose "Create New Distinct Company" instead.');
      return;
    }

    setIsSaving(true);
    const nowIso = new Date().toISOString();

    try {
      let resultCompany: Company;
      const savedContacts: Contact[] = [];
      let skippedDuplicateContacts = 0;

      if (effectiveMode === 'created') {
        const { cleanName, legalSuffix: cleanSuffix, displayName: computedDisplayName } =
          sanitizeCompanyNameAndSuffix(displayName, legalSuffix);
        const computedCanonical =
          computeCanonicalName(computedDisplayName) || cleanName.toLowerCase();

        const cleanCity = normalizeUaeEmirate(city) || city.trim();
        const cleanCountry = country.trim() || 'UAE';
        const cleanCountryCode =
          countryCode.trim().toUpperCase() || resolveCountryCode(cleanCountry) || undefined;
        const cleanWebsite = normalizeWebsiteUrl(website) || website.trim() || undefined;
        const cleanTrn = liveTrnCheck.trn || undefined;
        const cleanLicenseExpiry = normalizeTradeLicenseExpiry(tradeLicenseExpiry) || undefined;

        const phoneMethods: ContactMethod[] = generalPhones
          .map((p) => p.trim())
          .filter(Boolean)
          .map((value, idx) => ({
            id: `cm_${Date.now()}_p${idx}`,
            label: idx === 0 ? 'Main' : 'Office',
            value,
          }));

        const emailMethods: ContactMethod[] = generalEmails
          .map((em) => em.trim().toLowerCase())
          .filter(Boolean)
          .map((value, idx) => ({
            id: `cm_${Date.now()}_e${idx}`,
            label: idx === 0 ? 'Main' : 'General',
            value,
          }));

        const mergedAliases = Array.from(
          new Set(
            [cleanName, ...aliases.map((a) => a.trim())]
              .filter(Boolean)
          )
        );

        const searchTerms = generateCompanySearchTerms(
          computedDisplayName,
          cleanCity,
          phoneMethods.map((p) => ({ number: p.value }))
        );

        const newCompanyPayload: Omit<Company, 'id'> = stripUndefined({
          workspace_id: workspaceId,
          workspaceId,
          canonical_name: computedCanonical,
          display_name: computedDisplayName,
          legal_suffix: cleanSuffix,
          aliases: mergedAliases,
          industry_type: industryType.trim() || undefined,
          industry: industryType.trim() || undefined,
          website: cleanWebsite,
          address: address.trim() || undefined,
          city: cleanCity,
          country: cleanCountry,
          country_code: cleanCountryCode,
          trn: cleanTrn,
          tax_registration_no: cleanTrn,
          trade_license_no: tradeLicenseNo.trim() || undefined,
          trade_license_expiry: cleanLicenseExpiry,
          trade_license_authority: tradeLicenseAuthority.trim() || undefined,
          general_phone: phoneMethods[0]?.value,
          phone: phoneMethods[0]?.value,
          general_email: emailMethods[0]?.value,
          email: emailMethods[0]?.value,
          general_phones: phoneMethods,
          general_emails: emailMethods,
          phones: phoneMethods as any,
          emails: emailMethods as any,
          notes: notes.trim() || undefined,
          relationship: 'Prospect',
          temperature: 'Warm',
          search_terms: searchTerms,
          is_deleted: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        });

        const addRes = await safeAddDoc('companies', newCompanyPayload);
        const newCompanyId = addRes?.id || `comp_${Date.now()}`;
        resultCompany = { id: newCompanyId, ...newCompanyPayload };
        await CompanyRepository.saveCompanyLocalOnly(resultCompany);

        // Save all valid contacts for the new company
        for (const row of validContactRows) {
          const contactPayload = buildContactPayload(row, newCompanyId, nowIso);
          const cRes = await safeAddDoc('contacts', contactPayload);
          const newContactId = cRes?.id || `cont_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          const createdContact: Contact = { id: newContactId, ...contactPayload };
          await CompanyRepository.saveContactLocalOnly(createdContact);
          savedContacts.push(createdContact);
        }
      } else if (effectiveMode === 'merged') {
        const existing = activeDuplicateMatch!.company;
        const targetId = existing.id!;
        const patch: Partial<Company> = {};

        // Fill ONLY blank/empty fields on the existing company (never overwrite non-empty values)
        if (!existing.trn && !existing.tax_registration_no && liveTrnCheck.trn) {
          patch.trn = liveTrnCheck.trn;
          patch.tax_registration_no = liveTrnCheck.trn;
        }
        if (!existing.trade_license_no && tradeLicenseNo.trim()) {
          patch.trade_license_no = tradeLicenseNo.trim();
        }
        if (!existing.trade_license_expiry && tradeLicenseExpiry.trim()) {
          patch.trade_license_expiry = normalizeTradeLicenseExpiry(tradeLicenseExpiry);
        }
        if (!existing.trade_license_authority && tradeLicenseAuthority.trim()) {
          patch.trade_license_authority = tradeLicenseAuthority.trim();
        }
        if (!existing.website && website.trim()) {
          patch.website = normalizeWebsiteUrl(website) || website.trim();
        }
        if (!existing.address && address.trim()) {
          patch.address = address.trim();
        }
        if (!existing.industry_type && !existing.industry && industryType.trim()) {
          patch.industry_type = industryType.trim();
          patch.industry = industryType.trim();
        }
        if (!existing.city && city.trim()) {
          patch.city = normalizeUaeEmirate(city) || city.trim();
        }
        if (!existing.country && country.trim()) {
          patch.country = country.trim();
        }
        if (!existing.country_code && (countryCode.trim() || country.trim())) {
          const resolved = countryCode.trim().toUpperCase() || resolveCountryCode(country.trim());
          if (resolved) patch.country_code = resolved;
        }
        if (!existing.notes && notes.trim()) {
          patch.notes = notes.trim();
        }

        // Append deduplicated phones without overwriting existing ones
        const existingPhones = getCompanyPhones(existing);
        const phonesToAdd = generalPhones
          .map((p) => p.trim())
          .filter(
            (p) =>
              p && !existingPhones.some((ep) => isSamePhoneNumber(ep.value || ep.number, p))
          );
        if (phonesToAdd.length > 0) {
          const baseMethods: ContactMethod[] = existingPhones.map((ep, idx) => ({
            id: ep.id || `cm_ex_p${idx}`,
            label: ep.label || 'Main',
            value: ep.value || ep.number,
          }));
          const appendedMethods: ContactMethod[] = phonesToAdd.map((val, idx) => ({
            id: `cm_${Date.now()}_mp${idx}`,
            label: baseMethods.length === 0 && idx === 0 ? 'Main' : 'Office',
            value: val,
          }));
          const combinedPhones = [...baseMethods, ...appendedMethods];
          patch.general_phones = combinedPhones;
          patch.phones = combinedPhones as any;
          if (!existing.general_phone && !existing.phone && combinedPhones[0]) {
            patch.general_phone = combinedPhones[0].value;
            patch.phone = combinedPhones[0].value;
          }
        }

        // Append deduplicated emails without overwriting existing ones
        const existingEmails = getCompanyEmails(existing);
        const emailsToAdd = generalEmails
          .map((em) => em.trim().toLowerCase())
          .filter(
            (em) =>
              em &&
              !existingEmails.some(
                (ee) => (ee.value || ee.email || '').toLowerCase() === em
              )
          );
        if (emailsToAdd.length > 0) {
          const baseEmails: ContactMethod[] = existingEmails.map((ee, idx) => ({
            id: ee.id || `cm_ex_e${idx}`,
            label: ee.label || 'Work',
            value: ee.value || ee.email,
          }));
          const appendedEmails: ContactMethod[] = emailsToAdd.map((val, idx) => ({
            id: `cm_${Date.now()}_me${idx}`,
            label: baseEmails.length === 0 && idx === 0 ? 'Main' : 'General',
            value: val,
          }));
          const combinedEmails = [...baseEmails, ...appendedEmails];
          patch.general_emails = combinedEmails;
          patch.emails = combinedEmails as any;
          if (!existing.general_email && !existing.email && combinedEmails[0]) {
            patch.general_email = combinedEmails[0].value;
            patch.email = combinedEmails[0].value;
          }
        }

        const cleanPatch = stripUndefined(patch);
        if (Object.keys(cleanPatch).length > 0) {
          cleanPatch.updatedAt = nowIso;
          await safeUpdateDoc('companies', targetId, cleanPatch);
          await CompanyRepository.updateCompanyLocalOnly(targetId, cleanPatch);
          resultCompany = { ...existing, ...cleanPatch };
        } else {
          resultCompany = existing;
        }

        // Add non-duplicate contacts to existing company
        const hasPrimaryAlready = matchedCompanyContacts.some((c) => c.is_primary);
        for (const row of validContactRows) {
          const dupContact = findDuplicateContact(
            row.full_name.trim(),
            row.email.trim(),
            row.mobile.trim() || row.landline.trim(),
            matchedCompanyContacts
          );
          if (dupContact) {
            skippedDuplicateContacts += 1;
            continue;
          }
          const contactPayload = buildContactPayload(
            hasPrimaryAlready ? { ...row, is_primary: false } : row,
            targetId,
            nowIso
          );
          const cRes = await safeAddDoc('contacts', contactPayload);
          const newContactId = cRes?.id || `cont_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          const createdContact: Contact = { id: newContactId, ...contactPayload };
          await CompanyRepository.saveContactLocalOnly(createdContact);
          savedContacts.push(createdContact);
        }
      } else {
        // effectiveMode === 'contact_added' -> leave existing company unchanged, add non-duplicate contacts
        const existing = activeDuplicateMatch!.company;
        const targetId = existing.id!;
        resultCompany = existing;

        const hasPrimaryAlready = matchedCompanyContacts.some((c) => c.is_primary);
        for (const row of validContactRows) {
          const dupContact = findDuplicateContact(
            row.full_name.trim(),
            row.email.trim(),
            row.mobile.trim() || row.landline.trim(),
            matchedCompanyContacts
          );
          if (dupContact) {
            skippedDuplicateContacts += 1;
            continue;
          }
          const contactPayload = buildContactPayload(
            hasPrimaryAlready ? { ...row, is_primary: false } : row,
            targetId,
            nowIso
          );
          const cRes = await safeAddDoc('contacts', contactPayload);
          const newContactId = cRes?.id || `cont_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
          const createdContact: Contact = { id: newContactId, ...contactPayload };
          await CompanyRepository.saveContactLocalOnly(createdContact);
          savedContacts.push(createdContact);
        }
      }

      // Build concise feedback toast
      const companyLabel = resultCompany.display_name || resultCompany.canonical_name;
      if (effectiveMode === 'created') {
        const contactNote =
          savedContacts.length > 0
            ? ` with ${savedContacts.length} contact${savedContacts.length > 1 ? 's' : ''}`
            : '';
        triggerToast?.(`Created "${companyLabel}"${contactNote}`, 'success');
      } else if (effectiveMode === 'merged') {
        const parts: string[] = [];
        if (mergePreviewFields.length > 0) parts.push(`updated ${mergePreviewFields.length} missing field(s)`);
        if (savedContacts.length > 0) parts.push(`added ${savedContacts.length} contact(s)`);
        if (skippedDuplicateContacts > 0) parts.push(`skipped ${skippedDuplicateContacts} duplicate contact(s)`);
        triggerToast?.(
          `Merged into "${companyLabel}"${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`,
          'success'
        );
      } else {
        if (savedContacts.length > 0) {
          triggerToast?.(
            `Added ${savedContacts.length} contact${savedContacts.length > 1 ? 's' : ''} to "${companyLabel}"${
              skippedDuplicateContacts > 0 ? ` (${skippedDuplicateContacts} duplicate skipped)` : ''
            }`,
            'success'
          );
        } else {
          triggerToast?.(
            `Linked to "${companyLabel}" (${
              skippedDuplicateContacts > 0
                ? 'contact already exists on file'
                : 'no new contacts to add'
            })`,
            'info'
          );
        }
      }

      onComplete({
        company: resultCompany,
        contacts: savedContacts,
        mode: effectiveMode,
      });

      // Clean close without DiscardChangesModal
      setShowDiscardConfirm(false);
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Failed to save company record. Please try again.';
      setErrorBanner(msg);
      triggerToast?.(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const totalRawBytes = stagedFiles.reduce((sum, item) => sum + item.file.size, 0);
  const nonImageRawBytes = stagedFiles
    .filter((item) => !item.file.type.startsWith('image/'))
    .reduce((sum, item) => sum + item.file.size, 0);
  const estimatedPdfBudgetExceeded = nonImageRawBytes * 1.37 > MAX_COMPANY_SCAN_BASE64_BYTES;

  const effectiveSaveMode: ScanCompanySaveMode = activeDuplicateMatch ? saveMode : 'created';

  const submitButtonLabel = (() => {
    if (isSaving) return 'Saving...';
    if (effectiveSaveMode === 'contact_added') {
      return validContactRows.length > 0
        ? `Add ${validContactRows.length} Contact${validContactRows.length > 1 ? 's' : ''} to Existing`
        : 'Use Existing Company';
    }
    if (effectiveSaveMode === 'merged') {
      return 'Merge Missing Fields & Save';
    }
    return 'Create Company Account';
  })();

  const confidenceBadgeClasses =
    confidence === 'high'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : confidence === 'low'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : 'bg-amber-50 text-amber-700 border-amber-200';

  return createPortal(
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-company-modal-title"
        className={`fixed inset-0 ${Z_NESTED_MODAL} bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate-in fade-in duration-150`}
        onClick={(e) => {
          e.stopPropagation();
          if (e.target === e.currentTarget) {
            handleRequestClose();
          }
        }}
      >
        <div
          className="bg-white rounded-2xl w-full max-w-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-indigo-600/10 text-indigo-600 flex items-center justify-center border border-indigo-200 shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h2
                  id="scan-company-modal-title"
                  className="text-base font-bold text-slate-900 truncate"
                >
                  Register Company via Scan
                </h2>
                <p className="text-xs text-slate-500 truncate">
                  {stage === 'intake'
                    ? 'Snap a business card, upload a UAE trade license / TRN certificate, or paste an email signature'
                    : 'Review extracted details and resolve duplicates before saving'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {stage === 'review' && (
                <button
                  type="button"
                  onClick={() => {
                    setErrorBanner(null);
                    setStage('intake');
                  }}
                  disabled={isSaving}
                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 rounded-lg transition inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Re-scan</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleRequestClose}
                disabled={isSaving}
                aria-label="Close scan company modal"
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 rounded-lg transition cursor-pointer disabled:opacity-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Inline Error & Info Banners */}
          {errorBanner && (
            <div
              role="alert"
              className="mx-5 mt-4 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-start justify-between gap-2.5 shrink-0"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed font-medium">{errorBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                aria-label="Dismiss error"
                className="text-rose-500 hover:text-rose-700 p-0.5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {infoBanner && !errorBanner && (
            <div
              role="status"
              className="mx-5 mt-4 px-3.5 py-2 rounded-xl bg-sky-50 border border-sky-200 text-sky-800 text-xs flex items-center justify-between gap-2 shrink-0"
            >
              <span className="font-medium">{infoBanner}</span>
              <button
                type="button"
                onClick={() => setInfoBanner(null)}
                aria-label="Dismiss notice"
                className="text-sky-500 hover:text-sky-700 p-0.5 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* STAGE 1: MULTIMODAL INTAKE */}
          {stage === 'intake' ? (
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Hidden file inputs */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addIncomingFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,.pdf,.docx,.eml,.txt"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) addIncomingFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              {/* Top Action Row: Take Photo + Upload / Drop Zone */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                {/* 1. Take Photo (Camera Capture) */}
                <button
                  type="button"
                  disabled={isScanning || stagedFiles.length >= MAX_COMPANY_SCAN_ATTACHMENTS}
                  onClick={() => cameraInputRef.current?.click()}
                  className="sm:col-span-4 p-4 rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 hover:bg-indigo-50 hover:border-indigo-400 transition flex flex-col items-center justify-center text-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
                    <Camera className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">Take Photo</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Rear camera for business cards &amp; licenses
                    </div>
                  </div>
                </button>

                {/* 2. Upload / Drag & Drop / Ctrl+V Paste Zone */}
                <div
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (!isScanning && stagedFiles.length < MAX_COMPANY_SCAN_ATTACHMENTS) {
                        fileInputRef.current?.click();
                      }
                    }
                  }}
                  onClick={() => {
                    if (!isScanning && stagedFiles.length < MAX_COMPANY_SCAN_ATTACHMENTS) {
                      fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isScanning) setIsDragging(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    if (!isScanning && e.dataTransfer?.files) {
                      addIncomingFiles(e.dataTransfer.files);
                    }
                  }}
                  className={`sm:col-span-8 p-4 rounded-xl border-2 border-dashed transition flex flex-col items-center justify-center text-center gap-2 cursor-pointer ${
                    isDragging
                      ? 'border-blue-500 bg-blue-50/70'
                      : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
                  } ${
                    isScanning || stagedFiles.length >= MAX_COMPANY_SCAN_ATTACHMENTS
                      ? 'opacity-60 pointer-events-none'
                      : ''
                  }`}
                >
                  <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-slate-600 flex items-center justify-center shadow-2xs">
                    <Upload className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      Upload, Drag &amp; Drop, or Press Ctrl+V to Paste
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      Up to {MAX_COMPANY_SCAN_ATTACHMENTS} files (e.g., card front + back + license) &middot; Images, PDF, DOCX, EML, TXT
                    </div>
                  </div>
                </div>
              </div>

              {/* Staged File Previews */}
              {stagedFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 uppercase tracking-wider text-[11px]">
                      Attached Files ({stagedFiles.length}/{MAX_COMPANY_SCAN_ATTACHMENTS})
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        estimatedPdfBudgetExceeded ? 'text-rose-600' : 'text-slate-500'
                      }`}
                    >
                      Total: {formatFileSize(totalRawBytes)}
                      {estimatedPdfBudgetExceeded ? ' (PDF may exceed 3.8 MB limit)' : ''}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    {stagedFiles.map((item) => (
                      <div
                        key={item.id}
                        className="relative flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-white shadow-2xs"
                      >
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.file.name}
                            className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-500 shrink-0">
                            {item.file.type.startsWith('image/') ? (
                              <ImageIcon className="w-5 h-5" />
                            ) : (
                              <FileText className="w-5 h-5" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0 flex-1 pr-5">
                          <div
                            className="text-xs font-semibold text-slate-800 truncate"
                            title={item.file.name}
                          >
                            {item.file.name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {formatFileSize(item.file.size)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeStagedFile(item.id)}
                          disabled={isScanning}
                          aria-label={`Remove ${item.file.name}`}
                          className="absolute top-1.5 right-1.5 p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer disabled:opacity-40"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. Paste Text Box */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="scan-company-paste-text"
                    className="text-[11px] font-bold uppercase tracking-wider text-slate-700"
                  >
                    Paste Email Signature, WhatsApp Bio, or Notes
                  </label>
                  <span className="text-[11px] text-slate-400">Optional if files attached</span>
                </div>
                <textarea
                  id="scan-company-paste-text"
                  rows={4}
                  disabled={isScanning}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder={`Paste an email signature or contact block here, e.g.:\nAhmed Al Mansoori | Procurement Manager\nGulf Industrial Solutions LLC | TRN: 100123456789003\nM: +971 50 123 4567 | T: +971 4 333 4444 | www.gisco.ae`}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-900 placeholder-slate-400 text-sm focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none transition resize-y disabled:bg-slate-50"
                />
              </div>

              {/* Scanning Progress Box */}
              {isScanning && (
                <div className="p-4 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Loader2 className="w-5 h-5 text-indigo-600 animate-spin shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-indigo-950">
                        Extracting company &amp; contact details...
                      </div>
                      <div className="text-xs text-indigo-700 truncate mt-0.5">
                        {scanStatus || 'Running multimodal AI extraction'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleAbortScan}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 self-start sm:self-center"
                  >
                    <StopCircle className="w-3.5 h-3.5" />
                    <span>Cancel Scan</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* STAGE 2: EDITABLE REVIEW & 3-WAY DUPLICATE RESOLVER */
            <form
              id="scan-company-review-form"
              onSubmit={handleSave}
              className="flex-1 overflow-y-auto p-5 space-y-5"
            >
              {/* Metadata Badges + Collapsible Warnings + FTA Link */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                      {SOURCE_TYPE_LABELS[sourceType] || 'Scanned Document'}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold border ${confidenceBadgeClasses}`}
                    >
                      Confidence: {confidence.charAt(0).toUpperCase() + confidence.slice(1)}
                    </span>
                    {warnings.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setWarningsExpanded((prev) => !prev)}
                        className="px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100 inline-flex items-center gap-1 transition cursor-pointer"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>
                          {warnings.length} Warning{warnings.length > 1 ? 's' : ''}
                        </span>
                        {warningsExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {trn.trim() && (
                      <a
                        href="https://tax.gov.ae"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-indigo-700 hover:text-indigo-900 inline-flex items-center gap-1 underline underline-offset-2"
                      >
                        <span>Verify TRN on tax.gov.ae</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                    {aiModelUsed && (
                      <span className="text-[10px] font-mono text-slate-400">
                        {aiModelUsed}
                      </span>
                    )}
                  </div>
                </div>

                {warningsExpanded && warnings.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50/80 border border-amber-200 space-y-1">
                    {warnings.map((w, idx) => (
                      <div key={idx} className="text-xs text-amber-900 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 3-WAY DUPLICATE RESOLVER CARD */}
              {activeDuplicateMatch && (
                <div className="rounded-xl border-2 border-amber-300 bg-amber-50/70 p-4 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="text-xs font-bold uppercase tracking-wider text-amber-950">
                        Possible Existing Company Found
                      </span>
                    </div>

                    {duplicateMatches.length > 1 && (
                      <div className="flex items-center gap-1.5">
                        <label
                          htmlFor="scan-duplicate-selector"
                          className="text-[11px] font-semibold text-amber-900"
                        >
                          Match ({duplicateMatches.length}):
                        </label>
                        <select
                          id="scan-duplicate-selector"
                          value={activeDuplicateMatch.company.id || ''}
                          onChange={(e) => setSelectedMatchId(e.target.value)}
                          className="text-xs font-semibold bg-white border border-amber-300 rounded-lg px-2 py-1 text-slate-800 outline-none focus:border-amber-500 cursor-pointer"
                        >
                          {duplicateMatches.map((m) => (
                            <option key={m.company.id} value={m.company.id}>
                              {m.company.display_name || m.company.canonical_name} (
                              {DUPLICATE_REASON_SHORT_LABELS[m.primaryReason]})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Matched Company Snapshot */}
                  <div className="p-3 rounded-lg bg-white border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 truncate">
                        {activeDuplicateMatch.company.display_name ||
                          activeDuplicateMatch.company.canonical_name}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 mt-0.5">
                        {(activeDuplicateMatch.company.city || activeDuplicateMatch.company.country) && (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-slate-400" />
                            {[activeDuplicateMatch.company.city, activeDuplicateMatch.company.country]
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        )}
                        {(activeDuplicateMatch.company.trn ||
                          activeDuplicateMatch.company.tax_registration_no) && (
                          <span className="font-mono text-[11px] text-slate-600">
                            TRN:{' '}
                            {activeDuplicateMatch.company.trn ||
                              activeDuplicateMatch.company.tax_registration_no}
                          </span>
                        )}
                        {activeDuplicateMatch.company.trade_license_no && (
                          <span className="font-mono text-[11px] text-slate-600">
                            Lic: {activeDuplicateMatch.company.trade_license_no}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {activeDuplicateMatch.matchedReasons.map((reason) => (
                        <span
                          key={reason}
                          className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300"
                        >
                          {DUPLICATE_REASON_SHORT_LABELS[reason]}
                        </span>
                      ))}
                    </div>
                  </div>

                  {/* 3 Explicit Save Modes */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSaveMode('contact_added');
                        setUserChoseSaveMode(true);
                      }}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        saveMode === 'contact_added'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <UserPlus className="w-3.5 h-3.5 shrink-0" />
                        <span>Add Contact(s) Only</span>
                      </div>
                      <p
                        className={`text-[11px] mt-1 leading-snug ${
                          saveMode === 'contact_added' ? 'text-indigo-100' : 'text-slate-500'
                        }`}
                      >
                        Keep existing company unchanged; add new non-duplicate contacts.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSaveMode('merged');
                        setUserChoseSaveMode(true);
                      }}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        saveMode === 'merged'
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-xs'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-indigo-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <GitMerge className="w-3.5 h-3.5 shrink-0" />
                        <span>Merge Missing Fields</span>
                      </div>
                      <p
                        className={`text-[11px] mt-1 leading-snug ${
                          saveMode === 'merged' ? 'text-indigo-100' : 'text-slate-500'
                        }`}
                      >
                        {mergePreviewFields.length > 0
                          ? `Fill blank: ${mergePreviewFields.slice(0, 3).join(', ')}${
                              mergePreviewFields.length > 3 ? ` +${mergePreviewFields.length - 3}` : ''
                            }`
                          : 'Fill blank fields & append unique phones/emails without overwriting.'}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSaveMode('created');
                        setUserChoseSaveMode(true);
                      }}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                        saveMode === 'created'
                          ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                          : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold">
                        <Building2 className="w-3.5 h-3.5 shrink-0" />
                        <span>Create New Distinct</span>
                      </div>
                      <p
                        className={`text-[11px] mt-1 leading-snug ${
                          saveMode === 'created' ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        Ignore match and register as a brand-new company record.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {/* SECTION 1: COMPANY DETAILS */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/40 p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-indigo-600" />
                    <span>Company Details</span>
                  </h3>
                  {effectiveSaveMode === 'contact_added' && (
                    <span className="text-[11px] font-semibold text-slate-500">
                      Existing company fields will remain unchanged
                    </span>
                  )}
                </div>

                {/* Display Name + Legal Suffix + Industry */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6">
                    <label
                      htmlFor="scan-company-name"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      Display Name {effectiveSaveMode === 'created' && <span className="text-rose-500">*</span>}
                    </label>
                    <input
                      id="scan-company-name"
                      type="text"
                      required={effectiveSaveMode === 'created'}
                      value={displayName}
                      onChange={(e) => {
                        setDisplayName(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="e.g. Gulf Industrial Solutions"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="scan-company-suffix"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      Legal Suffix
                    </label>
                    <select
                      id="scan-company-suffix"
                      value={legalSuffix}
                      onChange={(e) => {
                        setLegalSuffix(e.target.value);
                        setHasEdits(true);
                      }}
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none cursor-pointer"
                    >
                      {LEGAL_SUFFIX_SELECT_OPTIONS.map((opt) => (
                        <option key={opt.value || 'none'} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="sm:col-span-4">
                    <label
                      htmlFor="scan-company-industry"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      Industry / Type
                    </label>
                    <input
                      id="scan-company-industry"
                      type="text"
                      list="scan-company-industry-options"
                      value={industryType}
                      onChange={(e) => {
                        setIndustryType(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="e.g. Water Treatment"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                    {industryOptions.length > 0 && (
                      <datalist id="scan-company-industry-options">
                        {industryOptions.map((opt) => (
                          <option key={opt} value={opt} />
                        ))}
                      </datalist>
                    )}
                  </div>
                </div>

                {/* Emirate / City, Country, Website */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-4">
                    <label
                      htmlFor="scan-company-city"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      Emirate / City
                    </label>
                    <input
                      id="scan-company-city"
                      type="text"
                      list="scan-company-emirate-options"
                      value={city}
                      onChange={(e) => {
                        setCity(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="e.g. Dubai"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                    <datalist id="scan-company-emirate-options">
                      {UAE_EMIRATE_SUGGESTIONS.map((em) => (
                        <option key={em} value={em} />
                      ))}
                    </datalist>
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="scan-company-country"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      Country
                    </label>
                    <input
                      id="scan-company-country"
                      type="text"
                      value={country}
                      onChange={(e) => {
                        setCountry(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="UAE"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <label
                      htmlFor="scan-company-website"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1 mb-1.5"
                    >
                      <Globe className="w-3.5 h-3.5 text-slate-400" />
                      <span>Website</span>
                    </label>
                    <input
                      id="scan-company-website"
                      type="text"
                      value={website}
                      onChange={(e) => {
                        setWebsite(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="https://www.company.ae"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                {/* Address */}
                <div>
                  <label
                    htmlFor="scan-company-address"
                    className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                  >
                    Address
                  </label>
                  <input
                    id="scan-company-address"
                    type="text"
                    value={address}
                    onChange={(e) => {
                      setAddress(e.target.value);
                      setHasEdits(true);
                    }}
                    placeholder="Street, building, industrial area, P.O. Box..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                  />
                </div>

                {/* UAE Tax & Trade License Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
                  <div className="sm:col-span-4">
                    <div className="flex items-center justify-between mb-1.5 gap-1">
                      <label
                        htmlFor="scan-company-trn"
                        className="text-[11px] font-bold uppercase tracking-wider text-slate-700"
                      >
                        UAE TRN
                      </label>
                      {trn.trim() && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                            liveTrnCheck.isValidUaeTrn
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                          title={liveTrnCheck.warning || 'Valid 15-digit UAE TRN'}
                        >
                          {liveTrnCheck.isValidUaeTrn ? (
                            <>
                              <ShieldCheck className="w-3 h-3" />
                              <span>Valid 15-digit</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-3 h-3" />
                              <span>Check TRN</span>
                            </>
                          )}
                        </span>
                      )}
                    </div>
                    <input
                      id="scan-company-trn"
                      type="text"
                      value={trn}
                      onChange={(e) => {
                        setTrn(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="100XXXXXXXXXXXX"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="scan-company-license-no"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      Trade License No.
                    </label>
                    <input
                      id="scan-company-license-no"
                      type="text"
                      value={tradeLicenseNo}
                      onChange={(e) => {
                        setTradeLicenseNo(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="e.g. CN-1098234"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label
                      htmlFor="scan-company-license-expiry"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      License Expiry
                    </label>
                    <input
                      id="scan-company-license-expiry"
                      type="text"
                      value={tradeLicenseExpiry}
                      onChange={(e) => {
                        setTradeLicenseExpiry(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="YYYY-MM-DD"
                      className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <label
                      htmlFor="scan-company-license-auth"
                      className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                    >
                      License Authority
                    </label>
                    <input
                      id="scan-company-license-auth"
                      type="text"
                      value={tradeLicenseAuthority}
                      onChange={(e) => {
                        setTradeLicenseAuthority(e.target.value);
                        setHasEdits(true);
                      }}
                      placeholder="e.g. DED Dubai"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                    />
                  </div>
                </div>

                {/* General Phones & Emails (Tag Inputs) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <TagListInput
                    id="scan-company-phones"
                    label="General Phones"
                    icon={<Phone className="w-3.5 h-3.5 text-slate-400" />}
                    values={generalPhones}
                    onChange={(next) => {
                      setGeneralPhones(next);
                      setHasEdits(true);
                    }}
                    placeholder="+971 4 123 4567 (Enter or comma)"
                  />
                  <TagListInput
                    id="scan-company-emails"
                    label="General Emails"
                    icon={<Mail className="w-3.5 h-3.5 text-slate-400" />}
                    values={generalEmails}
                    onChange={(next) => {
                      setGeneralEmails(next);
                      setHasEdits(true);
                    }}
                    placeholder="info@company.ae (Enter or comma)"
                    inputType="email"
                  />
                </div>

                {/* Notes */}
                <div>
                  <label
                    htmlFor="scan-company-notes"
                    className="text-[11px] font-bold uppercase tracking-wider text-slate-700 block mb-1.5"
                  >
                    Notes
                  </label>
                  <textarea
                    id="scan-company-notes"
                    rows={2}
                    value={notes}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setHasEdits(true);
                    }}
                    placeholder="Additional notes from business card, letterhead, or trade license..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>

              {/* SECTION 2: CONTACTS LIST */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-indigo-600" />
                    <span>Contacts ({contactRows.length})</span>
                  </h3>
                  <button
                    type="button"
                    onClick={handleAddContactRow}
                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 inline-flex items-center gap-1 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Contact</span>
                  </button>
                </div>

                {contactRows.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 text-center text-xs text-slate-500">
                    No individual contact detected (common for Trade Licenses / TRN Certificates). Click{' '}
                    <button
                      type="button"
                      onClick={handleAddContactRow}
                      className="font-bold text-indigo-600 hover:underline cursor-pointer"
                    >
                      + Add Contact
                    </button>{' '}
                    if you want to attach a person now.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {contactRows.map((row, idx) => {
                      const existingDup =
                        activeDuplicateMatch && effectiveSaveMode !== 'created'
                          ? findDuplicateContact(
                              row.full_name.trim(),
                              row.email.trim(),
                              row.mobile.trim() || row.landline.trim(),
                              matchedCompanyContacts
                            )
                          : null;

                      return (
                        <div
                          key={row.id}
                          className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-slate-700">
                                Contact #{idx + 1}
                              </span>
                              <button
                                type="button"
                                onClick={() => updateContactRow(row.id, { is_primary: true })}
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 border transition cursor-pointer ${
                                  row.is_primary
                                    ? 'bg-amber-50 text-amber-800 border-amber-300'
                                    : 'bg-white text-slate-500 border-slate-200 hover:text-slate-700'
                                }`}
                              >
                                <Star
                                  className={`w-3 h-3 ${
                                    row.is_primary ? 'fill-amber-400 text-amber-500' : ''
                                  }`}
                                />
                                <span>{row.is_primary ? 'Primary' : 'Set Primary'}</span>
                              </button>

                              {existingDup && (
                                <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-slate-200 text-slate-700">
                                  Already on file — will skip
                                </span>
                              )}
                            </div>

                            <button
                              type="button"
                              onClick={() => handleRemoveContactRow(row.id)}
                              aria-label={`Remove contact ${idx + 1}`}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-md transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                            <div className="sm:col-span-4">
                              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Full Name
                              </label>
                              <input
                                type="text"
                                value={row.full_name}
                                onChange={(e) =>
                                  updateContactRow(row.id, { full_name: e.target.value })
                                }
                                placeholder="Full name"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Designation
                              </label>
                              <input
                                type="text"
                                value={row.designation}
                                onChange={(e) =>
                                  updateContactRow(row.id, { designation: e.target.value })
                                }
                                placeholder="e.g. Procurement Manager"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Email
                              </label>
                              <input
                                type="email"
                                value={row.email}
                                onChange={(e) =>
                                  updateContactRow(row.id, { email: e.target.value })
                                }
                                placeholder="name@company.ae"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Mobile
                              </label>
                              <input
                                type="text"
                                value={row.mobile}
                                onChange={(e) =>
                                  updateContactRow(row.id, { mobile: e.target.value })
                                }
                                placeholder="+971 50 123 4567"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                Landline / Direct
                              </label>
                              <input
                                type="text"
                                value={row.landline}
                                onChange={(e) =>
                                  updateContactRow(row.id, { landline: e.target.value })
                                }
                                placeholder="+971 4 123 4567"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                              />
                            </div>
                            <div className="sm:col-span-4">
                              <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                                WhatsApp
                              </label>
                              <input
                                type="text"
                                value={row.whatsapp}
                                onChange={(e) =>
                                  updateContactRow(row.id, { whatsapp: e.target.value })
                                }
                                placeholder="+971 50 123 4567"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-900 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </form>
          )}

          {/* Modal Footer */}
          <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
            {stage === 'intake' ? (
              <>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold text-slate-500">Scan Mode:</span>
                  <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={() => setScanMode('fast')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                        scanMode === 'fast'
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Fast
                    </button>
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={() => setScanMode('deep')}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                        scanMode === 'deep'
                          ? 'bg-indigo-600 text-white shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Deep
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={handleRequestClose}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isScanning || (stagedFiles.length === 0 && !pastedText.trim())}
                    onClick={handleRunScan}
                    className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isScanning ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Scanning...</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Scan with AI</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="text-xs text-slate-500">
                  {activeDuplicateMatch ? (
                    <span>
                      Target:{' '}
                      <strong className="text-slate-800">
                        {effectiveSaveMode === 'created'
                          ? 'New Distinct Company'
                          : activeDuplicateMatch.company.display_name ||
                            activeDuplicateMatch.company.canonical_name}
                      </strong>
                    </span>
                  ) : (
                    <span>Ready to save new company account</span>
                  )}
                </div>

                <div className="flex items-center gap-2.5 ml-auto">
                  <button
                    type="button"
                    onClick={handleRequestClose}
                    disabled={isSaving}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-200/70 rounded-xl transition cursor-pointer disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    form="scan-company-review-form"
                    disabled={isSaving || (effectiveSaveMode === 'created' && !displayName.trim())}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-xs inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Saving...</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{submitButtonLabel}</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Dirty-Close Confirmation Dialog (UX-1 / UX-5) */}
      <DiscardChangesModal
        isOpen={showDiscardConfirm}
        onKeepEditing={() => setShowDiscardConfirm(false)}
        onDiscard={() => {
          setShowDiscardConfirm(false);
          onClose();
        }}
        title="Discard scanned company details?"
        message={
          stage === 'review'
            ? 'Your scanned and edited company/contact details have not been saved yet and will be lost if you close now.'
            : 'You have attached files or pasted text ready to scan. Close anyway?'
        }
        keepLabel="Keep Editing"
        discardLabel="Discard"
      />
    </>,
    document.body
  );
};

export default ScanCompanyModal;
