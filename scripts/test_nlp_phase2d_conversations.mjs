// scripts/test_nlp_phase2d_conversations.mjs
// Phase 2D Multi-Turn Practical Conversation Test Runner

import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Module from 'node:module';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, '..');

// Register TS hook with stub for native modules
const origLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request.startsWith('expo-') || request.startsWith('react-native')) {
    return {};
  }
  return origLoad.call(this, request, parent, isMain);
};

Module._extensions['.ts'] = (mod, filename) => mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true }, fileName: filename,
}).outputText, filename);

const { createNlpSession } = Module.createRequire(path.join(root, 'src/services/nlp/index.ts'))('./index.ts');
const { fixture } = await import('./test_nlp_phase2d_coverage.mjs');
const { conversationsCorpus } = await import('./fixtures/phase2d_conversations_corpus.mjs');

async function runConversations() {
  const f = fixture();
  // Read-only safety
  f.db.exec('PRAGMA query_only = ON');

  const now = new Date('2026-10-24T12:00:00.000Z');

  const summary = {
    totalConversations: conversationsCorpus.length,
    passedConversations: 0,
    failedConversations: 0,
    totalTurns: 0,
    passedTurns: 0,
    failedTurns: 0,
    categories: {},
    failures: []
  };

  const timings = [];

  for (const conv of conversationsCorpus) {
    const session = createNlpSession();
    let convPassed = true;
    const cat = conv.category;
    if (!summary.categories[cat]) {
      summary.categories[cat] = { total: 0, passed: 0, turns: 0, passedTurns: 0 };
    }
    summary.categories[cat].total++;

    for (let i = 0; i < conv.turns.length; i++) {
      const turn = conv.turns[i];
      summary.totalTurns++;
      summary.categories[cat].turns++;

      const start = performance.now();
      let res;
      try {
        res = await session.ask(f.adapter, turn.user, now);
        const elapsed = performance.now() - start;
        timings.push(elapsed);

        // Verify kind
        assert.equal(res.kind, turn.expectedKind, `Turn ${i + 1} "${turn.user}" expected kind ${turn.expectedKind}, got ${res.kind} (${res.text})`);

        // Verify choices
        if (turn.assertChoices) {
          assert(res.choices && res.choices.length > 0, `Turn ${i + 1} "${turn.user}" expected choices, got none`);
        }

        // Verify text patterns
        if (turn.assertText) {
          const patterns = Array.isArray(turn.assertText) ? turn.assertText : [turn.assertText];
          for (const pat of patterns) {
            assert(pat.test(res.text), `Turn ${i + 1} "${turn.user}" text did not match pattern ${pat}:\n${res.text}`);
          }
        }

        summary.passedTurns++;
        summary.categories[cat].passedTurns++;
      } catch (err) {
        convPassed = false;
        summary.failedTurns++;
        summary.failures.push({
          convId: conv.id,
          title: conv.title,
          turnIndex: i + 1,
          user: turn.user,
          error: err.message,
          response: res ? { kind: res.kind, text: res.text } : null
        });
        break; // stop conversation on error
      }
    }

    if (convPassed) {
      summary.passedConversations++;
      summary.categories[cat].passed++;
    } else {
      summary.failedConversations++;
    }
  }

  f.db.close();

  // Metrics
  timings.sort((a, b) => a - b);
  const medianLatency = timings[Math.floor(timings.length / 2)] || 0;
  const p95Latency = timings[Math.floor(timings.length * 0.95)] || 0;
  const maxLatency = timings[timings.length - 1] || 0;

  console.log('--- PHASE 2D MULTI-TURN CONVERSATIONS RESULTS ---');
  console.log(`Conversations: ${summary.passedConversations}/${summary.totalConversations} passed (${((summary.passedConversations / summary.totalConversations) * 100).toFixed(1)}%)`);
  console.log(`Turns: ${summary.passedTurns}/${summary.totalTurns} passed (${((summary.passedTurns / summary.totalTurns) * 100).toFixed(1)}%)`);
  console.log('\nPer-Category Breakdown:');
  for (const [c, stats] of Object.entries(summary.categories)) {
    console.log(`  ${c.padEnd(15)}: ${stats.passed}/${stats.total} convs (${((stats.passed / stats.total) * 100).toFixed(1)}%), ${stats.passedTurns}/${stats.turns} turns`);
  }

  console.log(`\nLatency (host Node.js DatabaseSync): median=${medianLatency.toFixed(3)}ms, p95=${p95Latency.toFixed(3)}ms, max=${maxLatency.toFixed(3)}ms`);

  if (summary.failures.length > 0) {
    console.log(`\nFailures (${summary.failures.length}):`);
    for (const fail of summary.failures) {
      console.log(`  [${fail.convId}] Turn ${fail.turnIndex} "${fail.user}": ${fail.error}`);
    }
  }

  const outData = {
    summary: {
      ...summary,
      metrics: {
        conversationsSuccessRate: (summary.passedConversations / summary.totalConversations) * 100,
        turnsSuccessRate: (summary.passedTurns / summary.totalTurns) * 100,
        medianLatencyMs: medianLatency,
        p95LatencyMs: p95Latency,
        maxLatencyMs: maxLatency
      }
    }
  };

  fs.writeFileSync(path.join(root, 'docs/nlp/phase-2d-conversations-results.json'), JSON.stringify(outData, null, 2));

  return summary;
}

runConversations();
