import {
  formatSiTechnicalValue,
  normalizeCatalogUnit,
  normalizeLeadTime,
  normalizeSpecKey,
  cleanProductAttributesWithRescuedFields
} from './siUnitFormatter';
import { normalizeExtractedLineItems } from './aiExtractionNormalizer';

import {
  normalizeCompanyScanResult,
  type NormalizedCompanyScanResult,
} from './companyScanNormalizer';

import {
  getExtractionSystemPrompt,
  getCatalogExtractionSystemPrompt,
  getCompanyScanSystemPrompt,
  type CatalogParentFamilyHint,
  type CatalogExtractionPromptContext,
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_MODEL_CASCADE,
  DEEP_MODEL_CASCADE,
  isModernFrontierGeminiModel,
  buildCompatibleGenerationConfig
} from './aiExtractionPrompt';

export {
  getExtractionSystemPrompt,
  getCatalogExtractionSystemPrompt,
  getCompanyScanSystemPrompt,
  type CatalogParentFamilyHint,
  type CatalogExtractionPromptContext,
  AVAILABLE_GEMINI_MODELS,
  DEFAULT_MODEL_CASCADE,
  DEEP_MODEL_CASCADE,
  isModernFrontierGeminiModel,
  buildCompatibleGenerationConfig
};

export interface GeminiHealthCheckResult {
  ok: boolean;
  model?: string;
  latencyMs: number;
  keySource?: 'personal' | 'server';
  error?: string;
}

/**
 * Verifies the active server-side Gemini API connection via /api/gemini/health-check.
 */
export async function testGeminiHealthViaServer(
  customApiKey?: string
): Promise<GeminiHealthCheckResult> {
  const startTime = Date.now();
  const { getFirebaseAuthHeaders } = await import('./firebaseAuthHeaders');
  const authHeaders = await getFirebaseAuthHeaders();
  const trimmedKey =
    (customApiKey && customApiKey.trim()) ||
    (typeof window !== 'undefined' ? localStorage.getItem('omni_user_gemini_api_key')?.trim() : '') ||
    '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...authHeaders,
  };
  if (trimmedKey) {
    headers['x-user-gemini-api-key'] = trimmedKey;
  }

  const res = await fetch('/api/gemini/health-check', {
    method: 'POST',
    headers,
    body: JSON.stringify({}),
  });

  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    // non-JSON response
  }

  const latencyMs = payload?.latencyMs ?? Date.now() - startTime;
  if (!res.ok || !payload?.ok) {
    throw new Error(
      payload?.error || `Gemini API health check failed (HTTP ${res.status}).`
    );
  }

  return {
    ok: true,
    model: payload.model,
    latencyMs,
    keySource: payload.keySource,
  };
}

export async function extractEnquiryClientSide(
  apiKey: string,
  content: string,
  isBase64: boolean,
  mimeType: string,
  fileName: string,
  salespersons?: any[],
  signal?: AbortSignal,
  preferredModel?: string,
  onStatusUpdate?: (status: string) => void,
  scanMode: 'fast' | 'deep' = 'fast'
): Promise<any> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const trimmedApiKey = String(apiKey || '').trim();
  const scanLabel = scanMode === 'deep' ? 'Deep Scan' : 'Fast Scan';
  const modelLabel =
    preferredModel && preferredModel !== 'auto' ? preferredModel : 'server AI extraction engine';
  onStatusUpdate?.(`Scanning with ${modelLabel} (${scanLabel})...`);

  const { getFirebaseAuthHeaders } = await import('./firebaseAuthHeaders');
  const authHeaders = await getFirebaseAuthHeaders();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...authHeaders,
  };
  if (trimmedApiKey) {
    headers['x-user-gemini-api-key'] = trimmedApiKey;
  }

  const serverRes = await fetch('/api/gemini/extract-enquiry', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      fileName,
      mimeType,
      content: isBase64 && content.includes(',') ? content.split(',')[1] : content,
      isBase64,
      salespersons: salespersons || [],
      preferredModel: preferredModel || 'auto',
      scanMode,
    }),
    signal,
  });

  const contentType = serverRes.headers.get('content-type') || '';
  if (!serverRes.ok || !contentType.includes('application/json')) {
    let errPayload: any = null;
    try {
      errPayload = await serverRes.json();
    } catch {
      // ignore non-JSON responses
    }
    const fallbackMsg =
      serverRes.status === 504
        ? 'AI extraction timed out while Gemini models were overloaded (HTTP 504). Please click Retry.'
        : serverRes.status === 503
        ? 'Gemini AI models are currently experiencing high demand (HTTP 503). Please wait a moment and click Retry.'
        : `AI extraction failed (HTTP ${serverRes.status}). Please check your Gemini API configuration.`;
    throw new Error(errPayload?.error || fallbackMsg);
  }

  const serverData = await serverRes.json();
  if (serverData && typeof serverData === 'object' && Array.isArray(serverData.line_items)) {
    serverData.line_items = normalizeExtractedLineItems(serverData.line_items, {
      globalDeliveryPeriod: serverData.delivery_period,
    });
  }
  return serverData;
}

/**
 * Server-backed AI Quick Assist (summarize_notes and draft_whatsapp).
 */
export async function quickAssistClientSide(
  action: 'summarize_notes' | 'draft_whatsapp',
  params: {
    apiKey?: string;
    companyName?: string;
    contactName?: string;
    channel?: string;
    outcome?: string;
    purpose?: string;
    notes?: string;
    salespersonName?: string;
    followupDate?: string;
  }
): Promise<string> {
  const resolvedKey =
    (params.apiKey && params.apiKey.trim()) ||
    (typeof window !== 'undefined' ? localStorage.getItem('omni_user_gemini_api_key')?.trim() : '') ||
    '';

  const { getFirebaseAuthHeaders } = await import('./firebaseAuthHeaders');
  const authHeaders = await getFirebaseAuthHeaders();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...authHeaders,
  };
  if (resolvedKey) {
    headers['x-user-gemini-api-key'] = resolvedKey;
  }

  const { apiKey: _ignoredKey, ...bodyPayload } = params;
  const response = await fetch('/api/gemini/quick-assist', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      action,
      ...bodyPayload,
    }),
  });

  let data: any = null;
  try {
    data = await response.json();
  } catch {
    // ignore non-JSON responses
  }

  if (!response.ok) {
    if (data?.isApiKeyMissing) {
      throw new Error(data.error || 'GEMINI_API_KEY_MISSING');
    }
    if (data?.isQuotaError || response.status === 429) {
      throw new Error(data?.error || 'QUOTA_OR_KEY_NEEDED');
    }
    throw new Error(data?.error || `AI Assist failed (HTTP ${response.status}).`);
  }

  if (data?.result) {
    return String(data.result).trim();
  }

  throw new Error(data?.error || 'Failed to generate AI Quick Assist response.');
}

// ============================================================================
// AI CATALOG & PRODUCT EXTRACTOR ENGINE (FILES, RAW TEXT, EXCEL & DATASHEETS)
// ============================================================================

export interface ExtractedCatalogSubComponent {
  item_name: string;
  quantity: number;
  qty_mode?: 'per_unit' | 'fixed';
  unit: string;
  description?: string;
  brand_make?: string;
  model_part_no?: string;
  unit_price?: number;
  cost_price?: number;
  is_included_accessory?: boolean;
  attributes?: Array<{ key: string; value: string }>;
}

export interface ExtractedCatalogProductItem {
  name: string;
  sku?: string;
  category?: string;
  brand_make?: string;
  model_part_no?: string;
  country_of_origin?: string;
  hs_code?: string;
  unit?: string;
  cost_price?: number;
  unit_price?: number;
  currency?: string;
  availability?: string;
  description?: string;
  attributes?: Array<{ key: string; value: string }>;
  is_composite_set?: boolean;
  scale_sub_components_with_parent?: boolean;
  sub_components?: ExtractedCatalogSubComponent[];
  family_group_name?: string;
  variant_label?: string;
}

export interface ExtractedCatalogBatchResult {
  currency?: string;
  detected_document_type?: string;
  products: ExtractedCatalogProductItem[];
  _ai_model_used?: string;
}

export function canonicalizeCatalogAttributeKey(rawKey: string): string {
  return normalizeSpecKey(rawKey);
}

/**
 * Infers a concrete MIME type from a filename extension when browser-provided `file.type`
 * is missing, empty, or generic `application/octet-stream` (never blindly defaulting to PDF).
 */
export function inferMimeTypeFromFileName(fileName: string, rawType?: string): string {
  const trimmedType = String(rawType || '').trim();
  const normalizedType = trimmedType.toLowerCase();
  if (normalizedType && normalizedType !== 'application/octet-stream') {
    return trimmedType;
  }
  const lower = String(fileName || '').trim().toLowerCase();
  if (lower.endsWith('.xlsx')) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (lower.endsWith('.xls')) {
    return 'application/vnd.ms-excel';
  }
  if (lower.endsWith('.csv')) {
    return 'text/csv';
  }
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.txt')) {
    return 'text/plain';
  }
  if (lower.endsWith('.eml')) {
    return 'message/rfc822';
  }
  if (lower.endsWith('.png')) {
    return 'image/png';
  }
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp';
  }
  if (lower.endsWith('.pdf')) {
    return 'application/pdf';
  }
  return trimmedType || 'application/octet-stream';
}

/**
 * Decodes standard XML entities (named & numeric), decoding `&amp;` last to prevent double-unescaping.
 */
export function decodeXmlEntities(text: string): string {
  if (!text) return '';
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    })
    .replace(/&#(\d+);/g, (match, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : match;
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Converts an Excel cell reference (e.g. "A1", "C5", "AA12") into a 0-based column index
 * (A -> 0, C -> 2, Z -> 25, AA -> 26). Returns -1 if no leading column letters exist.
 */
export function excelColRefToIndex(cellRef: string): number {
  const match = String(cellRef || '').trim().match(/^([A-Za-z]+)/);
  if (!match) return -1;
  const letters = match[1].toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return col - 1;
}

/**
 * Natural numeric comparator for OpenXML worksheet paths (`sheet1.xml`, `sheet2.xml`, ..., `sheet10.xml`).
 */
export function compareXlsxSheetPaths(a: string, b: string): number {
  const matchA = a.match(/sheet(\d+)\.xml$/i);
  const matchB = b.match(/sheet(\d+)\.xml$/i);
  if (matchA && matchB) {
    const numA = parseInt(matchA[1], 10);
    const numB = parseInt(matchB[1], 10);
    if (numA !== numB) return numA - numB;
  }
  return a.localeCompare(b);
}

/**
 * Parses OpenXML worksheet `<row>` / `<c>` cells into tab-separated lines while preserving exact
 * sparse column positions (e.g. A1, C1, E1 -> "A\t\tC\t\tE") and concatenating all `<t>` runs inside `<is>`.
 */
export function parseXlsxSheetXmlRows(xml: string, sharedStrings: string[] = []): string[] {
  const rowMatches = xml.match(/<row\b[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g) || [];
  const lines: string[] = [];

  for (const rowXml of rowMatches) {
    const cellMatches = rowXml.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || [];
    const rowCells: string[] = [];
    let fallbackColIdx = 0;

    for (const cellXml of cellMatches) {
      const refMatch = cellXml.match(/\br="([A-Za-z]+\d+)"/);
      const explicitColIdx = refMatch ? excelColRefToIndex(refMatch[1]) : -1;
      const colIdx = explicitColIdx >= 0 ? explicitColIdx : fallbackColIdx;
      fallbackColIdx = colIdx + 1;

      const typeMatch = cellXml.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : '';
      const vMatch = cellXml.match(/<v>([\s\S]*?)<\/v>/);
      const isBlockMatch = cellXml.match(/<is\b[^>]*>([\s\S]*?)<\/is>/);

      let val = '';
      if (cellType === 's' && vMatch) {
        const idx = parseInt(vMatch[1], 10);
        val =
          !isNaN(idx) && sharedStrings[idx] !== undefined
            ? sharedStrings[idx]
            : decodeXmlEntities(vMatch[1]);
      } else if (isBlockMatch) {
        const parts: string[] = [];
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(isBlockMatch[1])) !== null) {
          parts.push(tMatch[1]);
        }
        val = decodeXmlEntities(parts.join(''));
      } else if (vMatch) {
        val = decodeXmlEntities(vMatch[1]);
      }

      val = val.replace(/\s+/g, ' ').trim();
      if (val !== '') {
        while (rowCells.length < colIdx) {
          rowCells.push('');
        }
        rowCells[colIdx] = val;
      }
    }

    while (rowCells.length > 0 && rowCells[rowCells.length - 1] === '') {
      rowCells.pop();
    }
    if (rowCells.length > 0) {
      lines.push(rowCells.join('\t'));
    }
  }

  return lines;
}

/**
 * Lightweight zero-dependency browser .xlsx (OpenXML ZIP) parser using native DecompressionStream('deflate-raw').
 * Extracts sharedStrings.xml and worksheet XML cells into tab-separated text lines for AI consumption.
 */
export async function extractTextFromXlsxBuffer(arrayBuffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, Uint8Array>();

  const isTargetEntry = (name: string) =>
    name === 'xl/sharedStrings.xml' ||
    (name.startsWith('xl/worksheets/sheet') && name.endsWith('.xml'));

  const decompressEntryIfTarget = async (
    entryName: string,
    compression: number,
    rawSlice: Uint8Array
  ) => {
    if (!isTargetEntry(entryName)) {
      return;
    }
    if (compression === 0) {
      entries.set(entryName, rawSlice);
    } else if (compression === 8 && typeof DecompressionStream !== 'undefined') {
      try {
        const ds = new DecompressionStream('deflate-raw');
        const writer = ds.writable.getWriter();
        writer.write(rawSlice);
        writer.close();
        const decompressedBuf = await new Response(ds.readable).arrayBuffer();
        entries.set(entryName, new Uint8Array(decompressedBuf));
      } catch {
        // ignore decompression failure on individual entry
      }
    }
  };

  // 1. Prefer reading the ZIP Central Directory (0x02014b50) via End of Central Directory (0x06054b50)
  // so streaming ZIPs with Bit 3 Data Descriptors (e.g. Google Sheets .xlsx exports) resolve true compressedSize & offsets.
  let eocdOffset = -1;
  const minEocdSearch = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minEocdSearch; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset >= 0) {
    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    let ptr = cdOffset;
    const cdEnd = Math.min(bytes.length, cdOffset + cdSize);

    for (let e = 0; e < totalEntries && ptr + 46 <= cdEnd; e++) {
      if (view.getUint32(ptr, true) !== 0x02014b50) break;
      const compression = view.getUint16(ptr + 10, true);
      const compressedSize = view.getUint32(ptr + 20, true);
      const fileNameLen = view.getUint16(ptr + 28, true);
      const extraLen = view.getUint16(ptr + 30, true);
      const commentLen = view.getUint16(ptr + 32, true);
      const localHeaderOffset = view.getUint32(ptr + 42, true);
      const entryName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + fileNameLen));

      if (
        isTargetEntry(entryName) &&
        localHeaderOffset + 30 <= bytes.length &&
        view.getUint32(localHeaderOffset, true) === 0x04034b50
      ) {
        const localNameLen = view.getUint16(localHeaderOffset + 26, true);
        const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
        const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
        const dataEnd = dataStart + compressedSize;
        if (dataEnd <= bytes.length) {
          await decompressEntryIfTarget(
            entryName,
            compression,
            bytes.subarray(dataStart, dataEnd)
          );
        }
      }

      ptr += 46 + fileNameLen + extraLen + commentLen;
    }
  }

  // 2. Fallback: Walk ZIP Local File Headers (PK\x03\x04 = 0x04034b50) if Central Directory produced no entries
  if (entries.size === 0) {
    let offset = 0;
    while (offset + 30 <= bytes.length) {
      const sig = view.getUint32(offset, true);
      if (sig !== 0x04034b50) {
        break;
      }
      const compression = view.getUint16(offset + 8, true);
      const compressedSize = view.getUint32(offset + 18, true);
      const fileNameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const nameBytes = bytes.subarray(offset + 30, offset + 30 + fileNameLen);
      const entryName = decoder.decode(nameBytes);
      const dataStart = offset + 30 + fileNameLen + extraLen;
      const dataEnd = dataStart + compressedSize;
      if (compressedSize === 0 || dataEnd > bytes.length) break;

      await decompressEntryIfTarget(entryName, compression, bytes.subarray(dataStart, dataEnd));
      offset = dataEnd;
    }
  }

  const sharedStrings: string[] = [];
  const sharedBytes = entries.get('xl/sharedStrings.xml');
  if (sharedBytes) {
    const xml = decoder.decode(sharedBytes);
    const siMatches = xml.match(/<si\b[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const parts: string[] = [];
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRegex.exec(si)) !== null) {
        parts.push(tMatch[1]);
      }
      sharedStrings.push(decodeXmlEntities(parts.join('')));
    }
  }

  const sheetTexts: string[] = [];
  const sortedSheets = Array.from(entries.keys())
    .filter((k) => k.startsWith('xl/worksheets/sheet') && k.endsWith('.xml'))
    .sort(compareXlsxSheetPaths);

  for (const sheetKey of sortedSheets) {
    const sheetBytes = entries.get(sheetKey);
    if (!sheetBytes) continue;
    const xml = decoder.decode(sheetBytes);
    const lines = parseXlsxSheetXmlRows(xml, sharedStrings);
    if (lines.length > 0) {
      sheetTexts.push(`--- Sheet (${sheetKey.replace('xl/worksheets/', '')}) ---\n${lines.join('\n')}`);
    }
  }

  return sheetTexts.join('\n\n');
}

async function downsampleCatalogImageToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const maxDim = 1600;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas context unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
      resolve(dataUrl.split(',')[1] || dataUrl);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
}

export async function prepareCatalogFileForAiExtraction(
  file: File,
  onStatus?: (msg: string) => void
): Promise<{
  content: string;
  isBase64: boolean;
  mimeType: string;
  fileName: string;
  extractedPlainTextPreview?: string;
}> {
  const lowerName = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|bmp)$/i.test(lowerName)) {
    onStatus?.(`Optimizing image "${file.name}" for AI vision scan...`);
    const b64 = await downsampleCatalogImageToBase64(file);
    return {
      content: b64,
      isBase64: true,
      mimeType: 'image/jpeg',
      fileName: file.name
    };
  }

  if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
    onStatus?.(`Encoding PDF "${file.name}" for multimodal inspection...`);
    const b64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        resolve(res.includes(',') ? res.split(',')[1] : res);
      };
      reader.onerror = (e) => reject(e);
      reader.readAsDataURL(file);
    });
    return {
      content: b64,
      isBase64: true,
      mimeType: 'application/pdf',
      fileName: file.name
    };
  }

  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lowerName.endsWith('.docx')
  ) {
    onStatus?.(`Extracting specification tables & text from Word document "${file.name}"...`);
    const arrayBuffer = await file.arrayBuffer();
    const mammothMod = await import('mammoth');
    const mammoth = (mammothMod as any).default || mammothMod;
    const rawRes = await mammoth.extractRawText({ arrayBuffer });
    const text = String(rawRes?.value || '').trim();
    return {
      content: text || `Word Document: ${file.name}`,
      isBase64: false,
      mimeType: 'text/plain',
      fileName: file.name,
      extractedPlainTextPreview: text
    };
  }

  if (
    lowerName.endsWith('.xlsx') ||
    mime === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    onStatus?.(`Parsing Excel workbook "${file.name}"...`);
    const arrayBuffer = await file.arrayBuffer();
    const extractedSheetText = await extractTextFromXlsxBuffer(arrayBuffer);
    if (extractedSheetText.trim()) {
      return {
        content: extractedSheetText,
        isBase64: false,
        mimeType: 'text/plain',
        fileName: file.name,
        extractedPlainTextPreview: extractedSheetText
      };
    }
    throw new Error(
      `Could not extract readable worksheet cells from "${file.name}". Please ensure the workbook is not password-protected or paste the rows directly.`
    );
  }

  // Fallback for .csv, .tsv, .txt, .xls
  onStatus?.(`Reading "${file.name}"...`);
  const textContent = await file.text();
  return {
    content: textContent,
    isBase64: false,
    mimeType: 'text/plain',
    fileName: file.name,
    extractedPlainTextPreview: textContent
  };
}

function normalizeExtractedCatalogBatch(
  raw: any,
  modelUsed?: string
): ExtractedCatalogBatchResult {
  const rawList: any[] = Array.isArray(raw?.products)
    ? raw.products
    : Array.isArray(raw?.line_items)
    ? raw.line_items
    : Array.isArray(raw)
    ? raw
    : [];

  const detectedCurrency = String(raw?.currency || 'AED').toUpperCase().trim() || 'AED';

  const products: ExtractedCatalogProductItem[] = rawList
    .map((item: any): ExtractedCatalogProductItem | null => {
      if (!item || typeof item !== 'object') return null;
      const name = String(item.name || item.item_name || item.description || '').trim();
      if (!name) return null;

      const rawAttrs: any[] = Array.isArray(item.attributes) ? item.attributes : [];
      const initialBrand = String(item.brand_make || item.brand || item.make || '').trim();
      const initialModel = String(item.model_part_no || item.model || '').trim();
      const initialOrigin = String(item.country_of_origin || item.origin || '').trim();
      const initialAvailability = normalizeLeadTime(item.availability || item.default_availability || '');
      const initialHsCode = String(item.hs_code || '').trim();

      const { attributes: cleanAttrs, rescuedFields } = cleanProductAttributesWithRescuedFields(
        rawAttrs,
        {
          brand_make: initialBrand,
          model_part_no: initialModel,
          country_of_origin: initialOrigin,
          availability: initialAvailability,
          hs_code: initialHsCode
        }
      );

      const rawSubs: any[] =
        Array.isArray(item.sub_components) && item.sub_components.length > 0
          ? item.sub_components
          : Array.isArray(item.included_items)
          ? item.included_items
          : [];
      const cleanSubs: ExtractedCatalogSubComponent[] = rawSubs
        .map((sub: any) => {
          const subName = String(sub?.item_name || sub?.name || sub?.description || '').trim();
          if (!subName) return null;
          const subBrandInit = String(sub?.brand_make || '').trim();
          const subModelInit = String(sub?.model_part_no || '').trim();
          const { attributes: subCleanAttrs, rescuedFields: subRescued } =
            cleanProductAttributesWithRescuedFields(
              Array.isArray(sub?.attributes) ? sub.attributes : [],
              {
                brand_make: subBrandInit,
                model_part_no: subModelInit
              }
            );
          const rawSubQtyMode = String(sub?.qty_mode || '').trim().toLowerCase();
          const qtyMode: 'per_unit' | 'fixed' | undefined =
            rawSubQtyMode === 'per_unit' || sub?.is_per_unit === true
              ? 'per_unit'
              : rawSubQtyMode === 'fixed' || sub?.is_per_unit === false
              ? 'fixed'
              : undefined;
          return {
            item_name: subName,
            quantity: Number(sub?.quantity) > 0 ? Number(sub.quantity) : 1,
            ...(qtyMode ? { qty_mode: qtyMode } : {}),
            unit: normalizeCatalogUnit(sub?.unit || 'Nos'),
            description: String(sub?.description || sub?.technical_Highlight || '').trim() || undefined,
            brand_make: subRescued.brand_make || undefined,
            model_part_no: subRescued.model_part_no || undefined,
            unit_price: Number(sub?.unit_price) >= 0 ? Number(sub?.unit_price) : 0,
            cost_price: Number(sub?.cost_price) >= 0 ? Number(sub?.cost_price) : undefined,
            is_included_accessory: sub?.is_included_accessory !== false,
            attributes: subCleanAttrs.length > 0 ? subCleanAttrs : undefined
          };
        })
        .filter(Boolean) as ExtractedCatalogSubComponent[];

      const unitPriceNum = Number(
        String(item.unit_price ?? item.unit_price_aed ?? 0).replace(/,/g, '')
      );
      const costPriceNum = Number(
        String(item.cost_price ?? item.cogs_amount ?? 0).replace(/,/g, '')
      );

      const rawVarLabel = String(item.variant_label || '').trim();
      const formattedVarLabel = rawVarLabel ? formatSiTechnicalValue(rawVarLabel) : undefined;
      const rawDesc = String(item.description || '').trim();
      const cleanDesc =
        rawDesc && rawDesc.toLowerCase() !== name.toLowerCase() ? rawDesc : '';

      return {
        name,
        sku: String(item.sku || '').trim() || undefined,
        category: String(item.category || item.product_type || 'General Equipment').trim(),
        brand_make: rescuedFields.brand_make || undefined,
        model_part_no: rescuedFields.model_part_no || undefined,
        country_of_origin: rescuedFields.country_of_origin || undefined,
        hs_code: rescuedFields.hs_code || undefined,
        unit: normalizeCatalogUnit(item.unit || (cleanSubs.length > 0 ? 'Set' : 'Nos')),
        cost_price: !isNaN(costPriceNum) && costPriceNum > 0 ? costPriceNum : undefined,
        unit_price: !isNaN(unitPriceNum) && unitPriceNum >= 0 ? unitPriceNum : 0,
        currency: String(item.currency || detectedCurrency).toUpperCase().trim() || detectedCurrency,
        availability: rescuedFields.availability || undefined,
        description: cleanDesc,
        attributes: cleanAttrs,
        is_composite_set: Boolean(item.is_composite_set || cleanSubs.length > 0),
        ...((item.scale_sub_components_with_parent ?? item.auto_scale_qty) !== undefined
          ? {
              scale_sub_components_with_parent: Boolean(
                item.scale_sub_components_with_parent ?? item.auto_scale_qty
              )
            }
          : {}),
        sub_components: cleanSubs.length > 0 ? cleanSubs : undefined,
        family_group_name: String(item.family_group_name || item.product_family || '').trim() || undefined,
        variant_label: formattedVarLabel
      };
    })
    .filter(Boolean) as ExtractedCatalogProductItem[];

  return {
    currency: detectedCurrency,
    detected_document_type: String(raw?.detected_document_type || 'Catalog Extraction'),
    products,
    _ai_model_used: modelUsed || raw?._ai_model_used
  };
}

/**
 * Extracts structured catalog products (including variant family grouping, canonical attributes, and BOM sub-components)
 * from an uploaded file or raw pasted text/Excel rows using the Gemini 4 / 3.8 / 3.6 Auto-Cascade with server-side fallback.
 */
export async function extractCatalogProductsWithAI(params: {
  apiKey?: string;
  content: string;
  isBase64: boolean;
  mimeType: string;
  fileName: string;
  existingCategories?: string[];
  existingParentFamilies?: CatalogParentFamilyHint[];
  workspaceCatalogGuidelines?: string;
  signal?: AbortSignal;
  preferredModel?: string;
  onStatusUpdate?: (status: string) => void;
  scanMode?: 'fast' | 'deep';
}): Promise<ExtractedCatalogBatchResult> {
  const {
    content,
    isBase64,
    mimeType,
    fileName,
    existingCategories = [],
    existingParentFamilies = [],
    workspaceCatalogGuidelines = '',
    signal,
    preferredModel = 'auto',
    onStatusUpdate,
    scanMode = 'fast'
  } = params;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const resolvedKey =
    (params.apiKey && params.apiKey.trim()) ||
    (typeof window !== 'undefined' ? localStorage.getItem('omni_user_gemini_api_key')?.trim() : '') ||
    '';

  const scanLabel = scanMode === 'deep' ? 'Deep Scan' : 'Fast Scan';
  const modelLabel =
    preferredModel && preferredModel !== 'auto' ? preferredModel : 'server AI extraction engine';
  onStatusUpdate?.(`Extracting catalog specs with ${modelLabel} (${scanLabel})...`);

  const { getFirebaseAuthHeaders } = await import('./firebaseAuthHeaders');
  const authHeaders = await getFirebaseAuthHeaders();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...authHeaders,
  };
  if (resolvedKey) {
    headers['x-user-gemini-api-key'] = resolvedKey;
  }
  const serverRes = await fetch('/api/gemini/extract-catalog-products', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      fileName,
      mimeType,
      content: isBase64 && content.includes(',') ? content.split(',')[1] : content,
      isBase64,
      existingCategories,
      existingParentFamilies,
      workspaceCatalogGuidelines,
      preferredModel,
      scanMode
    }),
    signal
  });

  if (!serverRes.ok) {
    let errPayload: any = null;
    try {
      errPayload = await serverRes.json();
    } catch {
      // ignore
    }
    throw new Error(
      errPayload?.error ||
        `AI Catalog extraction failed (${serverRes.status}). Please verify your Gemini API configuration.`
    );
  }

  const serverData = await serverRes.json();
  return normalizeExtractedCatalogBatch(serverData, serverData?._ai_model_used || 'server-cascade');
}

export interface CompanyScanAttachmentInput {
  fileName: string;
  mimeType: string;
  content: string;
  isBase64: boolean;
}

/** Max parts sent in one company scan request (e.g. front + back business card + optional text note). */
export const MAX_COMPANY_SCAN_ATTACHMENTS = 3;

/**
 * Client-side base64 payload ceiling (~3.8 MB) to stay safely under Vercel's 4.5 MB
 * serverless function request body limit after JSON serialization and headers.
 */
export const MAX_COMPANY_SCAN_BASE64_BYTES = Math.floor(3.8 * 1024 * 1024);

/**
 * Validates the combined base64 payload size across company scan attachments before POSTing.
 * Throws a clear, actionable error if the combined base64 payload exceeds 3.8 MB.
 */
export function validateCompanyScanPayloadBudget(
  attachments: CompanyScanAttachmentInput[]
): { totalBase64Bytes: number } {
  let totalBase64Bytes = 0;
  for (const att of attachments) {
    if (!att || !att.isBase64 || typeof att.content !== 'string') continue;
    const rawB64 = att.content.includes(',') ? att.content.split(',')[1] : att.content;
    totalBase64Bytes += rawB64.length;
  }

  if (totalBase64Bytes > MAX_COMPANY_SCAN_BASE64_BYTES) {
    const actualMb = (totalBase64Bytes / (1024 * 1024)).toFixed(2);
    throw new Error(
      `Combined scan payload is too large (${actualMb} MB encoded; maximum allowed is 3.80 MB). Please upload a smaller PDF (under ~2.8 MB) or take a clear screenshot/photo of the page instead.`
    );
  }

  return { totalBase64Bytes };
}

/**
 * Scans 1-3 company source attachments (business card front/back, UAE trade license,
 * VAT/TRN certificate, letterhead, or pasted email signature) via `POST /api/gemini/extract-enquiry`
 * using `mode: 'company_scan'`, and returns a normalized `NormalizedCompanyScanResult`.
 */
export async function scanCompanyWithAI(params: {
  files?: File[];
  rawText?: string;
  attachments?: CompanyScanAttachmentInput[];
  industryOptions?: string[];
  apiKey?: string;
  preferredModel?: string;
  scanMode?: 'fast' | 'deep';
  signal?: AbortSignal;
  onStatusUpdate?: (status: string) => void;
}): Promise<NormalizedCompanyScanResult> {
  const {
    files = [],
    rawText = '',
    attachments: providedAttachments = [],
    industryOptions = [],
    signal,
    preferredModel = 'auto',
    scanMode = 'fast',
    onStatusUpdate,
  } = params;

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const preparedAttachments: CompanyScanAttachmentInput[] = [];

  // 1. Include any pre-prepared attachments
  for (const att of providedAttachments) {
    if (preparedAttachments.length >= MAX_COMPANY_SCAN_ATTACHMENTS) break;
    if (!att || typeof att.content !== 'string' || !att.content.trim()) continue;
    preparedAttachments.push({
      fileName: att.fileName || `Attachment_${preparedAttachments.length + 1}`,
      mimeType: att.mimeType || (att.isBase64 ? 'image/jpeg' : 'text/plain'),
      content:
        att.isBase64 && att.content.includes(',') ? att.content.split(',')[1] : att.content,
      isBase64: Boolean(att.isBase64),
    });
  }

  // 2. Prepare uploaded File objects using existing multimodal file optimizer
  for (const file of files) {
    if (preparedAttachments.length >= MAX_COMPANY_SCAN_ATTACHMENTS) break;
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const prepared = await prepareCatalogFileForAiExtraction(file, onStatusUpdate);
    preparedAttachments.push({
      fileName: prepared.fileName,
      mimeType: prepared.mimeType,
      content:
        prepared.isBase64 && prepared.content.includes(',')
          ? prepared.content.split(',')[1]
          : prepared.content,
      isBase64: prepared.isBase64,
    });
  }

  // 3. Append optional pasted email signature / card note text if within 3-part cap
  const trimmedText = rawText.trim();
  if (trimmedText && preparedAttachments.length < MAX_COMPANY_SCAN_ATTACHMENTS) {
    preparedAttachments.push({
      fileName: 'pasted_signature_or_notes.txt',
      mimeType: 'text/plain',
      content: trimmedText,
      isBase64: false,
    });
  }

  if (preparedAttachments.length === 0) {
    throw new Error(
      'Please upload a business card, trade license, TRN certificate, or paste an email signature to scan.'
    );
  }

  // Enforce client-side 3.8 MB base64 budget BEFORE sending request over the network
  validateCompanyScanPayloadBudget(preparedAttachments);

  const resolvedKey =
    (params.apiKey && params.apiKey.trim()) ||
    (typeof window !== 'undefined' ? localStorage.getItem('omni_user_gemini_api_key')?.trim() : '') ||
    '';

  const scanLabel = scanMode === 'deep' ? 'Deep Scan' : 'Fast Scan';
  const modelLabel =
    preferredModel && preferredModel !== 'auto' ? preferredModel : 'AI company scanner';
  onStatusUpdate?.(`Scanning company details with ${modelLabel} (${scanLabel})...`);

  const { getFirebaseAuthHeaders } = await import('./firebaseAuthHeaders');
  const authHeaders = await getFirebaseAuthHeaders();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...authHeaders,
  };
  if (resolvedKey) {
    headers['x-user-gemini-api-key'] = resolvedKey;
  }

  const serverRes = await fetch('/api/gemini/extract-enquiry', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      mode: 'company_scan',
      attachments: preparedAttachments,
      industryOptions,
      preferredModel,
      scanMode,
    }),
    signal,
  });

  if (!serverRes.ok) {
    let errPayload: any = null;
    try {
      errPayload = await serverRes.json();
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(
      errPayload?.error ||
        `AI company scan failed (${serverRes.status}). Please verify your Gemini API configuration.`
    );
  }

  const serverData = await serverRes.json();
  return normalizeCompanyScanResult(
    {
      ...serverData,
      _ai_model_used: serverData?._ai_model_used || 'server-cascade',
    },
    industryOptions
  );
}



