import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runAudit, bisayaCorpus } from './audit_bisaya_phase2e.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'nlp', 'phase-2e');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

async function main() {
  const { counts, total, results } = await runAudit();
  
  const gaps = results.filter(r => r.classification !== 'SUPPORTED_CORRECT');
  
  const jsonOutput = {
    metadata: {
      title: "BaligyaPOS Phase 2E — Everyday Cebuano / Bisaya Merchant Questions Audit Corpus",
      auditDate: "2026-10-24",
      frozenBusinessDate: "2026-10-24T12:00:00.000Z",
      language: "ceb (Cebuano / Bisaya)",
      totalQuestions: total,
      categories: [
        "sales",
        "inventory",
        "utang",
        "payments",
        "expenses",
        "overview",
        "unsupported"
      ],
      linguisticFeaturesCovered: [
        "ligature_-y (may = ma'y / man ang, unsay, kinsay, pilay)",
        "ligature_-g / contraction (bag = ba'g / ba ug, pinakadakog)",
        "ligature_-a (adlawa, semanaha, buwana, halina)",
        "ligature_-ng (pinakadakong)",
        "contraction_pay (pa'y = pa ang / pa ug)",
        "contraction_siyay (siya ug / siya'y)",
        "contraction_wa (wala)",
        "inverted_word_order (topic-first predicate dislocation)",
        "regional_synonyms (ulihing, angay, pamalit)",
        "verbal_morphology (nakompra, nakahalin, nakabayad)",
        "enclitic_clusters (na lag = na lang ug, kumusta man)",
        "deictic_particles (diha)",
        "headcount_interrogatives (pila kabuok tawo)"
      ]
    },
    counts,
    total,
    gaps,
    results
  };

  const jsonPath = path.join(outDir, 'bisaya-questions.json');
  fs.writeFileSync(jsonPath, JSON.stringify(jsonOutput, null, 2), 'utf8');
  console.log(`Saved JSON corpus to: ${jsonPath}`);
  console.log(`Summary: Total=${total}, Correct=${counts.SUPPORTED_CORRECT}, Fragile=${counts.SUPPORTED_BUT_FRAGILE}, Misclassified=${counts.MISCLASSIFIED}, Missing=${counts.MISSING_CAPABILITY}, UnsupportedByData=${counts.UNSUPPORTED_BY_DATA}`);
}

main().catch(console.error);
