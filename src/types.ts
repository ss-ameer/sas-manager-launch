/**
 * Canonical 3-Tier Workspace Roles:
 * - 'Admin': Workspace Owner/Admin (Full configuration, workspace management, exports, destructive actions)
 * - 'Member': Sales Representative / Engineer (Standard operational access, create, edit attributed records & collaborations)
 * - 'Viewer': Read-only Guest / Auditor (Auditing & inspection of assigned/accessible records only, no edits/creates)
 */
export type WorkspaceRole = 'Admin' | 'Member' | 'Viewer';
export type CanonicalRole = WorkspaceRole;

export type UserRole = WorkspaceRole | 'admin' | 'sales_rep' | 'viewer' | 'Owner' | 'owner' | 'SuperAdmin';

export interface WorkspaceProfile {
  initials: string;
  job_title?: string;
  phone?: string;
  role?: UserRole | string;
}

export interface UserProfile {
  uid: string;
  id?: string;
  email: string;
  username: string;
  full_name?: string;
  displayName?: string;
  name?: string;
  initials?: string;
  role?: UserRole | string;
  workspace_roles?: Record<string, UserRole | string>;
  workspace_profiles?: Record<string, WorkspaceProfile>;
  profileCompleted?: boolean;
  workspaceIds?: string[];
  defaultWorkspaceId?: string;
  blocked?: boolean;
  createdAt?: string;
  dataVisibilityScope?: 'ALL_DATA' | 'OWN_DATA_ONLY';
  dataVisibilityTier?: 'ADVANCED' | 'BASIC';
  allowSalespersonSelection?: boolean;
  is_super_admin?: boolean;
  photoURL?: string;
  avatarUrl?: string;
  display_name?: string;
  photo_url?: string;
  updated_at?: string;
}

export type User = UserProfile;

export interface WorkspaceMember {
  uid: string;
  email: string;
  name?: string;
  full_name?: string;
  role?: UserRole | string;
  workspace_roles?: Record<string, UserRole | string>;
  joined_at?: string;
  salesperson_id?: string;
}

export interface WorkspaceSettings {
  quote_prefix?: string;
  quote_sequence_pattern?: string;
  quote_reset_cadence?: 'never' | 'monthly' | 'yearly';
  next_sn_baseline?: number;
  next_seq_baseline?: number;
  nextSnBaseline?: number;
  nextSeqBaseline?: number;
  storage?: {
    enabled?: boolean;
    provider?: 'supabase';
    bucket?: string;
    supabaseUrl?: string;
    supabaseAnonKey?: string;
  };
  [key: string]: any;
}

export interface Workspace {
  id: string;
  name: string;
  description?: string;
  created_by: string;
  owner_uid?: string;
  created_by_uid?: string;
  createdAt: string;
  modules: {
    enquiriesEnabled: boolean;
    callLogEnabled: boolean;
  };
  is_default?: boolean;
  geography_options?: string[];
  members?: WorkspaceMember[] | Record<string, WorkspaceMember | { role?: WorkspaceRole | UserRole | string; [key: string]: any }>;
  member_emails?: string[];
  join_code?: string;
  data_visibility_scope?: 'ALL_DATA' | 'OWN_DATA_ONLY' | 'ASSIGNED_ONLY' | string;
  dataVisibilityScope?: 'ALL_DATA' | 'OWN_DATA_ONLY' | 'ASSIGNED_ONLY' | string;
  document_profile?: any;
  settings?: WorkspaceSettings;
  catalog_ai_guidelines?: string;
}

export type LegalSuffix = 'None / To Be Added Later' | 'None' | 'LLC' | 'FZE' | 'FZC' | 'Co. LLC' | 'Ltd' | 'W.L.L.' | 'Est.' | 'PJSC' | 'PrJSC' | 'None / Other';

export type PhoneCategory =
  | 'Mobile'
  | 'Work'
  | 'Main'
  | 'Direct'
  | 'WhatsApp'
  | 'Telephone'
  | 'Landline'
  | 'Fax'
  | 'Other'
  | string;

export interface LabeledPhone {
  number: string;
  label: PhoneCategory | string;
}

export interface LabeledEmail {
  email: string;
  label?: string;
}

export interface LabeledHandle {
  platform: 'WhatsApp' | 'Telegram' | 'LinkedIn' | 'WeChat' | 'Skype' | 'Signal' | string;
  handle: string;
}

export type CompanyRelationship =
  | 'Prospect'
  | 'Active Customer'
  | 'Former Customer'
  | 'Partner / Reseller'
  | 'Vendor / Supplier'
  | 'Competitor'
  | string;

export type CompanyTemperature = 'Hot' | 'Warm' | 'Cold' | 'DNC' | string;

export interface SoftDeleteFields {
  is_deleted?: boolean;
  deleted?: boolean;
  deleted_at?: string;
  deleted_by_uid?: string;
  deleted_by_name?: string;
  created_by_uid?: string;
  created_by_name?: string;
  last_modified_by_uid?: string;
  last_modified_by_name?: string;
  search_terms?: string[];
}

export type ContactMethod = {
  id: string;
  label: string;
  value: string;
};

export interface Company extends SoftDeleteFields {
  id?: string;
  workspace_id?: string | 'unassigned';
  workspaceId?: string | 'unassigned';
  name?: string;
  canonical_name: string;
  company_code?: string;
  legal_suffix?: LegalSuffix | string | null;
  display_name: string;
  aliases: string[];
  industry_type?: string;
  industry?: string;
  industry_parent?: string;
  business_type_raw?: string;
  country: string;
  country_code?: string;
  city: string;
  website?: string;
  phone?: string;
  email?: string;
  general_phone?: string;
  general_email?: string;
  general_phones?: ContactMethod[];
  general_emails?: ContactMethod[];
  phones?: ContactMethod[] | LabeledPhone[] | any[];
  emails?: ContactMethod[] | LabeledEmail[] | any[];
  links?: { id: string; label: string; url: string }[];
  relationship?: CompanyRelationship;
  relationship_type?: CompanyRelationship;
  contacts?: Contact[];
  temperature?: CompanyTemperature;
  notes?: string;
  is_dnc?: boolean;
  dnc?: boolean;
  dnc_reason?: string;
  restricted_lines?: Record<string, 'DNC' | 'Invalid'>;
  search_terms?: string[];
  isInternalCompany?: boolean;
  linkedWorkspaceId?: string;
  lastContactedAt?: string | null;
  lastContactedChannel?: string | null;
  lastContactedBy?: string | null;
  nextFollowUpAt?: string | null;
  last_contacted_at?: string | null;
  next_followup_at?: string | null;
  // Vendor / Supplier Procurement & Beneficiary Bank Fields
  address?: string;
  tax_registration_no?: string;
  trn?: string;
  trade_license_no?: string;
  trade_license_expiry?: string;
  trade_license_authority?: string;
  default_currency?: string;
  default_payment_terms?: string;
  default_incoterms?: string;
  vendor_bank_details?: VendorBankDetails;
  createdAt?: string;
  updatedAt?: string;
}

export interface VendorBankDetails {
  beneficiary_name?: string;
  bank_name?: string;
  account_number?: string;
  iban?: string;
  swift_code?: string;
  branch_address?: string;
  currency?: string;
}

export interface Contact extends SoftDeleteFields {
  id?: string;
  workspace_id?: string | 'unassigned';
  company_id: string;
  full_name: string;
  name?: string;
  designation?: string;
  role?: string;
  mobile?: string;
  landline?: string;
  phone?: string;
  email?: string;
  phones?: ContactMethod[] | LabeledPhone[] | any[];
  emails?: ContactMethod[] | LabeledEmail[] | any[];
  handles?: LabeledHandle[];
  is_primary?: boolean;
  is_dnc?: boolean;
  dnc?: boolean;
  dnc_reason?: string;
  restricted_lines?: Record<string, 'DNC' | 'Invalid'>;
  createdAt?: string;
  updatedAt?: string;
}

export function normalizePhoneNumber(phone?: any): string {
  if (!phone) return '';
  const str = typeof phone === 'string' ? phone : (typeof phone === 'object' ? (phone.number || phone.value || '') : String(phone));
  return str.replace(/\D/g, '');
}

export function isSamePhoneNumber(phoneA?: string, phoneB?: string): boolean {
  if (!phoneA || !phoneB) return false;
  const numA = normalizePhoneNumber(phoneA);
  const numB = normalizePhoneNumber(phoneB);
  if (!numA || !numB) return false;
  if (numA === numB) return true;
  if (numA.length >= 7 && numB.length >= 7) {
    return numA.endsWith(numB) || numB.endsWith(numA);
  }
  return false;
}

export function getContactPhones(contact?: Partial<Contact> | null): Array<LabeledPhone & { value: string; id?: string }> {
  if (!contact) return [];
  if (contact.phones && contact.phones.length > 0) {
    return (contact.phones as any[])
      .map((p: any) => ({
        id: p.id,
        number: p.number || p.value || '',
        value: p.value || p.number || '',
        label: p.label || 'Mobile'
      }))
      .filter((p) => p.value && p.value.trim() !== '');
  }
  const result: Array<LabeledPhone & { value: string; id?: string }> = [];
  if (contact.mobile) result.push({ number: contact.mobile, value: contact.mobile, label: 'Mobile' });
  if (contact.landline) result.push({ number: contact.landline, value: contact.landline, label: 'Landline' });
  if (contact.phone) result.push({ number: contact.phone, value: contact.phone, label: 'Direct Line' });
  return result;
}

export function getContactEmails(contact?: Partial<Contact> | null): Array<LabeledEmail & { value: string; id?: string }> {
  if (!contact) return [];
  if (contact.emails && contact.emails.length > 0) {
    return (contact.emails as any[])
      .map((e: any) => ({
        id: e.id,
        email: e.email || e.value || '',
        value: e.value || e.email || '',
        label: e.label || 'Work'
      }))
      .filter((e) => e.value && e.value.trim() !== '');
  }
  if (contact.email) return [{ email: contact.email, value: contact.email, label: 'Work' }];
  return [];
}

export function getContactHandles(contact?: Partial<Contact> | null): LabeledHandle[] {
  if (!contact) return [];
  if (contact.handles && contact.handles.length > 0) {
    return contact.handles.filter((h) => h.handle && h.handle.trim() !== '');
  }
  return [];
}

export function getCompanyPhones(company?: Partial<Company> | null): Array<LabeledPhone & { value: string; id?: string }> {
  if (!company) return [];
  if (company.general_phones && company.general_phones.length > 0) {
    return company.general_phones
      .map((p) => ({
        id: p.id,
        number: p.value,
        value: p.value,
        label: p.label || 'Landline'
      }))
      .filter((p) => p.value && p.value.trim() !== '');
  }
  if (company.phones && company.phones.length > 0) {
    return (company.phones as any[])
      .map((p: any) => ({
        id: p.id,
        number: p.number || p.value || '',
        value: p.value || p.number || '',
        label: p.label || 'Landline'
      }))
      .filter((p) => p.value && p.value.trim() !== '');
  }
  const ph = company.general_phone || company.phone;
  if (ph) return [{ number: ph, value: ph, label: 'Landline' }];
  return [];
}

export function getCompanyEmails(company?: Partial<Company> | null): Array<LabeledEmail & { value: string; id?: string }> {
  if (!company) return [];
  if (company.general_emails && company.general_emails.length > 0) {
    return company.general_emails
      .map((e) => ({
        id: e.id,
        email: e.value,
        value: e.value,
        label: e.label || 'Work'
      }))
      .filter((e) => e.value && e.value.trim() !== '');
  }
  if (company.emails && company.emails.length > 0) {
    return (company.emails as any[])
      .map((e: any) => ({
        id: e.id,
        email: e.email || e.value || '',
        value: e.value || e.email || '',
        label: e.label || 'Work'
      }))
      .filter((e) => e.value && e.value.trim() !== '');
  }
  const em = company.general_email || company.email;
  if (em) return [{ email: em, value: em, label: 'Work' }];
  return [];
}

export type ItemType = 'product' | 'charge' | 'discount';

export type ProductType = string;

export type UnitType = string;

export interface ProductAttribute {
  key: string;
  value: string;
}

export interface ImageAdjustmentConfig {
  rotation?: 0 | 90 | 180 | 270;
  scale?: number; // e.g., 0.75 to 1.5 (1 = 100%)
  bgFill?: 'transparent' | 'white' | 'slate';
  objectFit?: 'contain' | 'cover';
}

export type LineItemImageDisplayOverride =
  | 'inherit'
  | 'column'
  | 'inline_left'
  | 'inline_right'
  | 'below_specs'
  | 'hidden';

export type LineItemImageSizeOverride =
  | 'inherit'
  | 'xs'
  | 'sm'
  | 'md'
  | 'lg'
  | 'xl';

export type LineItemImageAspectOverride =
  | 'inherit'
  | '1:1'
  | '4:3'
  | '16:9'
  | 'auto';

export interface LineItemComponent {
  id: string;
  sn?: string;
  item_name: string;
  remark?: string;
  description?: string;
  quantity: number;
  qty_mode?: 'per_unit' | 'fixed';
  unit: string;
  cost_price?: number;
  unit_price: number;
  total_price: number;
  line_total?: number;
  is_included_accessory?: boolean;
  product_id?: string;
  sku?: string;
  brand_make?: string;
  model_part_no?: string;
  country_of_origin?: string;
  attributes?: ProductAttribute[];
  show_attributes?: boolean;
  show_image?: boolean;
  image_url?: string;
  image_caption?: string;
  image_adjustments?: ImageAdjustmentConfig;
  specifications?: Record<string, string>;
  page_break_after?: boolean;
  row_spacer_after_mm?: number;
  row_note?: string;
  row_highlight?: boolean;
  row_bold?: boolean;
  hide_row_price?: boolean;
  qty_ordered?: number;
  qty_delivered?: number;
  qty_balance?: number;
  serial_batch_no?: string;
}

export type QuotationOptionDisplayMode =
  | 'all_separate_tables'
  | 'option_a_only'
  | 'option_b_only'
  | 'option_c_only'
  | 'combined_table';

export interface ProductSpecVariant {
  id: string;
  variant_name: string;
  sku?: string;
  unit_price?: number;
  cost_price?: number;
  unit?: UnitType;
  model_part_no?: string;
  lead_time_note?: string;
  description?: string;
  attributes?: ProductAttribute[];
  specifications?: Record<string, string>;
  sub_components?: LineItemComponent[];
  is_composite_set?: boolean;
  package_pricing_mode?: 'itemized' | 'lump_sum';
  scale_sub_components_with_parent?: boolean;
  option_scope_notes?: string;
  image_url?: string;
  createdAt?: string;
}

export interface LineItem {
  id?: string;
  product_id?: string;
  sku?: string;
  product_sku?: string;
  variant_id?: string;
  variant_name?: string;
  part_no?: string;
  item_name?: string;
  item_type?: ItemType;
  charge_type?: string;
  product_type: ProductType;
  description: string;
  quantity: number;
  qty?: number;
  unit: UnitType;
  unit_price: number;
  cost_price?: number;
  total_price: number;
  lead_time_note?: string;
  brand_make?: string;
  model_part_no?: string;
  country_of_origin?: string;
  hs_code?: string;
  image_url?: string;
  secondary_image_url?: string;
  image_caption?: string;
  secondary_image_caption?: string;
  image_adjustments?: ImageAdjustmentConfig;
  image_bg_mode?: 'transparent' | 'clear' | 'white' | 'slate' | string;
  image_display_override?: LineItemImageDisplayOverride;
  image_size_override?: LineItemImageSizeOverride;
  image_aspect_override?: LineItemImageAspectOverride;
  datasheet_attachment?: Attachment;
  datasheet_url?: string;
  include_datasheet_in_quote?: boolean;
  attributes?: ProductAttribute[];
  option?: string; // e.g. Option A, Option B, etc.
  item_option?: string;
  option_designation?: string;
  option_scope_notes?: string;
  section?: string; // Optional multi-part quotation section/group label (e.g. "550 CMD SWRO")
  is_composite_set?: boolean;
  sub_components?: LineItemComponent[];
  package_pricing_mode?: 'itemized' | 'lump_sum';
  scale_sub_components_with_parent?: boolean;
  specifications?: Record<string, string>;
  page_break_after?: boolean;
  row_spacer_after_mm?: number;
  row_note?: string;
  row_highlight?: boolean;
  row_bold?: boolean;
  hide_row_price?: boolean;
  qty_ordered?: number;
  qty_delivered?: number;
  qty_received?: number;
  qty_pending?: number;
  qty_returned?: number;
  qty_balance?: number;
  serial_batch_no?: string;
  allocated_freight_cost?: number;
  manual_landed_cost_override?: number;
  landed_unit_cost?: number;
  return_reason?: string;
  attribute_order?: string[];
  attribute_line_breaks_after?: string[];
  attribute_full_width_keys?: string[];
}

export type StockMovementType =
  | 'STOCK_IN'
  | 'STOCK_RESERVE'
  | 'STOCK_RELEASE'
  | 'STOCK_OUT'
  | 'ADJUSTMENT'
  | 'RETURN_TO_VENDOR';

export interface StockMovement {
  id?: string;
  workspace_id: string;
  product_id: string;
  product_name: string;
  product_code?: string;
  movement_type: StockMovementType;
  quantity: number;
  quantity_delta?: number;
  previous_on_hand: number;
  new_on_hand: number;
  previous_reserved?: number;
  new_reserved?: number;
  reference_type?: 'ENQUIRY' | 'PROJECT' | 'PO' | 'MRN' | 'MANUAL' | 'VENDOR_RETURN' | string;
  reference_id?: string;
  reference_number?: string;
  reason_notes?: string;
  created_at: string;
  created_by_uid?: string;
  created_by_name?: string;
  // Inbound GRN & Landed Cost metadata
  unit_cost?: number;
  allocated_freight_cost?: number;
  landed_unit_cost?: number;
  total_cost?: number;
  po_id?: string;
  po_ref?: string;
  supplier_id?: string;
  supplier_name?: string;
  delivery_note_ref?: string;
  grn_number?: string;
  received_date?: string;
}

export interface GrnReceiptData {
  workspace_id: string;
  grn_number: string;
  received_date: string;
  po_id?: string;
  po_ref?: string;
  supplier_id?: string;
  supplier_name: string;
  delivery_note_ref: string;
  product_id: string;
  product_name: string;
  quantity: number;
  unit_cost: number;
  allocated_freight_cost?: number;
  landed_unit_cost?: number;
  storage_location?: string;
  update_cost_price: boolean;
  notes?: string;
}

export interface PoGrnLineReceiptInput {
  line_index: number;
  product_id?: string;
  sku?: string;
  item_name: string;
  unit?: string;
  qty_ordered: number;
  qty_previously_received: number;
  qty_receiving_now: number;
  po_unit_cost: number;
  allocated_freight_cost: number;
  manual_landed_cost_override?: number;
  landed_unit_cost: number;
  storage_location?: string;
}

export interface PoGrnBatchReceiptInput {
  workspace_id: string;
  po_id: string;
  po_ref: string;
  grn_number: string;
  received_date: string;
  supplier_id?: string;
  supplier_name: string;
  delivery_note_ref: string;
  freight_customs_cost: number;
  allocation_mode: 'proportional_value' | 'manual_override';
  update_base_catalog_cost?: boolean;
  notes?: string;
  lines: PoGrnLineReceiptInput[];
}

export type StockAdjustmentMode = 'OPENING_STOCK' | 'RECOUNT' | 'WRITE_OFF' | 'ADDITION';

export interface StockAdjustmentData {
  workspace_id: string;
  product_id: string;
  product_name: string;
  adjustment_mode: StockAdjustmentMode;
  target_or_delta_qty: number;
  reason_notes: string;
  reference_number?: string;
  storage_location?: string;
  unit_cost?: number;
}

export interface ProjectMilestone {
  id: string;
  title: string;
  status: 'Pending' | 'In Progress' | 'Completed';
  target_date?: string;
  completed_at?: string;
  notes?: string;
}

export interface Project extends SoftDeleteFields {
  id?: string;
  project_number: string; // e.g. PRJ-2026-XXXX
  workspace_id: string;
  enquiry_id: string;
  client_name: string;
  client_contact_id?: string;
  title: string;
  status: 'Draft' | 'In Progress' | 'Delivered' | 'Completed' | 'Cancelled' | 'Closed' | string;
  project_type: 'Supply Only' | 'Turnkey / Installation';
  contract_value: number;
  currency?: string;
  line_items: LineItem[];
  operational_notes?: string;
  assigned_engineer_name?: string;
  assigned_engineer_id?: string;
  target_delivery_date?: string;
  site_location?: string;
  milestones?: ProjectMilestone[];
  stock_deducted?: boolean;
  dispatched_at?: string;
  dispatched_items_count?: number;
  fulfillment_type?: 'WAREHOUSE_DISPATCH' | 'SERVICE_FULFILLMENT';
  cancellation_reason?: string;
  created_at: string;
  updated_at: string;
}

export interface Attachment {
  id?: string;
  name: string;
  size?: number;
  type?: string;
  url: string;
  fileUrl?: string;
  downloadURL?: string;
  storageKey?: string;
  storagePath?: string;
  uploadedAt?: string;
  isLocal?: boolean;
  uploadedByUserName?: string;
  storageProvider?: 'supabase' | 'local';
  include_in_quote_annex?: boolean;
  custom_title?: string;
  render_as_annex_page?: boolean;
  show_title_on_annex?: boolean;
  page_placement?: 'cover_before' | 'annex_after' | 'index_only';
  full_bleed?: boolean;
  exclude_from_page_count?: boolean;
  exclude_from_page_numbering?: boolean;
  originalSize?: number;
  compressedSize?: number;
  original_size_bytes?: number;
  compressed_size_bytes?: number;
  compressionRatioPct?: number;
  compressionPreset?: 'standard' | 'extreme' | 'original';
  custom_header_title?: string;
  custom_header_right_meta?: string;
}

export type QuotationAnnexAttachment = Attachment;

export type EnquirySource = string;

/**
 * Normalizes enquiry source to clean Title-Case standard casing
 * (e.g., 'EMAIL' -> 'Email', 'DIRECT' -> 'Direct', 'WHATSAPP' -> 'WhatsApp').
 */
export function normalizeEnquirySource(source?: string | null): string {
  if (!source) return 'Direct';
  const trimmed = source.trim();
  if (!trimmed) return 'Direct';
  const upper = trimmed.toUpperCase();
  if (upper === 'EMAIL') return 'Email';
  if (upper === 'DIRECT') return 'Direct';
  if (upper === 'WHATSAPP') return 'WhatsApp';
  if (upper === 'PHONE' || upper === 'CALL') return 'Phone';
  if (upper === 'WEBSITE' || upper === 'WEB') return 'Website';
  if (upper === 'REFERRAL') return 'Referral';
  if (upper === 'WALK-IN' || upper === 'WALKIN') return 'Walk-in';
  if (upper === 'EXHIBITION' || upper === 'EXPO') return 'Exhibition';
  if (upper === 'LINKEDIN') return 'LinkedIn';

  return trimmed
    .toLowerCase()
    .split(/([\s/-]+)/)
    .map((part) => (part.length > 0 ? part[0].toUpperCase() + part.slice(1) : part))
    .join('');
}

/**
 * Canonical array of all recognized enquiry stages and statuses across all views.
 */
export const ENQUIRY_STATUS_OPTIONS = [
  'Draft',
  'Active',
  'Sent / Pending Client',
  'Revision Requested',
  'Order Received',
  'Won / Approved',
  'Lost',
  'Lost / Cancelled',
  'Delayed',
  'Hold',
  'Dead',
  'Cancelled PO',
  'Gap / Reserved'
] as const;

export type CanonicalEnquiryStatus = (typeof ENQUIRY_STATUS_OPTIONS)[number];

export interface PipelineStatusGroup {
  label: string;
  options: readonly CanonicalEnquiryStatus[];
}

export const PIPELINE_STATUS_GROUPS: readonly PipelineStatusGroup[] = [
  {
    label: 'Active Pipeline',
    options: ['Draft', 'Active', 'Sent / Pending Client', 'Revision Requested'],
  },
  {
    label: 'Closed Won',
    options: ['Won / Approved', 'Order Received'],
  },
  {
    label: 'On Hold & Delayed',
    options: ['Delayed', 'Hold', 'Gap / Reserved'],
  },
  {
    label: 'Closed Lost / Inactive',
    options: ['Lost', 'Lost / Cancelled', 'Dead', 'Cancelled PO'],
  },
] as const;

export type EnquiryStatus =
  | CanonicalEnquiryStatus
  | 'Won'
  | 'GAP / RESERVED'
  | string;

/**
 * Safely resolves case variations (e.g. legacy 'GAP / RESERVED') to canonical options.
 */
export function normalizeEnquiryStatus(status?: string | null): string {
  if (!status) return 'Active';
  const trimmed = status.trim();
  const matched = ENQUIRY_STATUS_OPTIONS.find(
    (opt) => opt.toLowerCase() === trimmed.toLowerCase()
  );
  return matched || trimmed;
}

export interface EnquiryStatusHistoryEntry {
  from: string;
  to: string;
  timestamp: string;
  updatedBy?: string;
}

export interface Enquiry extends SoftDeleteFields {
  id?: string;
  workspace_id?: string | 'unassigned';
  workspaceId?: string;
  sn: number;
  enquiry_date: string;
  logged_date?: string;
  raw_source_text?: string;
  sales_person_id?: string;
  sales_person?: string; // initials (e.g. PV, NS) or display name
  salesperson_id?: string;
  salesperson?: string;
  assignedSalesperson?: string;
  assigned_salesperson?: string;
  sales_rep_id?: string;
  salesRepresentativeId?: string;
  sales_representative?: string;
  salesRep?: string;
  contact_person_name?: string;
  additional_team?: (string | Record<string, any>)[] | string;
  shared_with?: string[];
  shared_with_uids?: (string | Record<string, any>)[];
  shared_with_names?: (string | Record<string, any>)[];
  created_by?: string;
  createdBy?: string;
  created_by_uid?: string;
  creator_id?: string;
  created_by_name?: string;
  creator_access_released?: boolean;
  creator_access_released_at?: string;
  assigned_to_id?: string;
  assigned_to?: string;
  company_id: string;
  company_name?: string;
  client_company?: string;
  contact_id?: string;
  country: string;
  project_location: string;
  enquiry_source: EnquirySource;
  status: EnquiryStatus;
  quote_ref_no: string;
  date?: string;
  amount_aed?: number;
  project_name?: string;
  subject?: string; // Optional Subject for the proposal
  description?: string;
  customer_reference_code?: string; // Optional Customer Reference Code
  proposal_option?: string; // e.g. Option A, Option B for alternative versions
  option_group_titles?: Record<string, string>; // Custom titles per option group e.g. { "Option A": "Option A — SS316 Execution" }
  show_combined_options_total?: boolean;
  projected_order_date?: string;
  next_followup_date?: string;
  value_aed: number;
  currency?: 'AED' | 'USD';
  is_lump_sum?: boolean;
  remarks?: string;
  invoice_po_no?: string;
  payment_status?: string;
  validity_days?: number;
  valid_until?: string;
  price_basis?: string;
  delivery_period?: string;
  payment_terms?: string;
  tax_mode?: QuotationTaxMode;
  project_id?: string | null;
  project_number?: string | null;
  stock_reserved?: boolean;
  stock_reserved_at?: string | null;
  custom_project_details?: ProductAttribute[];
  is_gap_placeholder?: boolean;
  line_items: LineItem[];
  attachments?: Attachment[];
  concerned_persons?: string[];
  concerned_person?: string;
  createdAt?: string;
  created_at?: string;
  updatedAt?: string;
  updated_at?: string;
  createdByUid?: string;
  createdByUsername?: string;
  updatedByUid?: string;
  updatedByUsername?: string;
  parent_id?: string | null; // Real link to original enquiry for revision tracking
  revision_number?: number; // Revision number: 0 for original, 1 for Rev-1, 2 for Rev-2, etc.
  active_quotation_id?: string;
  latest_quote_ref?: string;
  quoted_amount?: number;
  quotation_status?: string;
  latest_revision_number?: number;
  statusUpdatedAt?: string;
  statusUpdatedBy?: string;
  sentAt?: string;
  wonAt?: string;
  lostAt?: string;
  lost_reason?: string;
  lost_notes?: string;
  statusHistory?: EnquiryStatusHistoryEntry[];
}

export interface DropdownOption {
  id: string;
  name: string;
  color?: string;
  sentiment?: 'positive' | 'neutral' | 'negative';
  workspace_id?: string;
}

export interface Invite {
  id?: string;
  code: string;
  role: UserRole;
  workspaceId?: string;
  workspace_id?: string;
  workspaceName?: string;
  used: boolean;
  is_used?: boolean;
  claimed_by_uid?: string;
  claimed_by_email?: string;
  claimed_at?: string;
  usedBy?: string;
  usedAt?: string;
  usedByList?: { uid: string; email: string; name?: string; at: string }[];
  createdBy: string;
  createdByEmail?: string;
  createdAt: string;
  notes?: string;
}

export interface AuditDiff {
  field: string;
  old_value: any;
  new_value: any;
}

export interface AuditLog {
  id?: string;
  document_id: string;
  entity_type: 'company' | 'contact' | 'enquiry' | 'call_log' | 'product' | 'salesperson' | 'workspace' | 'user';
  entity_title?: string;
  action: 'create' | 'update' | 'delete';
  changed_by_uid: string;
  changed_by_name: string;
  changed_by_email?: string;
  timestamp: string;
  before: any;
  after: any;
  changes?: AuditDiff[];
  details?: string;
}

export interface Salesperson {
  id?: string;
  uid?: string;
  userId?: string;
  workspace_id?: string;
  initials?: string;
  full_name: string;
  name?: string;
  displayName?: string;
  role: string;
  email?: string;
  phone?: string;
  mobile?: string;
  title?: string;
  designation?: string;
  linked_user_id?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Product extends SoftDeleteFields {
  id?: string;
  workspace_id?: string | 'unassigned';
  name?: string;
  product_type: ProductType;
  description: string;
  unit: UnitType;
  unit_price?: number;
  currency?: string;
  sku?: string;
  part_no?: string;
  brand?: string;
  brand_make?: string;
  model_part_no?: string;
  default_availability?: string;
  image_url?: string;
  secondary_image_url?: string;
  image_caption?: string;
  secondary_image_caption?: string;
  image_adjustments?: ImageAdjustmentConfig;
  datasheet_attachment?: Attachment;
  datasheet_url?: string;
  attachments?: Attachment[];
  createdAt?: string;
  updatedAt?: string;
  attributes?: ProductAttribute[];
  is_inventoried?: boolean;
  stock_on_hand?: number;
  current_stock?: number;
  stock_quantity?: number;
  stock_reserved?: number;
  reorder_level?: number;
  hs_code?: string;
  country_of_origin?: string;
  gross_weight_kg?: number;
  storage_location?: string;
  cost_price?: number;
  cost_price_aed?: number;
  last_landed_cost?: number;
  last_grn_ref?: string;
  search_terms?: string[];
  is_composite_set?: boolean;
  sub_components?: LineItemComponent[];
  package_pricing_mode?: 'itemized' | 'lump_sum';
  scale_sub_components_with_parent?: boolean;
  option_scope_notes?: string;
  variant_parent_id?: string | null;
  product_family?: string | null;
  min_stock_level?: number;
  variant_group_id?: string;
  product_code?: string;
  spec_variants?: ProductSpecVariant[];
  variants?: ProductSpecVariant[];
  updated_at?: string;
}

export const getInitials = (name?: string | null): string => {
  if (!name || typeof name !== 'string') return '??';
  const trimmed = name.trim();
  if (!trimmed) return '??';
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2 && parts[0][0] && parts[parts.length - 1][0]) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return (trimmed || '??').substring(0, Math.min(2, trimmed.length)).toUpperCase();
};

/**
 * Resolves the primary salesperson identifier/ID across legacy and standard keys.
 */
export function resolveSalespersonIdentifier(enquiry: Partial<Enquiry> | null | undefined): string {
  if (!enquiry) return '';
  return (
    enquiry.sales_person_id ||
    enquiry.salesperson_id ||
    enquiry.sales_person ||
    enquiry.salesperson ||
    enquiry.assigned_to_id ||
    enquiry.assigned_to ||
    ''
  );
}

export function resolveSalespersonName(
  enquiry: Partial<Enquiry> | null | undefined,
  salespersons?: Salesperson[]
): string {
  if (!enquiry) return '';
  const raw = (
    enquiry.assigned_salesperson ||
    enquiry.assignedSalesperson ||
    enquiry.sales_representative ||
    enquiry.sales_person ||
    enquiry.salesperson ||
    enquiry.assigned_to ||
    enquiry.sales_person_id ||
    enquiry.salesperson_id ||
    ''
  ).trim();
  if (!raw) return '';

  if (Array.isArray(salespersons) && salespersons.length > 0) {
    const upper = raw.toUpperCase();
    const matched = salespersons.find(
      (sp) =>
        sp.id === raw ||
        sp.uid === raw ||
        (sp.initials && sp.initials.trim().toUpperCase() === upper) ||
        (sp.full_name && sp.full_name.trim().toUpperCase() === upper) ||
        (sp.name && sp.name.trim().toUpperCase() === upper) ||
        getInitials(sp.full_name || sp.name || '') === upper
    );
    if (matched) {
      return matched.full_name || matched.name || matched.displayName || raw;
    }
  }

  const KNOWN_INITIALS_MAP: Record<string, string> = {
    NS: 'Nitin Srivastava',
    SAS: 'Syed Ameer Sibuma',
    SA: 'Syed Ameer Sibuma'
  };
  const upperRaw = raw.toUpperCase();
  if (KNOWN_INITIALS_MAP[upperRaw]) {
    return KNOWN_INITIALS_MAP[upperRaw];
  }

  return raw;
}

export function resolveEnquiryContactPerson(enquiry: Partial<Enquiry> | null | undefined): string {
  if (!enquiry) return '';
  return (
    enquiry.contact_person_name ||
    (enquiry as any).contact_person ||
    (enquiry as any).contact_name ||
    enquiry.concerned_person ||
    (Array.isArray(enquiry.concerned_persons) && enquiry.concerned_persons[0]) ||
    ''
  );
}

export function normalizeAttributes(attributes: any): ProductAttribute[] {
  if (!attributes) return [];
  if (Array.isArray(attributes)) {
    return attributes.map(a => ({
      key: (a && typeof a === 'object' && a.key !== undefined && a.key !== null) ? String(a.key) : '',
      value: (a && typeof a === 'object' && a.value !== undefined && a.value !== null) ? String(a.value) : ''
    })).filter(a => a.key !== '' || a.value !== '');
  }
  if (typeof attributes === 'object') {
    return Object.entries(attributes).map(([key, value]) => ({
      key,
      value: String(value || '')
    }));
  }
  return [];
}

export type ActivityChannel = 'Call' | 'WhatsApp' | 'Email' | 'Meeting' | 'Site Visit';

export type CallStatus = 'Scheduled' | 'Completed' | 'Cancelled' | 'Follow-Up Required' | 'No Answer / Voicemail' | 'Invalid Number' | 'Received' | 'Sent' | string;

export type CallOutcome =
  | 'Connected'
  | 'Reached - Interested'
  | 'Reached - Not Interested'
  | 'No Answer / Voicemail'
  | 'Follow-Up Required'
  | 'Wrong Number'
  | 'Call Dropped / Disconnected'
  | 'Dead / Invalid Number'
  | 'Cannot Be Reached / Unreachable'
  | 'DNC Request'
  | 'Closed - Deal Made'
  | 'General Inquiry / Support'
  | 'Enquiry Received'
  | string;

export type InternalOpsCategory =
  | 'Development'
  | 'Design / Document Prep'
  | 'Social Media / Marketing'
  | 'Executive / Ad-hoc Request'
  | 'Operations / Coordination';

export type InternalOpsRequester =
  | 'Self'
  | 'Assigned'
  | 'Management / Team'
  | 'Management / Boss'
  | 'Team Member'
  | 'Self-Directed'
  | string;

export interface ActivityLogEntry extends SoftDeleteFields {
  id?: string;
  workspace_id?: string | 'unassigned';
  date: string; // ISO or YYYY-MM-DD
  status: CallStatus;
  outcome?: CallOutcome | string;
  channel?: string;
  requirement_notes?: string;
  notes?: string;
  ai_summary?: string;
  whatsapp_draft?: string;
  next_followup_date?: string;
  company_id?: string;
  company_name?: string;
  contact_id?: string;
  contact_name?: string;
  contact_phone?: string;
  unlinked_name?: string;
  unlinked_contact_info?: string;
  enquiry_id?: string; // Optional link to Enquiry
  enquiry_quote_ref?: string;
  logged_by: string;
  sales_person_id?: string;
  sales_person?: string;
  handled_by_salesperson_id?: string;
  handled_by_team_member_name?: string;
  interaction_type?: 'call' | 'email' | 'message';
  category?: string;
  department?: string;
  interaction_purpose?: string;
  email_subject?: string;
  email_address?: string;
  message_platform?: string;
  geography?: string; // Configurable geography/region field
  purpose?: string; // Call purpose / reason (e.g. Prospecting, Quote Follow-Up, Technical Support, Payment Collection)
  location_or_link?: string;
  followup_intent?: string;
  concerned_persons?: string[];
  concerned_person?: string;
  // Internal Ops fields
  isInternalOps?: boolean;
  internalCategory?: InternalOpsCategory;
  requester?: InternalOpsRequester;
  durationMinutes?: number;
  deliverableUrl?: string;
  title?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type CallLogEntry = ActivityLogEntry;

export interface IndustryTaxonomySector {
  id: string;
  label: string;
  name?: string;
  icon: string;
  subtypes: string[];
  order?: number;
}

export const CATEGORY_SUGGESTED_ATTRIBUTES: Record<string, string[]> = {
  'General Equipment': ['Capacity / Rating', 'Material / Grade', 'Operating Pressure', 'Dimensions', 'Power Supply'],
  'Instrumentation & Controls': ['Measurement Range', 'Signal / Protocol', 'Voltage', 'Enclosure Rating', 'Process Connection'],
  'Hardware & Fasteners': ['Size / Dimension', 'Material Grade', 'Connection Type', 'Pressure Rating', 'Thread Standard'],
  'Consumables & Spares': ['Material / Grade', 'Dimensions', 'Specification', 'Packaging Unit', 'Shelf Life'],
  'Custom Fabrication': ['Material Grade', 'Surface Finish', 'Dimensions', 'Wall Thickness', 'Drawing Ref'],
  'Turnkey / Services': ['Scope Reference', 'Duration / Lead Time', 'Warranty', 'Location', 'Compliance Standard'],
  'Valves': ['Size / DN', 'Body Material', 'Actuator Type', 'Connection Type', 'Pressure Rating'],
  'Pressure Vessels': ['Shell Material', 'Design Temp', 'Volume / Capacity', 'Design Pressure', 'Corrosion Allowance'],
  'Dosing Pumps': ['Flow Rate', 'Operating Pressure', 'Wetted Material', 'Voltage', 'Control Type'],
  'Chemicals': ['Physical Form', 'Concentration', 'Packaging Type', 'Purity / Grade', 'Storage Temp'],
  'Frames/Fabrication': ['Material Grade', 'Surface Finish', 'Dimensions', 'Load Rating'],
  'Various': ['Capacity / Rating', 'Material / Grade', 'Dimensions', 'Operating Pressure'],
  'Other': ['Capacity / Rating', 'Material / Grade', 'Dimensions', 'Specification']
};

/**
 * Workspace Quote Numbering & Dynamic Sequence Types
 * Document path: workspaces/{workspaceId}/system/counters
 */
export type SequenceResetCadence = 'never' | 'monthly' | 'yearly';

export interface WorkspaceSequenceCounters {
  prefix: string; // e.g. "ANRW" or ""
  pattern: string; // e.g. "{PREFIX}/{MM}/{YYYY}/{SEQ}" or "{SEQ}-{DD}{MM}{YY}"
  resetCadence: SequenceResetCadence; // 'never' | 'monthly' | 'yearly'
  lastSnNumber: number; // Global sequential counter (S/N)
  sequences: {
    [periodKey: string]: number; // e.g. "2026-09": 1222 or "global": 142
  };
  updatedAt: string;
  updatedBy: string;
}

export interface SequenceFormatTokens {
  seq: number;
  prefix?: string;
  date?: Date;
  rep?: string;
  country?: string;
  countryCode?: string;
  companyCode?: string;
  preserveUnresolvedPlaceholders?: boolean;
}

const STANDARD_COUNTRY_CODE_MAP: Record<string, string> = {
  'united arab emirates': 'UAE',
  'u.a.e.': 'UAE',
  'u.a.e': 'UAE',
  'uae': 'UAE',
  'dubai': 'UAE',
  'abu dhabi': 'UAE',
  'sharjah': 'UAE',
  'ajman': 'UAE',
  'ras al khaimah': 'UAE',
  'fujairah': 'UAE',
  'umm al quwain': 'UAE',
  'saudi arabia': 'KSA',
  'kingdom of saudi arabia': 'KSA',
  'k.s.a.': 'KSA',
  'ksa': 'KSA',
  'oman': 'OMN',
  'sultanate of oman': 'OMN',
  'omn': 'OMN',
  'qatar': 'QAT',
  'state of qatar': 'QAT',
  'qat': 'QAT',
  'kuwait': 'KWT',
  'state of kuwait': 'KWT',
  'kwt': 'KWT',
  'bahrain': 'BHR',
  'kingdom of bahrain': 'BHR',
  'bhr': 'BHR',
  'egypt': 'EGY',
  'jordan': 'JOR',
  'iraq': 'IRQ',
  'lebanon': 'LBN',
  'india': 'IND',
  'pakistan': 'PAK',
  'bangladesh': 'BGD',
  'sri lanka': 'LKA',
  'united kingdom': 'UK',
  'great britain': 'UK',
  'england': 'UK',
  'uk': 'UK',
  'gbr': 'UK',
  'united states': 'USA',
  'united states of america': 'USA',
  'u.s.a.': 'USA',
  'usa': 'USA',
  'us': 'USA',
  'china': 'CHN',
  'germany': 'DEU',
  'france': 'FRA',
  'italy': 'ITA',
  'spain': 'ESP',
  'netherlands': 'NLD',
  'turkey': 'TUR',
  'turkiye': 'TUR',
  'singapore': 'SGP',
  'malaysia': 'MYS',
  'indonesia': 'IDN',
  'australia': 'AUS',
  'canada': 'CAN',
  'south africa': 'ZAF',
  'nigeria': 'NGA',
  'kenya': 'KEN',
  'morocco': 'MAR',
  'algeria': 'DZA',
  'tunisia': 'TUN',
  'libya': 'LBY',
  'sudan': 'SDN',
  'yemen': 'YEM',
  'syria': 'SYR',
  'palestine': 'PSE'
};

/**
 * Resolves a structured 2–3 letter country code from an explicit country_code override
 * or a standard country name. Never invents random codes for unrecognized free-text.
 */
export function resolveCountryCode(country?: string | null, countryCodeOverride?: string | null): string {
  const override = (countryCodeOverride || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (override) return override;

  const raw = (country || '').trim();
  if (!raw) return '';

  const normalized = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (STANDARD_COUNTRY_CODE_MAP[normalized]) {
    return STANDARD_COUNTRY_CODE_MAP[normalized];
  }

  // If the user already typed a 2-4 uppercase code directly into country (e.g. "UAE", "KSA", "OMN")
  if (/^[A-Za-z]{2,4}$/.test(raw)) {
    return raw.toUpperCase();
  }

  return '';
}

/**
 * Sanitizes an explicitly registered company code (uppercase, trimmed, no spaces).
 * Never guesses or derives a code from a company name.
 */
export function sanitizeCompanyCode(code?: string | null): string {
  if (!code || typeof code !== 'string') return '';
  return code.trim().toUpperCase().replace(/\s+/g, '');
}

export interface ClaimedSequenceResult {
  sn: number;
  quoteRef: string;
  sequence: number;
}

export const WORKSPACE_STORAGE_KEY = 'sas_active_workspace_id';

// ==========================================
// QUOTATION ENGINE & PRESET ARCHITECTURE TYPES
// ==========================================

export type QuotationTaxMode =
  | 'tax_calculated'
  | 'taxes_extra'
  | 'tax_exempt'
  | 'vat_excluded_extra'
  | 'vat_hidden';

export type QuotationSignatoryMode = 'single' | 'dual' | 'stamp_only' | 'none';

export type QuotationThemeAccent = 'navy' | 'emerald' | 'blue' | 'crimson' | 'slate' | 'amber' | 'teal';
export type QuotationSignatureStyle = 'script' | 'line' | 'line_only' | 'image';
export type QuotationLogoPosition = 'left' | 'center' | 'right';
export type QuotationHeaderLayout = 'split' | 'centered_banner' | 'modern_compact' | 'centered' | 'minimal';
export type QuotationTableDensity = 'compact' | 'comfortable' | 'standard' | 'spacious';
export type QuotationTableFontScale = 'inherit' | 'compact' | 'small' | 'standard' | 'medium' | 'prominent' | 'large';
export type QuotationFontSizeScale = 'compact' | 'standard' | 'comfortable' | 'large';
export type QuotationPageMode = 'auto' | '1-page' | '2-page';

export type QuotationDocumentFontFamily = 'sans' | 'serif' | 'technical';
export type QuotationTopAccentBarStyle = 'thick' | 'double' | 'side_accent' | 'none';
export type QuotationSectionHeaderStyle = 'solid' | 'tinted' | 'underline' | 'minimal';
export type QuotationSignatoryBlockAlign = 'left' | 'center' | 'right' | 'space_between';
export type QuotationSignatoryTextAlign = 'left' | 'center' | 'right';
export type QuotationStampPlacement = 'left' | 'center' | 'right' | 'overlay';
export type QuotationSignatureVerticalSpacing = 'compact' | 'standard' | 'spacious';
export type QuotationSignatureLineWidth = 'narrow' | 'standard' | 'wide' | 'none';

export interface QuotationSignatoryCustomLine {
  id: string;
  label: string;
  value: string;
  target?: 'primary' | 'secondary' | 'both';
}

export type QuotationStatus = 'Draft' | 'Sent' | 'Approved' | 'Rejected' | 'Declined' | 'Superseded' | string;

export interface QuotationItemAttribute {
  key: string;   // e.g. "Size", "Material", "Pressure", "Flow", "Color"
  value: string; // e.g. "9 Inch", "SS316", "10 bar", "15 LPH", "RAL 7035"
}

export interface QuotationLineItem {
  id?: string;
  sn?: number;
  product_id?: string;
  sku?: string;
  product_sku?: string;
  variant_id?: string;
  variant_name?: string;
  part_no?: string;
  item_name: string;
  description: string;
  quantity: number;
  qty?: number;
  unit?: string;
  uom?: string;
  unit_price: number;
  tax_rate?: number;
  total_price?: number;
  line_total?: number;
  brand_make?: string;
  brand?: string;
  model_part_no?: string;
  model?: string;
  country_of_origin?: string;
  origin?: string;
  hs_code?: string;
  availability?: string;
  image_url?: string;
  secondary_image_url?: string;
  image_caption?: string;
  secondary_image_caption?: string;
  image_adjustments?: ImageAdjustmentConfig;
  image_display_override?: LineItemImageDisplayOverride;
  image_size_override?: LineItemImageSizeOverride;
  image_aspect_override?: LineItemImageAspectOverride;
  image_bg_mode?: 'transparent' | 'clear' | 'white' | 'slate' | string;
  datasheet_attachment?: Attachment;
  datasheet_url?: string;
  include_datasheet_in_quote?: boolean;
  is_optional?: boolean;
  option?: string;
  item_type?: string;
  option_group?: string;
  option_scope_notes?: string;
  section?: string; // Optional multi-part quotation section/group label (e.g. "550 CMD SWRO")
  is_composite_set?: boolean;
  sub_components?: LineItemComponent[];
  package_pricing_mode?: 'itemized' | 'lump_sum';
  scale_sub_components_with_parent?: boolean;
  cost_price?: number;
  attributes?: QuotationItemAttribute[];
  technical_attributes?: QuotationItemAttribute[] | Record<string, string>;
  visible_attributes?: string[];
  hidden_attributes?: string[];
  attribute_order?: string[];
  attribute_line_breaks_after?: string[];
  attribute_full_width_keys?: string[];
  page_break_after?: boolean;
  row_spacer_after_mm?: number;
  row_note?: string;
  row_highlight?: boolean;
  row_bold?: boolean;
  hide_row_price?: boolean;
  isCompositeContinuation?: boolean;
  hasMoreSubComponentsAfter?: boolean;
  subComponentStartIndex?: number;
  parentItemNumber?: number;
  globalOptionItemNumber?: number;
  sourceLineIndex?: number;
  qty_ordered?: number;
  qty_delivered?: number;
  qty_received?: number;
  qty_pending?: number;
  qty_returned?: number;
  qty_balance?: number;
  serial_batch_no?: string;
  allocated_freight_cost?: number;
  manual_landed_cost_override?: number;
  landed_unit_cost?: number;
  source_enquiry_line_index?: number;
  source_po_line_id?: string;
  return_reason?: string;
}

export type QuotationItem = QuotationLineItem;

export interface BankAccountProfile {
  id: string;
  bankName: string;
  beneficiaryName: string;
  accountNumber: string;
  iban: string;
  swiftCode?: string;
  branchName?: string;
  currency: string;
  isDefault?: boolean;
  // Aliases for compatibility
  bank_name?: string;
  account_name?: string;
  account_title?: string;
  account_number?: string;
  swift_bic?: string;
  swift_code?: string;
  branch_address?: string;
  is_default?: boolean;
}

export interface DocumentProfileBankAccount {
  id?: string;
  bank_name: string;
  account_name?: string;
  account_title?: string;
  account_number: string;
  iban?: string;
  swift_bic?: string;
  swift_code?: string;
  branch_address?: string;
  currency?: string;
  is_default?: boolean;
  // Aliases for camelCase compatibility
  bankName?: string;
  beneficiaryName?: string;
  accountNumber?: string;
  swiftCode?: string;
  branchName?: string;
  isDefault?: boolean;
}

export interface SignatoryPreset {
  id: string;
  name: string;
  is_builtin?: boolean;
  signatory_mode: 'signature_and_stamp' | 'signature_only' | 'stamp_only' | 'system_generated';
  signatory_type: 'single' | 'dual' | 'stamp_only';
  signature_style: 'line' | 'boxed' | 'digital_stamp';
  signatory_name?: string;
  signatory_title?: string;
  secondary_signatory_name?: string;
  secondary_signatory_title?: string;
  signature_image_url?: string;
  company_seal_url?: string;
  show_company_seal?: boolean;
  customer_acceptance_enabled?: boolean;
  use_assigned_rep_as_primary?: boolean;
}

export interface WorkspaceDocumentProfile extends SoftDeleteFields {
  id?: string;
  workspace_id?: string;
  workspaceId?: string;
  profile_name: string;
  legal_entity_name: string;
  trn?: string; // Tax Registration Number
  address_line_1: string;
  address_line_2?: string;
  city?: string;
  country?: string;
  phone?: string;
  email?: string;
  website?: string;
  logo_url?: string;
  stamp_seal_url?: string;
  company_seal_url?: string;
  signature_image_url?: string;
  accent_color?: string; // Hex color code
  theme_accent?: QuotationThemeAccent;
  customThemeColor?: string;
  block_style?: 'framed' | 'minimal';
  amount_in_words_enabled?: boolean;
  customer_acceptance_enabled?: boolean;
  signatory_type?: QuotationSignatoryMode;
  primary_signatory_name?: string;
  primary_signatory_title?: string;
  default_signatory_name?: string;
  default_signatory_title?: string;
  secondary_signatory_name?: string;
  secondary_signatory_title?: string;
  signature_style?: QuotationSignatureStyle;
  signatory_presets?: SignatoryPreset[];
  default_signatory_preset_id?: string;
  logo_position?: QuotationLogoPosition;
  header_layout?: QuotationHeaderLayout;
  table_density?: QuotationTableDensity;
  table_font_scale?: QuotationTableFontScale;
  fontSizeScale?: QuotationFontSizeScale;
  font_size_scale?: QuotationFontSizeScale;
  show_bank_details?: boolean;
  show_commercial_terms?: boolean;
  show_company_seal?: boolean;
  showAmountInWords?: boolean;
  default_tax_rate?: number;
  show_amount_in_words?: boolean;
  pdf_filename_pattern?: string;
  repeatHeaderOnSubsequentPages?: boolean;
  showBankRemittance?: boolean;
  showCustomerAcceptance?: boolean;
  showSignatories?: boolean;
  footerLayoutMode?: 'split' | 'stacked' | 'seller_only';
  header_config?: QuotationHeaderConfig;
  recipient_config?: QuotationRecipientConfig;
  footer_config?: QuotationFooterConfig;
  visible_columns?: QuotationPresetColumns;
  default_tax_mode?: QuotationTaxMode;
  default_price_basis?: string;
  default_payment_terms?: string;
  default_validity_days?: number;
  default_notes?: string;
  subject?: string;
  globalCardRadius?: 'rounded' | 'sharp';
  cardsOrder?: 'recipient_first' | 'offer_first';
  subjectPlacement?: 'above_cards' | 'below_cards';
  pageMode?: QuotationPageMode;
  bank_accounts: DocumentProfileBankAccount[];
  saved_custom_blocks?: SavedCustomBlockTemplate[];
  document_type_defaults?: Partial<Record<CommercialDocumentType, Partial<QuotationPreset>>>;
  is_default?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type QuotationDocumentProfile = WorkspaceDocumentProfile;

export interface QuotationPresetColumns {
  brand?: boolean;
  model?: boolean;
  origin?: boolean;
  availability?: boolean;
  unit_price?: boolean;
  showUnitPrice?: boolean;
  showUom?: boolean;
  showLineTotal?: boolean;
  showItemAttributes?: boolean;
  attributeDisplayFormat?: 'pills' | 'inline_text' | 'grid_2col_balanced' | 'table_2col' | 'grid_3col';
  hiddenAttributeKeys?: string[];
  attributeLayoutOrder?: string[];
  attributeLineBreaksAfter?: string[];
  attributeFullWidthKeys?: string[];
  balanceOrphanAttributeRow?: boolean;
  showAmountInWords?: boolean;
  showLineItemImages?: boolean;
  lineItemImageLayout?: 'column' | 'inline' | 'inline_left' | 'inline_right' | 'below_specs' | 'photo_schedule';
  lineItemImageColumnPosition?: 'before_desc' | 'after_desc';
  lineItemImageAutoCollapseColumn?: boolean;
  lineItemImageSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'custom';
  lineItemImageCustomWidthPx?: number;
  lineItemImageAspectRatio?: '1:1' | '4:3' | '16:9' | 'auto';
  lineItemImageObjectFit?: 'contain' | 'cover';
  lineItemImageBgFill?: 'transparent' | 'white' | 'slate';
  lineItemImageFrame?: 'card' | 'rounded' | 'minimal' | 'shadow';
  bomSubComponentImageMode?: 'off' | 'small' | 'match_parent';
  showBomSubComponentAttributes?: boolean;
  photoScheduleColumns?: 2 | 3;
  photoScheduleNewPage?: boolean;
}

export type QuotationColumnConfig = QuotationPresetColumns;

export type QuotationBlockType =
  | 'terms'
  | 'totals'
  | 'remittance'
  | 'signatory'
  | 'signatories'
  | 'acceptance'
  | 'do_dispatch_party'
  | 'do_receiving_party'
  | 'vendor_return_claim'
  | 'vendor_return_ack'
  | 'pv_treasury_details'
  | 'pv_beneficiary_details'
  | 'pv_approval_matrix'
  | 'rec_amount_banner'
  | 'rec_payment_instrument'
  | 'rec_balance_statement'
  | 'pv_disbursed_banner'
  | 'pv_bill_allocation'
  | 'page_break'
  | 'spacer'
  | 'custom';

export type QuotationBlockPieceType =
  | 'heading'
  | 'rich_text'
  | 'list'
  | 'field_rows'
  | 'table'
  | 'money_summary'
  | 'image'
  | 'signature_box'
  | 'qr_code'
  | 'divider'
  | 'columns';

export interface QuotationTextFormatStyle {
  fontSize?: 'xs' | 'sm' | 'md' | 'base' | 'lg' | 'xl' | '2xl';
  fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
  italic?: boolean;
  underline?: boolean;
  uppercase?: boolean;
  showAccentBar?: boolean;
  accentBar?: boolean;
  textAlign?: 'left' | 'center' | 'right' | 'justify';
  textColor?: 'default' | 'muted' | 'accent' | 'emerald' | 'amber' | 'rose' | 'custom';
  colorTone?: 'default' | 'muted' | 'accent' | 'emerald' | 'amber' | 'rose' | 'custom';
  customColorHex?: string;
  highlightBg?: 'none' | 'soft_accent' | 'SoftYellow' | 'SoftBlue' | 'SoftEmerald' | 'SoftRose' | 'ThemeTint';
  lineHeight?: 'tight' | 'normal' | 'relaxed';
  letterSpacing?: 'normal' | 'wide' | 'uppercase_tracked';
}

export interface QuotationBlockFieldRowItem {
  id: string;
  key?: string;
  enabled?: boolean;
  visible?: boolean;
  label: string;
  value: string; // Supports @tags
  hideIfEmpty?: boolean; // Default false per Choice A2
  valueBold?: boolean;
  style?: QuotationTextFormatStyle;
  textStyle?: QuotationTextFormatStyle;
  labelStyle?: QuotationTextFormatStyle;
  valueStyle?: QuotationTextFormatStyle;
}

export interface QuotationBlockPiece {
  id: string;
  type: QuotationBlockPieceType;
  enabled: boolean;
  textStyle?: QuotationTextFormatStyle;
  style?: QuotationTextFormatStyle;
  // Heading / Rich Text
  text?: string;
  showAccentBar?: boolean;
  // List ('bullet' | 'numbered' | 'checkbox' | 'check' | 'dash')
  listStyle?: 'bullet' | 'numbered' | 'checkbox' | 'check' | 'dash';
  listItems?: string[];
  items?: string[];
  // Key-Value Field Rows
  fieldLayout?: 'split' | 'inline' | 'grid_2col' | 'table_4col';
  gridColumns?: 1 | 2;
  showRowDividers?: boolean;
  fieldRows?: QuotationBlockFieldRowItem[];
  labelStyle?: QuotationTextFormatStyle;
  valueStyle?: QuotationTextFormatStyle;
  // Mini-Table / Schedule
  tableHeaders?: string[];
  tableColAlignments?: Array<'left' | 'center' | 'right'>;
  tableRows?: string[][];
  tableSummaryRow?: string[];
  // Money Summary (Read-only live calculated values)
  moneyRows?: Array<{
    id: string;
    rowType?: 'subtotal' | 'discount' | 'freight' | 'tax' | 'grand_total' | 'amount_in_words' | 'custom';
    label: string;
    value?: string;
    enabled: boolean;
    isHighlight?: boolean;
    isGrandTotal?: boolean;
  }>;
  // Image / Stamp / Logo
  imageSource?: 'company_logo' | 'company_seal' | 'signature' | 'custom_upload';
  imageUrl?: string;
  imageSecondaryUrl?: string;
  imageHeightPx?: number;
  imageHeightMm?: number;
  imageWidthPercent?: 25 | 50 | 75 | 100;
  imageAlign?: 'left' | 'center' | 'right';
  imageFrameStyle?: 'card' | 'rounded' | 'minimal' | 'shadow';
  imageObjectFit?: 'contain' | 'cover';
  imageCaption?: string;
  imageSecondaryCaption?: string;
  // Signature & Stamp Box
  signatureLayout?: 'single' | 'dual';
  leftTitle?: string;
  leftName?: string;
  leftRole?: string;
  rightTitle?: string;
  rightName?: string;
  rightRole?: string;
  signerLabel?: string;
  signerName?: string;
  signerTitle?: string;
  showDateLine?: boolean;
  showStampPlaceholder?: boolean;
  showSeal?: boolean;
  showSignatureImg?: boolean;
  // QR Code
  qrValue?: string; // Supports @tags e.g. "@quote_ref - @grand_total"
  qrSizePx?: number;
  qrSizeMm?: number;
  qrLabel?: string;
  qrCaption?: string;
  // Divider / Spacer
  dividerStyle?: 'solid' | 'dashed' | 'double' | 'space_only' | 'blank';
  spacerMm?: number;
  spacingMm?: number;
  // Multi-Column Container (2 to 4 columns)
  columnCount?: 2 | 3 | 4;
  columnItems?: QuotationBlockPiece[][];
  columnRatio?: '50_50' | '60_40' | '40_60';
  leftPieces?: QuotationBlockPiece[];
  rightPieces?: QuotationBlockPiece[];
}

export interface SavedCustomBlockTemplate {
  id: string;
  name: string;
  description?: string;
  category?: 'cover_intro' | 'technical_scope' | 'commercial_bank' | 'totals_schedule' | 'signoff_handover' | 'custom';
  visibility: 'private' | 'workspace';
  created_by_user_id?: string;
  createdByUserId?: string;
  created_by_name?: string;
  createdByName?: string;
  created_at?: string;
  createdAt?: string;
  block_config?: QuotationBlockConfig;
  blockConfig?: QuotationBlockConfig;
}

export type QuotationBlockId = QuotationBlockType | string;

export type StudioSelectedSection =
  | QuotationBlockId
  | 'items_table'
  | 'header'
  | 'recipient_info'
  | 'quote_meta'
  | 'recipient_meta'
  | 'subject'
  | 'footer'
  | 'signatories'
  | 'style'
  | string
  | null;

export interface QuotationHeaderFieldItem {
  id: string; // e.g., 'address', 'phone', 'email', 'website', 'trn', or 'custom_1'
  label?: string; // e.g., 'Tel:', 'VAT / TRN:', 'Mob:'
  valueOverride?: string; // Custom text override or custom field value
  enabled: boolean;
  zone: 'under_logo' | 'under_name' | 'contact_block' | 'bottom_bar';
  fontSize?: 'xs' | 'sm' | 'base' | 'lg';
  fontWeight?: 'normal' | 'medium' | 'bold';
  icon?: 'map-pin' | 'phone' | 'smartphone' | 'mail' | 'globe' | 'building' | 'hash' | 'user' | 'shield' | 'none';
  showIcon?: boolean;
  textStyle?: QuotationTextFormatStyle;
}

export interface QuotationHeaderConfig {
  alignment?: 'centered' | 'split'; // Centered stack vs Logo Left / Address Right
  showPhone?: boolean;
  showEmail?: boolean;
  showWebsite?: boolean;
  showTrn?: boolean;
  logoUrl?: string; // Custom uploaded data-URI or image URL override for this quotation/preset
  showLogo?: boolean; // default: true; when false, hides logo mark/placeholder completely
  logoDisplayMode?: 'logo_and_name' | 'logo_only' | 'full_banner' | 'no_logo'; // default: 'logo_and_name'
  headerLayoutMode?: 'split_left' | 'split_right' | 'centered' | 'banner'; // Unified header layout & alignment
  logoHeightPx?: number; // range 28 to 110, default 48
  logoMaxWidthPx?: number; // default 260, or 700 in 'full_banner' mode
  showCompanyName?: boolean; // default: true
  logoSpacing?: 'none' | 'tight' | 'normal' | 'spacious'; // default: 'normal'
  repeatHeaderOnSubsequentPages?: boolean; // default: true (Repeats compact corporate running header on Page 2+)
  showLogoOnContinuationPages?: boolean; // default: true (Renders compact mini-logo in Page 2+ and Annex headers when logo is present)
  headerFields?: QuotationHeaderFieldItem[];
  brandHorizontalAlign?: 'left' | 'center' | 'right';
  brandVerticalAlign?: 'top' | 'middle' | 'bottom';
  contactHorizontalAlign?: 'left' | 'center' | 'right';
  contactVerticalAlign?: 'top' | 'middle' | 'bottom';
  showHeaderIcons?: boolean; // default: true (Master toggle for header contact/TRN icons)
  continuationHeaderMode?: 'compact' | 'full_repeat' | 'logo_only' | 'none';
  continuationLogoHeightPx?: number; // range 16 to 48, default 22
  showCompanyNameOnContinuation?: boolean; // default: true
  showSubjectOnContinuation?: boolean; // default: true
  showQuoteRefOnContinuation?: boolean; // default: true
  showPageNumberOnContinuation?: boolean; // default: true
  showContinuationDivider?: boolean; // default: true
  companyNameOverride?: string; // Per-preset or per-quote sister-company trading name override
  documentFontFamily?: QuotationDocumentFontFamily;
  topAccentBarStyle?: QuotationTopAccentBarStyle;
  tableHeaderStyle?: QuotationSectionHeaderStyle;
  blockHeaderStyle?: QuotationSectionHeaderStyle;
  elementStyles?: Record<string, QuotationTextFormatStyle>;
  pageHeaderOverrides?: Record<string | number, QuotationPageHeaderOverride>;
}

export interface QuotationPageHeaderOverride {
  mode?: 'inherit' | 'full_repeat' | 'compact' | 'logo_only' | 'none';
  customTitle?: string;
  customRightText?: string;
  showLogo?: boolean;
  showCompanyName?: boolean;
  showDate?: boolean;
  showQuoteRef?: boolean;
  showPageNumber?: boolean;
}

export interface QuotationFooterConfig {
  showPageNumbers?: boolean; // default: true
  excluded_page_indices?: number[]; // 1-based body page indices excluded from page numbering
  showDisclaimer?: boolean; // default: true
  showSystemGeneratedNotice?: boolean;
  customDisclaimer?: string;
  showBankRemittance?: boolean; // default: true
  showBankRemittanceOnPo?: boolean; // default: false (hidden on PO unless explicitly toggled)
  showCustomerAcceptance?: boolean; // default: true
  showSignatories?: boolean; // default: true
  footerLayoutMode?: 'split' | 'stacked' | 'seller_only'; // default: 'split'
  fontSizeScale?: QuotationFontSizeScale;
  remittanceBankId?: string;
  selectedBank?: BankAccountProfile;
  pageMode?: QuotationPageMode;
  companySealUrl?: string;
  signatureImageUrl?: string;
  sealSizePx?: number; // range 60 to 180, default 105
  sealRotationDeg?: number; // range -35 to 35, default -6
  sealOffsetX?: number; // range -120 to 120, default 0
  sealOffsetY?: number; // range -80 to 80, default 0
  signatureSizePx?: number; // range 32 to 130, default 56
  signatureRotationDeg?: number; // range -25 to 25, default 0
  signatureOffsetX?: number; // range -120 to 120, default 0
  signatureOffsetY?: number; // range -80 to 80, default 0
  stampSignatureOverlapMode?: 'side_by_side' | 'realistic_overlap' | 'stamp_over_name'; // default 'realistic_overlap'
  signatureSpaceHeightMm?: number; // default 25mm gap between header and printed signatory name
  inkMultiplyBlend?: boolean; // default true
  footerHorizontalAlign?: 'split' | 'left' | 'center' | 'right'; // default 'split'
  footerVerticalAlign?: 'top' | 'middle' | 'bottom'; // default 'middle'
  systemTaglineText?: string; // default 'GENERATED VIA MARabi WORKSPACE STUDIO'
  showSystemTagline?: boolean; // default true
  showFooterPrefix?: boolean; // default true
  footerPrefixText?: string; // default workspace company name
  showReferenceInFooter?: boolean; // default true
  showIssueDateInFooter?: boolean; // default true
  customFooterPills?: string[]; // e.g., ['ISO 9001:2015 Certified', 'Confidential']
  // Enhanced Signature & Stamp Alignment and Custom Details
  signatoryBlockAlign?: QuotationSignatoryBlockAlign; // default 'space_between'
  signatoryTextAlign?: QuotationSignatoryTextAlign; // default 'center'
  stampPlacement?: QuotationStampPlacement; // default 'left'
  signatureVerticalSpacing?: QuotationSignatureVerticalSpacing; // default 'standard'
  signatureLineWidth?: QuotationSignatureLineWidth; // default 'standard'
  showForAndOnBehalf?: boolean; // default false
  forAndOnBehalfText?: string;
  showDateSignedLine?: boolean; // default false
  showSignatoryPhone?: boolean; // default false
  signatoryPhone?: string;
  secondarySignatoryPhone?: string;
  showSignatoryEmail?: boolean; // default false
  signatoryEmail?: string;
  secondarySignatoryEmail?: string;
  signatoryCustomLines?: QuotationSignatoryCustomLine[];
  signatoryContactFormat?: 'icon' | 'label' | 'plain'; // default 'icon'
  signatoryLineOrder?: Array<'name' | 'title' | 'phone' | 'email' | 'custom' | 'date'>;
  signatoryLineStyles?: Record<
    string,
    {
      weight?: 'normal' | 'medium' | 'bold';
      color?: 'default' | 'muted' | 'accent';
    }
  >;
  visibleSignatoryLines?: Record<string, boolean>;
  elementStyles?: Record<string, QuotationTextFormatStyle>;
  // Executive Side-by-Side Dual & Single Signatory Per-Column Controls
  signatoryColumnGap?: 'compact' | 'standard' | 'wide';
  primaryOpeningLine?: string;
  primaryClosingSalutation?: string;
  primaryPhonePrefix?: string;
  primaryEmailPrefix?: string;
  primaryShowStampOrSignature?: boolean;
  secondaryOpeningLine?: string;
  secondaryClosingSalutation?: string;
  secondaryPhonePrefix?: string;
  secondaryEmailPrefix?: string;
  secondaryShowStampOrSignature?: boolean;
  secondarySignatureImageUrl?: string;
}

export interface QuotationRecipientConfig {
  style?: 'framed' | 'minimal'; // Bordered box vs clean text divider
  layout?: 'split' | 'stacked' | 'side_by_side'; // 50/50 side-by-side vs full-width stacked
  showSubmittedTo?: boolean;
  showCustomerTrn?: boolean;
  showOfferMeta?: boolean;
  showAttention?: boolean;
  showAddress?: boolean;
  showTrn?: boolean;
  showPhone?: boolean;
  showEmail?: boolean;
  showSalesRep?: boolean;
  showValidity?: boolean;
  showEnquiryRef?: boolean;
  showSubject?: boolean;
  recipientPlacement?: 'left' | 'full' | 'right';
  recipientCardStyle?: 'framed' | 'minimal';
  recipientCardWidth?: '50' | '100';
  recipientCardRadius?: 'rounded' | 'sharp';
  offerPlacement?: 'left' | 'full' | 'right';
  offerCardStyle?: 'framed' | 'minimal';
  offerCardWidth?: '50' | '100';
  offerCardRadius?: 'rounded' | 'sharp';
  cardsOrder?: 'recipient_first' | 'offer_first';
  subjectPlacement?: 'above_cards' | 'below_cards';
  globalCardRadius?: 'rounded' | 'sharp';
  // Field-level & revision controls
  recipientHeadingOverride?: string;
  offerHeadingOverride?: string;
  recipientFieldRows?: QuotationBlockFieldRowItem[];
  offerFieldRows?: QuotationBlockFieldRowItem[];
  offerGridLayout?: 'grid_2col' | 'table_1col' | 'minimal_inline';
  revisionSuffixMode?: 'custom' | 'hyphen' | 'slash' | 'parens' | 'hidden';
  showRevisionBadge?: boolean; // default true
  revisionBadgeTextOverride?: string;
  showOfferStatus?: boolean; // default true
  statusTextOverride?: string;
  elementStyles?: Record<string, QuotationTextFormatStyle>;
  companyNameTemplate?: string;
  attentionTemplate?: string;
  addressTemplate?: string;
  trnTemplate?: string;
  phoneTemplate?: string;
  emailTemplate?: string;
  subjectTemplate?: string;
}

export interface QuotationBlockCustomRow {
  id: string;
  label: string;
  value: string;
  enabled?: boolean;
  hideIfEmpty?: boolean;
  emptyBehavior?: 'hide' | 'dash';
  breakAfter?: boolean;
  fullWidth?: boolean;
  isBold?: boolean;
  isHighlight?: boolean;
  position?: 'above_grand_total' | 'below_grand_total';
  placement?: 'above_grand_total' | 'below_grand_total';
  textStyle?: QuotationTextFormatStyle;
}

export interface QuotationBlockConfig {
  id: string;
  type?: QuotationBlockType;
  title?: string;
  is_visible?: boolean;
  enabled?: boolean;
  placement?: 'left' | 'right' | 'full'; // 'left' = col-start-1 col-span-1, 'right' = col-start-2 col-span-1, 'full' = col-span-2
  width?: '50' | '100' | 'full' | 'left' | 'right' | string;
  style?: 'framed' | 'minimal';
  fontScale?: 'compact' | 'standard' | 'prominent'; // compact = 9px base, standard = 10px base, prominent = 11px base
  padding?: 'compact' | 'standard'; // compact = p-2, standard = p-3
  spacer_height_mm?: number; // default: 20, range: 5 to 100
  spacer_fill_remaining?: boolean; // default: false
  show_continuation_header?: boolean; // for page_break blocks, default: true
  order?: number;
  // Standardized Block Customization & Formatting
  titleOverride?: string;
  subtitleOverride?: string;
  showHeading?: boolean;
  vatNoteOverride?: string;
  showAlternateTotalWithOptionals?: boolean; // default false; auto-hides when quote has 0 optional items
  alternateTotalWithOptionalsLabel?: string; // default 'Alternate Total (Incl. Optional Items)'
  showHeaderIcon?: boolean; // default true
  headerStyleOverride?: 'inherit' | 'solid' | 'tinted' | 'underline' | 'minimal' | 'none';
  fieldLayoutMode?: 'split' | 'inline' | 'grid_2col' | 'grid_2col_balanced' | 'table_2col' | 'pills'; // default 'split'
  balanceOrphanRow?: boolean; // default true
  clausesPosition?: 'below_rows' | 'above_rows'; // default 'below_rows'
  fieldRowOptions?: Record<
    string,
    {
      breakAfter?: boolean;
      fullWidth?: boolean;
      isBold?: boolean;
      isHighlight?: boolean;
    }
  >;
  customAcceptanceSlots?: Array<{
    id: string;
    label: string;
    enabled?: boolean;
    fullWidth?: boolean;
    lineStyle?: 'solid' | 'dotted' | 'box';
    emptyBehavior?: 'hide' | 'dash';
  }>;
  showRowDividers?: boolean; // default false
  valueAlign?: 'left' | 'right'; // default 'right' in split mode, 'left' in inline/grid
  visibleFields?: Record<string, boolean>;
  fieldLabels?: Record<string, string>;
  fieldOrder?: string[];
  customRows?: QuotationBlockCustomRow[];
  customNote?: string;
  acceptanceLayout?: 'row_4col' | 'grid_2x2' | 'compact';
  acceptanceStatementOverride?: string;
  // Universal Custom Block Engine (Phase 4)
  zone?: 'pre_table' | 'post_table'; // Default: 'post_table'
  allowPageSplit?: boolean; // Default: false; true for long cover letters/clauses
  showContainerHeader?: boolean; // Explicit toggle to show/hide outer block container header on A4 document
  borderStyleOverride?: 'inherit' | 'framed' | 'tinted' | 'left_accent' | 'minimal';
  pieces?: QuotationBlockPiece[];
  elementStyles?: Record<string, QuotationTextFormatStyle>;
}

export interface QuotationLayoutSettings {
  blocks: QuotationBlockConfig[];
}

export interface QuotationPreset extends SoftDeleteFields {
  id?: string;
  workspace_id?: string;
  workspaceId?: string;
  document_type?: CommercialDocumentType;
  preset_name: string;
  header_profile_id?: string;
  visible_columns: QuotationPresetColumns;
  layout_blocks?: QuotationBlockConfig[];
  default_tax_mode: QuotationTaxMode;
  default_price_basis?: string; // e.g., 'Ex-Works', 'FOB', 'CIF', 'DDP'
  default_payment_terms?: string; // e.g., '100% Advance', '30 Days Net'
  default_validity_days: number; // e.g., 30
  signatory_mode: QuotationSignatoryMode;
  pdf_filename_pattern?: string;
  flyer_attachments?: Attachment[];
  show_submittals_index?: boolean;
  notes_template?: string;
  header_layout?: QuotationHeaderLayout;
  table_density?: QuotationTableDensity;
  table_font_scale?: QuotationTableFontScale;
  fontSizeScale?: QuotationFontSizeScale;
  font_size_scale?: QuotationFontSizeScale;
  show_bank_details?: boolean;
  show_commercial_terms?: boolean;
  show_company_seal?: boolean;
  theme_accent?: QuotationThemeAccent;
  customThemeColor?: string;
  documentFontFamily?: QuotationDocumentFontFamily;
  topAccentBarStyle?: QuotationTopAccentBarStyle;
  tableHeaderStyle?: QuotationSectionHeaderStyle;
  blockHeaderStyle?: QuotationSectionHeaderStyle;
  companyNameOverride?: string;
  header_config?: QuotationHeaderConfig;
  recipient_config?: QuotationRecipientConfig;
  footer_config?: QuotationFooterConfig;
  remittanceBankId?: string;
  remittance_bank_id?: string;
  selectedBank?: BankAccountProfile;
  selected_bank?: BankAccountProfile;
  subject?: string;
  amount_in_words_enabled?: boolean;
  customer_acceptance_enabled?: boolean;
  showBankRemittance?: boolean;
  showCustomerAcceptance?: boolean;
  showSignatories?: boolean;
  footerLayoutMode?: 'split' | 'stacked' | 'seller_only';
  signatory_type?: QuotationSignatoryMode;
  primary_signatory_name?: string;
  primary_signatory_title?: string;
  secondary_signatory_name?: string;
  secondary_signatory_title?: string;
  signature_style?: QuotationSignatureStyle;
  company_logo_url?: string;
  company_seal_url?: string;
  signature_image_url?: string;
  logo_position?: QuotationLogoPosition;
  block_style?: 'framed' | 'minimal';
  globalCardRadius?: 'rounded' | 'sharp';
  cardsOrder?: 'recipient_first' | 'offer_first';
  subjectPlacement?: 'above_cards' | 'below_cards';
  pageMode?: QuotationPageMode;
  option_display_mode?: QuotationOptionDisplayMode;
  option_group_titles?: Record<string, string>;
  show_combined_options_total?: boolean;
  omitted_fields?: Record<string, boolean>;
  auto_paginate_items?: boolean;
  excluded_page_indices?: number[];
  custom_notes?: string;
  is_default?: boolean;
  is_deleted?: boolean;
  deleted_at?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface QuotationPartySnapshot {
  entity_name: string;
  contact_person?: string;
  attention_to?: string;
  designation?: string;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  country?: string;
  trn?: string;
  tax_registration_no?: string;
  logo_url?: string;
  logo_text?: string;
  accent_color?: string;
  stamp_seal_url?: string;
  client_contact_person?: string;
  client_trn?: string;
  client_phone?: string;
  client_email?: string;
  client_address?: string;
  [key: string]: any;
}

export interface QuotationSignatory {
  name: string;
  designation?: string;
  signature_url?: string;
  date?: string;
  opening_line?: string;
  closing_salutation?: string;
  phone_prefix?: string;
  phone?: string;
  email_prefix?: string;
  email?: string;
  show_stamp_or_signature?: boolean;
}

export type CommercialDocumentType =
  | 'quotation'
  | 'delivery_note'
  | 'purchase_order'
  | 'receipt'
  | 'proforma_invoice'
  | 'tax_invoice'
  | 'payment_voucher'
  | 'material_return_note'
  | 'material_return'
  | 'debit_note';

export type DeliveryDispatchMode =
  | 'Company Transport'
  | 'Courier / Freight'
  | 'Customer Collection (Ex-Works)';

export interface DeliveryNoteMetadata {
  delivery_ref?: string;
  delivery_date?: string;
  related_quote_ref?: string;
  customer_po_no?: string;
  site_contact_name?: string;
  site_contact_phone?: string;
  delivery_address?: string;
  vehicle_plate_no?: string;
  driver_name?: string;
  driver_phone?: string;
  dispatch_mode?: DeliveryDispatchMode | string;
  dispatched_by_name?: string;
  received_by_name?: string;
  received_by_title?: string;
  goods_received_clause?: string;
  stock_deducted?: boolean;
  stock_deducted_at?: string;
  show_badge?: boolean;
  badge_text?: string;
  left_card_heading?: string;
  right_card_heading?: string;
  signoff_left_heading?: string;
  signoff_right_heading?: string;
  show_receiving_stamp_box?: boolean;
  show_dispatch_stamp_circle?: boolean;
  dispatched_by_title?: string;
  consignee_company_override?: string;
  received_date_time?: string;
  signature_box_height_mm?: number;
  prepared_by_override?: string;
}

export type PurchaseOrderVariant = 'supplier_po' | 'order_acknowledgment';

export type PurchaseOrderShippingDestination =
  | 'Company Warehouse'
  | 'Direct Client Site';

export type PurchaseOrderIncoterms =
  | 'Ex-Works'
  | 'FOB'
  | 'CIF'
  | 'DDP'
  | 'Standard Delivery';

export type PurchaseOrderReceivingStatus =
  | 'Pending Receipt'
  | 'Partially Received'
  | 'Fully Received';

export interface PurchaseOrderMetadata {
  po_variant?: PurchaseOrderVariant;
  po_ref?: string;
  po_date?: string;
  requisition_ref?: string;
  requisitioner_name?: string;
  supplier_id?: string;
  vendor_company_id?: string;
  supplier_name?: string;
  supplier_contact?: string;
  supplier_email?: string;
  supplier_phone?: string;
  supplier_address?: string;
  supplier_tax_id?: string;
  supplier_trn?: string;
  beneficiary_bank_details?: VendorBankDetails;
  shipping_destination?: PurchaseOrderShippingDestination | string;
  shipping_address?: string;
  ship_to_address?: string;
  incoterms?: PurchaseOrderIncoterms | string;
  payment_terms?: string;
  target_delivery_date?: string;
  expected_delivery_date?: string;
  receiving_status?: PurchaseOrderReceivingStatus;
  freight_customs_cost?: number;
  landed_cost_allocation_mode?: 'proportional_value' | 'manual_override';
  linked_grn_refs?: string[];
  linked_grn_numbers?: string[];
  last_grn_date?: string;
  is_standalone_replenishment?: boolean;
  project_id?: string;
  project_number?: string;
  show_badge?: boolean;
  badge_text?: string;
  left_card_heading?: string;
  right_card_heading?: string;
}

export type ReceiptPaymentMethod =
  | 'Bank Wire Transfer'
  | 'Cheque'
  | 'Cash'
  | 'Online / Card';

export interface ReceiptVoucherMetadata {
  receipt_ref?: string;
  receipt_date?: string;
  received_from?: string;
  settlement_for_ref?: string;
  payment_for?: string;
  project_title?: string;
  amount_received?: number;
  currency?: string;
  payment_method?: ReceiptPaymentMethod | string;
  bank_txn_ref?: string;
  transaction_ref?: string;
  reference_no?: string;
  cheque_no?: string;
  cheque_bank?: string;
  cheque_bank_name?: string;
  cheque_date?: string;
  deposit_account?: string;
  deposit_account_label?: string;
  receipt_notes?: string;
  total_order_value?: number;
  previously_received?: number;
  balance_outstanding?: number;
  balance_due?: number;
  balance_remaining?: number;
  show_line_items_table?: boolean;
  show_badge?: boolean;
  badge_text?: string;
  left_card_heading?: string;
  right_card_heading?: string;
  show_amount_banner?: boolean;
  show_instrument_card?: boolean;
  show_balance_card?: boolean;
  amount_banner_heading?: string;
  instrument_card_heading?: string;
  balance_card_heading?: string;
  narration_override?: string;
}

export interface PaymentVoucherAllocationRow {
  id?: string;
  bill_id?: string;
  po_id?: string;
  bill_ref?: string;
  bill_number?: string;
  po_ref?: string;
  bill_or_po_ref?: string;
  vendor_invoice_no?: string;
  invoice_date?: string;
  bill_total: number;
  credit_applied?: number;
  credits_applied?: number;
  previously_paid: number;
  paid_this_voucher: number;
  remaining_balance: number;
}

export interface PaymentVoucherMetadata {
  pv_ref?: string;
  voucher_ref?: string;
  pv_date?: string;
  payment_date?: string;
  payment_type?: 'Single Bill / PO Settlement' | 'Multi-Bill Allocation' | 'Vendor Advance Payment' | string;
  settlement_type?: 'single_bill' | 'multi_bill' | 'vendor_advance' | string;
  payment_method?: ReceiptPaymentMethod | string;
  supplier_id?: string;
  vendor_id?: string;
  vendor_company_id?: string;
  supplier_name?: string;
  payee_name?: string;
  paid_to_vendor_name?: string;
  supplier_trn?: string;
  payee_trn?: string;
  vendor_trn?: string;
  supplier_contact?: string;
  payee_contact?: string;
  vendor_contact?: string;
  supplier_email?: string;
  payee_email?: string;
  vendor_email?: string;
  supplier_phone?: string;
  payee_phone?: string;
  vendor_phone?: string;
  supplier_address?: string;
  payee_address?: string;
  vendor_address?: string;
  beneficiary_bank_details?: VendorBankDetails;
  disbursing_bank_account?: string;
  disbursing_bank_name?: string;
  disbursing_bank_label?: string;
  disbursing_account_no?: string;
  linked_po_id?: string;
  linked_po_ref?: string;
  vendor_invoice_no?: string;
  bank_txn_ref?: string;
  reference_no?: string;
  cheque_no?: string;
  cheque_bank?: string;
  cheque_bank_name?: string;
  cheque_date?: string;
  voucher_date?: string;
  utr_or_cheque_no?: string;
  payment_narration?: string;
  received_by_payee?: string;
  amount_paid?: number;
  currency?: string;
  exchange_rate?: number;
  total_payable_before?: number;
  total_payable_amount?: number;
  total_credits_applied?: number;
  credits_applied_amount?: number;
  total_previously_paid?: number;
  previously_paid?: number;
  previously_paid_amount?: number;
  total_remaining_payable?: number;
  balance_remaining?: number;
  allocations?: PaymentVoucherAllocationRow[];
  allocated_bills?: PaymentVoucherAllocationRow[];
  payment_notes?: string;
  narration?: string;
  being_payment_for?: string;
  prepared_by?: string;
  prepared_by_name?: string;
  verified_by?: string;
  reviewed_by_name?: string;
  approved_by?: string;
  approved_by_name?: string;
  payee_receiver_name?: string;
  received_by_vendor_name?: string;
  show_line_items_table?: boolean;
  project_id?: string;
  project_number?: string;
  show_badge?: boolean;
  badge_text?: string;
  left_card_heading?: string;
  right_card_heading?: string;
  show_amount_banner?: boolean;
  show_allocation_table?: boolean;
  show_treasury_card?: boolean;
  show_beneficiary_card?: boolean;
  show_approval_matrix?: boolean;
  amount_banner_heading?: string;
  allocation_table_heading?: string;
  treasury_card_heading?: string;
  beneficiary_card_heading?: string;
  approval_matrix_heading?: string;
  cleared_date?: string;
  approval_columns?: Array<{ label: string; name: string; role: string; visible?: boolean }>;
}

export type VendorReturnReason =
  | 'Damaged on Arrival'
  | 'Defective / Non-Conforming'
  | 'Wrong Item Supplied'
  | 'Over-Supplied Quantity'
  | 'Commercial Price Adjustment'
  | string;

export interface VendorReturnMetadata {
  return_mode?: 'material_return_note' | 'debit_note' | 'mrn_unpriced' | 'debit_note_priced' | string;
  mrn_ref?: string;
  dn_ref?: string;
  return_ref?: string;
  return_date?: string;
  supplier_id?: string;
  vendor_id?: string;
  vendor_company_id?: string;
  supplier_name?: string;
  vendor_name?: string;
  supplier_trn?: string;
  vendor_trn?: string;
  supplier_contact?: string;
  vendor_contact?: string;
  supplier_email?: string;
  vendor_email?: string;
  supplier_phone?: string;
  vendor_phone?: string;
  supplier_address?: string;
  vendor_address?: string;
  linked_po_id?: string;
  original_po_id?: string;
  linked_po_ref?: string;
  original_po_ref?: string;
  linked_grn_ref?: string;
  original_grn_ref?: string;
  linked_bill_id?: string;
  linked_bill_ref?: string;
  vendor_invoice_no?: string;
  return_reason?: VendorReturnReason;
  resolution_type?: 'Deduct from Supplier Bill' | 'Open Vendor Credit' | 'Physical Replacement' | string;
  credit_claim_amount?: number;
  total_claim_amount?: number;
  credit_applied_to_bill?: boolean;
  dispatch_mode?: DeliveryDispatchMode | string;
  vehicle_plate_no?: string;
  vehicle_or_courier?: string;
  driver_name?: string;
  driver_phone?: string;
  dispatched_by_name?: string;
  returned_by_name?: string;
  received_by_vendor_name?: string;
  accepted_by_vendor_name?: string;
  dispatched_by?: string;
  received_by_vendor?: string;
  carrier_or_vehicle?: string;
  vendor_credit_note_no?: string;
  stock_deducted?: boolean;
  stock_deducted_at?: string;
  return_notes?: string;
  project_id?: string;
  project_number?: string;
  show_badge?: boolean;
  badge_text?: string;
  left_card_heading?: string;
  right_card_heading?: string;
  signoff_left_heading?: string;
  signoff_right_heading?: string;
  show_vendor_stamp_box?: boolean;
  dispatched_by_title?: string;
  vendor_signatory_title?: string;
}

export interface SupplierBillLineItem {
  id: string;
  po_line_index?: number;
  po_line_item_id?: string;
  product_id?: string;
  sku?: string;
  part_no?: string;
  item_name: string;
  description?: string;
  unit?: string;
  po_ordered_qty?: number;
  po_qty?: number;
  grn_received_qty?: number;
  grn_qty?: number;
  billed_qty: number;
  po_unit_cost: number;
  billed_unit_cost: number;
  tax_rate?: number;
  line_total: number;
  has_price_variance?: boolean;
  has_qty_variance?: boolean;
}

export type SupplierBillApprovalStatus = 'draft' | 'under_review' | 'approved' | 'cancelled';
export type SupplierBillPaymentStatus = 'unpaid' | 'partially_paid' | 'paid';
export type SupplierBillMatchStatus = 'matched' | 'price_variance' | 'qty_variance' | 'both_variance' | 'no_po';

export interface SupplierBillVarianceSummary {
  has_price_variance: boolean;
  has_qty_variance: boolean;
  total_variance_amount: number;
  line_variances: Array<{
    item_name: string;
    po_rate: number;
    billed_rate: number;
    po_qty: number;
    grn_qty: number;
    billed_qty: number;
  }>;
}

export interface SupplierBill extends SoftDeleteFields {
  id?: string;
  workspace_id: string;
  bill_number: string;
  vendor_invoice_no: string;
  invoice_date: string;
  due_date?: string;
  supplier_id?: string;
  vendor_company_id?: string;
  supplier_name?: string;
  vendor_name?: string;
  supplier_trn?: string;
  vendor_trn?: string;
  po_id?: string;
  po_ref?: string;
  enquiry_id?: string;
  project_id?: string;
  project_number?: string;
  grn_refs?: string[];
  currency: string;
  exchange_rate: number;
  line_items: SupplierBillLineItem[];
  subtotal: number;
  freight_customs_amount: number;
  tax_rate_percent?: number;
  tax_amount: number;
  grand_total: number;
  credit_applied_amount: number;
  amount_paid: number;
  balance_due: number;
  approval_status: SupplierBillApprovalStatus;
  payment_status: SupplierBillPaymentStatus;
  is_on_hold?: boolean;
  hold_reason?: string;
  approved_by_name?: string;
  approved_at?: string;
  variance_override_approved?: boolean;
  match_status?: SupplierBillMatchStatus;
  three_way_match_status?: SupplierBillMatchStatus;
  variance_summary?: SupplierBillVarianceSummary | string;
  price_variance_amount?: number;
  qty_variance_count?: number;
  attachment?: Attachment;
  attachment_url?: string;
  attachment_name?: string;
  discrepancy_notes?: string;
  notes?: string;
  created_at: string;
  created_by?: string;
  updated_at: string;
}

export interface Quotation extends SoftDeleteFields {
  id?: string;
  workspace_id: string;
  workspaceId?: string;
  enquiry_id: string;
  enquiry_sn?: number;
  project_id?: string;
  project_number?: string;
  document_type?: CommercialDocumentType;
  preset_id?: string;
  pdf_filename_pattern?: string;
  delivery_metadata?: DeliveryNoteMetadata;
  purchase_order_metadata?: PurchaseOrderMetadata;
  receipt_metadata?: ReceiptVoucherMetadata;
  payment_voucher_metadata?: PaymentVoucherMetadata;
  vendor_return_metadata?: VendorReturnMetadata;
  quote_number?: string; // e.g., 'QT-2026-0042'
  revision_number?: number; // 0 for R0, 1 for R1, etc.
  revision_no?: number;
  formatted_quote_ref: string; // e.g., 'QT-2026-0042-R0'
  status: QuotationStatus | string;
  client_snapshot: QuotationPartySnapshot;
  sender_snapshot?: QuotationPartySnapshot;
  line_items: QuotationLineItem[];
  tax_mode: QuotationTaxMode;
  subtotal?: number;
  freight_amount?: number;
  tax_rate_percent?: number;
  tax_amount?: number;
  grand_total?: number;
  financial_totals?: any;
  applied_terms?: string;
  applied_bank_account?: DocumentProfileBankAccount;
  remittanceBankId?: string;
  remittance_bank_id?: string;
  selectedBank?: BankAccountProfile;
  selected_bank?: BankAccountProfile;
  signatories?: QuotationSignatory[];
  theme_accent?: QuotationThemeAccent;
  customThemeColor?: string;
  documentFontFamily?: QuotationDocumentFontFamily;
  topAccentBarStyle?: QuotationTopAccentBarStyle;
  tableHeaderStyle?: QuotationSectionHeaderStyle;
  blockHeaderStyle?: QuotationSectionHeaderStyle;
  companyNameOverride?: string;
  amount_in_words_enabled?: boolean;
  customer_acceptance_enabled?: boolean;
  signatory_mode?: QuotationSignatoryMode;
  signatory_type?: QuotationSignatoryMode;
  validity_days?: number;
  primary_signatory_name?: string;
  primary_signatory_title?: string;
  secondary_signatory_name?: string;
  secondary_signatory_title?: string;
  signature_style?: QuotationSignatureStyle;
  company_logo_url?: string;
  company_seal_url?: string;
  signature_image_url?: string;
  logo_position?: QuotationLogoPosition;
  header_layout?: QuotationHeaderLayout;
  table_density?: QuotationTableDensity;
  table_font_scale?: QuotationTableFontScale;
  fontSizeScale?: QuotationFontSizeScale;
  font_size_scale?: QuotationFontSizeScale;
  show_bank_details?: boolean;
  show_commercial_terms?: boolean;
  show_company_seal?: boolean;
  showAmountInWords?: boolean;
  show_amount_in_words?: boolean;
  repeatHeaderOnSubsequentPages?: boolean;
  showBankRemittance?: boolean;
  showCustomerAcceptance?: boolean;
  showSignatories?: boolean;
  footerLayoutMode?: 'split' | 'stacked' | 'seller_only';
  header_config?: QuotationHeaderConfig;
  recipient_config?: QuotationRecipientConfig;
  footer_config?: QuotationFooterConfig;
  visible_columns?: QuotationPresetColumns;
  client_contact_person?: string;
  client_trn?: string;
  client_phone?: string;
  client_email?: string;
  client_address?: string;
  subject?: string;
  quotation_subject?: string;
  prepared_by?: string;
  price_basis?: string;
  delivery_period?: string;
  payment_terms?: string;
  custom_notes?: string;
  block_style?: 'framed' | 'minimal';
  globalCardRadius?: 'rounded' | 'sharp';
  cardsOrder?: 'recipient_first' | 'offer_first';
  subjectPlacement?: 'above_cards' | 'below_cards';
  pageMode?: QuotationPageMode;
  option_display_mode?: QuotationOptionDisplayMode;
  option_group_titles?: Record<string, string>;
  show_combined_options_total?: boolean;
  layout_blocks?: QuotationBlockConfig[];
  flyer_attachments?: Attachment[];
  annexes?: any[];
  show_submittals_index?: boolean;
  pdf_storage_path?: string;
  pdf_download_url?: string;
  issue_date?: string;
  created_at: string;
  created_by?: string;
  updatedAt?: string;
  updated_at?: string;
  valid_until?: string;
  parent_quote_id?: string; // Link to parent quote when revisioned
  parent_quotation_id?: string; // ID of the previous revision this was cloned from
  superseded_by_id?: string; // ID of the newer revision that superseded this quotation
  currency?: string;
  decline_reason?: string;
  decline_notes?: string;
  declined_at?: string;
  is_deleted?: boolean;
  deleted_at?: any;
  deleted_by_id?: string | null;
  deleted_by_name?: string | null;
  omitted_fields?: Record<string, boolean>;
  auto_paginate_items?: boolean;
  excluded_page_indices?: number[];
  [key: string]: any;
}

export type QuotationDocumentRecord = Quotation;

export interface EnquiryQuotationSyncPayload {
  active_quotation_id: string;
  latest_quote_ref: string;
  quoted_amount: number;
  subtotal_aed?: number;
  grand_total_aed?: number;
  quotation_status: QuotationStatus | string;
  latest_revision_number: number;
  line_items?: LineItem[];
  subject?: string;
  validity_days?: number;
  valid_until?: string;
  price_basis?: string;
  delivery_period?: string;
  payment_terms?: string;
  tax_mode?: QuotationTaxMode;
  prepared_by?: string;
}




