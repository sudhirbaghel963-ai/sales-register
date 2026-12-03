import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req: Request) => {
  // Handle CORS preflight
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";

    if (!supabaseUrl || !supabaseServiceKey) {
      throw new Error("Missing Supabase server configuration");
    }

    // 1. Authenticate the caller using their Bearer JWT
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing Authorization header" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const token = authHeader.replace("Bearer ", "");
    const callerClient = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });

    const { data: { user }, error: userErr } = await callerClient.auth.getUser();
    if (userErr || !user) {
      return new Response(
        JSON.stringify({ error: "Invalid session or unauthenticated caller." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Caller Authorization Check (Must be an active Administrator in public.profiles)
    const { data: callerProfile, error: profileErr } = await callerClient
      .from("profiles")
      .select("role, is_active")
      .eq("id", user.id)
      .single();

    if (profileErr || !callerProfile || callerProfile.role !== "admin" || !callerProfile.is_active) {
      return new Response(
        JSON.stringify({ error: "Access denied: Only active administrators can provision users." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Parse and validate input payload
    const body = await req.json();
    const { username, full_name, password, role } = body;

    const cleanUsername = (username || "").toLowerCase().trim();
    const cleanFullName = (full_name || "").trim();
    const allowedRoles = ["admin", "partner", "sales_operator"] as const;
    const requestedRole = typeof role === "string" && role.trim() ? role.trim().toLowerCase() : "partner";

    if (!(allowedRoles as readonly string[]).includes(requestedRole)) {
      return new Response(
        JSON.stringify({ error: "Validation error: Role must be 'admin', 'partner', or 'sales_operator'." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const assignedRole = requestedRole as (typeof allowedRoles)[number];

    if (!cleanUsername || !/^[a-z0-9_]{3,30}$/.test(cleanUsername)) {
      return new Response(
        JSON.stringify({ error: "Validation error: Username must be 3-30 lowercase characters, numbers or underscores." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!cleanFullName) {
      return new Response(
        JSON.stringify({ error: "Validation error: Full name cannot be blank." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!password || password.length < 6) {
      return new Response(
        JSON.stringify({ error: "Validation error: Password must be at least 6 characters." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 4. Initialize Supabase Auth Admin client (runs with secret service role key)
    const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const syntheticEmail = `${cleanUsername}@business.local`;

    // 5. Call official GoTrue Admin API to create user with identities and confirmation
    const { data: newUser, error: createErr } = await adminClient.auth.admin.createUser({
      email: syntheticEmail,
      password: password,
      email_confirm: true,
      user_metadata: {
        username: cleanUsername,
        full_name: cleanFullName,
        role: assignedRole,
      },
    });

    if (createErr) {
      return new Response(
        JSON.stringify({ error: createErr.message }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Ensure profiles row accurately reflects the admin-assigned role (including 'admin' or 'sales_operator')
    if (newUser?.user?.id) {
      const { error: roleSyncErr } = await adminClient
        .from("profiles")
        .update({ role: assignedRole })
        .eq("id", newUser.user.id);

      if (roleSyncErr) {
        return new Response(
          JSON.stringify({ error: roleSyncErr.message || "User created, but role assignment failed." }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    return new Response(
      JSON.stringify({
        success: true,
        user: {
          id: newUser.user.id,
          email: newUser.user.email,
          username: cleanUsername,
          full_name: cleanFullName,
          role: assignedRole,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err.message || "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
