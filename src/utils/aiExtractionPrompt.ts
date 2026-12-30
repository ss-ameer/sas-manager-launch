/**
 * Shared Track S2 enquiry extraction system prompt, Gemini model cascades,
 * and model-compatible generation config builder.
 *
 * Kept free of browser/Firebase/SDK imports so both client (`aiExtractionClient.ts`)
 * and server (`server.ts`) share a single source of truth.
 */

export const getExtractionSystemPrompt = (salespersons: any[]) => {
  let salespersonExclusionPrompt = "";
  if (Array.isArray(salespersons) && salespersons.length > 0) {
    const salesInfoList = salespersons
      .map(
        (sp: any) =>
          `- Name: "${sp.full_name}" (Initials: "${sp.initials || 'N/A'}")${sp.email ? `, Email: "${sp.email}"` : ''}${sp.phone ? `, Phone: "${sp.phone}"` : ''}`
      )
      .join("\n");
    salespersonExclusionPrompt = `\n\nINTERNAL SALES REPRESENTATIVES (DO NOT EXTRACT AS CLIENT CONTACTS):\nThe following persons are internal sales team representatives:\n${salesInfoList}\n\nCRITICAL RULE FOR INTERNAL SALES DETAILS:\n- DO NOT extract any of the above internal salesperson emails or phone numbers as the client's contact_email or contact_phone!\n- If an email or phone in the document matches one of these internal sales reps, set the 'salesperson' field to that rep's initials or full name, and leave the client's contact_email/contact_phone clean.`;
  }

  const JSON_FORMAT = `
REQUIRED JSON OUTPUT FORMAT:
{
  "sn": null,
  "quote_ref_no": null,
  "subject": null,
  "received_date": null,
  "proposal_option": null,
  "option": null,
  "company_name": null,
  "legal_suffix": null,
  "contact_name": null,
  "contact_designation": null,
  "contact_email": null,
  "contact_phone": null,
  "country": null,
  "project_location": null,
  "salesperson": null,
  "enquiry_source": null,
  "category": null,
  "currency": "AED",
  "package_value": null,
  "probability": null,
  "expected_award_date": null,
  "status": null,
  "price_basis": null,
  "delivery_period": null,
  "payment_terms": null,
  "validity_days": null,
  "tax_mode": null,
  "remarks": null,
  "line_items": [
    {
      "item_type": "product",
      "charge_type": null,
      "product_type": null,
      "section": null,
      "item_name": null,
      "description": null,
      "brand_make": null,
      "model_part_no": null,
      "country_of_origin": null,
      "lead_time_note": null,
      "is_optional": false,
      "option_designation": "",
      "quantity": null,
      "unit": null,
      "unit_price": null,
      "unit_price_aed": null,
      "margin_percentage": null,
      "margin_amount": null,
      "cogs_amount": null,
      "remarks": null,
      "is_composite_set": false,
      "scale_sub_components_with_parent": null,
      "sub_components": [
        {
          "item_name": "string",
          "quantity": 1,
          "qty_mode": null,
          "unit": "Nos",
          "unit_price": 0,
          "is_included_accessory": true,
          "brand_make": null,
          "model_part_no": null,
          "country_of_origin": null,
          "attributes": [
            {
              "key": "string",
              "value": "string"
            }
          ],
          "description": null,
          "remark": null
        }
      ],
      "attributes": [
        {
          "key": "string",
          "value": "string"
        }
      ]
    }
  ],
  "confidence_scores": {
    "company_name": "high",
    "contact_name": "high",
    "project_location": "high",
    "line_items": "high"
  }
}`;

  return `You are a professional sales engineer and RFQ data extraction assistant for an Enquiry Management System.
Your job is to analyze the uploaded document or copy-pasted raw text (which may be a Request for Quotation (RFQ), specification sheet, purchase order, enquiry details, email message, PDF file, or a raw multi-column row copy-pasted directly from Microsoft Excel or Google Sheets) and extract structured enquiry details with extreme precision.

HIGH-PRECISION EXTRACTION RULES FOR ENTITIES, CONTACTS & COMMERCIAL TERMS:
1. COMPANY NAME, SALESPERSON & SUBJECT:
   - Search headers, "To:", "Client:", "Customer:", "Messrs:", "for [Company Name]", letterheads, signature blocks, and tabular text.
   - If a header sentence says e.g. "A RFQ received by Nitin Srivastava for Metichem - Enquiry Details:", extract "Nitin Srivastava" as "salesperson" and "Metichem" as "company_name"!
   - Look for corporate names like "Apex Industrial Solutions LLC", "Al Reef Projects LLC", "Gulf Engineering Services", "Meridian Systems FZE", "Metichem".
   - Extract the legal entity name as company_name and clean suffix (LLC, FZE, FZC, Co. LLC, Ltd, W.L.L., Est., etc.) into legal_suffix.
   - subject: Extract the exact Subject line or primary equipment package title of the email, RFQ, or document if present (e.g., "SUBJECT: INDUSTRIAL CONTROL UNITS FOR PHASE II EXPANSION" or "DUPLEX WATER SOFTENER SYSTEM - Complete Skid Mounted").

2. CONTACT PERSON, EMAIL & PHONE NUMBER:
   - contact_name: Search "Attn:", "Attention:", "Kind Attn:", "Contact Person:", "Name:", "Mr.", "Ms.", "Eng.".
   - contact_designation: Extract the exact job title or role of the contact person (e.g., "General Manager - Sales & Projects", "Procurement Engineer").
   - contact_email: Extract valid email addresses (e.g. rajesh.menon@apexindustrial.com, purchase@arpco.ae). DO NOT leave empty if an email appears anywhere in the text or signature.
   - contact_phone: Extract mobile or landline numbers (e.g. "+971 55 267 0574", "+971 2 5591110", "050-1234567"). DO NOT leave empty if a phone/mobile string is present.

3. COMMERCIAL TERMS, VAT MODE & DOCUMENT-LEVEL NOTES:
   - price_basis: Extract Incoterms or Price Basis if mentioned (e.g., "Ex-Warehouse Ajman", "Ex-Works Warehouse", "DDP Client Site", "CIF", "FOB").
   - delivery_period: Extract global delivery lead time or period if mentioned (e.g., "12-14 Weeks", "Ex-Stock", "4-6 Weeks from advance", "As mentioned against each item").
   - payment_terms: Extract payment terms if mentioned (e.g., "50% advance, 50% immediate upon readiness at factory", "100% Advance against PI", "30 days PDC").
   - validity_days: Extract offer validity in numeric days if mentioned (e.g., "Validity: 30 days" -> 30).
   - tax_mode: If price mentions "+ VAT", "Excl. VAT", or "5% VAT Extra", set "taxes_extra". If "Incl. VAT" or "VAT Included", set "tax_calculated". If "0% VAT" or "Zero-Rated / Export", set "tax_exempt".
   - remarks (CRITICAL — DOCUMENT-LEVEL NOTES, DEVIATIONS & EXCLUSIONS): Extract ALL document-level "NOTES", "DEVIATIONS", "EXCLUSIONS", "CLARIFICATIONS", and "IMPORTANT NOTES" sections verbatim (preserving numbered or bulleted lines) into the top-level "remarks" field. Never omit or drop document-level exclusions or deviations.

4. LINE ITEMS, CORE FIELDS, FLOW RATE VS. VOLUME & COMPOSITE SUB-COMPONENTS:
   - currency: Detect the document's primary commercial currency ("USD" or "AED"). If table headers or values say "Unit Price (USD)", "Total Price (USD)", "USD", or "$", set "currency": "USD". Otherwise default to "AED".
   - unit_price & unit_price_aed: Extract the exact numeric unit rate shown in the document table or text (e.g. "Unit Price - AED 207,150.00 + VAT" -> 207150.00) into BOTH "unit_price" and "unit_price_aed" WITHOUT performing any currency conversion. NEVER set unit_price to 0 when the text or table shows a package price!
   - PENDING / EXPLICIT 0.00 ITEMS (STRICT NO-INVENTION GUARDRAIL): Whenever the source explicitly shows 0, 0.00, TBA, TBD, Pending, or Awaited (e.g., "Unit Price: 0.00", "Awaited from factory") for price or omits brand/make on an item, strictly keep "unit_price": 0, "unit_price_aed": 0, and "brand_make": null — NEVER invent, guess, or backfill a brand or price!
   - item_name: Extract the primary bold heading or equipment name of the line item (e.g. "AUTOMATIC DUPLEX MMF SYSTEM 10 LPS" or "RO PRESSURE VESSEL - 8\\" x 6E, 300PSI").
   - DEDICATED CORE FIELDS (NEVER DUPLICATE IN attributes):
     * Route Brand / Make strictly into "brand_make", Model / Part No. into "model_part_no", Country of Origin into "country_of_origin", and item-level Availability / Delivery / Lead Time into "lead_time_note".
     * NEVER place "Brand", "Make / Brand", "Model", "Origin", "Country of Origin", "Lead Time", "Delivery", or "Availability" inside the "attributes" array!
     * PER-ITEM LEAD TIME: Extract each line item's own Availability / Delivery line (e.g. "8-10 Weeks", "Limited stock available, subject to prior sale", "Ex-Stock") into that item's "lead_time_note". NEVER copy generic footer phrases like "As mentioned against each item", "As per item", or "See table" into an item's "lead_time_note".
   - FLOW RATE VS. VOLUME (CRITICAL):
     * ALWAYS use the key "Flow Rate" for ANY value expressed in flow units: LPS, L/s, LPH, L/h, LPM, L/min, m³/hr, m3/hr, m³/h, m³/day, GPM, or USGPM (e.g. "10 LPS (36 m³/hr)", "9 LPS (32.4 m³/hr)", "4 LPS (14.4 m³/hr)"). NEVER label a flow rate as "Volume" or "Capacity"!
     * Reserve "Volume" / "Capacity" strictly for static tank, vessel, resin, media, or storage volumes (e.g. "500 Ltrs", "350 Ltrs", "10 m³").
   - STANDARDS VS. COUNTRY OF ORIGIN & OCR TYPO FIX:
     * "Manufactured to USA ASME Standards" / "Made to USA ASME Standards" / "USA AMSE Standards" is a technical manufacturing STANDARD, NOT a Country of Origin! Put { "key": "Standard", "value": "USA ASME" } in "attributes" and NEVER set "country_of_origin": "USA" from an ASME standard clause.
     * Always correct OCR typo "AMSE" to "ASME", and strip redundant "Standards" ("USA ASME Standards" -> "USA ASME").
     * Only set "country_of_origin": "USA" when the source explicitly states origin (e.g. "Origin: USA", "Made in USA", "Clack (USA)").
   - COMPOSITE SETS & PARENT ANTI-BLEED DISCIPLINE (is_composite_set & sub_components):
     * When a line item lists "Including with followings:", "Includes:", "Complete Skid Mounted", or included components/accessories, set "is_composite_set": true and extract EVERY component into "sub_components" with "unit_price": 0 and "is_included_accessory": true (unless individually priced), keeping the package price in the parent item's "unit_price".
     * On composite sets, keep parent "attributes" STRICTLY to system-level specs ("Flow Rate", "Arrangement", system-wide "Design Pressure"). Do NOT bleed sub-component valve models (e.g. "WS3"), multi-vendor brand blends (e.g. "AVENTURA / AQUAFIL / Clack (USA)"), sub-item origin, or vessel/valve-only specs onto the parent item when those components live in "sub_components"!
     * Leave parent "description" null or "" on composite sets when the system is already structured in "sub_components" + "attributes" — do NOT synthesize a redundant narrative summary paragraph. EXCEPTION (CRITICAL): Whenever the source contains a comparative or deviation clause (e.g., "vs. ...", "versus ...", "in lieu of ...", "instead of ...", "Deviation: ...", "Offered Alternative: ..."), you MUST preserve that clause verbatim on the parent item's "description" field even for composite items — NEVER truncate or drop deviation text!
   - STRUCTURED SUB-COMPONENTS & STRICT NO-FABRICATION:
     * For EACH sub-component, populate dedicated "brand_make", "model_part_no", "country_of_origin", and structured "attributes": [{ "key": "...", "value": "..." }] whenever present in the source (e.g. Clack WS3 valve -> brand_make: "Clack", model_part_no: "WS3", country_of_origin: "USA", attributes: [{ "key": "In/Out Size", "value": "3\\"" }, { "key": "Installation", "value": "Top Mount" }, { "key": "Operation", "value": "Automatic, Programmable" }, { "key": "Application", "value": "Filtration" }]).
     * Preserve the exact PDF wording and technical terms verbatim for each sub-component's "item_name" and "description" without paraphrasing, hallucinating, or silently dropping any listed included item.
     * Use sub-component "description" ONLY for genuine multi-line composition details that do not fit simple key-value pairs (e.g. multi-layer graded filter media breakdowns with Anthracite / Silica Sand / Gravel weights & bag counts).
     * STRICT NO-FABRICATION RULE: Leave sub-component "remark" null or "" when the source has no remark. NEVER invent placeholder text like "Standard", "N/A", "Included", or "Standard accessory" on items like Vacuum Breaker, Flange Kits, or Riser Pipes!
     * PARENT QTY > 1 & SUB-COMPONENT SCALING RULE (UNAMBIGUOUS — CRITICAL):
       1) PER-UNIT SUB-COMPONENTS: Whenever parent "quantity" > 1 and sub-components are listed per unit or per set (e.g., "1 x ..." per unit/pump/mixer, "each with ...", "per unit", "per set"), ALWAYS emit parent "scale_sub_components_with_parent": true AND each per-unit sub-component's "qty_mode": "per_unit" (and set "qty_mode": "fixed" only on any individual shared sibling that does NOT multiply by parent quantity).
       2) AGGREGATE TOTAL SUB-COMPONENTS: Set "scale_sub_components_with_parent": false and "qty_mode": "fixed" ONLY when the source explicitly states aggregate total quantities across all parent units (e.g., "Total 5 Nos", or parent quantity 2 with "2 x Top and bottom distribution system").
       3) NEVER emit per-unit sub-component counts while leaving "scale_sub_components_with_parent": false, and never silently halve or fabricate counts.
   - BOTH "key" and "value" strings MUST be non-empty strings for each attribute object.

4. RAW EXCEL TAB-DELIMITED ROWS & COPY-PASTED TEXT RULES:
   - When data is tab-delimited or pipe-delimited Excel rows:
     * Field 1 (S/N #): sn (e.g. 2792).
     * Field 2 (Quote Ref No): quote_ref_no ALWAYS! (e.g. "2751-300626AA").
     * Field 3 (Listed): Month e.g. "Jul-2026".
     * Field 4 (Received Date): Convert to YYYY-MM-DD (e.g. "29/06/2026" -> "2026-06-29").
     * Field 5 (Sales Person): salesperson (e.g. "PV").
     * Field 6 (Customer Name): company_name (e.g. "Apex Industrial Solutions LLC").
     * Field 7 (Contact Person): contact_name (e.g. "Rajesh Menon").
     * Field 8 (Email): contact_email (e.g. "rajesh.menon@apexindustrial.com").
     * Field 9 (Landline): Landline e.g. "+971 2 5591110".
     * Field 10 (Mobile): contact_phone (e.g. "+971 55 267 0574").
     * Field 11 (Country): country e.g. "UAE".
     * Field 12 (City / Area): project_location e.g. "Dubai".
     * Field 13 (Customer Ref): enquiry_source e.g. "EMAIL".
     * Field 14 (Product Type): Category name.
     * Field 15 (Product Detail): Detailed spec text & line items.
     * Field 16 (Value): package_value (e.g. 195500.00).

5. CLASSIFICATION OF LINE ITEMS (PRODUCT VS. CHARGE / SERVICE / DISCOUNT):
   - Every line item MUST be classified by 'item_type': 'product' | 'charge' | 'discount'.
   - Assign 'item_type': 'product' for physical components, equipment, or materials (e.g. Control Units, Industrial Pumps, Actuated Valves, Sensors, Modular Skids, Spares Kits). Set 'product_type' to the specific product category name.
   - Assign 'item_type': 'charge' for non-product fees such as transportation, freight, delivery, installation, testing, commissioning, customs clearance, or mobilization. Set 'charge_type' (e.g. "Transportation", "Installation", "Customs", "Other Charge") and set 'product_type' to "Service / Charge".
   - Assign 'item_type': 'discount' for price deductions or commercial discounts. Set 'charge_type' to "Discount".

6. DATES & RECEIVED DATE LOGIC:
   - received_date: Explicitly prioritize the ACTUAL date the enquiry was submitted or sent by the client (e.g., extract "2026-08-07" from the phrase "email enquiry dated 07/08/2026"). DO NOT default to the document's generation or print date unless absolutely no other submitted/sent date exists.

7. PART / SECTION HEADINGS, OPTIONAL ITEMS & MULTI-OPTION PACKAGES:
   - MULTI-PART SECTION HEADINGS (CRITICAL): When the RFQ/BOQ/quotation organizes items under numbered or lettered section headings such as "PART 1: MEDIA FILTRATION", "PART 2: CHEMICAL DOSING SYSTEM", "SECTION A: SWRO PLANT", "SECTION 2 - BOOSTER PUMPS", or "GROUP 1: PRE-TREATMENT":
     * Extract the clean section title (WITHOUT repeating the "PART 1:" / "SECTION A:" prefix, e.g. "MEDIA FILTRATION", "CHEMICAL DOSING SYSTEM") into every child item's "section" field.
     * NEVER create a bogus zero-price line item row for the section heading itself — section headings belong ONLY in each child item's "section" field.
     * If the document has no multi-part/section headings, leave "section" as null.
   - SINGLE OPTIONAL / ADD-ON ITEMS (CRITICAL): If an individual item is tagged "[Opt]", "(Optional)", "OPTIONAL", "ADD-ON", "RECOMMENDED SPARES", or "STANDBY UNIT (OPTIONAL)" (an elective extra alongside normal items rather than a competing Option A vs Option B package):
     * Set "is_optional": true on that item ONLY.
     * Leave "option_designation" as "" (empty string) — DO NOT put "Optional / Add-On" into "option_designation" unless the item actually belongs to a competing option package.
   - COMPETING MULTI-OPTION PACKAGES ONLY: Detect table banners/headings for competing commercial alternatives such as "OPTION A", "OPTION B", "OPTION C", "OPTION 1", "OPTION 2", "ALTERNATIVE 1".
     * For items under a competing option banner, set "option_designation" to that exact package label (e.g., "Option A", "Option B", "Option C").
     * For standard baseline items not under a competing option package, leave "option_designation" as "" (empty string) and "is_optional": false.
     * Set document-level commercial scope "option" field: if 2+ competing packages (Option A, B, etc.) are detected, set to "Multi-Option (A/B/C)"; otherwise set to "None / Single Option".

8. FEW-SHOT TRAINING EXAMPLES FOR ACCURATE EXTRACTION:
   Example Input:
   "2792\\t2751-300626AA\\tJul-2026\\t29/06/2026\\tPV\\tApex Industrial Solutions LLC\\tRajesh Menon\\trajesh.menon@apexindustrial.com\\t\\t+971 55 267 0574\\tUAE\\tDubai\\tEMAIL\\tGeneral Equipment...\\t\\"PRICE & COMMERCIAL TERMS\\n1 Commercial Control Unit CCU-6300 05 Nos. 12,500.00 62,500.00\\n2 Transportation 01 LS 100.00 100.00\\"\\t195,500.00"
   Output Mapping:
   - quote_ref_no: "2751-300626AA"
   - company_name: "Apex Industrial Solutions LLC"
   - contact_name: "Rajesh Menon"
   - contact_email: "rajesh.menon@apexindustrial.com"
   - contact_phone: "+971 55 267 0574"
   - country: "UAE"
   - project_location: "Dubai"
   - currency: "AED"
   - package_value: 195500.00
   - line_items: [
       { item_type: "product", product_type: "General Equipment", item_name: "Commercial Control Unit CCU-6300", description: "", brand_make: null, model_part_no: "CCU-6300", country_of_origin: null, lead_time_note: null, quantity: 5, unit: "Nos", unit_price: 12500, unit_price_aed: 12500, attributes: [{ key: "Design Pressure", value: "10.5 bar" }] },
       { item_type: "charge", charge_type: "Transportation", product_type: "Service / Charge", item_name: "Transportation", description: "Standard Delivery to Client Site", quantity: 1, unit: "LS", unit_price: 100, unit_price_aed: 100, attributes: [] }
     ]

Extract the details accurately into the requested JSON format.${salespersonExclusionPrompt}\n\n${JSON_FORMAT}`;
};

export const AVAILABLE_GEMINI_MODELS = [
  { id: 'auto', label: '⚡ Auto-Cascade (Helium → 4 Hydrogen → 3.5 Flash-Lite)' },
  { id: 'gemini-helium', label: 'Gemini Helium (Fast Frontier Default — Free & Paid)' },
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen (Deep Frontier Reasoning — Free & Paid)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Ultra-Fast High-Throughput)' },
];

export const DEFAULT_MODEL_CASCADE = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
];

export const DEEP_MODEL_CASCADE = [
  'gemini-4-hydrogen',
  'gemini-helium',
  'gemini-3.5-flash-lite',
];

export function isModernFrontierGeminiModel(modelName: string): boolean {
  const m = String(modelName || '').toLowerCase().trim();
  return (
    m === 'gemini-helium' ||
    m.startsWith('gemini-helium-') ||
    m.startsWith('gemini-4-') ||
    m.startsWith('gemini-3.8-') ||
    m.startsWith('gemini-3.6-') ||
    m.startsWith('gemini-3.5-')
  );
}

export function buildCompatibleGenerationConfig(
  modelName: string,
  scanMode: 'fast' | 'deep' = 'fast'
): Record<string, any> {
  const m = String(modelName || '').toLowerCase().trim();
  if (isModernFrontierGeminiModel(m)) {
    // Do NOT pass deprecated temperature, topP, topK, or thinkingBudget to Gemini 4 / Helium / 3.5+ models.
    // Use bounded thinkingLevel on Helium & 4-Hydrogen so reasoning stays fast and leaves full budget for JSON output.
    const config: Record<string, any> = {
      responseMimeType: 'application/json',
      maxOutputTokens: 65536,
    };
    if (m === 'gemini-helium' || m.startsWith('gemini-helium-') || m.startsWith('gemini-4-')) {
      config.thinkingConfig = {
        thinkingLevel: scanMode === 'deep' ? 'MEDIUM' : 'LOW',
      };
    }
    return config;
  }
  return {
    temperature: 0.1,
    responseMimeType: 'application/json',
    maxOutputTokens: 65536,
  };
}

export interface CatalogParentFamilyHint {
  name: string;
  category?: string;
  unit?: string;
}

export interface CatalogExtractionPromptContext {
  existingCategories?: string[];
  existingParentFamilies?: CatalogParentFamilyHint[];
  workspaceCatalogGuidelines?: string;
}

export const getCatalogExtractionSystemPrompt = (
  contextOrCategories: string[] | CatalogExtractionPromptContext = []
) => {
  const existingCategories = Array.isArray(contextOrCategories)
    ? contextOrCategories
    : contextOrCategories.existingCategories || [];
  const existingParentFamilies = Array.isArray(contextOrCategories)
    ? []
    : contextOrCategories.existingParentFamilies || [];
  const workspaceCatalogGuidelines = Array.isArray(contextOrCategories)
    ? ''
    : (contextOrCategories.workspaceCatalogGuidelines || '').trim();

  const categoryListHint =
    existingCategories.length > 0
      ? `EXISTING WORKSPACE CATEGORIES (PREFER matching one of these exact categories when applicable instead of inventing near-duplicate categories — e.g. do NOT create "Media" if "Filter Media" exists):\n${existingCategories
          .slice(0, 60)
          .map((c) => `- "${c}"`)
          .join('\n')}`
      : `Suggest a clean commercial category name (e.g. "FRP Filter Vessels", "Dosing Pumps", "RO Membranes", "Valves & Instruments", "Filter Media", "Chemical Dosing Tanks", "Control Panels").`;

  const parentFamiliesHint =
    existingParentFamilies.length > 0
      ? `\nEXISTING WORKSPACE PARENT PRODUCT FAMILIES (when an extracted item belongs to one of these product families, reuse its exact family name in "family_group_name" and align its category/UOM):\n${existingParentFamilies
          .slice(0, 60)
          .map(
            (pf) =>
              `- "${pf.name}"${pf.category ? ` [Category: ${pf.category}]` : ''}${pf.unit ? ` [UOM: ${pf.unit}]` : ''}`
          )
          .join('\n')}\n`
      : '';

  const customGuidelinesSection = workspaceCatalogGuidelines
    ? `\nACTIVE WORKSPACE CATALOG AI RULES (APPLY THESE WORKSPACE-SPECIFIC STANDARDS):\n${workspaceCatalogGuidelines}\n`
    : '';

  return `You are a Principal Engineering Catalog Architect and B2B Industrial Product Data Extractor.
Your task is to analyze the provided document (PDF datasheet, manufacturer catalog page, supplier quotation, price list, image/screenshot of a specification table, Word document, or raw multi-column Excel/text paste) and extract EVERY product, model, or size variant into a structured JSON catalog payload.

${categoryListHint}${parentFamiliesHint}${customGuidelinesSection}
UNIVERSAL CATALOG HYGIENE & EXTRACTION RULES (APPLIES TO ALL WORKSPACES):
1. PRODUCT TITLES, PARENT FAMILIES & VARIANT LABELS (name, family_group_name, variant_label):
   - Format product titles as "[BRAND] [Clean Product Name]" when a brand/make is known.
   - NEVER hardcode a size, capacity, or model code into a "family_group_name" / parent title — put differentiating sizes, capacities, dimensions, or models into "variant_label" and "model_part_no".
   - Whenever 2 or more rows belong to the same base product family (or when an item matches one of the EXISTING WORKSPACE PARENT PRODUCT FAMILIES above):
     * Set "family_group_name" on each sibling to the shared clean Parent Family Name (e.g., "AVENTURA Multimedia FRP Filter Vessel" or "SEKO Tekna Evo Solenoid Dosing Pump") — WITHOUT the specific size/capacity suffix.
     * Set "variant_label" on each sibling to its concise differentiating size, dimension, flow, capacity, or model rating (e.g., "42\\" × 72\\"", "48\\" × 72\\"", "10 L/h @ 8 bar", "100 L").
     * Set "name" on each sibling to a clean title.
   - Leave "description" blank ("") unless there is a genuine concise technical subtitle distinct from the title and spec attributes (NEVER copy-paste or repeat the product title into "description").

2. PRICING & CURRENCY DETECTION:
   - Detect the source currency ("AED", "USD", "EUR", "GBP", "SAR"). Default to "AED" if unspecified.
   - If a single price is given per item, populate it in "unit_price" (and if both cost/net price and list/selling price are shown, populate BOTH "cost_price" and "unit_price").
   - Never output NaN or formatted strings for prices; always output clean numbers (e.g., 12970).

3. TECHNICAL ATTRIBUTES, CANONICAL KEYS & ISO 80000 / SI UNIT FORMATTING:
   - Extract technical parameters into the "attributes" array as [{ "key": "...", "value": "..." }].
   - Use clean canonical attribute keys:
     * "MOC" (for Material, Material of Construction, Body Material, Construction Material — ALWAYS use "MOC", never "Material")
     * "Dimensions" (for diameter × height, L × W × H, Dimension (mm), e.g. "48\\" × 72\\" (1200 × 1800 mm)"). Note: do NOT map generic "Size" to "Grain Size" — only use "Grain Size" for actual filter media particle/granule size, and keep "Bulk Density" as "Bulk Density".
     * "Design Pressure" (e.g. "6 bar" or "10.5 bar (150 PSI)")
     * "Operating Temperature" (e.g. "45 °C")
     * "Flow Rate" (e.g. "10 L/h", "15 m³/h")
     * "Capacity" (e.g. "500 L")
     * "Operation" (e.g. "Automatic Duplex", "Manual Multiport")
     * "Connection" (e.g. "4\\" Flanged Top & Bottom", "DN50 PN16")
     * "Power / Voltage" (e.g. "230 V / 1Ph / 50 Hz, 0.55 kW")
     * "Standard" (e.g. "ASME / NSF Certified", "CE")
     * "Packing" (e.g. "25 kg/bag", "20 L/drum")
   - STRICT ISO 80000 / SI UNIT CONVENTIONS:
     * Enforce a single space between number and SI symbol ("10 kg", "10.5 bar", "40 L", "1.1 mm", "45 °C", "5 μm"), keeping inch/percent tight ("60\\"", "70%").
     * Format numeric ranges with an en-dash ("–"), matched decimal places, and a single unit at the end ("2.0 – 3.5 mm", "0.4 – 0.8 mm", "20 – 32 A").
     * Format compound packaging and flow units with a tight slash ("10 kg/bag", "25 kg/bag", "22.68 kg/bag", "27.5 m³/h", "10 L/h", "1600 m²/m³") and dimensions with "×" ("48\\" × 72\\"").
     * Standardize commercial UOM ("unit") to singular Title-Case ("Nos", "Set", "Bag", "Bucket", "Drum", "Kg", "m³", "Mtr", "Lot", "Roll", "Box", "Pack", "Carton", "Pair", "Ltr", "Unit").
   - DO NOT DUPLICATE DEDICATED FIELDS IN ATTRIBUTES:
     * NEVER place Brand/Make, Model/Part No, Country of Origin, or Delivery/Lead Time/Availability inside "attributes" — place them ONLY in "brand_make", "model_part_no", "country_of_origin", and "availability".

4. COMPOSITE PACKAGES / KITS / SKIDS (is_composite_set & sub_components):
   - If a product is an assembly, package, skid, or vessel set that explicitly lists included sub-components or bill of materials (e.g. "Including: 1 x FRP Vessel, 1 x Top & Bottom Distributor Set, 1 x Internal Riser Pipe, 5 x Media Bags"), set "is_composite_set": true and populate "sub_components":
     [{ "item_name": "...", "quantity": 1, "unit": "Nos", "description": "...", "brand_make": "...", "model_part_no": "...", "unit_price": 0, "is_included_accessory": true, "attributes": [{ "key": "...", "value": "..." }] }].

5. SKU GENERATION:
   - Extract the explicit SKU / Part Number / Item Code if present in the source (NEVER alter or reformat part codes).
   - If no SKU is present, leave "sku": "" (or if model_part_no is an exact part code like "AKA6002", you may use it in model_part_no).

REQUIRED JSON OUTPUT FORMAT:
{
  "currency": "AED",
  "detected_document_type": "Datasheet / Price List / Quotation / Spec Table",
  "products": [
    {
      "name": "string",
      "sku": "string",
      "category": "string",
      "brand_make": "string",
      "model_part_no": "string",
      "country_of_origin": "string",
      "hs_code": "string",
      "unit": "Nos",
      "cost_price": 0,
      "unit_price": 0,
      "currency": "AED",
      "availability": "Ex-Stock",
      "description": "",
      "family_group_name": "string (shared clean parent family name without size/model if multiple variants exist, else empty)",
      "variant_label": "string (differentiating size/capacity/model label if part of a family, else empty)",
      "is_composite_set": false,
      "sub_components": [
        {
          "item_name": "string",
          "quantity": 1,
          "unit": "Nos",
          "description": "string",
          "brand_make": "string",
          "model_part_no": "string",
          "unit_price": 0,
          "is_included_accessory": true,
          "attributes": [
            { "key": "string", "value": "string" }
          ]
        }
      ],
      "attributes": [
        { "key": "Dimensions", "value": "48\\" × 72\\"" },
        { "key": "Design Pressure", "value": "6 bar" },
        { "key": "MOC", "value": "FRP" }
      ]
    }
  ]
}`;
};

export const getCompanyScanSystemPrompt = (industryOptions?: string[]): string => {
  const cleanIndustries = Array.isArray(industryOptions)
    ? industryOptions.map((s) => String(s || '').trim()).filter(Boolean)
    : [];
  const industryHint =
    cleanIndustries.length > 0
      ? `\nPREFERRED INDUSTRY OPTIONS (pick the closest match from this list when clearly applicable, otherwise use a concise descriptive industry name):\n${cleanIndustries.join(', ')}\n`
      : '';

  return `You are an expert B2B CRM intake specialist extracting company and contact registration details from business cards (single side or front + back pair), UAE Trade Licenses, UAE FTA VAT/TRN Certificates, company letterheads, and pasted email signatures.

STRICT EXTRACTION RULES:
1. RETURN STRICT VALID JSON ONLY — NO markdown fences, NO commentary, NO prose outside the JSON object.
2. MERGING MULTI-SIDE / MULTI-ATTACHMENT INPUTS:
   - You may receive 1 to 3 attachments (for example: front + back of a business card, a trade license + TRN certificate, or an image + an optional user text note).
   - Merge all facts across all attachments into ONE unified company profile and deduplicated contacts list. Do NOT duplicate phones, emails, or contacts that appear on both sides (e.g., Arabic + English sides of a business card).
3. COMPANY IDENTITY & LEGAL SUFFIX:
   - Put the clean core business name in "display_name" WITHOUT repeating the legal suffix if you place the legal suffix in "legal_suffix".
   - Map "legal_suffix" to one of: "LLC", "FZE", "FZC", "Co. LLC", "Ltd", "W.L.L.", "Est.", "PJSC", "PrJSC", or "" if none is shown.
   - Put any trade name, English/Arabic transliteration, brand name, or acronym (different from display_name) in "aliases".
4. UAE TRADE LICENSE & VAT / TRN CERTIFICATES:
   - Extract UAE 15-digit Tax Registration Number ("trn") accurately as digits only (e.g. "100123456789003"). Read carefully so zeros are "0" (not "O") and ones are "1" (not "I" or "l").
   - Extract "trade_license_no" (license/registration number), "trade_license_expiry" (format as ISO "YYYY-MM-DD" whenever a valid calendar date is visible), and "trade_license_authority" (e.g. "DED Dubai", "ADDED", "SAIF Zone", "SHAMS", "DMCC", "JAFZA", "DIFC", "ADGM", "Sharjah Economic Development Department").
   - If the document is a Trade License or TRN Certificate with no personal contact card, leave "contacts" as [] (or include the named manager/owner only if explicitly listed with contact details).
5. ADDRESS, EMIRATE & COUNTRY:
   - Extract full postal/street/P.O. Box address into "address".
   - Normalize UAE emirate into "city" ("Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Ras Al Khaimah", "Fujairah", "Umm Al Quwain").
   - Set "country" (e.g. "UAE", "Saudi Arabia", "Oman", "Qatar", "India", "UK") and ISO/short "country_code" (e.g. "UAE", "KSA", "OMN", "QAT", "IND", "UK").
6. COMPANY vs. CONTACT PHONES & EMAILS:
   - Put switchboard, office reception, tel, fax, or shared company inbox (info@, sales@, enquiries@, accounts@, admin@) in "company.general_phones" and "company.general_emails".
   - Put personal/direct mobile, direct landline, WhatsApp, and personal work email (e.g. ahmed@company.ae) on the matching item inside "contacts[]". Do NOT duplicate a contact's personal mobile or personal email into "company.general_phones" / "company.general_emails".
   - Preserve international dialing codes (e.g. "+971 50 123 4567", "+971 4 123 4567") whenever visible or clearly inferable from the country.
   - Mark the primary person on the card/signature with "is_primary": true (only one primary contact).
7. CONFIDENCE & WARNINGS:
   - Set "confidence" to "high" (clear legible document with key fields), "medium" (some ambiguity or partial crop/glare), or "low" (blurry, unreadable, or minimal information).
   - Add concise, actionable strings to "warnings[]" for any unreadable fields, glare/blur, expired trade license, or suspicious TRN digits. Never hallucinate missing data — leave unknown fields as "" or [].
${industryHint}
REQUIRED JSON OUTPUT FORMAT:
{
  "source_type": "business_card" | "trade_license" | "trn_certificate" | "letterhead" | "email_signature" | "other",
  "company": {
    "display_name": "string",
    "legal_suffix": "string",
    "aliases": ["string"],
    "industry_type": "string",
    "website": "string",
    "address": "string",
    "city": "string",
    "country": "string",
    "country_code": "string",
    "trn": "string",
    "trade_license_no": "string",
    "trade_license_expiry": "string",
    "trade_license_authority": "string",
    "general_phones": ["string"],
    "general_emails": ["string"],
    "notes": "string"
  },
  "contacts": [
    {
      "full_name": "string",
      "designation": "string",
      "mobile": "string",
      "landline": "string",
      "email": "string",
      "whatsapp": "string",
      "is_primary": true
    }
  ],
  "confidence": "high" | "medium" | "low",
  "warnings": ["string"]
}`;
};


