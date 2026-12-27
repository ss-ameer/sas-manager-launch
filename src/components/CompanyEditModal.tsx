import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Z_NESTED_MODAL } from '../constants/zIndex';
import { useEscapeLayer } from '../hooks/useEscapeLayer';
import { ESCAPE_PRIORITY_NESTED_MODAL } from '../utils/escapeStack';
import {
  Company,
  Workspace,
  UserProfile,
  DropdownOption,
  CallLogEntry,
  LegalSuffix,
  resolveCountryCode,
  sanitizeCompanyCode
} from '../types';
import { safeAddDoc, safeUpdateDoc } from '../firebase';
import { CompanyRepository } from '../services/repositories/CompanyRepository';
import { recordAuditLog } from '../utils/auditLogger';
import { findDuplicateCompany } from '../utils/fuzzyMatch';
import { PARENT_INDUSTRIES, getDistinctRawBusinessTypes } from '../utils/taxonomy';
import { useIndustryTaxonomy } from '../hooks/useIndustryTaxonomy';
import IndustryTaxonomySelector from './common/IndustryTaxonomySelector';
import {
  Building2,
  X,
  Search,
  Plus,
  Trash2,
  ShieldAlert,
  Loader2
} from 'lucide-react';

interface CompanyEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  company?: Company | null;
  companyId?: string | null;
  companies: Company[];
  activeWorkspace?: Workspace;
  user: UserProfile;
  companyRelationships?: DropdownOption[];
  industryTypes?: DropdownOption[];
  setCompanies?: React.Dispatch<React.SetStateAction<Company[]>>;
  setCallLogs?: React.Dispatch<React.SetStateAction<CallLogEntry[]>>;
  triggerToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
  onSaved?: (savedCompany: Company) => void;
}

function generateId(): string {
  return 'cm_' + Math.random().toString(36).substring(2, 9);
}

function computeCanonicalName(name?: any): string {
  if (!name) return '';
  return String(typeof name === 'object' ? (name.name || name.label || '') : name)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function generateCompanySearchTerms(displayName: string, city: string, phones: any[]): string[] {
  const terms = new Set<string>();
  if (displayName) {
    terms.add(displayName.toLowerCase());
    displayName.toLowerCase().split(/\s+/).forEach((w) => w && terms.add(w));
  }
  if (city) {
    terms.add(city.toLowerCase());
  }
  if (phones && Array.isArray(phones)) {
    phones.forEach((p) => {
      const num = typeof p === 'string' ? p : p?.number || p?.value || '';
      const clean = String(num).replace(/\D/g, '');
      if (clean) terms.add(clean);
    });
  }
  return Array.from(terms);
}

function getLineRestriction(restrictedLines: Record<string, string> | undefined, phoneValue?: any): 'DNC' | 'Invalid' | null {
  if (!phoneValue || !restrictedLines) return null;
  const strVal = String(phoneValue);
  const digits = strVal.replace(/\D/g, '');
  if (restrictedLines[digits]) return restrictedLines[digits] as 'DNC' | 'Invalid';
  if (restrictedLines[strVal]) return restrictedLines[strVal] as 'DNC' | 'Invalid';
  return null;
}

export default function CompanyEditModal({
  isOpen,
  onClose,
  company,
  companyId,
  companies,
  activeWorkspace,
  user,
  companyRelationships = [],
  industryTypes = [],
  setCompanies,
  setCallLogs,
  triggerToast,
  onSaved
}: CompanyEditModalProps) {
  const targetCompany = useMemo(() => {
    if (company) return company;
    if (companyId) return companies.find((c) => c.id === companyId) || null;
    return null;
  }, [company, companyId, companies]);

  const [canonicalName, setCanonicalName] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [legalSuffix, setLegalSuffix] = useState<LegalSuffix>('None / To Be Added Later');
  const [aliasesInput, setAliasesInput] = useState('');
  const { findParentForSubtype } = useIndustryTaxonomy();
  const [city, setCity] = useState('Sharjah');
  const [country, setCountry] = useState('UAE');
  const [countryCode, setCountryCode] = useState('');
  const [industryParent, setIndustryParent] = useState('');
  const [businessTypeRaw, setBusinessTypeRaw] = useState('');
  const [relationship, setRelationship] = useState('Prospect');
  const [temperature, setTemperature] = useState<'Cold' | 'Warm' | 'Hot' | 'DNC'>('Cold');
  const [notes, setNotes] = useState('');
  const [isInternalCompany, setIsInternalCompany] = useState(false);

  const [companyPhones, setCompanyPhones] = useState<Array<{ id: string; label: string; value: string }>>([
    { id: generateId(), label: 'Landline', value: '' }
  ]);
  const [companyEmails, setCompanyEmails] = useState<Array<{ id: string; label: string; value: string }>>([
    { id: generateId(), label: 'Work', value: '' }
  ]);
  const [companyLinks, setCompanyLinks] = useState<Array<{ id: string; label: string; url: string }>>([
    { id: generateId(), label: 'Website', url: '' }
  ]);
  const [restrictedLines, setRestrictedLines] = useState<Record<string, string>>({});

  const [duplicateMatchResult, setDuplicateMatchResult] = useState<any>(null);
  const [pendingBypass, setPendingBypass] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Vendor Procurement, Compliance & Beneficiary Bank State
  const [taxRegistrationNo, setTaxRegistrationNo] = useState('');
  const [tradeLicenseNo, setTradeLicenseNo] = useState('');
  const [tradeLicenseExpiry, setTradeLicenseExpiry] = useState('');
  const [tradeLicenseAuthority, setTradeLicenseAuthority] = useState('');
  const [defaultCurrency, setDefaultCurrency] = useState('');
  const [defaultPaymentTerms, setDefaultPaymentTerms] = useState('');
  const [defaultIncoterms, setDefaultIncoterms] = useState<'Ex-Works' | 'FOB' | 'CIF' | 'DDP' | 'DAP'>('Ex-Works');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [iban, setIban] = useState('');
  const [swiftCode, setSwiftCode] = useState('');
  const [showVendorBankSection, setShowVendorBankSection] = useState(false);
  const [showAdvancedIdentity, setShowAdvancedIdentity] = useState(false);
  const [showLinksSection, setShowLinksSection] = useState(false);
  const [showNotesSection, setShowNotesSection] = useState(false);

  // Sync state whenever modal opens or targetCompany changes
  useEffect(() => {
    if (!isOpen) return;

    if (targetCompany) {
      let baseName = targetCompany.display_name || targetCompany.canonical_name || '';
      if (
        targetCompany.legal_suffix &&
        targetCompany.legal_suffix !== 'None / Other' &&
        targetCompany.legal_suffix !== 'None / To Be Added Later'
      ) {
        const suffixWithSpace = ` ${targetCompany.legal_suffix}`;
        if (baseName.endsWith(suffixWithSpace)) {
          baseName = baseName.slice(0, -suffixWithSpace.length);
        }
      }
      setCanonicalName(baseName);
      setCompanyCode(targetCompany.company_code || '');
      setLegalSuffix(targetCompany.legal_suffix || 'None / To Be Added Later');
      setAliasesInput((targetCompany.aliases || []).join(', '));
      setCity(targetCompany.city || 'Sharjah');
      setCountry(targetCompany.country || 'UAE');
      setCountryCode(targetCompany.country_code || '');
      const rawVal = targetCompany.business_type_raw || targetCompany.industry || targetCompany.industry_type || '';
      let resolvedParent = targetCompany.industry_parent || '';
      if (!resolvedParent && rawVal) {
        const detected = findParentForSubtype(rawVal);
        if (detected) {
          resolvedParent = detected.id;
        }
      }
      setIndustryParent(resolvedParent);
      setBusinessTypeRaw(rawVal);
      setRelationship(targetCompany.relationship || 'Prospect');
      setTemperature(targetCompany.temperature || 'Cold');
      setNotes(targetCompany.notes || '');
      setRestrictedLines(targetCompany.restricted_lines || {});
      setIsInternalCompany(Boolean(targetCompany.isInternalCompany));

      // Phones
      let mappedPhones: Array<{ id: string; label: string; value: string }> = [];
      if (Array.isArray(targetCompany.general_phones) && targetCompany.general_phones.length > 0) {
        mappedPhones = targetCompany.general_phones.map((p) => ({
          id: p.id || generateId(),
          label: p.label || 'Landline',
          value: p.value || (p as any).number || ''
        }));
      } else if (Array.isArray(targetCompany.phones) && targetCompany.phones.length > 0) {
        mappedPhones = targetCompany.phones.map((p: any) => ({
          id: p.id || generateId(),
          label: p.label || 'Landline',
          value: p.number || p.value || ''
        }));
      } else if (targetCompany.general_phone || targetCompany.phone) {
        mappedPhones = [
          { id: generateId(), label: 'Main', value: targetCompany.general_phone || targetCompany.phone || '' }
        ];
      }
      setCompanyPhones(
        mappedPhones.length > 0 ? mappedPhones : [{ id: generateId(), label: 'Landline', value: '' }]
      );

      // Emails
      let mappedEmails: Array<{ id: string; label: string; value: string }> = [];
      if (Array.isArray(targetCompany.general_emails) && targetCompany.general_emails.length > 0) {
        mappedEmails = targetCompany.general_emails.map((e) => ({
          id: e.id || generateId(),
          label: e.label || 'Work',
          value: e.value || (e as any).email || ''
        }));
      } else if (Array.isArray(targetCompany.emails) && targetCompany.emails.length > 0) {
        mappedEmails = targetCompany.emails.map((e: any) => ({
          id: e.id || generateId(),
          label: e.label || 'Work',
          value: e.email || e.value || ''
        }));
      } else if (targetCompany.general_email || targetCompany.email) {
        mappedEmails = [
          { id: generateId(), label: 'Main', value: targetCompany.general_email || targetCompany.email || '' }
        ];
      }
      setCompanyEmails(
        mappedEmails.length > 0 ? mappedEmails : [{ id: generateId(), label: 'Work', value: '' }]
      );

      // Links
      if (Array.isArray(targetCompany.links) && targetCompany.links.length > 0) {
        setCompanyLinks(
          targetCompany.links.map((l) => ({
            id: l.id || generateId(),
            label: l.label || 'Website',
            url: l.url || ''
          }))
        );
      } else if (targetCompany.website) {
        setCompanyLinks([{ id: generateId(), label: 'Website', url: targetCompany.website }]);
      } else {
        setCompanyLinks([{ id: generateId(), label: 'Website', url: '' }]);
      }

      setTaxRegistrationNo(targetCompany.trn || targetCompany.tax_registration_no || '');
      setTradeLicenseNo(targetCompany.trade_license_no || '');
      setTradeLicenseExpiry(targetCompany.trade_license_expiry || '');
      setTradeLicenseAuthority(targetCompany.trade_license_authority || '');
      setDefaultCurrency(targetCompany.default_currency || '');
      setDefaultPaymentTerms(targetCompany.default_payment_terms || '');
      setDefaultIncoterms(targetCompany.default_incoterms || 'Ex-Works');
      setBeneficiaryName(targetCompany.vendor_bank_details?.beneficiary_name || '');
      setBankName(targetCompany.vendor_bank_details?.bank_name || '');
      setAccountNumber(targetCompany.vendor_bank_details?.account_number || '');
      setIban(targetCompany.vendor_bank_details?.iban || '');
      setSwiftCode(targetCompany.vendor_bank_details?.swift_code || '');
      setShowVendorBankSection(
        Boolean(
          (targetCompany.relationship || '').toLowerCase().includes('vendor') ||
            targetCompany.trn ||
            targetCompany.tax_registration_no ||
            targetCompany.trade_license_no ||
            targetCompany.trade_license_expiry ||
            targetCompany.trade_license_authority ||
            targetCompany.default_currency ||
            targetCompany.default_payment_terms ||
            targetCompany.vendor_bank_details?.iban ||
            targetCompany.vendor_bank_details?.bank_name
        )
      );
      setShowAdvancedIdentity(
        Boolean(
          (targetCompany.aliases && targetCompany.aliases.length > 0) ||
            targetCompany.country_code ||
            targetCompany.isInternalCompany
        )
      );
      setShowLinksSection(
        Boolean(
          (Array.isArray(targetCompany.links) && targetCompany.links.some((l) => l.url && l.url.trim())) ||
            (targetCompany.website && targetCompany.website.trim())
        )
      );
      setShowNotesSection(Boolean(targetCompany.notes && targetCompany.notes.trim()));

      setDuplicateMatchResult(null);
      setPendingBypass(false);
    } else {
      // Add mode defaults
      setCanonicalName('');
      setCompanyCode('');
      setLegalSuffix('None / To Be Added Later');
      setAliasesInput('');
      setCity('Sharjah');
      setCountry('UAE');
      setCountryCode('');
      setIndustryParent('');
      setBusinessTypeRaw('');
      setRelationship('Prospect');
      setTemperature('Cold');
      setNotes('');
      setCompanyPhones([{ id: generateId(), label: 'Landline', value: '' }]);
      setCompanyEmails([{ id: generateId(), label: 'Work', value: '' }]);
      setCompanyLinks([{ id: generateId(), label: 'Website', url: '' }]);
      setRestrictedLines({});
      setIsInternalCompany(false);
      setTaxRegistrationNo('');
      setTradeLicenseNo('');
      setTradeLicenseExpiry('');
      setTradeLicenseAuthority('');
      setDefaultCurrency('');
      setDefaultPaymentTerms('');
      setDefaultIncoterms('Ex-Works');
      setBeneficiaryName('');
      setBankName('');
      setAccountNumber('');
      setIban('');
      setSwiftCode('');
      setShowVendorBankSection(false);
      setShowAdvancedIdentity(false);
      setShowLinksSection(false);
      setShowNotesSection(false);
      setDuplicateMatchResult(null);
      setPendingBypass(false);
    }
  }, [isOpen, targetCompany]);

  const distinctRawBusinessTypes = useMemo(() => {
    return getDistinctRawBusinessTypes(companies);
  }, [companies]);

  const togglePhoneRestriction = (phoneVal: string) => {
    if (!phoneVal.trim()) return;
    const digits = phoneVal.replace(/\D/g, '');
    const current = getLineRestriction(restrictedLines, phoneVal);
    let next: 'Invalid' | 'DNC' | null = null;
    if (!current) next = 'Invalid';
    else if (current === 'Invalid') next = 'DNC';
    else next = null;

    setRestrictedLines((prev) => {
      const copy = { ...prev };
      if (!next) {
        delete copy[digits];
        delete copy[phoneVal];
      } else {
        copy[digits] = next;
        copy[phoneVal] = next;
      }
      return copy;
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canonicalName.trim()) return;

    if (!targetCompany && !pendingBypass) {
      const matchRes = findDuplicateCompany(canonicalName, companies);
      if (matchRes) {
        setDuplicateMatchResult(matchRes);
        return;
      }
    }

    const aliasesArr = aliasesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const isNoneSuffix =
      !legalSuffix ||
      /^(none|none\s*\(\s*clean\s*name\s*\)|none\s*\/\s*to\s*be\s*added\s*later|none\s*\/\s*other)$/i.test(
        String(legalSuffix).trim()
      );

    const cleanBaseName = canonicalName.trim();
    let displayName = cleanBaseName;
    let finalSuffix: LegalSuffix | undefined = undefined;

    if (!isNoneSuffix) {
      finalSuffix = legalSuffix as LegalSuffix;
      const sufLower = String(legalSuffix).trim().toLowerCase();
      const baseLower = cleanBaseName.toLowerCase();
      displayName = (baseLower.endsWith(` ${sufLower}`) || baseLower.endsWith(sufLower))
        ? cleanBaseName
        : `${cleanBaseName} ${String(legalSuffix).trim()}`;
    }

    if (isSaving) return;
    setIsSaving(true);

    const workspaceId = activeWorkspace?.id || targetCompany?.workspace_id || '';
    if (!workspaceId) {
      setIsSaving(false);
      alert('Error: Active workspace context lost. Cannot save record.');
      return;
    }

    const validPhones = companyPhones.filter((p) => p.value.trim() !== '');
    const validEmails = companyEmails.filter((e) => e.value.trim() !== '');
    const validLinks = companyLinks.filter((l) => l.url.trim() !== '');

    const legacyPhones = validPhones.map((p) => ({ id: p.id, label: p.label, number: p.value, value: p.value }));
    const legacyEmails = validEmails.map((e) => ({ id: e.id, label: e.label, email: e.value, value: e.value }));

    const primaryPhoneVal = validPhones[0]?.value ? validPhones[0].value.trim() : '';
    const primaryEmailVal = validEmails[0]?.value ? validEmails[0].value.trim() : '';

    const computedCanonical = computeCanonicalName(displayName) || canonicalName.trim().toLowerCase();
    const cleanCompanyCode = sanitizeCompanyCode(companyCode);
    const cleanCountryCode = sanitizeCompanyCode(countryCode);
    const baseSearchTerms = generateCompanySearchTerms(displayName, city, legacyPhones.length > 0 ? legacyPhones : [{ number: primaryPhoneVal }]);
    const searchTerms = cleanCompanyCode
      ? Array.from(new Set([...baseSearchTerms, cleanCompanyCode.toLowerCase()]))
      : baseSearchTerms;

    const rawCompany: Omit<Company, 'id'> = {
      workspace_id: workspaceId,
      workspaceId: workspaceId,
      canonical_name: computedCanonical,
      company_code: cleanCompanyCode || undefined,
      legal_suffix: finalSuffix,
      display_name: displayName,
      aliases: aliasesArr,
      country: country.trim(),
      country_code: cleanCountryCode || undefined,
      city: city.trim(),
      industry_parent: industryParent || undefined,
      business_type_raw: businessTypeRaw.trim() || undefined,
      industry_type: businessTypeRaw.trim() || undefined,
      industry: businessTypeRaw.trim() || undefined,
      links: validLinks,
      website: validLinks.find((l) => l.label === 'Website')?.url || '',
      general_phone: primaryPhoneVal,
      general_email: primaryEmailVal,
      phone: primaryPhoneVal,
      email: primaryEmailVal,
      general_phones: validPhones,
      general_emails: validEmails,
      phones: legacyPhones as any,
      emails: legacyEmails as any,
      restricted_lines: restrictedLines,
      relationship,
      relationship_type: relationship,
      name: displayName,
      trn: taxRegistrationNo.trim() || undefined,
      tax_registration_no: taxRegistrationNo.trim() || undefined,
      trade_license_no: tradeLicenseNo.trim() || undefined,
      trade_license_expiry: tradeLicenseExpiry.trim() || undefined,
      trade_license_authority: tradeLicenseAuthority.trim() || undefined,
      default_currency: defaultCurrency.trim() || undefined,
      default_payment_terms: defaultPaymentTerms.trim() || undefined,
      default_incoterms: defaultIncoterms || undefined,
      vendor_bank_details:
        beneficiaryName.trim() || bankName.trim() || iban.trim() || accountNumber.trim() || swiftCode.trim()
          ? {
              beneficiary_name: beneficiaryName.trim() || displayName,
              bank_name: bankName.trim(),
              account_number: accountNumber.trim(),
              iban: iban.trim(),
              swift_code: swiftCode.trim()
            }
          : undefined,
      temperature,
      is_dnc: temperature === 'DNC',
      notes: notes.trim(),
      search_terms: searchTerms,
      isInternalCompany: isInternalCompany,
      linkedWorkspaceId: isInternalCompany ? (targetCompany?.linkedWorkspaceId || activeWorkspace?.id) : undefined,
      created_by_uid: targetCompany?.created_by_uid || user?.uid || '',
      created_by_name: targetCompany?.created_by_name || user?.full_name || user?.username || user?.email || 'User',
      last_modified_by_uid: user?.uid || '',
      last_modified_by_name: user?.full_name || user?.username || user?.email || 'User',
      createdAt: targetCompany?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    try {
      if (targetCompany && targetCompany.id) {
        const updatedComp: Company = { id: targetCompany.id, ...rawCompany };
        await safeUpdateDoc('companies', targetCompany.id, {
          ...rawCompany,
          restricted_lines: restrictedLines
        });
        await CompanyRepository.updateCompanyLocalOnly(targetCompany.id, updatedComp);
        if (user) {
          await recordAuditLog({
            document_id: targetCompany.id,
            entity_type: 'company',
            entity_title: displayName,
            action: 'update',
            user: user,
            details: `Updated company "${displayName}"`
          });
        }

        if (setCompanies) {
          setCompanies((prev) => prev.map((c) => (c.id === targetCompany.id ? updatedComp : c)));
        }

        if (setCallLogs) {
          const newName = updatedComp.display_name || updatedComp.canonical_name;
          setCallLogs((prevLogs) =>
            prevLogs.map((log) =>
              log.company_id === targetCompany.id
                ? { ...log, company_name: newName, updatedAt: new Date().toISOString() }
                : log
            )
          );
        }

        if (triggerToast) {
          triggerToast(`Company "${displayName}" updated successfully`, 'success');
        }
        if (onSaved) {
          onSaved(updatedComp);
        }
      } else {
        const res = await safeAddDoc('companies', rawCompany);
        const newId = res?.id || 'comp_' + Date.now();
        const newComp: Company = { id: newId, ...rawCompany };
        await CompanyRepository.saveCompanyLocalOnly(newComp);
        if (user) {
          await recordAuditLog({
            document_id: newId,
            entity_type: 'company',
            entity_title: displayName,
            action: 'create',
            user: user,
            details: `Created company "${displayName}"`
          });
        }

        if (setCompanies) {
          setCompanies((prev) => [newComp, ...prev]);
        }

        if (triggerToast) {
          triggerToast(`Company "${displayName}" added successfully`, 'success');
        }
        if (onSaved) {
          onSaved(newComp);
        }
      }

      onClose();
    } catch (err: any) {
      console.error('Save company failed:', err);
      if (triggerToast) {
        triggerToast(err.message || 'Failed to save company record', 'error');
      } else {
        alert(err.message || 'Failed to save company record');
      }
    } finally {
      setIsSaving(false);
    }
  };

  useEscapeLayer(
    isOpen,
    () => {
      if (isSaving) return false;
      onClose();
    },
    ESCAPE_PRIORITY_NESTED_MODAL
  );

  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      id="global-company-edit-modal-overlay"
      className={`fixed inset-0 bg-slate-950/60 backdrop-blur-xs ${Z_NESTED_MODAL} flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150`}
      onClick={(e) => {
        e.stopPropagation();
        if (isSaving || canonicalName.trim()) return;
        onClose();
      }}
    >
      <div
        id="global-company-edit-modal-card"
        className="max-w-3xl w-full max-h-[96vh] sm:max-h-[90vh] flex flex-col bg-white dark:bg-slate-900 rounded-2xl shadow-2xl overflow-hidden border border-slate-200 dark:border-slate-800 animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 px-6 py-4 bg-white dark:bg-slate-900 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="p-2.5 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 rounded-xl text-blue-600 dark:text-blue-400">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100 font-sans">
                  {targetCompany ? 'Edit Company Profile' : 'Add New Company'}
                </h2>
                {canonicalName.trim() && (
                  <a
                    href={`https://www.google.com/search?q=${encodeURIComponent(canonicalName)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2 py-0.5 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/50 rounded-md text-[10px] font-bold flex items-center gap-1 transition cursor-pointer"
                    title="Search Company on Google"
                  >
                    <Search className="w-3 h-3" />
                    <span>Google Search</span>
                  </a>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-sans">
                {targetCompany ? targetCompany.display_name : 'Quick-entry corporate profile — secondary fields expand on demand.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0 overflow-hidden font-sans">
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4 bg-slate-50/80 dark:bg-slate-950/70">
            {/* CHAPTER 1: CORE CORPORATE IDENTITY & LOCATION */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 font-mono font-bold text-xs shrink-0">1</span>
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">Core Identity &amp; Location</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">Company name, short code, and primary location.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedIdentity((prev) => !prev)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                    showAdvancedIdentity
                      ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {showAdvancedIdentity ? '− Hide Aliases & Governance' : '+ Aliases & Governance'}
                </button>
              </div>

              {/* Canonical Name, Company Code & Legal Suffix */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-6">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5">
                    Canonical Name <span className="text-rose-500 font-bold ml-0.5">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Celar Water Equipment"
                    value={canonicalName}
                    onChange={(e) => setCanonicalName(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5" title="Short code used in structured Quote References ({COMPANY_CODE})">
                    Company Code
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. CWE, BME"
                    value={companyCode}
                    onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-mono font-bold uppercase placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5">
                    Legal Suffix
                  </label>
                  <select
                    value={legalSuffix}
                    onChange={(e) => setLegalSuffix(e.target.value as LegalSuffix)}
                    className="w-full px-3 py-2 pr-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans cursor-pointer truncate"
                  >
                    {['None (Clean Name)', 'None / To Be Added Later', 'LLC', 'FZE', 'FZC', 'Co. LLC', 'Ltd', 'W.L.L.', 'Est.', 'PJSC', 'PrJSC', 'None / Other'].map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Duplicate Match Warning */}
              {duplicateMatchResult && (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-xl space-y-2">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 text-xs font-bold">
                    <ShieldAlert className="w-4 h-4" />
                    <span>Potential Duplicate Account Detected</span>
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300">
                    A company matching "{duplicateMatchResult.target?.display_name || duplicateMatchResult.target?.canonical_name}" already exists ({duplicateMatchResult.matchReason}).
                  </p>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setPendingBypass(true);
                        setDuplicateMatchResult(null);
                      }}
                      className="text-xs px-3 py-1.5 bg-amber-600 hover:bg-amber-500 text-white font-semibold rounded-lg transition cursor-pointer"
                    >
                      Bypass &amp; Save Anyway
                    </button>
                    <button
                      type="button"
                      onClick={() => setDuplicateMatchResult(null)}
                      className="text-xs px-3 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg transition cursor-pointer"
                    >
                      Review Name
                    </button>
                  </div>
                </div>
              )}

              {/* City & Country */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5">
                    City <span className="text-rose-500 font-bold ml-0.5">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Sharjah"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5">
                    Country <span className="text-rose-500 font-bold ml-0.5">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. UAE"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans"
                  />
                </div>
              </div>

              {/* Progressive Disclosure: Aliases, Country Code & Sister Company */}
              {showAdvancedIdentity && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3.5 animate-in fade-in duration-150">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                    <div className="sm:col-span-9">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5">
                        Fuzzy Search Aliases (comma-separated)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. Veolia Water, Veolia Solutions, VWS"
                        value={aliasesInput}
                        onChange={(e) => setAliasesInput(e.target.value)}
                        className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5" title="3-letter Country Code for {COUNTRY} token (auto-mapped if blank)">
                        Country Code
                      </label>
                      <input
                        type="text"
                        placeholder={resolveCountryCode(country) || 'e.g. UAE'}
                        value={countryCode}
                        onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm font-mono font-bold uppercase placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                  </div>

                  {/* Mark as Internal / Sister Company Toggle */}
                  <div className="p-3 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/40 rounded-xl flex items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-purple-900 dark:text-purple-200">Mark as Internal / Sister Company (Our Company)</span>
                        {isInternalCompany && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-300 border border-purple-200 dark:border-purple-700/60">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Designates this organization as an in-house entity or branch.
                      </p>
                    </div>
                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={isInternalCompany}
                        onChange={(e) => setIsInternalCompany(e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-11 h-6 bg-slate-300 dark:bg-slate-700 peer-focus:outline-hidden rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-purple-600"></div>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* CHAPTER 2: INDUSTRY SECTOR & RELATIONSHIP */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
              <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 font-mono font-bold text-xs shrink-0">2</span>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">Industry &amp; Relationship</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Sector classification, account relationship, and temperature status.</p>
                </div>
              </div>

              {/* Industry Taxonomy */}
              <IndustryTaxonomySelector
                parentSectorId={industryParent}
                onParentSectorChange={setIndustryParent}
                subTypeValue={businessTypeRaw}
                onSubTypeChange={setBusinessTypeRaw}
                userIdentifier={user?.email || user?.full_name || 'Operator'}
                variant="auto"
                size="md"
                idPrefix="edit-modal-ind"
                className="mb-1"
              />

              {/* Relationship & Temperature */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 items-end">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5">
                    Relationship <span className="text-rose-500 font-bold ml-0.5">*</span>
                  </label>
                  <select
                    value={relationship}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRelationship(val);
                      if (val.toLowerCase().includes('vendor') || val.toLowerCase().includes('supplier')) {
                        setShowVendorBankSection(true);
                      }
                    }}
                    className="w-full h-10 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans font-semibold cursor-pointer"
                  >
                    {(companyRelationships.length > 0 ? companyRelationships : [
                      { id: 'rel_prospect', name: 'Prospect' },
                      { id: 'rel_customer', name: 'Customer' },
                      { id: 'rel_partner', name: 'Partner' },
                      { id: 'rel_vendor', name: 'Vendor' }
                    ]).map((r) => (
                      <option key={r.id} value={r.name}>{r.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block mb-1.5">
                    Temperature (Heat Level)
                  </label>
                  <select
                    value={temperature}
                    onChange={(e) => setTemperature(e.target.value as any)}
                    className="w-full h-10 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans font-semibold cursor-pointer"
                  >
                    <option value="Cold">Cold</option>
                    <option value="Warm">Warm</option>
                    <option value="Hot">Hot</option>
                    <option value="DNC">DNC (Do Not Call)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* CHAPTER 3: PRIMARY PHONE & EMAIL CHANNELS */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4">
              <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-100 dark:border-slate-800">
                <span className="flex items-center justify-center w-6 h-6 rounded-lg bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 font-mono font-bold text-xs shrink-0">3</span>
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">Primary Phone &amp; Email</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Company telephone numbers and general email addresses.</p>
                </div>
              </div>

              {/* Company Phones */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block">
                    Company Phone Numbers
                  </label>
                  <button
                    type="button"
                    onClick={() => setCompanyPhones((prev) => [...prev, { id: generateId(), label: 'Main', value: '' }])}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 flex items-center space-x-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Phone</span>
                  </button>
                </div>
                <datalist id="company-edit-phone-tags">
                  <option value="Landline" />
                  <option value="Main" />
                  <option value="Reception" />
                  <option value="Direct Line" />
                  <option value="Mobile" />
                  <option value="WhatsApp" />
                  <option value="Fax" />
                </datalist>
                {companyPhones.map((ph, idx) => {
                  const currentRestriction = getLineRestriction(restrictedLines, ph.value);

                  return (
                    <div key={ph.id || idx} className="flex items-center space-x-2">
                      <input
                        list="company-edit-phone-tags"
                        value={ph.label}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCompanyPhones((prev) => prev.map((item, i) => (i === idx ? { ...item, label: val } : item)));
                        }}
                        placeholder="Tag"
                        className="w-24 sm:w-32 px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg font-sans bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shrink-0"
                      />
                      <input
                        type="text"
                        placeholder="Phone number..."
                        value={ph.value}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCompanyPhones((prev) => prev.map((item, i) => (i === idx ? { ...item, value: val } : item)));
                        }}
                        className="flex-1 min-w-0 px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />

                      <button
                        type="button"
                        onClick={() => togglePhoneRestriction(ph.value)}
                        disabled={!ph.value.trim()}
                        className={`px-2.5 py-2 rounded-lg text-[10px] font-bold flex items-center gap-1 border transition cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed shrink-0 ${
                          currentRestriction === 'DNC'
                            ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60 hover:bg-rose-100'
                            : currentRestriction === 'Invalid'
                            ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100'
                            : 'bg-slate-100 dark:bg-slate-800/60 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                        title={
                          currentRestriction === 'DNC'
                            ? 'Restriction: DNC (Click to Clear)'
                            : currentRestriction === 'Invalid'
                            ? 'Restriction: Invalid (Click for DNC)'
                            : 'Line Active (Click to flag Invalid)'
                        }
                      >
                        <ShieldAlert
                          className={`w-3.5 h-3.5 ${
                            currentRestriction === 'DNC'
                              ? 'text-rose-600 dark:text-rose-400'
                              : currentRestriction === 'Invalid'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-slate-400'
                          }`}
                        />
                        <span>{currentRestriction || 'Clear'}</span>
                      </button>

                      {companyPhones.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setCompanyPhones((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-2 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer shrink-0"
                          title="Remove Phone"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Company Emails */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block">
                    Company Email Addresses
                  </label>
                  <button
                    type="button"
                    onClick={() => setCompanyEmails((prev) => [...prev, { id: generateId(), label: 'Main', value: '' }])}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 flex items-center space-x-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Email</span>
                  </button>
                </div>
                <datalist id="company-edit-email-tags">
                  <option value="Work" />
                  <option value="Main" />
                  <option value="Inquiries" />
                  <option value="Sales" />
                  <option value="Support" />
                </datalist>
                {companyEmails.map((em, idx) => (
                  <div key={em.id || idx} className="flex items-center space-x-2">
                    <input
                      list="company-edit-email-tags"
                      value={em.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCompanyEmails((prev) => prev.map((item, i) => (i === idx ? { ...item, label: val } : item)));
                      }}
                      placeholder="Tag"
                      className="w-24 sm:w-32 px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg font-sans bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shrink-0"
                    />
                    <input
                      type="email"
                      placeholder="Email address..."
                      value={em.value}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCompanyEmails((prev) => prev.map((item, i) => (i === idx ? { ...item, value: val } : item)));
                      }}
                      className="flex-1 min-w-0 px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg font-sans bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    />
                    {companyEmails.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setCompanyEmails((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer shrink-0"
                        title="Remove Email"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* PROGRESSIVE DISCLOSURE BAR: ON-DEMAND SECTIONS */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowVendorBankSection((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center gap-1.5 ${
                  showVendorBankSection
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200/90 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{showVendorBankSection ? '−' : '+'} Tax TRN, Trade License &amp; Commercial Terms</span>
              </button>

              <button
                type="button"
                onClick={() => setShowLinksSection((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center gap-1.5 ${
                  showLinksSection
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200/90 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{showLinksSection ? '−' : '+'} Web Links &amp; Portals</span>
              </button>

              <button
                type="button"
                onClick={() => setShowNotesSection((prev) => !prev)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer flex items-center gap-1.5 ${
                  showNotesSection
                    ? 'bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200/90 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <span>{showNotesSection ? '−' : '+'} Internal Operational Notes</span>
              </button>
            </div>

            {/* ON-DEMAND SECTION: LINKS & PORTALS */}
            {showLinksSection && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 block">
                    Company Links &amp; Portals
                  </label>
                  <button
                    type="button"
                    onClick={() => setCompanyLinks((prev) => [...prev, { id: generateId(), label: 'Website', url: '' }])}
                    className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 flex items-center space-x-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Link</span>
                  </button>
                </div>
                <datalist id="company-edit-link-tags">
                  <option value="Website" />
                  <option value="LinkedIn" />
                  <option value="Facebook" />
                  <option value="Instagram" />
                  <option value="Portal" />
                </datalist>
                {companyLinks.map((link, idx) => (
                  <div key={link.id || idx} className="flex items-center space-x-2">
                    <input
                      list="company-edit-link-tags"
                      value={link.label}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCompanyLinks((prev) => prev.map((item, i) => (i === idx ? { ...item, label: val } : item)));
                      }}
                      placeholder="Tag (e.g. Website)"
                      className="w-24 sm:w-32 px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg font-sans bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all shrink-0"
                    />
                    <input
                      type="url"
                      placeholder="https://..."
                      value={link.url}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCompanyLinks((prev) => prev.map((item, i) => (i === idx ? { ...item, url: val } : item)));
                      }}
                      className="flex-1 min-w-0 px-3.5 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg font-mono bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    />
                    {companyLinks.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setCompanyLinks((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-2 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer shrink-0"
                        title="Remove Link"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* ON-DEMAND SECTION: VENDOR / SUPPLIER PROCUREMENT & BANKING */}
            {showVendorBankSection && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-4 animate-in fade-in duration-150">
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">Tax TRN, Trade License &amp; Vendor Banking</h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">TRN/VAT registration, UAE Trade License details, settlement terms, incoterms, and beneficiary banking credentials.</p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                        Tax ID / TRN / VAT #
                      </label>
                      <input
                        type="text"
                        value={taxRegistrationNo}
                        onChange={(e) => setTaxRegistrationNo(e.target.value)}
                        placeholder="e.g. 100239481900003"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                        Default Currency
                      </label>
                      <input
                        type="text"
                        value={defaultCurrency}
                        onChange={(e) => setDefaultCurrency(e.target.value.toUpperCase())}
                        placeholder="AED / USD / EUR"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                        Default Incoterms
                      </label>
                      <select
                        value={defaultIncoterms}
                        onChange={(e) => setDefaultIncoterms(e.target.value as any)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none cursor-pointer"
                      >
                        <option value="Ex-Works">Ex-Works</option>
                        <option value="FOB">FOB</option>
                        <option value="CIF">CIF</option>
                        <option value="DDP">DDP</option>
                        <option value="DAP">DAP</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                        Payment Terms
                      </label>
                      <input
                        type="text"
                        value={defaultPaymentTerms}
                        onChange={(e) => setDefaultPaymentTerms(e.target.value)}
                        placeholder="e.g. 30 Days PDC / Net 30"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                        Trade License No.
                      </label>
                      <input
                        type="text"
                        value={tradeLicenseNo}
                        onChange={(e) => setTradeLicenseNo(e.target.value)}
                        placeholder="e.g. CN-1234567 / 890123"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                        License Expiry
                      </label>
                      <input
                        type="date"
                        value={tradeLicenseExpiry}
                        onChange={(e) => setTradeLicenseExpiry(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-400 mb-1">
                        Licensing Authority
                      </label>
                      <input
                        type="text"
                        value={tradeLicenseAuthority}
                        onChange={(e) => setTradeLicenseAuthority(e.target.value)}
                        placeholder="e.g. Dubai DED / Sharjah SEDD / JAFZA"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                    </div>
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                    <span className="block text-[10.5px] font-bold uppercase text-slate-700 dark:text-slate-300 mb-2">
                      Beneficiary Bank Account (Auto-Fills Supplier POs &amp; Payment Vouchers)
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={beneficiaryName}
                        onChange={(e) => setBeneficiaryName(e.target.value)}
                        placeholder="Beneficiary Account Holder Name"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                      <input
                        type="text"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="Bank Name &amp; Branch"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                      <input
                        type="text"
                        value={iban}
                        onChange={(e) => setIban(e.target.value)}
                        placeholder="IBAN"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                          placeholder="Account Number"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                        />
                        <input
                          type="text"
                          value={swiftCode}
                          onChange={(e) => setSwiftCode(e.target.value)}
                          placeholder="SWIFT / BIC"
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 font-mono text-xs focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ON-DEMAND SECTION: INTERNAL NOTES */}
            {showNotesSection && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-2xs space-y-2.5 animate-in fade-in duration-150">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-200">Internal Operational Notes</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Private internal intelligence, client requirements, or special handling notes.</p>
                </div>
                <textarea
                  rows={3}
                  placeholder="Provide any client profiles, special conditions, key milestones..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 not-italic focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all font-sans"
                />
              </div>
            )}
          </div>

          {/* Harmonized Executive Sticky Footer */}
          <div className="shrink-0 border-t border-slate-200/80 dark:border-slate-800 px-4 py-3 sm:px-6 sm:py-3.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-4">
            {/* Live Summary Chips */}
            <div className="flex items-center gap-2 overflow-x-auto min-w-0 py-0.5">
              <span className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 truncate max-w-[200px]">
                {canonicalName.trim() || 'New Company'}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800/60 shrink-0">
                {relationship}
              </span>
              <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                {companyPhones.filter(p => p.value.trim()).length} Phone(s)
              </span>
              {isInternalCompany && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-purple-50 dark:purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/60 shrink-0">
                  Sister Co.
                </span>
              )}
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 sm:gap-2.5 w-full sm:w-auto sm:ml-auto">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose();
                }}
                className="h-9 px-4 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer w-full sm:w-auto text-center"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSaving}
                className="h-9 px-4 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 w-full sm:w-auto"
              >
                {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{isSaving ? 'Saving...' : 'Save Canonical Record'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
