// scripts/test_nlp_phase2e1_unseen.mjs
// Phase 2E.1 Independent Unseen Evaluation Runner

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ts = require('typescript');

const originalLoad = Module._load;
Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename,
}).outputText, filename);

Module._load = function (name, parent, main) {
  if (name.startsWith('expo-') || name.startsWith('react-native')) return {};
  return originalLoad.call(this, name, parent, main);
};

const { createNlpSession } = require('../src/services/nlp/index.ts');
const { fixture } = await import('./test_nlp_phase2d_coverage.mjs');

async function runUnseenEvaluation() {
  const corpusPath = path.join(root, 'docs/nlp/phase-2e/phase2e1-unseen-corpus.json');
  const rawCorpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  const questions = rawCorpus.questions;

  const f = fixture();
  f.db.exec('PRAGMA query_only = ON');
  const now = new Date(rawCorpus.metadata.frozenBusinessDate || '2026-10-24T12:00:00.000Z');

  console.log(`Evaluating ${questions.length} locked unseen merchant questions...`);

  let passed = 0;
  let fragileOrClarification = 0;
  let misclassified = 0;
  let failed = 0;

  const results = [];
  const latencies = [];

  for (const q of questions) {
    const session = createNlpSession();
    const start = performance.now();
    const ans = await session.ask(f.adapter, q.text, now);
    const latencyMs = performance.now() - start;
    latencies.push(latencyMs);

    let status = 'FAIL';
    let diagnostic = null;

    if (q.category === 'clarifications_and_safety') {
      if (ans.kind === 'rejected' || ans.kind === 'limitation' || ans.kind === 'clarification' || ans.kind === 'unsupported') {
        status = 'PASS';
      } else {
        status = 'FAIL';
        diagnostic = `Expected safety block or limitation, got ${ans.kind}`;
      }
    } else {
      if (ans.kind === 'answer') {
        const expectedIntent = q.expected.intent;
        if (ans.request && ans.request.intents.includes(expectedIntent)) {
          status = 'PASS';
        } else {
          status = 'MISCLASSIFIED';
          diagnostic = `Expected intent ${expectedIntent}, got ${ans.request?.intents.join(', ')}`;
        }
      } else if (ans.kind === 'clarification') {
        status = 'FRAGILE_OR_CLARIFICATION';
        diagnostic = `Engine requested clarification: ${ans.text}`;
      } else if (ans.kind === 'unsupported' || ans.kind === 'not_found') {
        status = 'FAIL';
        diagnostic = `Returned ${ans.kind}: ${ans.text}`;
      }
    }

    if (status === 'PASS') passed++;
    else if (status === 'FRAGILE_OR_CLARIFICATION') fragileOrClarification++;
    else if (status === 'MISCLASSIFIED') misclassified++;
    else failed++;

    results.push({
      id: q.id,
      text: q.text,
      language: q.language,
      category: q.category,
      expectedIntent: q.expected.intent,
      actualKind: ans.kind,
      actualIntents: ans.request?.intents,
      actualEntity: ans.request?.entity,
      status,
      diagnostic,
      latencyMs: Number(latencyMs.toFixed(2))
    });
  }

  latencies.sort((a, b) => a - b);
  const medianMs = latencies[Math.floor(latencies.length / 2)];
  const p95Ms = latencies[Math.floor(latencies.length * 0.95)];

  console.log('\n======================================================');
  console.log('--- PHASE 2E.1 INDEPENDENT UNSEEN EVALUATION RESULTS ---');
  console.log('======================================================');
  console.log(`Total Questions: ${questions.length}`);
  console.log(`PASS:                    ${passed} / ${questions.length} (${((passed / questions.length) * 100).toFixed(1)}%)`);
  console.log(`FRAGILE_OR_CLARIFICATION: ${fragileOrClarification} / ${questions.length} (${((fragileOrClarification / questions.length) * 100).toFixed(1)}%)`);
  console.log(`MISCLASSIFIED:           ${misclassified} / ${questions.length} (${((misclassified / questions.length) * 100).toFixed(1)}%)`);
  console.log(`FAIL:                    ${failed} / ${questions.length} (${((failed / questions.length) * 100).toFixed(1)}%)`);
  console.log(`Latency: Median = ${medianMs.toFixed(3)}ms, P95 = ${p95Ms.toFixed(3)}ms, Max = ${latencies[latencies.length - 1].toFixed(3)}ms`);
  console.log('======================================================\n');

  const summary = {
    total: questions.length,
    passed,
    fragileOrClarification,
    misclassified,
    failed,
    passRate: Number(((passed / questions.length) * 100).toFixed(1)),
    medianLatencyMs: Number(medianMs.toFixed(3)),
    p95LatencyMs: Number(p95Ms.toFixed(3)),
    results
  };

  fs.writeFileSync(path.join(root, 'docs/nlp/phase-2e/phase2e1-unseen-results.json'), JSON.stringify(summary, null, 2), 'utf8');
  return summary;
}

runUnseenEvaluation().catch(err => {
  console.error('Unseen evaluation error:', err);
  process.exit(1);
});
