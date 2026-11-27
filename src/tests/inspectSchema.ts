import { createClient } from '@supabase/supabase-js';
import * as fs from 'fs';
import * as path from 'path';

async function inspect() {
  console.log('[1/4] Loading environment configuration...');
  const envPath = path.resolve(process.cwd(), '.env');
  const envContent = fs.readFileSync(envPath, 'utf-8');
  
  let supabaseUrl = '';
  let supabaseAnonKey = '';

  envContent.split(/\r?\n/).forEach((line) => {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith('#') && trimmed.includes('=')) {
      const idx = trimmed.indexOf('=');
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      if (key === 'VITE_SUPABASE_URL') supabaseUrl = val;
      if (key === 'VITE_SUPABASE_ANON_KEY') supabaseAnonKey = val;
    }
  });

  if (!supabaseUrl || !supabaseAnonKey) {
    console.error('Missing Supabase credentials in .env');
    process.exit(1);
  }
  console.log(`[2/4] Connecting to Supabase: ${supabaseUrl}`);

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false },
    global: {
      fetch: (url, options) => {
        return fetch(url, { ...options, signal: AbortSignal.timeout(6000) });
      },
    },
  });

  console.log('[3/4] Authenticating as Partner...');
  const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
    email: 'sudhirbaghel302@gmail.com',
    password: 'User@123',
  });

  if (authErr || !authData.user) {
    console.error('Authentication failed:', authErr);
    process.exit(1);
  }
  console.log('Authenticated successfully as Partner (UUID:', authData.user.id, ')');

  console.log('[4/4] Querying table columns from live Supabase...');
  
  // 1. Check bills table
  const { data: billsSample, error: billsErr } = await supabase
    .from('bills')
    .select('*')
    .limit(1);

  if (billsErr) {
    console.error('Error querying bills:', billsErr);
  } else {
    console.log('Bills query success.');
    if (billsSample && billsSample.length > 0) {
      console.log('Bills sample columns:', Object.keys(billsSample[0]));
    } else {
      console.log('Bills table is currently empty of records (post-cleanup).');
    }
  }

  // 2. Check customers table
  const { data: custSample, error: custErr } = await supabase
    .from('customers')
    .select('*')
    .limit(1);

  if (custErr) {
    console.error('Error querying customers:', custErr);
  } else {
    console.log('Customers query success.');
    if (custSample && custSample.length > 0) {
      console.log('Customers sample columns:', Object.keys(custSample[0]));
    } else {
      console.log('Customers table is currently empty of records.');
    }
  }

  console.log('\n--- SCHEMA INSPECTION COMPLETED SAFELY ---');
}

inspect().then(() => process.exit(0)).catch((err) => {
  console.error('Inspection fatal error:', err);
  process.exit(1);
});
