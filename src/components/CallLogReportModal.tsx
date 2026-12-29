import React, { useState, useMemo, useEffect } from 'react';
import { CallLogEntry, Workspace, Salesperson, DropdownOption } from '../types';
import { SYSTEM_CALL_STATUSES, SYSTEM_CALL_OUTCOMES } from '../utils/defaults';
import { isSuccessStatus } from '../utils/activityLogic';
import { serializeCsv, sanitizeFilenamePart } from '../utils/csvExport';
import { downloadCsvFile } from '../utils/download';
import { escapeHtml, sanitizePrintUrl, printSafeHtmlDocument } from '../utils/safePrintHtml';
import {
  FileText,
  Printer,
  Download,
  Calendar,
  X,
  Check,
  Filter,
  BarChart2,
  PhoneCall,
  CheckCircle2,
  Clock,
  AlertCircle,
  Briefcase
} from 'lucide-react';

interface CallLogReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  callLogs: CallLogEntry[];
  activeWorkspace: Workspace;
  salespersons: Salesperson[];
  callStatuses?: DropdownOption[];
  callOutcomes?: DropdownOption[];
  triggerToast?: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export default function CallLogReportModal({
  isOpen,
  onClose,
  callLogs,
  activeWorkspace,
  salespersons,
  callStatuses = [],
  callOutcomes = [],
  triggerToast
}: CallLogReportModalProps) {
  const [reportPeriod, setReportPeriod] = useState<'today' | 'yesterday' | 'week' | 'month' | 'custom'>('today');
  const [exportNotice, setExportNotice] = useState<{ text: string; type: 'info' | 'success' | 'error' } | null>(null);

  useEffect(() => {
    if (!exportNotice) return;
    const t = setTimeout(() => setExportNotice(null), 4000);
    return () => clearTimeout(t);
  }, [exportNotice]);

  const notify = (text: string, type: 'info' | 'success' | 'error' = 'info') => {
    if (triggerToast) {
      triggerToast(text, type);
    } else {
      setExportNotice({ text, type });
    }
  };

  const getLocalDateStr = (d: Date = new Date()) => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  const todayStr = getLocalDateStr();
  
  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [salespersonFilter, setSalespersonFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [outcomeFilter, setOutcomeFilter] = useState('all');

  // Helper to extract candidate YYYY-MM-DD date strings from a log
  const getLogDateStrings = (log: CallLogEntry): string[] => {
    const rawCandidates = [
      log.date || log.createdAt || (log as any).timestamp
    ].filter(Boolean);

    if (rawCandidates.length === 0) return [];

    const results = new Set<string>();

    for (const raw of rawCandidates) {
      if (typeof raw !== 'string') continue;
      const trimmed = raw.trim();

      // 1. Direct YYYY-MM-DD prefix / split by T
      const partBeforeT = trimmed.split('T')[0].trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(partBeforeT)) {
        results.add(partBeforeT);
      }

      // 2. Parse date object (including dash sanitized) to capture local and UTC YYYY-MM-DD
      let parsed = new Date(trimmed);
      if (isNaN(parsed.getTime())) {
        const sanitized = trimmed.replace(/\s*[-•]\s*/g, ' ');
        parsed = new Date(sanitized);
      }

      if (!isNaN(parsed.getTime())) {
        results.add(getLocalDateStr(parsed));
        const utcY = parsed.getUTCFullYear();
        const utcM = String(parsed.getUTCMonth() + 1).padStart(2, '0');
        const utcD = String(parsed.getUTCDate()).padStart(2, '0');
        results.add(`${utcY}-${utcM}-${utcD}`);
      }
    }

    return Array.from(results);
  };

  const formatReportDate = (raw?: string) => {
    if (!raw) return '—';
    const str = raw.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const d = new Date(str);
    if (!isNaN(d.getTime())) {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      if (str.includes('T') || str.includes(' ')) {
        const hours = String(d.getHours()).padStart(2, '0');
        const mins = String(d.getMinutes()).padStart(2, '0');
        return `${year}-${month}-${day} ${hours}:${mins}`;
      }
      return `${year}-${month}-${day}`;
    }
    return str.split('T')[0] || str;
  };

  // Report Content Toggles
  const [includeStats, setIncludeStats] = useState(true);
  const [includeTable, setIncludeTable] = useState(true);
  const [includeFollowups, setIncludeFollowups] = useState(true);
  const [includeInternalOps, setIncludeInternalOps] = useState(false);

  // Helper to identify internal ops / administrative development tasks
  const isInternalTaskLog = (l: Partial<CallLogEntry>): boolean => {
    if (l.isInternalOps) return true;
    const chanLower = (l.channel || '').toLowerCase().trim();
    const compLower = (l.company_name || '').toLowerCase().trim();
    return (
      chanLower === 'internal task' ||
      chanLower === 'internal ops' ||
      chanLower === 'task' ||
      chanLower.includes('internal') ||
      chanLower === 'internal task / admin' ||
      chanLower === 'admin' ||
      compLower === 'internal / operations' ||
      compLower === 'internal operations'
    );
  };

  const availableStatuses = useMemo(() => {
    let raw: string[] = [];
    if (callStatuses && callStatuses.length > 0) {
      raw = callStatuses.map(s => s.name);
    } else {
      raw = SYSTEM_CALL_STATUSES;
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

  const availableOutcomes = useMemo(() => {
    let raw: string[] = [];
    if (callOutcomes && callOutcomes.length > 0) {
      raw = callOutcomes.map(o => o.name);
    } else {
      raw = SYSTEM_CALL_OUTCOMES;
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

  if (!isOpen) return null;

  // Calculate Date Boundaries
  const now = new Date();
  let effectiveStart = startDate;
  let effectiveEnd = endDate;

  if (reportPeriod === 'today') {
    effectiveStart = todayStr;
    effectiveEnd = todayStr;
  } else if (reportPeriod === 'yesterday') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    effectiveStart = getLocalDateStr(y);
    effectiveEnd = getLocalDateStr(y);
  } else if (reportPeriod === 'week') {
    const w = new Date(now);
    w.setDate(w.getDate() - 7);
    effectiveStart = getLocalDateStr(w);
    effectiveEnd = todayStr;
  } else if (reportPeriod === 'month') {
    const m = new Date(now);
    m.setDate(m.getDate() - 30);
    effectiveStart = getLocalDateStr(m);
    effectiveEnd = todayStr;
  }

  if (effectiveStart > effectiveEnd) {
    const temp = effectiveStart;
    effectiveStart = effectiveEnd;
    effectiveEnd = temp;
  }

  // Filter logs based on selection
  const filteredLogs = callLogs.filter((l) => {
    // Strictly exclude internal operations / development tasks unless includeInternalOps is enabled
    if (!includeInternalOps && isInternalTaskLog(l)) {
      return false;
    }

    // Exclude pending scheduled queue tasks from the daily operational log by default
    const st = (l.status || '').toLowerCase();
    if (statusFilter === 'all' || statusFilter === '') {
      if (st === 'scheduled' || st === 'scheduled / planned' || st.includes('scheduled') || st.includes('planned')) {
        return false;
      }
    }

    // Date filter
    const logDates = getLogDateStrings(l);
    if (logDates.length > 0) {
      const inRange = logDates.some((ds) => ds >= effectiveStart && ds <= effectiveEnd);
      if (!inRange) return false;
    }
    // Salesperson
    if (salespersonFilter !== 'all' && l.logged_by !== salespersonFilter) return false;
    // Status
    if (statusFilter !== 'all' && l.status !== statusFilter) return false;
    // Outcome
    if (outcomeFilter !== 'all' && l.outcome !== outcomeFilter) return false;
    return true;
  });

  // Calculate Key Metrics
  const totalCalls = filteredLogs.length;

  // Completed Activities: counter MUST increment if log.status represents a completed/successful interaction.
  const completedCalls = filteredLogs.filter((l) => {
    return isSuccessStatus(l.status) || (isInternalTaskLog(l) && (l.status === 'Completed' || l.status === 'Done' || !l.status));
  }).length;

  const scheduledQueue = filteredLogs.filter((l) => {
    const st = (l.status || '').toLowerCase();
    return st === 'scheduled' || st === 'scheduled / planned' || st.includes('scheduled');
  }).length;

  const interestedCount = filteredLogs.filter(
    (l) => l.outcome && (
      l.outcome.toLowerCase().includes('interested') ||
      l.outcome.toLowerCase().includes('requested info') ||
      l.outcome.toLowerCase().includes('decision maker') ||
      l.outcome.toLowerCase().includes('deal made') ||
      l.outcome.toLowerCase().includes('deal closed') ||
      l.outcome.toLowerCase().includes('quote') ||
      l.outcome.toLowerCase().includes('proposal')
    )
  ).length;

  const quoteRequestedCount = filteredLogs.filter(
    (l) => l.outcome && (
      l.outcome.toLowerCase().includes('quote') ||
      l.outcome.toLowerCase().includes('proposal') ||
      l.outcome.toLowerCase() === 'quote requested'
    )
  ).length;

  const noAnswerCount = filteredLogs.filter(
    (l) =>
      (l.outcome && (
        l.outcome.toLowerCase().includes('no answer') || 
        l.outcome.toLowerCase().includes('voicemail') || 
        l.outcome.toLowerCase().includes('disconnected') || 
        l.outcome.toLowerCase().includes('busy') ||
        l.outcome.toLowerCase().includes('barrier')
      )) ||
      (l.status && (
        l.status.toLowerCase().includes('no answer') || 
        l.status.toLowerCase().includes('voicemail') || 
        l.status.toLowerCase().includes('disconnected') || 
        l.status.toLowerCase().includes('busy')
      ))
  ).length;

  // Agent Name Normalizer
  const normalizeAgentName = (rawName?: string): string => {
    if (!rawName) return '—';
    const trimmed = rawName.trim();
    if (!trimmed) return '—';

    const matched = salespersons.find(
      (s) =>
        s.full_name?.toLowerCase() === trimmed.toLowerCase() ||
        s.initials?.toLowerCase() === trimmed.toLowerCase() ||
        s.id === trimmed
    );

    return (matched && matched.full_name) ? matched.full_name : trimmed;
  };

  const getLogTimestamp = (l: CallLogEntry): number => {
    const raw = l.date || l.createdAt || (l as any).activityDate || (l as any).timestamp || '';
    if (!raw) return 0;
    const t = new Date(raw).getTime();
    return isNaN(t) ? 0 : t;
  };

  // Sort logs strictly newest first
  const sortedFilteredLogs = [...filteredLogs].sort((a, b) => getLogTimestamp(b) - getLogTimestamp(a));

  const salesOutreachLogs = sortedFilteredLogs.filter((l) => !isInternalTaskLog(l));
  const internalOpsLogs = sortedFilteredLogs.filter((l) => isInternalTaskLog(l));

  const pendingFollowupsList = sortedFilteredLogs.filter((l) => l.next_followup_date);

  // Generate CSV Data and Download
  const handleExportCSV = () => {
    if (sortedFilteredLogs.length === 0) {
      notify('No activity records match the selected filters to export.', 'info');
      return;
    }

    const headers = [
      'Date',
      'Interaction Channel / Mode',
      'Status',
      'Outcome',
      'Company Name',
      'Contact Person',
      'Phone / Email',
      'Geography',
      'Logged By',
      'Next FollowUp Date',
      'Quote Ref',
      'Notes'
    ];

    const rows = sortedFilteredLogs.map((l) => {
      let channelLabel = 'Phone Call';
      const isOps = isInternalTaskLog(l);
      const rawInteraction = (l.interaction_type as string) || '';
      const ch = (l.channel || (rawInteraction === 'email' ? 'Email' : rawInteraction === 'message' ? (l.message_platform || 'WhatsApp') : rawInteraction === 'task' || isOps ? 'Internal Task' : 'Phone Call')).trim();
      const normCh = ch.toLowerCase();
      if (isOps || normCh.includes('task') || normCh.includes('admin')) {
        channelLabel = 'Internal Task';
      } else if (normCh.includes('email')) {
        channelLabel = 'Email';
      } else if (normCh.includes('whatsapp') || normCh.includes('message') || normCh.includes('sms')) {
        channelLabel = 'Message (WhatsApp/SMS)';
      } else if (normCh.includes('meeting')) {
        channelLabel = 'Meeting (Virtual/In-Person)';
      } else if (normCh.includes('visit') || normCh.includes('site')) {
        channelLabel = 'Site Visit';
      } else {
        channelLabel = 'Phone Call';
      }

      const contactInfo = l.interaction_type === 'email' ? (l.email_address || l.contact_phone || '') : (l.contact_phone || '');
      const dateFormatted = formatReportDate(l.date || l.createdAt);
      const companyDisplayName = isOps
        ? (l.company_name || 'Internal / Operations')
        : (l.company_name || l.unlinked_name || 'Direct Client');
      const contactDisplayName = isOps
        ? (l.requester ? `Requester: ${l.requester}` : (l.internalCategory ? `Category: ${l.internalCategory}` : 'Internal Task'))
        : (l.contact_name || '—');
      const followupDateFormatted = l.next_followup_date ? formatReportDate(l.next_followup_date) : '';
      const loggedByName = normalizeAgentName(l.logged_by || (l as any).sales_person || (l as any).handled_by_team_member_name);

      const rawNotes = l.requirement_notes || l.notes || '';
      let notesCombined = rawNotes;
      if (isOps) {
        const parts: string[] = [];
        if (l.title) parts.push(`[${l.title}]`);
        if (l.internalCategory) parts.push(`Category: ${l.internalCategory}`);
        if (rawNotes) parts.push(rawNotes);
        if (l.deliverableUrl) parts.push(`Deliverable: ${l.deliverableUrl}`);
        notesCombined = parts.join(' | ');
      }

      return [
        dateFormatted,
        channelLabel,
        l.status || '',
        l.outcome || '',
        companyDisplayName,
        contactDisplayName,
        contactInfo,
        l.geography || '',
        loggedByName,
        followupDateFormatted,
        l.enquiry_quote_ref || '',
        notesCombined
      ];
    });

    const csvContent = serializeCsv(headers, rows);
    const safeStart = sanitizeFilenamePart(effectiveStart, 'start', 20);
    const safeEnd = sanitizeFilenamePart(effectiveEnd, 'end', 20);
    downloadCsvFile(`Activity_Operations_Report_${safeStart}_to_${safeEnd}.csv`, csvContent);
    notify(`Exported ${rows.length} activity ${rows.length === 1 ? 'record' : 'records'} to CSV.`, 'success');
  };

  // Printable Report Generation (sanitized HTML + safe iframe printing)
  const handlePrintPDF = () => {
    if (sortedFilteredLogs.length === 0) {
      notify('No activity records match the selected filters to print.', 'info');
      return;
    }

    const workspaceName = activeWorkspace?.name || 'Workspace';
    const generatedAt = new Date().toLocaleString();

    const htmlContent = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Activities Log Report - ${escapeHtml(workspaceName)}</title>
          <style>
            * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            @page { size: A4 portrait; margin: 12mm 10mm; }
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; padding: 24px; margin: 0; }
            .header { border-bottom: 2px solid #2563eb; padding-bottom: 16px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: flex-start; }
            .title { font-size: 22px; font-weight: 800; color: #0f172a; margin: 0; }
            .subtitle { font-size: 12px; color: #64748b; margin-top: 4px; }
            .badge { background: #eff6ff; color: #1d4ed8; padding: 4px 8px; border-radius: 4px; font-weight: 700; font-size: 11px; display: inline-block; }
            .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 24px; }
            .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; }
            .card-label { font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; }
            .card-val { font-size: 18px; font-weight: 900; color: #0f172a; margin-top: 4px; }
            table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 11px; }
            th { background: #0f172a; color: #ffffff; text-align: left; padding: 6px 8px; font-weight: 700; vertical-align: top; }
            td { border-bottom: 1px solid #e2e8f0; padding: 6px 8px; color: #1e293b; vertical-align: top; }
            tr { min-height: 38px; break-inside: avoid; page-break-inside: avoid; }
            tr:nth-child(even) { background: #f8fafc; }
            .notes-cell {
              max-width: 220px;
              vertical-align: top;
              padding: 6px 8px;
              display: -webkit-box;
              -webkit-line-clamp: 2;
              -webkit-box-orient: vertical;
              overflow: hidden;
              text-overflow: ellipsis;
              line-height: 1.35;
              max-height: 2.7em;
              word-break: break-word;
            }
            .footer { margin-top: 32px; border-top: 1px solid #e2e8f0; padding-top: 12px; font-size: 10px; color: #94a3b8; text-align: center; }
            @media print {
              body { padding: 0; }
              button { display: none; }
              th, td {
                padding: 6px 8px !important;
                vertical-align: top !important;
              }
              .notes-cell {
                display: -webkit-box !important;
                -webkit-line-clamp: 2 !important;
                -webkit-box-orient: vertical !important;
                overflow: hidden !important;
                text-overflow: ellipsis !important;
                line-height: 1.35 !important;
                max-height: 2.7em !important;
                word-break: break-word !important;
              }
              tr {
                break-inside: avoid;
                page-break-inside: avoid;
              }
            }
          </style>
        </head>
        <body>
          <div class="header">
            <div>
              <h1 class="title">Activities Log Report</h1>
              <div class="subtitle">
                Workspace: <strong>${escapeHtml(workspaceName)}</strong> | Generated on ${escapeHtml(generatedAt)}
              </div>
            </div>
            <div style="text-align: right;">
              <span class="badge">${escapeHtml(reportPeriod.toUpperCase())} REPORT</span>
              <div style="font-size: 11px; color: #475569; margin-top: 4px; font-weight: 600;">
                Period: ${escapeHtml(effectiveStart)} to ${escapeHtml(effectiveEnd)}
              </div>
            </div>
          </div>

          ${
            includeStats
              ? `
          <div class="grid" style="grid-template-columns: repeat(${includeInternalOps && internalOpsLogs.length > 0 ? 5 : 4}, 1fr);">
            <div class="card">
              <div class="card-label">Total Activity Logged</div>
              <div class="card-val">${escapeHtml(totalCalls)}</div>
            </div>
            <div class="card">
              <div class="card-label">Completed Activities</div>
              <div class="card-val" style="color: #059669;">${escapeHtml(completedCalls)}</div>
            </div>
            ${
              includeInternalOps && internalOpsLogs.length > 0
                ? `
            <div class="card">
              <div class="card-label">Internal Ops Tasks</div>
              <div class="card-val" style="color: #4338ca;">${escapeHtml(internalOpsLogs.length)}</div>
            </div>
            `
                : ''
            }
            <div class="card">
              <div class="card-label">Interested / Quotes</div>
              <div class="card-val" style="color: #2563eb;">${escapeHtml(interestedCount)}</div>
            </div>
            <div class="card">
              <div class="card-label">No Answer / Voicemail</div>
              <div class="card-val" style="color: #d97706;">${escapeHtml(noAnswerCount)}</div>
            </div>
          </div>
          `
              : ''
          }

          ${
            includeTable
              ? `
          <h3 style="font-size: 14px; margin-bottom: 8px; color: #0f172a;">Call Operations &amp; Outreach Activity Log (${escapeHtml(salesOutreachLogs.length)})</h3>
          <table>
            <thead>
              <tr>
                <th style="vertical-align: top; padding: 6px 8px;">Date</th>
                <th style="vertical-align: top; padding: 6px 8px;">Channel / Mode</th>
                <th style="vertical-align: top; padding: 6px 8px;">Status</th>
                <th style="vertical-align: top; padding: 6px 8px;">Outcome</th>
                <th style="vertical-align: top; padding: 6px 8px;">Company</th>
                <th style="vertical-align: top; padding: 6px 8px;">Contact / Details</th>
                <th style="vertical-align: top; padding: 6px 8px;">Logged By</th>
                <th style="vertical-align: top; padding: 6px 8px;">Notes</th>
              </tr>
            </thead>
            <tbody>
              ${
                salesOutreachLogs.length === 0
                  ? `<tr><td colspan="8" style="text-align:center; padding: 16px; color:#94a3b8; vertical-align: middle;">No sales outreach records found for this period.</td></tr>`
                  : salesOutreachLogs
                      .map((l) => {
                        const rawInt = (l.interaction_type as string) || '';
                        const channel = (l.channel || (rawInt === 'email' ? 'Email' : rawInt === 'message' ? (l.message_platform || 'WhatsApp') : rawInt === 'task' ? 'Internal Task / Admin' : 'Call')).toLowerCase();
                        let channelBadgeHtml = `<span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:2px 6px; border-radius:4px; font-weight:700; font-size:10px;">Phone Call</span>`;
                        if (channel.includes('whatsapp') || channel.includes('message') || channel.includes('sms')) {
                          channelBadgeHtml = `<span style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:2px 6px; border-radius:4px; font-weight:700; font-size:10px;">Message (WhatsApp/SMS)</span>`;
                        } else if (channel.includes('email')) {
                          channelBadgeHtml = `<span style="background:#f5f3ff; color:#6d28d9; border:1px solid #ddd6fe; padding:2px 6px; border-radius:4px; font-weight:700; font-size:10px;">Email</span>`;
                        } else if (channel.includes('meeting')) {
                          channelBadgeHtml = `<span style="background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:2px 6px; border-radius:4px; font-weight:700; font-size:10px;">Meeting (Virtual/In-Person)</span>`;
                        } else if (channel.includes('site') || channel.includes('visit')) {
                          channelBadgeHtml = `<span style="background:#ecfeff; color:#0e7490; border:1px solid #a5f3fc; padding:2px 6px; border-radius:4px; font-weight:700; font-size:10px;">Site Visit</span>`;
                        } else if (channel.includes('task') || channel.includes('admin')) {
                          channelBadgeHtml = `<span style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:2px 6px; border-radius:4px; font-weight:700; font-size:10px;">Internal Task / Admin</span>`;
                        }

                        const rawStatus = l.status || '';
                        const safeStatus = escapeHtml(rawStatus || '-');
                        const st = rawStatus.toLowerCase();
                        let statusBadgeHtml = `<span style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeStatus}</span>`;
                        if (isSuccessStatus(rawStatus)) {
                          statusBadgeHtml = `<span style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeStatus}</span>`;
                        } else if (st === 'scheduled / planned' || st === 'scheduled' || st.includes('scheduled') || st.includes('planned') || st.includes('in progress')) {
                          statusBadgeHtml = `<span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeStatus}</span>`;
                        } else if (
                          st === 'invalid number' ||
                          st === 'cancelled' ||
                          st === 'call dropped' ||
                          st === 'no show' ||
                          st.includes('invalid') ||
                          st.includes('wrong') ||
                          st.includes('dnc') ||
                          st.includes('blocked') ||
                          st.includes('failed') ||
                          st.includes('bounced') ||
                          st.includes('dead') ||
                          st.includes('dropped') ||
                          st.includes('no show')
                        ) {
                          statusBadgeHtml = `<span style="background:#fff1f2; color:#be123c; border:1px solid #fecdd3; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeStatus}</span>`;
                        } else if (
                          st === 'busy' ||
                          st.includes('no answer') ||
                          st.includes('voicemail') ||
                          st.includes('busy') ||
                          st.includes('unreachable') ||
                          st.includes('disconnected') ||
                          st.includes('rescheduled')
                        ) {
                          statusBadgeHtml = `<span style="background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeStatus}</span>`;
                        }

                        const getOutcomeBadgeHtml = (outcome?: string) => {
                          if (!outcome) return `<span style="color:#94a3b8;">-</span>`;
                          const safeOutcome = escapeHtml(outcome);
                          const o = outcome.toLowerCase();

                          if (
                            o === 'deal closed' ||
                            o.includes('deal closed') ||
                            o.includes('deal made') ||
                            o.includes('meeting booked') ||
                            o.includes('quote requested') ||
                            o.includes('interested') ||
                            o.includes('proposal submitted') ||
                            o.includes('replied / engaged') ||
                            o.includes('site inspected') ||
                            o.includes('decision maker')
                          ) {
                            return `<span style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeOutcome}</span>`;
                          }

                          if (
                            o.includes('follow-up') ||
                            o.includes('call back') ||
                            o.includes('rescheduled') ||
                            o.includes('decision pending') ||
                            o.includes('information gathered')
                          ) {
                            return `<span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeOutcome}</span>`;
                          }

                          if (
                            o.includes('not interested') ||
                            o.includes('wrong') ||
                            o.includes('invalid') ||
                            o.includes('bounced') ||
                            o.includes('competitor') ||
                            o.includes('dnc') ||
                            o.includes('gatekeeper')
                          ) {
                            return `<span style="background:#fff1f2; color:#be123c; border:1px solid #fecdd3; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${safeOutcome}</span>`;
                          }

                          return `<span style="background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; padding:2px 8px; border-radius:12px; font-weight:600; font-size:10px; display:inline-block;">${safeOutcome}</span>`;
                        };

                        const outcomeBadgeHtml = getOutcomeBadgeHtml(l.outcome);
                        const contactDetail = l.interaction_type === 'email' ? (l.email_address || l.contact_phone || '') : (l.contact_phone || '');
                        const loggedByFormatted = normalizeAgentName(l.logged_by || (l as any).sales_person || (l as any).handled_by_team_member_name);

                        return `
                <tr>
                  <td style="white-space:nowrap; font-weight:600; vertical-align: top; padding: 6px 8px;">${escapeHtml(formatReportDate(l.date || l.createdAt))}</td>
                  <td style="vertical-align: top; padding: 6px 8px;">${channelBadgeHtml}</td>
                  <td style="vertical-align: top; padding: 6px 8px;">${statusBadgeHtml}</td>
                  <td style="vertical-align: top; padding: 6px 8px;">${outcomeBadgeHtml}</td>
                  <td style="vertical-align: top; padding: 6px 8px;"><strong>${escapeHtml(l.company_name || l.unlinked_name || 'Direct Client')}</strong></td>
                  <td style="vertical-align: top; padding: 6px 8px;">${escapeHtml(l.contact_name || '-')}${contactDetail ? `<br/><span style="color:#64748b;">${escapeHtml(contactDetail)}</span>` : ''}</td>
                  <td style="vertical-align: top; padding: 6px 8px;">${escapeHtml(loggedByFormatted)}</td>
                  <td class="notes-cell" style="vertical-align: top; padding: 6px 8px; max-width: 220px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; line-height: 1.35; max-height: 2.7em; word-break: break-word;">${escapeHtml(l.requirement_notes || '-')}</td>
                </tr>
              `;
                      })
                      .join('')
              }
            </tbody>
          </table>
          `
              : ''
          }

          ${
            includeTable && includeInternalOps && internalOpsLogs.length > 0
              ? `
          <h3 style="font-size: 14px; margin-top: 24px; margin-bottom: 8px; color: #4338ca;">Internal Operations &amp; Administrative Tasks (${escapeHtml(internalOpsLogs.length)})</h3>
          <table>
            <thead>
              <tr style="background:#3730a3;">
                <th style="vertical-align: top; padding: 6px 8px; width: 13%;">Date</th>
                <th style="vertical-align: top; padding: 6px 8px; width: 22%;">Task Summary / Title</th>
                <th style="vertical-align: top; padding: 6px 8px; width: 14%;">Category</th>
                <th style="vertical-align: top; padding: 6px 8px; width: 11%;">Status</th>
                <th style="vertical-align: top; padding: 6px 8px; width: 14%;">Owner / Agent</th>
                <th style="vertical-align: top; padding: 6px 8px; width: 10%;">Requester</th>
                <th style="vertical-align: top; padding: 6px 8px; width: 16%;">Deliverable &amp; Notes</th>
              </tr>
            </thead>
            <tbody>
              ${internalOpsLogs
                .map((l) => {
                  const dateFormatted = formatReportDate(l.date || l.createdAt);
                  const title = l.title || 'Internal Operations Task';
                  const category = l.internalCategory || l.category || 'General Operations';
                  const rawStatus = l.status || 'Completed';
                  const owner = normalizeAgentName(l.logged_by || (l as any).sales_person || (l as any).handled_by_team_member_name);
                  const requester = l.requester || '—';
                  const duration = l.durationMinutes ? `${l.durationMinutes} min` : '';
                  const notes = l.requirement_notes || l.notes || '';
                  const deliverable = l.deliverableUrl ? l.deliverableUrl.trim() : '';

                  let statusBadgeHtml = `<span style="background:#ecfdf5; color:#047857; border:1px solid #a7f3d0; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">${escapeHtml(rawStatus)}</span>`;
                  if (rawStatus.toLowerCase() === 'in progress') {
                    statusBadgeHtml = `<span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">In Progress</span>`;
                  } else if (rawStatus.toLowerCase() === 'scheduled') {
                    statusBadgeHtml = `<span style="background:#fffbeb; color:#b45309; border:1px solid #fde68a; padding:2px 8px; border-radius:12px; font-weight:700; font-size:10px; display:inline-block;">Scheduled</span>`;
                  }

                  let deliverableHtml = '';
                  if (deliverable) {
                    const displayUrl = deliverable.length > 35 ? deliverable.substring(0, 32) + '...' : deliverable;
                    const safeUrl = sanitizePrintUrl(deliverable);
                    deliverableHtml = safeUrl
                      ? `<div style="margin-top:4px; font-size:10px;"><strong>Deliverable:</strong> <a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" style="color:#2563eb; text-decoration:underline;">${escapeHtml(displayUrl)}</a></div>`
                      : `<div style="margin-top:4px; font-size:10px;"><strong>Deliverable:</strong> <span style="color:#475569;">${escapeHtml(displayUrl)}</span></div>`;
                  }

                  return `
                <tr>
                  <td style="white-space:nowrap; font-weight:600; vertical-align: top; padding: 6px 8px;">${escapeHtml(dateFormatted)}</td>
                  <td style="vertical-align: top; padding: 6px 8px; font-weight:700; color:#1e1b4b;">
                    <div>${escapeHtml(title)}</div>
                    <div style="font-size:10px; font-weight:normal; color:#64748b; margin-top:2px;">Channel: Internal Task</div>
                  </td>
                  <td style="vertical-align: top; padding: 6px 8px;">
                    <span style="background:#eef2ff; color:#4338ca; border:1px solid #c7d2fe; padding:2px 6px; border-radius:4px; font-weight:700; font-size:10px;">
                      ${escapeHtml(category)}
                    </span>
                  </td>
                  <td style="vertical-align: top; padding: 6px 8px;">${statusBadgeHtml}</td>
                  <td style="vertical-align: top; padding: 6px 8px;">
                    <div style="font-weight:600;">${escapeHtml(owner)}</div>
                  </td>
                  <td style="vertical-align: top; padding: 6px 8px; font-size:10px; color:#475569;">
                    <div><strong>Req:</strong> ${escapeHtml(requester)}</div>
                    ${duration ? `<div style="color:#64748b; margin-top:2px;">&#9201; ${escapeHtml(duration)}</div>` : ''}
                  </td>
                  <td class="notes-cell" style="vertical-align: top; padding: 6px 8px; max-width: 220px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; line-height: 1.35; max-height: 4em; word-break: break-word;">
                    <div>${escapeHtml(notes || '—')}</div>
                    ${deliverableHtml}
                  </td>
                </tr>
              `;
                })
                .join('')}
            </tbody>
          </table>
          `
              : ''
          }

          ${
            includeFollowups && pendingFollowupsList.length > 0
              ? `
          <h3 style="font-size: 14px; margin-top: 24px; margin-bottom: 8px; color: #b45309;">Scheduled Follow-Ups (${escapeHtml(pendingFollowupsList.length)})</h3>
          <table>
            <thead>
              <tr style="background:#b45309;">
                <th style="vertical-align: top; padding: 6px 8px;">Due Date</th>
                <th style="vertical-align: top; padding: 6px 8px;">Company</th>
                <th style="vertical-align: top; padding: 6px 8px;">Contact</th>
                <th style="vertical-align: top; padding: 6px 8px;">Phone</th>
                <th style="vertical-align: top; padding: 6px 8px;">Agent</th>
                <th style="vertical-align: top; padding: 6px 8px;">Next Step Notes</th>
              </tr>
            </thead>
            <tbody>
              ${pendingFollowupsList
                .map(
                  (f) => `
                <tr>
                  <td style="font-weight:700; color:#b45309; vertical-align: top; padding: 6px 8px;">${escapeHtml(formatReportDate(f.next_followup_date))}</td>
                  <td style="vertical-align: top; padding: 6px 8px;"><strong>${escapeHtml(f.company_name || f.unlinked_name || 'Direct Client')}</strong></td>
                  <td style="vertical-align: top; padding: 6px 8px;">${escapeHtml(f.contact_name || '-')}</td>
                  <td style="vertical-align: top; padding: 6px 8px;">${escapeHtml(f.contact_phone || f.email_address || '-')}</td>
                  <td style="vertical-align: top; padding: 6px 8px;">${escapeHtml(normalizeAgentName(f.logged_by || (f as any).sales_person || (f as any).handled_by_team_member_name))}</td>
                  <td class="notes-cell" style="vertical-align: top; padding: 6px 8px; max-width: 220px; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; text-overflow: ellipsis; line-height: 1.35; max-height: 2.7em; word-break: break-word;">${escapeHtml(f.requirement_notes || '-')}</td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
          `
              : ''
          }

          <div class="footer">
            Omni Suite Call Operations &amp; Queue Engine &bull; Confidential Internal Report
          </div>
        </body>
      </html>
    `;

    printSafeHtmlDocument(htmlContent, {
      title: `Activities_Log_Report_${effectiveStart}_to_${effectiveEnd}`,
      onError: (msg) => notify(msg, 'error')
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-fade-in">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden my-8">
        {/* Header */}
        <div className="p-6 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-md">
              <Printer className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-bold tracking-tight">Export Activities Log Report</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Generate printable PDF summaries or export CSV data for workspace records.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
          {/* Step 1: Select Period */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2 flex items-center space-x-1">
              <Calendar className="w-4 h-4 text-blue-600" />
              <span>Report Timeframe & Period</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { id: 'today', label: 'Today (Daily)' },
                { id: 'yesterday', label: 'Yesterday' },
                { id: 'week', label: 'This Week' },
                { id: 'month', label: 'This Month' },
                { id: 'custom', label: 'Custom Range' }
              ].map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setReportPeriod(p.id as any)}
                  className={`px-3 py-2 text-xs font-bold rounded-xl border transition ${
                    reportPeriod === p.id
                      ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                      : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {reportPeriod === 'custom' && (
              <div className="grid grid-cols-2 gap-3 mt-3 p-3 bg-blue-50/50 rounded-xl border border-blue-200">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">From Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    style={{ colorScheme: 'dark' }}
                    className="[color-scheme:dark] w-full px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">To Date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    style={{ colorScheme: 'dark' }}
                    className="[color-scheme:dark] w-full px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-800 bg-white dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Step 2: Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Salesperson / Agent</label>
              <select
                value={salespersonFilter}
                onChange={(e) => setSalespersonFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl font-semibold bg-white"
              >
                <option value="all">All Agents</option>
                {salespersons.map((s) => (
                  <option key={s.id || s.full_name} value={s.full_name}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Status</label>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl font-semibold bg-white"
              >
                <option value="all">All Statuses</option>
                {availableStatuses.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">Call Outcome</label>
              <select
                value={outcomeFilter}
                onChange={(e) => setOutcomeFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-xl font-semibold bg-white"
              >
                <option value="all">All Outcomes</option>
                {availableOutcomes.map((ot) => (
                  <option key={ot} value={ot}>
                    {ot}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Step 3: Sections Included */}
          <div>
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2 flex items-center space-x-1">
              <BarChart2 className="w-4 h-4 text-blue-600" />
              <span>Report Sections & Formatting</span>
            </label>

            <div className="space-y-2 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeStats}
                  onChange={(e) => setIncludeStats(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <span className="text-xs font-bold text-slate-800">
                  Include Executive Key Metrics Bar (Total, Completed, Quotes, Voicemails)
                </span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeTable}
                  onChange={(e) => setIncludeTable(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <span className="text-xs font-bold text-slate-800">Include Detailed Activities Log Table</span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeFollowups}
                  onChange={(e) => setIncludeFollowups(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <span className="text-xs font-bold text-slate-800">
                  Include Scheduled Action Items & Follow-ups Table
                </span>
              </label>

              <label className="flex items-center space-x-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeInternalOps}
                  onChange={(e) => setIncludeInternalOps(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 w-4 h-4"
                />
                <span className="text-xs font-bold text-slate-800">
                  Include Internal Operations & Administrative Tasks
                </span>
              </label>
            </div>
          </div>

          {/* Preview Box */}
          <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 flex items-center justify-between text-xs text-blue-900 font-semibold">
            <div className="flex items-center space-x-2">
              <PhoneCall className="w-4 h-4 text-blue-600" />
              <span>
                Report scope: <strong>{filteredLogs.length}</strong> activity records matched for period (
                {effectiveStart} to {effectiveEnd})
                {includeInternalOps && internalOpsLogs.length > 0 && (
                  <span className="ml-2 text-indigo-700 bg-indigo-100 border border-indigo-200 px-2 py-0.5 rounded-md text-[11px] font-bold">
                    incl. {internalOpsLogs.length} internal {internalOpsLogs.length === 1 ? 'task' : 'tasks'}
                  </span>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Inline feedback fallback when no parent toast handler is passed */}
        {exportNotice && (
          <div
            role="status"
            className={`px-4 py-2 text-xs font-semibold border-t ${
              exportNotice.type === 'error'
                ? 'bg-red-50 text-red-700 border-red-200'
                : exportNotice.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {exportNotice.text}
          </div>
        )}

        {/* Modal Footer Controls */}
        <div className="p-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold rounded-xl transition"
          >
            Cancel
          </button>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={handleExportCSV}
              className="px-4 py-2 bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-bold rounded-xl flex items-center space-x-1.5 transition shadow-sm"
            >
              <Download className="w-4 h-4 text-slate-600" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handlePrintPDF}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl flex items-center space-x-1.5 transition shadow-md"
            >
              <Printer className="w-4 h-4" />
              <span>Print / Save PDF</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
