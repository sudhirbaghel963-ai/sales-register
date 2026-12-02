/**
 * Incremental RAG Knowledge Base Ingestion Script for Apex AI Assistant.
 *
 * Usage:
 *   npx tsx scripts/ingest-knowledge.ts [--dry-run] [--force] [--no-prune]
 *
 * Required environment variables:
 *   GEMINI_API_KEY              - Server-side Google Gemini API key
 *   SUPABASE_URL                - Supabase project URL (falls back to VITE_SUPABASE_URL)
 *   SUPABASE_SERVICE_ROLE_KEY   - Supabase service role key (bypasses RLS strictly in CLI ingestion)
 *
 * Optional environment variables:
 *   GEMINI_EMBEDDING_MODEL      - Defaults to 'gemini-embedding-001'
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { createClient } from '@supabase/supabase-js';
import { SALES_REGISTER_KNOWLEDGE_BASE, type KnowledgeDocumentChunk } from '../src/ai/knowledgeBase';

const EMBEDDING_DIM = 768;

function loadEnvFile(filePath: string) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf-8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = val;
    }
  }
}

export function computeChunkHash(chunk: KnowledgeDocumentChunk): string {
  const payload = JSON.stringify({
    docKey: chunk.docKey,
    title: chunk.title,
    category: chunk.category,
    content: chunk.content,
    metadata: chunk.metadata,
  });
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export function buildEmbeddingInput(chunk: KnowledgeDocumentChunk): string {
  const keywords = chunk.metadata.keywords.join(', ');
  return `Title: ${chunk.title}\nCategory: ${chunk.category}\nModule: ${chunk.metadata.module}\nKeywords: ${keywords}\n\n${chunk.content}`;
}

async function main() {
  const args = new Set(process.argv.slice(2));
  const isDryRun = args.has('--dry-run');
  const forceReembed = args.has('--force');
  const pruneRemoved = !args.has('--no-prune');

  // Load .env files gently without overwriting shell env
  const rootDir = process.cwd();
  loadEnvFile(path.join(rootDir, '.env.local'));
  loadEnvFile(path.join(rootDir, '.env'));

  const embeddingModel = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const geminiApiKey = process.env.GEMINI_API_KEY || '';

  console.log(`Apex AI Knowledge Ingestion (${SALES_REGISTER_KNOWLEDGE_BASE.length} chunks, model=${embeddingModel}, dim=${EMBEDDING_DIM})`);

  if (isDryRun) {
    for (const chunk of SALES_REGISTER_KNOWLEDGE_BASE) {
      const hash = computeChunkHash(chunk).slice(0, 12);
      console.log(`  [DRY-RUN] ${chunk.docKey} (${chunk.category}) len=${chunk.content.length} sha256=${hash}...`);
    }
    console.log('Dry run complete. No API calls or database writes performed.');
    return;
  }

  if (!supabaseUrl || !serviceRoleKey || !geminiApiKey) {
    console.error(
      'Missing required environment variables: ' +
        [
          !supabaseUrl && 'SUPABASE_URL (or VITE_SUPABASE_URL)',
          !serviceRoleKey && 'SUPABASE_SERVICE_ROLE_KEY',
          !geminiApiKey && 'GEMINI_API_KEY',
        ]
          .filter(Boolean)
          .join(', ')
    );
    process.exit(1);
  }

  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Fetch existing hashes to support incremental updates
  const { data: existingRows, error: fetchError } = await supabase
    .from('ai_knowledge_chunks')
    .select('doc_key, content_hash');

  if (fetchError) {
    console.error('Failed to read existing ai_knowledge_chunks rows:', fetchError.message);
    process.exit(1);
  }

  const existingHashByKey = new Map<string, string>(
    (existingRows || []).map((row) => [row.doc_key as string, row.content_hash as string])
  );

  let skipped = 0;
  let upserted = 0;

  for (const chunk of SALES_REGISTER_KNOWLEDGE_BASE) {
    const contentHash = computeChunkHash(chunk);
    const prevHash = existingHashByKey.get(chunk.docKey);

    if (!forceReembed && prevHash === contentHash) {
      skipped++;
      continue;
    }

    const embedRes = await ai.models.embedContent({
      model: embeddingModel,
      contents: buildEmbeddingInput(chunk),
      config: {
        outputDimensionality: EMBEDDING_DIM,
      },
    });

    const values = embedRes.embeddings?.[0]?.values;
    if (!values || values.length !== EMBEDDING_DIM) {
      throw new Error(
        `Unexpected embedding dimensions for ${chunk.docKey}: got ${values?.length ?? 0}, expected ${EMBEDDING_DIM}`
      );
    }

    const { error: upsertError } = await supabase.from('ai_knowledge_chunks').upsert(
      {
        doc_key: chunk.docKey,
        title: chunk.title,
        category: chunk.category,
        content: chunk.content,
        metadata: chunk.metadata,
        content_hash: contentHash,
        embedding: values,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'doc_key' }
    );

    if (upsertError) {
      throw new Error(`Failed upserting chunk ${chunk.docKey}: ${upsertError.message}`);
    }

    upserted++;
    console.log(`  [UPSERTED] ${chunk.docKey} (${chunk.category})`);
  }

  let pruned = 0;
  if (pruneRemoved) {
    const activeKeys = new Set(SALES_REGISTER_KNOWLEDGE_BASE.map((c) => c.docKey));
    const staleKeys = Array.from(existingHashByKey.keys()).filter((k) => !activeKeys.has(k));
    if (staleKeys.length > 0) {
      const { error: deleteError } = await supabase
        .from('ai_knowledge_chunks')
        .delete()
        .in('doc_key', staleKeys);
      if (deleteError) {
        throw new Error(`Failed pruning stale chunks: ${deleteError.message}`);
      }
      pruned = staleKeys.length;
      console.log(`  [PRUNED] ${pruned} stale knowledge chunks`);
    }
  }

  console.log(`Done. Upserted=${upserted}, UnchangedSkipped=${skipped}, Pruned=${pruned}`);
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]).endsWith(path.join('scripts', 'ingest-knowledge.ts'));

if (isEntrypoint) {
  main().catch((err) => {
    console.error('Ingestion failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
