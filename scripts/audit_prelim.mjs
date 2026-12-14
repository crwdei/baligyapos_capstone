import { detectIntent } from '../src/services/nlp/intents.ts';
import { normalize } from '../src/services/nlp/normalize.ts';
import { parseDates } from '../src/services/nlp/dates.ts';

const questions = [
  'Pila atong halin karon?',
  'Kumusta atong sales today?',
  'Pila nahalin gahapon?',
  'Mas dako ba atong halin karon?',
  'Pila nahalin this week?',
  'Unsa nga adlaw pinakadako atong halin?',
  'Pila ka transactions karon?',
  'Pila ang cash sales?',
  'Pila ang GCash sales?',
  'Naa bay halin karong buntaga?'
];
for (const q of questions) {
  const norm = normalize(q);
  const intent = detectIntent(norm);
  const date = parseDates(norm, new Date('2026-10-24T12:00:00Z'));
  console.log(q, '->', JSON.stringify({ intent, date }));
}
