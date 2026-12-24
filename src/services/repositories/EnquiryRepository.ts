import { Enquiry, Workspace, UserProfile } from '../../types';
import { syncEngine } from '../SyncEngine';
import { getFromLocalStore, saveToLocalStore } from '../db';
import { safeGetDocs, safeGetDoc, safeSetDoc, safeUpdateDoc, db } from '../../firebase';
import { doc, updateDoc, setDoc, where } from 'firebase/firestore';
import { canAccessEnquiry, isAdmin, isSuperAdmin, getUserWorkspaceRole } from '../../utils/permissions';
import { purgeEnquiryAttachments, WorkspaceStorageSettings } from '../attachmentStorage';

export class EnquiryRepository {
  private static STORE_NAME = 'enquiries';

  /**
   * Normalizes legacy VAT-inclusive `value_aed` (e.g. #18 where `value_aed` stored 5% VAT-inclusive 746,886
   * instead of net subtotal 711,320) and formats bare sequence-date `quote_ref_no` strings
   * (e.g. `2805-040926` -> `AVENTURA/UAE/BMF/2805-040926`).
   */
  public static normalizeEnquiry(data: any): any {
    if (!data || typeof data !== 'object') return data;

    let normalizedValueAed = Number(data.value_aed);
    const remarksStr = typeof data.remarks === 'string' ? data.remarks : '';

    // 1a. Check explicit remarks pattern: "TOTAL = <net> ... VAT @ 5% ... Gr. TOTAL = <gross>"
    if (remarksStr) {
      const remarksMatch = remarksStr.match(
        /TOTAL\s*=\s*([\d,]+(?:\.\d+)?)[\s\S]*?VAT\s*@\s*5%[\s\S]*?(?:Gr\.?\s*TOTAL|GRAND\s*TOTAL)\s*=\s*([\d,]+(?:\.\d+)?)/i
      );
      if (remarksMatch) {
        const netFromRemarks = parseFloat(remarksMatch[1].replace(/,/g, ''));
        const grossFromRemarks = parseFloat(remarksMatch[2].replace(/,/g, ''));
        if (
          Number.isFinite(netFromRemarks) &&
          netFromRemarks > 0 &&
          Number.isFinite(normalizedValueAed) &&
          ((Number.isFinite(grossFromRemarks) && Math.abs(normalizedValueAed - grossFromRemarks) <= 2) ||
            Math.abs(normalizedValueAed - netFromRemarks * 1.05) <= 2) &&
          Math.abs(normalizedValueAed - netFromRemarks) > 2
        ) {
          normalizedValueAed = Math.round(netFromRemarks * 100) / 100;
        }
      }
    }

    // 1b. Check baseline line_items net sum vs 5% VAT-inclusive value_aed
    const rawItems = Array.isArray(data.line_items)
      ? data.line_items
      : Array.isArray(data.items)
      ? data.items
      : [];
    if (rawItems.length > 0 && Number.isFinite(normalizedValueAed) && normalizedValueAed > 0) {
      const baselineItems = rawItems.filter((item: any) => {
        if (!item || item.is_optional) return false;
        const og = String(item.option_group || '').trim().toUpperCase();
        return !og || og === 'A';
      });
      const itemsToSum = baselineItems.length > 0 ? baselineItems : rawItems;
      const netSum = itemsToSum.reduce((sum: number, item: any) => {
        const lineTotal =
          Number(
            item.total_aed ??
              item.total ??
              Number(item.qty ?? item.quantity ?? 1) *
                Number(item.unit_price_aed ?? item.unit_price ?? item.rate ?? 0)
          ) || 0;
        return sum + lineTotal;
      }, 0);

      if (
        netSum > 0 &&
        Math.abs(normalizedValueAed - netSum * 1.05) <= 2 &&
        Math.abs(normalizedValueAed - netSum) > 2
      ) {
        normalizedValueAed = Math.round(netSum * 100) / 100;
      }
    }

    // 2. Normalize bare sequence-date quote_ref_no (e.g. "2805-040926" -> "AVENTURA/UAE/BMF/2805-040926")
    let normalizedQuoteRef = typeof data.quote_ref_no === 'string' ? data.quote_ref_no.trim() : data.quote_ref_no;
    if (
      typeof normalizedQuoteRef === 'string' &&
      !normalizedQuoteRef.includes('/') &&
      /^\d{3,5}-\d{6}[A-Z]{0,3}$/i.test(normalizedQuoteRef)
    ) {
      const rawCountry = String(data.country_code || data.country || 'UAE').trim().toUpperCase();
      const countryCode =
        !rawCountry || rawCountry === 'UNITED ARAB EMIRATES' || rawCountry === 'U.A.E.'
          ? 'UAE'
          : rawCountry.length <= 4
          ? rawCountry
          : 'UAE';

      const explicitCode = String(data.company_code || data.client_code || '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '');
      const companyNameStr = String(data.company_name || data.client_name || '').trim();
      const derivedInitials = companyNameStr
        ? companyNameStr
            .split(/[\s&,.\-/()]+/)
            .map((w) => w.replace(/[^A-Za-z0-9]/g, ''))
            .filter(Boolean)
            .map((w) => w[0].toUpperCase())
            .join('')
            .slice(0, 5)
        : '';
      const clientInitials = explicitCode || derivedInitials || 'GEN';
      normalizedQuoteRef = `AVENTURA/${countryCode}/${clientInitials}/${normalizedQuoteRef.toUpperCase()}`;
    }

    return {
      ...data,
      ...(Number.isFinite(normalizedValueAed) ? { value_aed: normalizedValueAed } : {}),
      ...(normalizedQuoteRef ? { quote_ref_no: normalizedQuoteRef } : {})
    };
  }

  /**
   * Explicit Deserialization Mapping:
   * Maps raw snapshot/local object into typed Enquiry, explicitly preserving
   * shared_with, shared_with_uids, additional_team, and shared_with_names so collaborator
   * state is never lost on refresh.
   */
  public static docToEnquiry(id: string, rawData: any): Enquiry {
    if (!rawData) return { id } as Enquiry;
    const data = this.normalizeEnquiry(rawData);

    const cleanUids: string[] = Array.isArray(data.shared_with)
      ? data.shared_with.map((u: any) => (typeof u === 'string' ? u.trim() : String(u?.uid || u?.id || '').trim())).filter(Boolean)
      : Array.isArray(data.shared_with_uids)
      ? data.shared_with_uids.map((u: any) => (typeof u === 'string' ? u.trim() : String(u?.uid || u?.id || '').trim())).filter(Boolean)
      : [];

    const cleanTeam: string[] = Array.isArray(data.additional_team)
      ? data.additional_team.map((t: any) => (typeof t === 'string' ? t.trim() : String(t?.name || t?.full_name || t?.initials || '').trim())).filter(Boolean)
      : typeof data.additional_team === 'string' && data.additional_team.trim()
      ? data.additional_team.split(/[,;|]/).map((s: string) => s.trim()).filter(Boolean)
      : [];

    const cleanNames: string[] = Array.isArray(data.shared_with_names)
      ? data.shared_with_names.map((n: any) => (typeof n === 'string' ? n.trim() : String(n?.name || n?.full_name || '').trim())).filter(Boolean)
      : [];

    const assignedToId = data.assigned_to_id || data.assignedToId || data.sales_person_id || data.salesperson_id || data.created_by_uid || data.createdByUid || undefined;
    const assignedTo = data.assigned_to || data.assignedTo || data.sales_person || data.salesperson || data.assignedSalesperson || undefined;
    const assignedSalesperson = data.assignedSalesperson || data.sales_person || data.salesperson || data.sales_representative || undefined;
    const workspaceId = data.workspace_id || data.workspaceId || 'ws_default';

    return {
      ...data,
      id: id || data.id,
      workspace_id: workspaceId,
      workspaceId: workspaceId,
      assigned_to_id: assignedToId,
      assigned_to: assignedTo,
      assignedSalesperson: assignedSalesperson,
      sales_person: data.sales_person || data.salesperson || assignedSalesperson,
      salesperson: data.salesperson || data.sales_person || assignedSalesperson,
      shared_with: cleanUids,
      shared_with_uids: cleanUids,
      additional_team: cleanTeam,
      shared_with_names: cleanNames,
    } as Enquiry;
  }

  public static async getAllLocal(): Promise<Enquiry[]> {
    const raw = await getFromLocalStore<Enquiry>(this.STORE_NAME);
    return (raw || []).map((item) => this.docToEnquiry(item.id, item));
  }

  public static async getAll(): Promise<Enquiry[]> {
    return this.getAllLocal();
  }

  public static async saveLocalCache(items: Enquiry[]): Promise<void> {
    await saveToLocalStore(this.STORE_NAME, items);
  }

  /**
   * Hardened Single-Document Read Guard:
   * Fetches document by ID and verifies workspace boundary before returning data.
   */
  public static async getEnquiryById(id: string, currentActiveWorkspaceId?: string): Promise<Enquiry | null> {
    let enquiry: Enquiry | null = null;
    const docSnap = await safeGetDoc('enquiries', id);
    if (docSnap && docSnap.exists()) {
      enquiry = this.docToEnquiry(docSnap.id, docSnap.data());
    } else {
      const localEnquiries = await this.getAllLocal();
      enquiry = localEnquiries.find((e) => e.id === id) || null;
    }

    if (!enquiry) return null;

    // Hardened Single-Document Read Guard: Explicitly verify workspace ownership
    const docWsId = enquiry.workspace_id ?? enquiry.workspaceId ?? 'ws_default';
    if (currentActiveWorkspaceId && docWsId !== currentActiveWorkspaceId && currentActiveWorkspaceId !== 'ws_default') {
      throw new Error('Access Denied: Cross-Workspace Boundary Violation');
    }

    return enquiry;
  }

  public static async fetchWorkspaceEnquiriesFromCloud(workspaceId: string): Promise<Enquiry[]> {
    try {
      const activeWorkspaceId = workspaceId || 'ws_default';
      // ALWAYS query strictly by workspace: where('workspaceId', '==', activeWorkspaceId) and where('workspace_id', '==', activeWorkspaceId)
      // Strictly NO .where('assignedSalesperson', '==', ...) or .where('createdBy', '==', ...) clauses
      const [snap1, snap2] = await Promise.all([
        safeGetDocs('enquiries', where('workspace_id', '==', activeWorkspaceId)),
        safeGetDocs('enquiries', where('workspaceId', '==', activeWorkspaceId))
      ]);
      const map = new Map<string, Enquiry>();
      if (snap1 && !snap1.empty) {
        snap1.docs.forEach((d) => map.set(d.id, this.docToEnquiry(d.id, d.data())));
      }
      if (snap2 && !snap2.empty) {
        snap2.docs.forEach((d) => map.set(d.id, this.docToEnquiry(d.id, d.data())));
      }
      if (activeWorkspaceId === 'ws_default' && map.size === 0) {
        const legacySnap = await safeGetDocs('enquiries', where('workspaceId', '==', 'ws_default'));
        if (legacySnap && !legacySnap.empty) {
          legacySnap.docs.forEach((d) => map.set(d.id, this.docToEnquiry(d.id, d.data())));
        }
      }
      const docs = Array.from(map.values());
      if (docs.length === 0) return this.getAllLocal();
      await this.saveLocalCache(docs);
      return docs;
    } catch (e) {
      console.warn('[EnquiryRepository] Cloud fetch failed, using local cache:', e);
      return this.getAllLocal();
    }
  }

  public static async saveLocalOnly(enquiry: Enquiry, currentActiveWorkspaceId?: string): Promise<void> {
    if (currentActiveWorkspaceId) {
      enquiry.workspace_id = currentActiveWorkspaceId;
      enquiry.workspaceId = currentActiveWorkspaceId;
    }
    const current = await this.getAllLocal();
    const idx = current.findIndex((item) => item.id === enquiry.id);
    let updated: Enquiry[];

    if (idx >= 0) {
      updated = [...current];
      updated[idx] = enquiry;
    } else {
      updated = [enquiry, ...current];
    }
    await this.saveLocalCache(updated);
  }

  public static async save(enquiry: Enquiry, currentActiveWorkspaceId?: string): Promise<void> {
    // 1. Optimistic write to local storage cache
    await this.saveLocalOnly(enquiry, currentActiveWorkspaceId);

    // 2. Enqueue mutation for background Firestore batch flush
    await syncEngine.enqueue('enquiries', 'set', enquiry.id, enquiry);
  }

  public static async saveEnquiry(enquiry: Enquiry): Promise<void> {
    return this.save(enquiry);
  }

  /**
   * Syncs quotation acceptance onto the parent enquiry:
   * Updates status to 'Won / Approved', pins quote_ref_no, updates value_aed,
   * records status history and timestamps, and persists to local cache + sync engine.
   */
  public static async syncAcceptedQuotation(
    enquiryId: string,
    quoteRef: string,
    dealValueAed: number,
    user?: { uid?: string; name?: string },
    selectedOption?: string
  ): Promise<Enquiry | null> {
    const existing = await this.getEnquiryById(enquiryId);
    if (!existing) return null;

    const nowIso = new Date().toISOString();
    const oldStatus = existing.status;
    const newStatus = 'Won / Approved';

    const historyEntry = {
      from: oldStatus,
      to: newStatus,
      timestamp: nowIso,
      updatedBy: user?.name || user?.uid || 'User'
    };

    const patch: Partial<Enquiry> & Record<string, any> = {
      status: newStatus,
      quote_ref_no: quoteRef,
      latest_quote_ref: quoteRef,
      value_aed: dealValueAed,
      quoted_amount: dealValueAed,
      ...(selectedOption ? { proposal_option: selectedOption } : {}),
      wonAt: nowIso,
      statusUpdatedAt: nowIso,
      statusUpdatedBy: user?.name || user?.uid || 'User',
      statusHistory: [...(existing.statusHistory || []), historyEntry],
      updated_at: nowIso,
      updatedAt: nowIso
    };

    const updated: Enquiry = {
      ...existing,
      ...patch
    };

    await safeUpdateDoc('enquiries', enquiryId, patch).catch((err) => {
      console.warn('[EnquiryRepository] safeUpdateDoc notice on syncAcceptedQuotation:', err);
    });
    await this.saveLocalOnly(updated);
    return updated;
  }

  /**
   * Syncs quotation decline / rejection onto the parent enquiry:
   * Updates status to 'Lost / Cancelled', records loss reason and notes,
   * tracks status history and timestamps, and persists changes.
   */
  public static async syncDeclinedQuotation(
    enquiryId: string,
    quoteRef: string,
    reason: string,
    notes?: string,
    user?: { uid?: string; name?: string }
  ): Promise<Enquiry | null> {
    const existing = await this.getEnquiryById(enquiryId);
    if (!existing) return null;

    const nowIso = new Date().toISOString();
    const oldStatus = existing.status;
    const newStatus = 'Lost / Cancelled';

    const historyEntry = {
      from: oldStatus,
      to: newStatus,
      timestamp: nowIso,
      updatedBy: user?.name || user?.uid || 'User'
    };

    const patch: Partial<Enquiry> & Record<string, any> = {
      status: newStatus,
      quote_ref_no: quoteRef,
      lost_reason: reason,
      lost_notes: notes || '',
      lostAt: nowIso,
      statusUpdatedAt: nowIso,
      statusUpdatedBy: user?.name || user?.uid || 'User',
      statusHistory: [...(existing.statusHistory || []), historyEntry],
      updated_at: nowIso,
      updatedAt: nowIso
    };

    const updated: Enquiry = {
      ...existing,
      ...patch
    };

    await safeUpdateDoc('enquiries', enquiryId, patch).catch((err) => {
      console.warn('[EnquiryRepository] safeUpdateDoc notice on syncDeclinedQuotation:', err);
    });
    await this.saveLocalOnly(updated);
    return updated;
  }

  public static async softDelete(id: string, user?: { uid: string; name: string }): Promise<void> {
    const current = await this.getAllLocal();
    const idx = current.findIndex((item) => item.id === id);
    if (idx === -1) return;

    const updatedEnquiry: Enquiry = {
      ...current[idx],
      is_deleted: true,
      deleted_at: new Date().toISOString(),
      deleted_by_uid: user?.uid,
      deleted_by_name: user?.name
    };

    await this.save(updatedEnquiry);
  }

  public static async restore(id: string): Promise<void> {
    const current = await this.getAllLocal();
    const idx = current.findIndex((item) => item.id === id);
    if (idx === -1) return;

    const restoredEnquiry: Enquiry = {
      ...current[idx],
      is_deleted: false,
      deleted_at: undefined,
      deleted_by_uid: undefined,
      deleted_by_name: undefined
    };

    await this.save(restoredEnquiry);
  }

  public static async purgePermanent(id: string, workspaceSettings?: WorkspaceStorageSettings): Promise<void> {
    // 1. Hard purge from local cache & clean attachments if present
    const current = await this.getAllLocal();
    const target = current.find((item) => item.id === id);
    if (target?.attachments && Array.isArray(target.attachments) && target.attachments.length > 0) {
      await purgeEnquiryAttachments(target.attachments, workspaceSettings).catch((err) => {
        console.warn('[EnquiryRepository.purgePermanent] Attachment purge warning:', err);
      });
    }
    const updated = current.filter((item) => item.id !== id);
    await this.saveLocalCache(updated);

    // 2. Enqueue hard delete mutation to Firestore
    await syncEngine.enqueue('enquiries', 'delete', id);
  }

  public static async delete(id: string, user?: { uid: string; name: string }): Promise<void> {
    return this.softDelete(id, user);
  }

  /**
   * Atomic Collaborator Sharing Mutation:
   * Syncs additional_team (names/initials) and shared_with_uids (UID array)
   * to guarantee instant RBAC permission matching in canAccessEnquiry.
   *
   * Supports both signatures:
   * - updateCollaborators(workspaceId, enquiryId, uids, names)
   * - updateCollaborators(enquiryId, additional_team, shared_with_uids, shared_with_names, workspaceId)
   */
  public static async updateCollaborators(
    param1: string,
    param2: string | (string | Record<string, any>)[],
    param3?: (string | Record<string, any>)[],
    param4?: (string | Record<string, any>)[],
    param5?: string | null
  ): Promise<Enquiry | null> {
    let workspaceId: string | null = null;
    let targetId: string = '';
    let rawTeam: (string | Record<string, any>)[] = [];
    let rawUids: (string | Record<string, any>)[] = [];
    let rawNames: (string | Record<string, any>)[] = [];

    if (typeof param2 === 'string') {
      // Called as: updateCollaborators(workspaceId, enquiryId, uids, names)
      workspaceId = param1;
      targetId = param2;
      rawUids = param3 || [];
      rawNames = param4 || [];
      rawTeam = param4 && param4.length > 0 ? param4 : param3 || [];
    } else {
      // Called as: updateCollaborators(enquiryId, additional_team, shared_with_uids, shared_with_names, workspaceId)
      targetId = param1;
      rawTeam = param2 || [];
      rawUids = param3 || [];
      rawNames = param4 || [];
      workspaceId = param5 || null;
    }

    if (!targetId) {
      throw new Error('[EnquiryRepository] Cannot update collaborators: missing enquiry ID.');
    }

    // Plain string UID arrays (shared_with_uids: string[])
    const cleanUids: string[] = Array.from(
      new Set(
        (rawUids || [])
          .map((item) => {
            if (!item) return '';
            if (typeof item === 'string') return item.trim();
            if (typeof item === 'object') return String((item as any).uid || (item as any).id || (item as any).userId || '').trim();
            return String(item).trim();
          })
          .filter(Boolean)
      )
    );

    // Name/display string arrays (additional_team: string[])
    const cleanTeam: string[] = Array.from(
      new Set(
        (rawTeam || [])
          .map((item) => {
            if (!item) return '';
            if (typeof item === 'string') return item.trim();
            if (typeof item === 'object') return String((item as any).name || (item as any).full_name || (item as any).initials || '').trim();
            return String(item).trim();
          })
          .filter(Boolean)
      )
    );

    // Name/display string arrays (shared_with_names: string[])
    const cleanNames: string[] = Array.from(
      new Set(
        (rawNames && rawNames.length > 0 ? rawNames : cleanTeam)
          .map((item) => {
            if (!item) return '';
            if (typeof item === 'string') return item.trim();
            if (typeof item === 'object') return String((item as any).name || (item as any).full_name || '').trim();
            return String(item).trim();
          })
          .filter(Boolean)
      )
    );

    const current = await this.getAllLocal();
    const idx = current.findIndex((item) => item.id === targetId);
    const existing = idx !== -1 ? current[idx] : ({ id: targetId } as Enquiry);
    const targetWsId = workspaceId || existing.workspace_id || existing.workspaceId || 'ws_default';

    const updatedEnquiry: Enquiry = {
      ...existing,
      id: targetId,
      workspace_id: targetWsId,
      additional_team: cleanTeam,
      shared_with: cleanUids,
      shared_with_uids: cleanUids,
      shared_with_names: cleanNames,
      updatedAt: new Date().toISOString()
    };

    // 1. Optimistic write to local cache only (cloud update happens atomically below)
    await this.saveLocalOnly(updatedEnquiry);

    // Also update localStorage 'omni_enquiries' cache if present
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const rawCached = window.localStorage.getItem('omni_enquiries');
        if (rawCached) {
          const parsed = JSON.parse(rawCached);
          if (Array.isArray(parsed)) {
            const pIdx = parsed.findIndex((e: any) => e.id === targetId);
            if (pIdx !== -1) {
              parsed[pIdx] = {
                ...parsed[pIdx],
                additional_team: cleanTeam,
                shared_with: cleanUids,
                shared_with_uids: cleanUids,
                shared_with_names: cleanNames,
                updatedAt: updatedEnquiry.updatedAt
              };
            }
            window.localStorage.setItem('omni_enquiries', JSON.stringify(parsed));
          }
        }
      }
    } catch (lsErr) {
      console.warn('[EnquiryRepository] Failed to update omni_enquiries cache:', lsErr);
    }

    // 2. Direct atomic cloud update in Firestore
    const cloudPayload = {
      additional_team: cleanTeam,
      shared_with: cleanUids,
      shared_with_uids: cleanUids,
      shared_with_names: cleanNames,
      updatedAt: updatedEnquiry.updatedAt
    };

    try {
      // Primary atomic write to 'enquiries/{id}'
      const docRef = doc(db, 'enquiries', targetId);
      await updateDoc(docRef, cloudPayload);
    } catch (directErr: any) {
      // If it failed because of permission-denied, propagate immediately without retrying
      if (directErr && (directErr.code === 'permission-denied' || directErr.message?.includes('permission-denied'))) {
        throw new Error('Permission denied: You do not have permission to update collaborators on this enquiry in Firestore.');
      }

      const isNotFound =
        directErr?.code === 'not-found' ||
        String(directErr?.message || '').includes('No document to update');
      if (isNotFound) {
        await safeSetDoc('enquiries', targetId, cloudPayload, { merge: true });
      } else {
        console.warn('[EnquiryRepository] Direct atomic updateDoc failed, deferring to syncEngine:', directErr);
        await syncEngine.enqueue('enquiries', 'update', targetId, cloudPayload);
      }
    }

    // If workspace-scoped subcollection is also used
    if (targetWsId && targetWsId !== 'ws_default') {
      try {
        const wsDocRef = doc(db, `workspaces/${targetWsId}/enquiries`, targetId);
        await setDoc(wsDocRef, cloudPayload, { merge: true });
      } catch (wsErr) {
        // Optional workspace subcollection path
      }
    }

    return updatedEnquiry;
  }

  /**
   * Filter enquiries according to user access role & data isolation rules:
   * - Admins and Super Admins retain full, unrestricted access to all workspace records.
   * - Members and Viewers only see records where they are the assigned owner (currentUser.uid === enquiry.assigned_to_id)
   *   OR listed in the shared array (enquiry.shared_with / shared_with_uids).
   */
  public static filterVisibleEnquiries(
    enquiries: Enquiry[],
    currentUser: UserProfile | null | undefined,
    activeWorkspace?: Workspace | null
  ): Enquiry[] {
    if (!currentUser) return [];
    const activeWorkspaceRole = getUserWorkspaceRole(currentUser, activeWorkspace?.id, activeWorkspace);
    const currentUserId = (currentUser?.id || currentUser?.uid || '').trim();
    const currentUserEmail = (currentUser?.email || '').trim().toLowerCase();

    const isWsMemberAdmin = Boolean(
      Array.isArray(activeWorkspace?.members) &&
      activeWorkspace.members.some(
        (m: any) =>
          (m.userId === currentUser?.id ||
            m.userId === currentUser?.uid ||
            m.uid === currentUser?.uid ||
            m.uid === currentUser?.id ||
            m.id === currentUser?.id ||
            (m.email && m.email.toLowerCase() === currentUserEmail)) &&
          (m.role?.toLowerCase() === 'admin' || m.role?.toLowerCase() === 'owner')
      )
    );

    const wsAny = activeWorkspace as any;
    const isWsAdmin =
      activeWorkspaceRole?.toLowerCase() === 'admin' ||
      activeWorkspaceRole?.toLowerCase() === 'owner' ||
      isWsMemberAdmin ||
      currentUser?.role?.toLowerCase() === 'admin' ||
      currentUser?.role?.toLowerCase() === 'superadmin' ||
      isSuperAdmin(currentUser) ||
      isAdmin(currentUser, activeWorkspace?.id, activeWorkspace) ||
      activeWorkspace?.owner_uid === currentUserId ||
      wsAny?.ownerId === currentUserId ||
      wsAny?.owner_id === currentUserId;

    if (isWsAdmin) {
      // Fetch and display ALL enquiries in the active workspace
      // Do NOT filter by assignedSalesperson
      return enquiries.filter((e) => !e.is_deleted).map((e) => this.normalizeEnquiry(e));
    }

    // If isWsAdmin is false (standard restricted member): Filter strictly by assignedSalesperson === currentUser.id or shared enquiries
    return enquiries
      .filter((e) => !e.is_deleted && canAccessEnquiry(currentUser, e, activeWorkspace))
      .map((e) => this.normalizeEnquiry(e));
  }
}
