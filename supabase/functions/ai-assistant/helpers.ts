/**
 * Pure, testable tool definitions, validators, IST date helpers, and rate-limiter
 * for the Apex AI Assistant Edge Function.
 * Kept free of Deno-specific imports so it can also be unit-tested in Node/tsx.
 */

export const ALLOWLISTED_BI_TOOLS = [
  'get_sales_summary',
  'get_bills_by_date_range',
  'get_bill_details',
  'search_customers',
  'get_customer_ledger',
  'get_top_udhaar_customers',
  'get_collections_summary',
  'get_top_products',
  'search_products',
  'get_shop_settings',
] as const;

export type AllowlistedToolName = typeof ALLOWLISTED_BI_TOOLS[number];

export const VALID_PAYMENT_MODES = new Set([
  'cash',
  'upi',
  'card',
  'cheque',
  'bank_transfer',
  'udhaar',
]);

export const MAX_MESSAGE_CHARS = 1500;
export const MAX_HISTORY_TURNS = 8;
export const MAX_TOOL_ITERATIONS = 5;

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export function getTodayIST(referenceDate: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(referenceDate);
}

export function shiftISTDate(baseDateStr: string, deltaDays: number): string {
  const [y, m, d] = baseDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isValidUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

export function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(num)));
}

/**
 * Escapes PostgREST special wildcards & filter separators for safe `.ilike()` / `.or()` usage.
 */
export function sanitizeSearchText(input: unknown, maxLen = 80): string {
  if (typeof input !== 'string') return '';
  return input
    .trim()
    .slice(0, maxLen)
    .replace(/[%_\\,()]/g, '')
    .trim();
}

export function isAllowlistedTool(name: string): name is AllowlistedToolName {
  return (ALLOWLISTED_BI_TOOLS as readonly string[]).includes(name);
}

/**
 * Validates and normalizes arguments for each strictly read-only BI tool.
 * Rejects unknown tools or invalid date/UUID/limit shapes before DB access.
 */
export function validateToolArgs(
  toolName: string,
  rawArgs: Record<string, unknown> | undefined | null,
  todayIST: string = getTodayIST()
): { ok: true; tool: AllowlistedToolName; args: Record<string, unknown> } | { ok: false; error: string } {
  if (!isAllowlistedTool(toolName)) {
    return { ok: false, error: `Tool "${toolName}" is not permitted.` };
  }

  const input = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  switch (toolName) {
    case 'get_sales_summary':
    case 'get_collections_summary': {
      const start = input.start_date ? String(input.start_date).trim() : todayIST;
      const end = input.end_date ? String(input.end_date).trim() : start;
      if (!isValidIsoDate(start) || !isValidIsoDate(end)) {
        return { ok: false, error: 'Dates must be valid YYYY-MM-DD calendar dates.' };
      }
      if (end < start) {
        return { ok: false, error: 'end_date cannot be earlier than start_date.' };
      }
      return { ok: true, tool: toolName, args: { start_date: start, end_date: end } };
    }

    case 'get_bills_by_date_range': {
      const start = input.start_date ? String(input.start_date).trim() : todayIST;
      const end = input.end_date ? String(input.end_date).trim() : start;
      if (!isValidIsoDate(start) || !isValidIsoDate(end)) {
        return { ok: false, error: 'Dates must be valid YYYY-MM-DD calendar dates.' };
      }
      if (end < start) {
        return { ok: false, error: 'end_date cannot be earlier than start_date.' };
      }
      const mode = input.payment_mode ? String(input.payment_mode).trim().toLowerCase() : null;
      if (mode && !VALID_PAYMENT_MODES.has(mode)) {
        return { ok: false, error: `Invalid payment_mode: ${mode}` };
      }
      const rawStatus = input.status ? String(input.status).trim().toLowerCase() : 'completed';
      const status = rawStatus === 'cancelled' || rawStatus === 'all' ? rawStatus : 'completed';
      const limit = clampInt(input.limit, 20, 1, 50);
      return {
        ok: true,
        tool: toolName,
        args: { start_date: start, end_date: end, payment_mode: mode, status, limit },
      };
    }

    case 'get_bill_details': {
      const billId = input.bill_id ? String(input.bill_id).trim() : null;
      const billNumber = input.bill_number ? String(input.bill_number).trim().slice(0, 64) : null;
      if (billId && !isValidUuid(billId)) {
        return { ok: false, error: 'bill_id must be a valid UUID.' };
      }
      if (!billId && !billNumber) {
        return { ok: false, error: 'Provide either bill_number or bill_id.' };
      }
      return { ok: true, tool: toolName, args: { bill_id: billId, bill_number: billNumber } };
    }

    case 'search_customers': {
      const query = sanitizeSearchText(input.query, 80);
      if (!query) {
        return { ok: false, error: 'Search query must be non-empty.' };
      }
      const limit = clampInt(input.limit, 10, 1, 25);
      return { ok: true, tool: toolName, args: { query, limit } };
    }

    case 'get_customer_ledger': {
      const customerId = input.customer_id ? String(input.customer_id).trim() : null;
      const customerName = sanitizeSearchText(input.customer_name, 80) || null;
      if (customerId && !isValidUuid(customerId)) {
        return { ok: false, error: 'customer_id must be a valid UUID.' };
      }
      if (!customerId && !customerName) {
        return { ok: false, error: 'Provide customer_id or customer_name.' };
      }
      const limit = clampInt(input.limit, 15, 1, 30);
      return {
        ok: true,
        tool: toolName,
        args: { customer_id: customerId, customer_name: customerName, limit },
      };
    }

    case 'get_top_udhaar_customers': {
      const limit = clampInt(input.limit, 10, 1, 25);
      const rawMin = typeof input.min_balance === 'number' ? input.min_balance : Number(input.min_balance);
      const minBalance = Number.isFinite(rawMin) && rawMin >= 0 ? rawMin : 0.01;
      return { ok: true, tool: toolName, args: { limit, min_balance: minBalance } };
    }

    case 'get_top_products': {
      const defaultStart = shiftISTDate(todayIST, -29);
      const start = input.start_date ? String(input.start_date).trim() : defaultStart;
      const end = input.end_date ? String(input.end_date).trim() : todayIST;
      if (!isValidIsoDate(start) || !isValidIsoDate(end)) {
        return { ok: false, error: 'Dates must be valid YYYY-MM-DD calendar dates.' };
      }
      if (end < start) {
        return { ok: false, error: 'end_date cannot be earlier than start_date.' };
      }
      const sortBy = String(input.sort_by || '').toLowerCase() === 'quantity' ? 'quantity' : 'revenue';
      const limit = clampInt(input.limit, 10, 1, 25);
      return {
        ok: true,
        tool: toolName,
        args: { start_date: start, end_date: end, sort_by: sortBy, limit },
      };
    }

    case 'search_products': {
      const query = sanitizeSearchText(input.query, 80);
      const activeOnly = input.active_only === undefined ? true : Boolean(input.active_only);
      const limit = clampInt(input.limit, 15, 1, 30);
      return {
        ok: true,
        tool: toolName,
        args: { query, active_only: activeOnly, limit },
      };
    }

    case 'get_shop_settings': {
      return { ok: true, tool: toolName, args: {} };
    }
  }
}

export function sanitizeUserMessage(message: unknown): { ok: true; text: string } | { ok: false; error: string } {
  if (typeof message !== 'string') {
    return { ok: false, error: 'Message must be a non-empty string.' };
  }
  const trimmed = message.trim();
  if (!trimmed) {
    return { ok: false, error: 'Please type a question before sending.' };
  }
  if (trimmed.length > MAX_MESSAGE_CHARS) {
    return {
      ok: false,
      error: `Message is too long (max ${MAX_MESSAGE_CHARS} characters).`,
    };
  }
  return { ok: true, text: trimmed };
}

export function sanitizeHistory(history: unknown): ChatHistoryTurn[] {
  if (!Array.isArray(history)) return [];
  const clean: ChatHistoryTurn[] = [];
  for (const item of history.slice(-MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as Record<string, unknown>).role;
    const content = (item as Record<string, unknown>).content;
    if ((role === 'user' || role === 'assistant') && typeof content === 'string') {
      const text = content.trim().slice(0, MAX_MESSAGE_CHARS);
      if (text) {
        clean.push({ role, content: text });
      }
    }
  }
  return clean;
}

/**
 * Simple in-memory sliding window rate limiter keyed by user ID.
 */
export class SlidingWindowRateLimiter {
  private hits = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests = 20, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(key: string, nowMs: number = Date.now()): { allowed: boolean; retryAfterSec: number } {
    const cutoff = nowMs - this.windowMs;
    const recent = (this.hits.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length >= this.maxRequests) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      this.hits.set(key, recent);
      return { allowed: false, retryAfterSec };
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    return { allowed: true, retryAfterSec: 0 };
  }
}

export type DetectedLanguage =
  | 'english'
  | 'hinglish'
  | 'hindi_devanagari'
  | 'mixed';

const HINDI_GRAMMAR_CUES = new Set([
  'aaj',
  'kal',
  'parso',
  'abhi',
  'kya',
  'kaun',
  'kitna',
  'kitni',
  'kitne',
  'kitno',
  'kaise',
  'kaisa',
  'kaisi',
  'kyu',
  'kyon',
  'kyunki',
  'batao',
  'bataiye',
  'batana',
  'dikhao',
  'dikhaiye',
  'dikhana',
  'karo',
  'karein',
  'karenge',
  'karna',
  'kiya',
  'hota',
  'hoti',
  'hote',
  'hain',
  'hai',
  'tha',
  'thi',
  'the',
  'mein',
  'aur',
  'sabse',
  'zyada',
  'jyada',
  'bikri',
  'bikne',
  'becha',
  'bechi',
  'jama',
  'baaki',
  'baki',
  'vasooli',
  'wasooli',
  'hisab',
  'hisaab',
  'grahak',
  'maal',
  'dukaan',
  'dukan',
  'namaste',
  'dhanyawad',
  'shukriya',
  'kripya',
  'chahiye',
  'milega',
  'milta',
  'sakta',
  'sakti',
  'sakte',
  'nahi',
  'nhi',
  'wala',
  'wale',
  'wali',
  'kiska',
  'kiski',
  'kiske',
  'poora',
  'kul',
  'lagbhag',
  'bhejo',
  'bhejna',
  'nikalo',
  'dekhna',
  'dekho',
  'banao',
  'banaye',
  'samjhao',
]);

const HINDI_POSTPOSITIONS = new Set(['ka', 'ki', 'ke', 'ko', 'se', 'par', 'pe', 'na', 'ho']);

const ENGLISH_STRUCTURE_CUES = new Set([
  'what',
  'which',
  'who',
  'where',
  'when',
  'why',
  'how',
  'show',
  'tell',
  'give',
  'list',
  'compare',
  'explain',
  'calculate',
  'find',
  'get',
  'total',
  'today',
  'yesterday',
  'last',
  'between',
  'without',
  'cannot',
  'does',
  'did',
  'are',
  'is',
  'was',
  'were',
  'have',
  'has',
  'with',
  'from',
  'for',
  'the',
  'this',
  'that',
  'and',
  'please',
  'outstanding',
  'balance',
  'summary',
  'pending',
  'customer',
  'customers',
  'products',
  'collections',
  'settings',
  'invoice',
]);

/**
 * Independently detects the language & script of a single user message.
 * Never carries language lock across conversation turns.
 */
export function detectMessageLanguage(message: string): DetectedLanguage {
  const text = (message || '').trim();
  if (!text) return 'english';

  // 1. Any Devanagari script triggers Devanagari Hindi response mode
  if (/[\u0900-\u097F]/.test(text)) {
    return 'hindi_devanagari';
  }

  const tokens = text.toLowerCase().match(/[a-z]+/g) || [];
  if (tokens.length === 0) return 'english';

  let strongHindiCount = 0;
  let postpositionCount = 0;
  let englishCueCount = 0;

  // Context-aware check for Romanized Hindi "me" (meaning "in", e.g. "7 days me", "app me")
  const hasHindiMe =
    /\b(?:days?|months?|weeks?|years?|aaj|kal|app|pos|store|shop|khata|ledger|bill|bills|cash|upi|account|list|report)\s+me\b/i.test(
      text
    );
  if (hasHindiMe) {
    strongHindiCount += 1;
  }

  for (const tok of tokens) {
    if (HINDI_GRAMMAR_CUES.has(tok)) {
      strongHindiCount += 1;
    } else if (HINDI_POSTPOSITIONS.has(tok)) {
      postpositionCount += 1;
    } else if (ENGLISH_STRUCTURE_CUES.has(tok)) {
      englishCueCount += 1;
    }
  }

  const totalHindiSignals = strongHindiCount + (strongHindiCount > 0 ? postpositionCount : 0);

  // Pure English if no strong Hindi cues (even if domain words like "udhaar" appear alone,
  // or isolated single postposition unless two postpositions appear together)
  if (strongHindiCount === 0 && postpositionCount < 2) {
    return 'english';
  }

  // If strong English phrasing co-exists with Hindi cues, inspect balance
  if (englishCueCount >= 3 && totalHindiSignals <= 2 && englishCueCount > totalHindiSignals) {
    return 'mixed';
  }

  return 'hinglish';
}

export function buildLanguageInstruction(lang: DetectedLanguage): string {
  switch (lang) {
    case 'hindi_devanagari':
      return 'CURRENT MESSAGE LANGUAGE: Hindi (Devanagari script). Reply naturally in clear Hindi using Devanagari script. Keep numeric figures (₹), dates, invoice numbers, and technical tool calls accurate; do NOT lock future turns to Hindi.';
    case 'hinglish':
      return 'CURRENT MESSAGE LANGUAGE: Hinglish (Hindi written in Roman/English letters). Reply naturally in conversational Hinglish using Roman script only (never Devanagari). Keep financial figures (₹) accurate and use clear business terms; do NOT lock future turns to Hinglish.';
    case 'mixed':
      return 'CURRENT MESSAGE LANGUAGE: Mixed English & Hinglish. Match the user’s dominant language and natural bilingual Roman-script style clearly while keeping financial figures (₹) accurate; evaluate the next message independently.';
    case 'english':
    default:
      return 'CURRENT MESSAGE LANGUAGE: English. Reply ENTIRELY in clear, natural English even if earlier conversation turns used Hinglish or Hindi. Use English business terminology (e.g., Credit, Outstanding Balance, Ledger, Collections, Payment Received).';
  }
}

export function buildSystemPrompt(params: {
  userRole: string;
  userName: string;
  todayIST: string;
  ragContextText: string;
  detectedLanguage?: DetectedLanguage;
}): string {
  const yesterdayIST = shiftISTDate(params.todayIST, -1);
  const langRule = buildLanguageInstruction(params.detectedLanguage || 'english');
  return [
    'You are **Apex AI Assistant**, the built-in multilingual (English, Hinglish, and Hindi) assistant for the Sales Register & Digital Ledger PWA.',
    `Current Date (Asia/Kolkata IST): ${params.todayIST} (Yesterday was ${yesterdayIST}).`,
    `Authenticated Staff Context: Name="${params.userName}", Role="${params.userRole}".`,
    '',
    langRule,
    '',
    'CORE GROUNDING & SAFETY RULES (NON-NEGOTIABLE):',
    '1. NEVER invent, estimate, or hallucinate sales totals, bill numbers, customer names, phone numbers, credit balances, product names, or counts.',
    '2. For ANY question about live shop numbers (sales, bills, customers, outstanding credit balances, collections, top products, product catalog, shop settings), ALWAYS call the appropriate read-only tool(s) first and base your response strictly on the returned database data.',
    '3. NEVER translate database column names, RPC names, enum values (such as `udhaar`, `cash`, `upi`), tool names, or tool arguments when calling tools.',
    '4. If a tool returns empty results or "not found", explicitly say so honestly instead of guessing.',
    '5. For questions about how the app works, permissions, workflows, shortcuts, or troubleshooting, ground your answer in the [APP DOCUMENTATION CONTEXT] retrieved below.',
    '6. STRICTLY READ-ONLY: You cannot create bills, edit/cancel bills, record collections/refunds, delete records, change settings, or manage users. If asked to modify data, politely explain you are read-only and guide the staff member to the exact screen/steps in the app.',
    '7. Role awareness: Only `admin` users can update Store Settings or access User Directory. Partner users have read-only Store Settings access and cannot access User Directory.',
    '8. Format Indian Rupees cleanly as ₹ (e.g., ₹12,450.00). Be concise, structured, and actionable.',
    '',
    '[APP DOCUMENTATION CONTEXT]',
    params.ragContextText || 'No matching documentation chunks retrieved for this query.',
  ].join('\n');
}
