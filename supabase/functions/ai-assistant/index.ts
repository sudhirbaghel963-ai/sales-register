import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import {
  GoogleGenAI,
  Type,
  createPartFromFunctionResponse,
  type Content,
  type FunctionDeclaration,
} from "npm:@google/genai@3.6.1";
import {
  MAX_TOOL_ITERATIONS,
  SlidingWindowRateLimiter,
  buildSystemPrompt,
  detectMessageLanguage,
  getTodayIST,
  sanitizeHistory,
  sanitizeUserMessage,
  validateToolArgs,
  type AllowlistedToolName,
} from "./helpers.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const EMBEDDING_DIM = 768;
const RATE_LIMITER = new SlidingWindowRateLimiter(20, 60_000);

function jsonResponse(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

const FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_sales_summary",
    description:
      "Get aggregated live sales revenue, completed/cancelled bill counts, average bill value, walk-in vs customer sales, and payment mode breakdown (cash, upi, card, cheque, bank_transfer, udhaar) for an IST date range. Defaults to today if dates omitted.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        start_date: { type: Type.STRING, description: "Start date YYYY-MM-DD (Asia/Kolkata)" },
        end_date: { type: Type.STRING, description: "End date YYYY-MM-DD (Asia/Kolkata)" },
      },
    },
  },
  {
    name: "get_bills_by_date_range",
    description:
      "List recent bills in an IST date range with optional payment_mode or status filter.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        start_date: { type: Type.STRING, description: "Start date YYYY-MM-DD" },
        end_date: { type: Type.STRING, description: "End date YYYY-MM-DD" },
        payment_mode: {
          type: Type.STRING,
          description: "Optional filter: cash | upi | card | cheque | bank_transfer | udhaar",
        },
        status: {
          type: Type.STRING,
          description: "Optional filter: completed | cancelled | all (default completed)",
        },
        limit: { type: Type.INTEGER, description: "Max bills to return (1-50, default 20)" },
      },
    },
  },
  {
    name: "get_bill_details",
    description:
      "Get complete details and itemized line items for a single bill using bill_number (e.g. INV-2026-0001) or bill_id UUID.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        bill_number: { type: Type.STRING, description: "Human-readable invoice/bill number" },
        bill_id: { type: Type.STRING, description: "Bill UUID" },
      },
    },
  },
  {
    name: "search_customers",
    description:
      "Search saved customers by partial name or mobile number and return their profile info and current Udhaar outstanding balance.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Partial customer name or phone digits" },
        limit: { type: Type.INTEGER, description: "Max matches to return (1-25, default 10)" },
      },
      required: ["query"],
    },
  },
  {
    name: "get_customer_ledger",
    description:
      "Get a customer's current outstanding Udhaar balance and recent ledger statement (sales debits, collection payments, reversals, refunds).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        customer_id: { type: Type.STRING, description: "Customer UUID" },
        customer_name: { type: Type.STRING, description: "Customer name if UUID is not known" },
        limit: { type: Type.INTEGER, description: "Recent ledger entries limit (1-30, default 15)" },
      },
    },
  },
  {
    name: "get_top_udhaar_customers",
    description:
      "Get customers who currently owe Udhaar balances, ranked highest to lowest, along with total portfolio Udhaar receivable.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        limit: { type: Type.INTEGER, description: "Max customers to return (1-25, default 10)" },
        min_balance: { type: Type.NUMBER, description: "Minimum outstanding balance filter in INR" },
      },
    },
  },
  {
    name: "get_collections_summary",
    description:
      "Get debt collection totals, net collections (minus reversals), refunds, payment mode breakdown, and recent collection entries for an IST date range.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        start_date: { type: Type.STRING, description: "Start date YYYY-MM-DD" },
        end_date: { type: Type.STRING, description: "End date YYYY-MM-DD" },
      },
    },
  },
  {
    name: "get_top_products",
    description:
      "Get top selling products ranked by total revenue or total quantity sold from completed bills in an IST date range (defaults to last 30 days).",
    parameters: {
      type: Type.OBJECT,
      properties: {
        start_date: { type: Type.STRING, description: "Start date YYYY-MM-DD" },
        end_date: { type: Type.STRING, description: "End date YYYY-MM-DD" },
        sort_by: { type: Type.STRING, description: "revenue or quantity (default revenue)" },
        limit: { type: Type.INTEGER, description: "Max products to return (1-25, default 10)" },
      },
    },
  },
  {
    name: "search_products",
    description:
      "Search the shop's product catalog by partial product name or barcode, returning default units and active status.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Optional partial product name" },
        active_only: { type: Type.BOOLEAN, description: "Default true" },
        limit: { type: Type.INTEGER, description: "Max products to return (1-30, default 15)" },
      },
    },
  },
  {
    name: "get_shop_settings",
    description:
      "Get configured store settings including shop name, address, phone, GSTIN, receipt footer message, and thermal printer paper width.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
];

// deno-lint-ignore no-explicit-any
async function executeReadOnlyTool(
  callerClient: any,
  toolName: AllowlistedToolName,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  switch (toolName) {
    case "get_sales_summary": {
      const { data, error } = await callerClient.rpc("ai_get_sales_summary", {
        p_start_date: args.start_date,
        p_end_date: args.end_date,
      });
      if (error) return { error: error.message };
      return { summary: data };
    }

    case "get_bills_by_date_range": {
      let query = callerClient
        .from("bills")
        .select(
          "id, bill_number, bill_date, total_amount, payment_mode, status, notes, created_at, customer:customers(id, name, phone)"
        )
        .gte("bill_date", args.start_date)
        .lte("bill_date", args.end_date)
        .order("bill_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(args.limit as number);

      if (args.payment_mode) {
        query = query.eq("payment_mode", args.payment_mode);
      }
      if (args.status !== "all") {
        query = query.eq("status", args.status);
      }

      const { data, error } = await query;
      if (error) return { error: error.message };
      return { count: data?.length ?? 0, bills: data ?? [] };
    }

    case "get_bill_details": {
      let query = callerClient
        .from("bills")
        .select(
          `id, bill_number, bill_date, total_amount, payment_mode, status, cancellation_reason, cancelled_at, notes, created_at, updated_at,
           customer:customers(id, name, phone),
           bill_items(id, product_name, unit, quantity, unit_price, total_price, sort_order)`
        );

      if (args.bill_id) {
        query = query.eq("id", args.bill_id);
      } else {
        query = query.ilike("bill_number", String(args.bill_number));
      }

      const { data, error } = await query.limit(1).maybeSingle();
      if (error) return { error: error.message };
      if (!data) return { found: false, message: "No matching bill found." };
      return { found: true, bill: data };
    }

    case "search_customers": {
      const q = String(args.query);
      const { data: customers, error } = await callerClient
        .from("customers")
        .select("id, name, phone, address, is_active")
        .or(`name.ilike.%${q}%,phone.ilike.%${q}%`)
        .order("name", { ascending: true })
        .limit(args.limit as number);

      if (error) return { error: error.message };
      if (!customers || customers.length === 0) {
        return { count: 0, customers: [] };
      }

      const ids = customers.map((c: { id: string }) => c.id);
      const { data: balances } = await callerClient
        .from("customer_balances")
        .select("customer_id, outstanding_balance")
        .in("customer_id", ids);

      const balanceMap = new Map<string, number>(
        (balances || []).map((b: { customer_id: string; outstanding_balance: number }) => [
          b.customer_id,
          Number(b.outstanding_balance) || 0,
        ])
      );

      const enriched = customers.map((c: { id: string; name: string; phone?: string; address?: string; is_active?: boolean }) => ({
        ...c,
        outstanding_balance: balanceMap.get(c.id) ?? 0,
      }));

      return { count: enriched.length, customers: enriched };
    }

    case "get_customer_ledger": {
      let targetCustomerId = args.customer_id as string | null;
      let resolvedCustomer: { id: string; name: string; phone?: string | null; is_active?: boolean } | null = null;

      if (!targetCustomerId && args.customer_name) {
        const { data: matches, error: searchErr } = await callerClient
          .from("customers")
          .select("id, name, phone, is_active")
          .ilike("name", `%${args.customer_name}%`)
          .limit(5);

        if (searchErr) return { error: searchErr.message };
        if (!matches || matches.length === 0) {
          return { found: false, message: `No customer found matching "${args.customer_name}".` };
        }
        if (matches.length > 1) {
          const exact = matches.find(
            (m: { name: string }) =>
              m.name.trim().toLowerCase() === String(args.customer_name).trim().toLowerCase()
          );
          if (!exact) {
            return {
              found: false,
              ambiguous: true,
              message: "Multiple customers match that name. Please clarify which customer.",
              candidates: matches,
            };
          }
          resolvedCustomer = exact;
          targetCustomerId = exact.id;
        } else {
          resolvedCustomer = matches[0];
          targetCustomerId = matches[0].id;
        }
      } else if (targetCustomerId) {
        const { data: cust, error: custErr } = await callerClient
          .from("customers")
          .select("id, name, phone, is_active")
          .eq("id", targetCustomerId)
          .maybeSingle();
        if (custErr) return { error: custErr.message };
        resolvedCustomer = cust;
      }

      if (!resolvedCustomer || !targetCustomerId) {
        return { found: false, message: "Customer record not found." };
      }

      const [balRes, ledgerRes] = await Promise.all([
        callerClient
          .from("customer_balances")
          .select("outstanding_balance")
          .eq("customer_id", targetCustomerId)
          .maybeSingle(),
        callerClient
          .from("customer_ledger")
          .select(
            "id, entry_type, amount, payment_mode, entry_date, notes, created_at, bill:bills(bill_number, bill_date, payment_mode, status)"
          )
          .eq("customer_id", targetCustomerId)
          .order("entry_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(args.limit as number),
      ]);

      if (ledgerRes.error) return { error: ledgerRes.error.message };

      return {
        found: true,
        customer: resolvedCustomer,
        outstanding_balance: Number(balRes.data?.outstanding_balance ?? 0),
        ledger_entries: ledgerRes.data ?? [],
      };
    }

    case "get_top_udhaar_customers": {
      const { data, error } = await callerClient.rpc("ai_get_top_udhaar_customers", {
        p_limit: args.limit,
        p_min_balance: args.min_balance,
      });
      if (error) return { error: error.message };
      return { udhaar_summary: data };
    }

    case "get_collections_summary": {
      const [summaryRes, recentRes] = await Promise.all([
        callerClient.rpc("ai_get_collections_summary", {
          p_start_date: args.start_date,
          p_end_date: args.end_date,
        }),
        callerClient
          .from("customer_ledger")
          .select("id, amount, payment_mode, entry_date, notes, customer:customers(name, phone)")
          .eq("entry_type", "credit_payment")
          .gte("entry_date", args.start_date)
          .lte("entry_date", args.end_date)
          .order("entry_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(10),
      ]);

      if (summaryRes.error) return { error: summaryRes.error.message };
      return {
        summary: summaryRes.data,
        recent_collections: recentRes.data ?? [],
      };
    }

    case "get_top_products": {
      const { data, error } = await callerClient.rpc("ai_get_top_products", {
        p_start_date: args.start_date,
        p_end_date: args.end_date,
        p_limit: args.limit,
        p_sort_by: args.sort_by,
      });
      if (error) return { error: error.message };
      return {
        start_date: args.start_date,
        end_date: args.end_date,
        sort_by: args.sort_by,
        products: data ?? [],
      };
    }

    case "search_products": {
      let query = callerClient
        .from("products")
        .select("id, name, default_unit, barcode, is_active")
        .order("name", { ascending: true })
        .limit(args.limit as number);

      if (args.active_only) {
        query = query.eq("is_active", true);
      }
      if (args.query) {
        query = query.ilike("name", `%${args.query}%`);
      }

      const { data, error } = await query;
      if (error) return { error: error.message };
      return { count: data?.length ?? 0, products: data ?? [] };
    }

    case "get_shop_settings": {
      const { data, error } = await callerClient
        .from("shop_settings")
        .select("shop_name, address, phone, gstin, receipt_footer_message, printer_paper_width, updated_at")
        .limit(1)
        .maybeSingle();
      if (error) return { error: error.message };
      return { shop_settings: data ?? null };
    }
  }
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    const geminiApiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
    const chatModel = Deno.env.get("GEMINI_MODEL") || "gemini-3.8-flash";
    const embeddingModel = Deno.env.get("GEMINI_EMBEDDING_MODEL") || "gemini-embedding-001";

    if (!supabaseUrl || !supabaseAnonKey) {
      return jsonResponse({ error: "Supabase runtime configuration missing." }, 500);
    }

    if (!geminiApiKey) {
      return jsonResponse(
        { error: "AI Assistant is not configured on the server yet (GEMINI_API_KEY missing)." },
        503
      );
    }

    // 1. Authenticate caller JWT (preserves RLS across all live queries)
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Unauthorized: Missing Bearer token." }, 401);
    }
    const token = authHeader.slice(7).trim();

    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const {
      data: { user },
      error: authErr,
    } = await callerClient.auth.getUser();

    if (authErr || !user) {
      return jsonResponse({ error: "Unauthorized: Invalid or expired session." }, 401);
    }

    // 2. Verify active staff profile
    const { data: profile, error: profileErr } = await callerClient
      .from("profiles")
      .select("id, username, full_name, role, is_active")
      .eq("id", user.id)
      .maybeSingle();

    if (profileErr || !profile || !profile.is_active) {
      return jsonResponse({ error: "Forbidden: Active staff account required." }, 403);
    }

    if (profile.role !== "admin" && profile.role !== "partner") {
      return jsonResponse(
        { error: "Forbidden: Apex AI Assistant is restricted to Administrators and Partners." },
        403
      );
    }

    // 3. Per-user sliding window rate limit
    const rateCheck = RATE_LIMITER.check(user.id);
    if (!rateCheck.allowed) {
      return jsonResponse(
        {
          error: `Too many requests. Please wait ${rateCheck.retryAfterSec}s before asking again.`,
        },
        429
      );
    }

    // 4. Parse & validate payload
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return jsonResponse({ error: "Invalid JSON request body." }, 400);
    }

    const msgCheck = sanitizeUserMessage(body?.message);
    if (!msgCheck.ok) {
      return jsonResponse({ error: msgCheck.error }, 400);
    }

    const userMessage = msgCheck.text;
    const history = sanitizeHistory(body?.history);
    const todayIST = getTodayIST();
    const detectedLanguage = detectMessageLanguage(userMessage);

    const ai = new GoogleGenAI({ apiKey: geminiApiKey });

    // 5. Retrieve grounded RAG documentation chunks (graceful fallback if index empty or unavailable)
    const ragSources: Array<{ docKey: string; title: string; category: string; similarity: number }> = [];
    let ragContextText = "";

    try {
      const embedRes = await withTimeout(
        ai.models.embedContent({
          model: embeddingModel,
          contents: userMessage,
          config: { outputDimensionality: EMBEDDING_DIM },
        }),
        10_000,
        "RAG embedding"
      );

      const queryVector = embedRes.embeddings?.[0]?.values;
      if (queryVector && queryVector.length === EMBEDDING_DIM) {
        const { data: chunks, error: matchErr } = await callerClient.rpc("match_ai_knowledge", {
          query_embedding: queryVector,
          match_count: 4,
          similarity_threshold: 0.42,
        });

        if (!matchErr && Array.isArray(chunks) && chunks.length > 0) {
          ragContextText = chunks
            .map((c: { doc_key: string; title: string; category: string; content: string; similarity: number }, i: number) => {
              ragSources.push({
                docKey: c.doc_key,
                title: c.title,
                category: c.category,
                similarity: Number(c.similarity.toFixed(3)),
              });
              return `[Doc ${i + 1}: ${c.title} (${c.category})]\n${c.content}`;
            })
            .join("\n\n");
        }
      }
    } catch (ragErr) {
      console.warn("RAG retrieval skipped:", ragErr instanceof Error ? ragErr.message : "unknown");
    }

    // 6. Build Gemini conversation + function calling loop (strictly read-only allowlisted tools)
    const systemInstruction = buildSystemPrompt({
      userRole: profile.role,
      userName: profile.full_name || profile.username || "Staff",
      todayIST,
      ragContextText,
      detectedLanguage,
    });

    const contents: Content[] = [
      ...history.map((turn) => ({
        role: turn.role === "assistant" ? "model" : "user",
        parts: [{ text: turn.content }],
      })),
      { role: "user", parts: [{ text: userMessage }] },
    ];

    const toolsUsed: string[] = [];
    let finalReply = "";

    for (let step = 0; step < MAX_TOOL_ITERATIONS; step++) {
      const response = await withTimeout(
        ai.models.generateContent({
          model: chatModel,
          contents,
          config: {
            systemInstruction,
            temperature: 0.2,
            tools: [{ functionDeclarations: FUNCTION_DECLARATIONS }],
          },
        }),
        25_000,
        "Gemini chat generation"
      );

      const calls = response.functionCalls;
      if (!calls || calls.length === 0) {
        finalReply = (response.text || "").trim();
        break;
      }

      const modelContent = response.candidates?.[0]?.content;
      if (modelContent) {
        contents.push(modelContent);
      }

      const responseParts = [];
      for (const call of calls) {
        const fnName = call.name || "";
        const validation = validateToolArgs(
          fnName,
          (call.args ?? {}) as Record<string, unknown>,
          todayIST
        );

        let toolResult: Record<string, unknown>;
        if (!validation.ok) {
          toolResult = { error: validation.error };
        } else {
          if (!toolsUsed.includes(validation.tool)) {
            toolsUsed.push(validation.tool);
          }
          toolResult = await executeReadOnlyTool(callerClient, validation.tool, validation.args);
        }

        responseParts.push(
          createPartFromFunctionResponse(call.id || "", fnName, toolResult)
        );
      }

      contents.push({ role: "user", parts: responseParts });
    }

    if (!finalReply) {
      const synthResponse = await withTimeout(
        ai.models.generateContent({
          model: chatModel,
          contents,
          config: {
            systemInstruction,
            temperature: 0.2,
          },
        }),
        15_000,
        "Gemini final synthesis"
      );
      finalReply = (synthResponse.text || "").trim();
    }

    if (!finalReply) {
      finalReply =
        "I checked the records, but couldn't compose a complete answer in time. Please try rephrasing or narrowing your date range.";
    }

    return jsonResponse({
      reply: finalReply,
      sources: {
        rag: ragSources,
        toolsUsed,
      },
      meta: {
        model: chatModel,
        todayIST,
        detectedLanguage,
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected assistant error";
    console.error("ai-assistant error:", message);
    return jsonResponse(
      { error: "Unable to complete AI request right now. Please try again shortly." },
      500
    );
  }
});
