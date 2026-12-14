// scripts/fixtures/phase2e_conversations_corpus.mjs
// Phase 2E Independent Quality Audit — 28 Realistic Multi-Turn Conversations (8–15 turns each)

export const conversationsCorpus = [
  // =========================================================================
  // CATEGORY 1: PRONOUN MEMORY & CUSTOMER REFERENTS (CONV_E01 - CONV_E04)
  // =========================================================================
  {
    id: 'CONV_E01',
    category: 'pronoun_memory',
    title: 'Cebuano customer pronoun memory chain with Juan Cruz',
    turns: [
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Pila pa iyang balanse?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/, /₱20\.00/] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
    ]
  },
  {
    id: 'CONV_E02',
    category: 'pronoun_memory',
    title: 'Tagalog customer pronoun memory chain with Juana Cruz',
    turns: [
      { user: 'Magkano utang ni Juana Cruz?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Magkano pa ang kanyang balanse?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/, /₱10\.00/] },
      { user: 'Magkano ang kanyang ibinayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'Kailan siya nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'Magkano ang ibinayad niya?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'When did she last pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'How much did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'Magkano utang ni Juana Cruz?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
    ]
  },
  {
    id: 'CONV_E03',
    category: 'pronoun_memory',
    title: 'English pronoun memory chain with Juan Cruz (he, him, his) and Juana Cruz (she, her)',
    turns: [
      { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'How much does he owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/, /₱20\.00/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'How much does Juana Cruz owe?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'When did she last pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'How much did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    ]
  },
  {
    id: 'CONV_E04',
    category: 'pronoun_memory',
    title: 'Superlative debtor query followed by pronoun follow-up sequence',
    turns: [
      { user: 'Who owes the most debt?', expectedKind: 'answer', assertText: [/Debtor Customer 15|Juana Cruz/] },
      { user: 'How much does he owe?', expectedKind: 'answer', assertText: [/₱120\.00|₱90\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/payment|recorded/i] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/payment|recorded/i] },
      { user: 'Who owes money?', expectedKind: 'answer', assertText: [/Debtor Customer|Juana Cruz|Juan Cruz/] },
      { user: 'Kinsa ang pinakadako og utang?', expectedKind: 'answer', assertText: [/Debtor Customer 15|Juana Cruz/] },
      { user: 'Pila pa iyang utang?', expectedKind: 'answer', assertText: [/₱120\.00|₱90\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/payment|recorded/i] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/payment|recorded/i] },
      { user: 'Who owes the most?', expectedKind: 'answer', assertText: [/Debtor Customer 15|Juana Cruz/] },
    ]
  },

  // =========================================================================
  // CATEGORY 2: PRODUCT REFERENTS & LOW STOCK SUB-QUERIES (CONV_E05 - CONV_E07)
  // =========================================================================
  {
    id: 'CONV_E05',
    category: 'product_referents',
    title: 'Cebuano product low-stock and referent inspection (ana, nila)',
    turns: [
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Kinsa ana ang pinakahalin?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Pila nahabilin nila?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Unsa akong unahon og kompra?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Naa pay Coke 1.5L?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      { user: 'Naa pay Lucky Me Pancit Canton?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc/] },
      { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc/] },
    ]
  },
  {
    id: 'CONV_E06',
    category: 'product_referents',
    title: 'English product low-stock and pronoun referents (of those, its)',
    turns: [
      { user: 'What products are low in stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Which of those is the best seller?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'How many units left of those?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'What should I restock first?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Do we have Sardinas 555 in stock?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc/] },
      { user: 'Do we have Coke Mismo?', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc/] },
      { user: 'What are the top selling products today?', expectedKind: 'answer', assertText: [/Coke|Lucky Me/] },
    ]
  },
  {
    id: 'CONV_E07',
    category: 'product_referents',
    title: 'Tagalog low stock referents and disambiguation selection flow',
    turns: [
      { user: 'Anong mga paubos na nating tinda?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Alin sa kanila ang pinakamabenta?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Ilan pa ang natitira sa kanila?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Anong dapat unahing bilhin?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'May Coke pa ba?', expectedKind: 'clarification', assertChoices: true },
      { user: '1', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      { user: 'May Coke pa ba?', expectedKind: 'clarification', assertChoices: true },
      { user: '2', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc/] },
    ]
  },

  // =========================================================================
  // CATEGORY 3: DATE FOLLOW-UPS & DEEP COMPARISONS (CONV_E08 - CONV_E11)
  // =========================================================================
  {
    id: 'CONV_E08',
    category: 'date_followups',
    title: 'Cebuano sales date chain and multi-step comparative analysis',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/, /3 resibo|3 receipts/i] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/, /1 resibo|1 receipt/i] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Pila ang diperensya?', expectedKind: 'answer', assertText: [/Diperensya|difference/i, /\+₱75\.00/] },
      { user: 'Pila ka percent?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
      { user: 'Unya adtong 2026-10-22?', expectedKind: 'answer', assertText: [/₱120\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00|₱120\.00/] },
      { user: 'Pila ang difference?', expectedKind: 'answer', assertText: [/Diperensya|difference/i, /\+₱35\.00/] },
      { user: 'Unya adtong 2026-10-21?', expectedKind: 'answer', assertText: [/₱75\.00/] },
      { user: 'Unya adtong 2026-10-20?', expectedKind: 'answer', assertText: [/₱100\.00/] },
      { user: 'Pila cash sales karon?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Unya cashless sales karon?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
    ]
  },
  {
    id: 'CONV_E09',
    category: 'date_followups',
    title: 'Tagalog sales date shifting, comparison and payment mode sequence',
    turns: [
      { user: 'Magkano kabuuang sales ngayon?', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Paano kahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Alin ang mas malaki?', expectedKind: 'answer', assertText: [/Mas malaki|higher/i, /₱155\.00/] },
      { user: 'Magkano ang diperensya?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
      { user: 'Ilang porsyento?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
      { user: 'At noong 2026-10-20?', expectedKind: 'answer', assertText: [/₱100\.00/] },
      { user: 'Alin ang mas malaki?', expectedKind: 'answer', assertText: [/Mas malaki|higher/i, /₱155\.00|₱100\.00/] },
      { user: 'Magkano ang diperensya?', expectedKind: 'answer', assertText: [/\+₱55\.00/] },
      { user: 'Magkano cash sales ngayon?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Eh ang cashless sales ngayon?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'Magkano utang sales ngayon?', expectedKind: 'answer', assertText: [/UTANG/i, /₱50\.00/] },
    ]
  },
  {
    id: 'CONV_E10',
    category: 'date_followups',
    title: 'English sales date shifting and comparative progression',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'And yesterday?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/higher/i, /₱155\.00/] },
      { user: 'What is the difference?', expectedKind: 'answer', assertText: [/difference/i, /\+₱75\.00/] },
      { user: 'What percentage?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
      { user: 'And 2026-10-22?', expectedKind: 'answer', assertText: [/₱120\.00/] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/higher/i, /₱155\.00|₱120\.00/] },
      { user: 'And 2026-10-20?', expectedKind: 'answer', assertText: [/₱100\.00/] },
      { user: 'How about cash sales today?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'And cashless sales today?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
    ]
  },
  {
    id: 'CONV_E11',
    category: 'date_followups',
    title: 'Weekly sales shifts with payment method breakdown',
    turns: [
      { user: 'Total sales this week', expectedKind: 'answer', assertText: [/₱430\.00|₱505\.00|₱155\.00|Period/i] },
      { user: 'And today?', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'And yesterday?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Which one is higher?', expectedKind: 'answer', assertText: [/higher/i, /₱155\.00/] },
      { user: 'What is the difference?', expectedKind: 'answer', assertText: [/difference/i, /\+₱75\.00/] },
      { user: 'What percentage?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
      { user: 'How much cash sales today?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'How about cashless?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'How about credit sales?', expectedKind: 'answer', assertText: [/UTANG/i, /₱50\.00/] },
      { user: 'What is our total sales today?', expectedKind: 'answer', assertText: [/₱155\.00/] },
    ]
  },

  // =========================================================================
  // CATEGORY 4: CONVERSATIONAL CORRECTIONS (CONV_E12 - CONV_E15)
  // =========================================================================
  {
    id: 'CONV_E12',
    category: 'corrections',
    title: 'Cebuano conversational date correction sequence (akong pasabot)',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Dili, gahapon akong pasabot', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Mali, 2026-10-20 akong pasabot', expectedKind: 'answer', assertText: [/₱100\.00/] },
      { user: 'Akong pasabot adtong 2026-10-22', expectedKind: 'answer', assertText: [/₱120\.00/] },
      { user: 'Dili, karon akong pasabot', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Pila cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Dili, cashless akong pasabot', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱0\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱40\.00/] },
    ]
  },
  {
    id: 'CONV_E13',
    category: 'corrections',
    title: 'Tagalog conversational date correction sequence (ibig sabihin)',
    turns: [
      { user: 'Magkano kabuuang sales ngayon?', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Mali, kahapon ang ibig kong sabihin', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Ibig sabihin noong 2026-10-20', expectedKind: 'answer', assertText: [/₱100\.00/] },
      { user: 'Mali, noong 2026-10-22 ang ibig sabihin', expectedKind: 'answer', assertText: [/₱120\.00/] },
      { user: 'Ibig kong sabihin ngayon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Magkano cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Mali, cashless ang ibig sabihin', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'At kahapon?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱0\.00/] },
      { user: 'Alin ang mas malaki?', expectedKind: 'answer', assertText: [/Mas malaki|higher/i, /₱40\.00/] },
      { user: 'Magkano ang diperensya?', expectedKind: 'answer', assertText: [/diperensya|difference/i, /₱40\.00/] },
    ]
  },
  {
    id: 'CONV_E14',
    category: 'corrections',
    title: 'English conversational date correction sequence (i meant)',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'No, yesterday I meant', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'I meant on 2026-10-20', expectedKind: 'answer', assertText: [/₱100\.00/] },
      { user: 'Actually 2026-10-22 I meant', expectedKind: 'answer', assertText: [/₱120\.00/] },
      { user: 'I meant today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'How much cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'I meant cashless', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'And yesterday?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱0\.00/] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/higher/i, /₱40\.00/] },
      { user: 'What is the difference?', expectedKind: 'answer', assertText: [/difference/i, /₱40\.00/] },
    ]
  },
  {
    id: 'CONV_E15',
    category: 'corrections',
    title: 'Metric disambiguation clarification followed by date correction',
    turns: [
      { user: 'Pila atong kita karon?', expectedKind: 'clarification', assertText: [/sales.*profit/i] },
      { user: 'sales', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Dili, gahapon akong pasabot', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Unya karon?', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Pila ang diperensya?', expectedKind: 'answer', assertText: [/Diperensya|difference/i, /\+₱75\.00/] },
      { user: 'Pila ka percent?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
      { user: 'Dili, 2026-10-20 akong pasabot', expectedKind: 'answer', assertText: [/₱100\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
    ]
  },

  // =========================================================================
  // CATEGORY 5: TOPIC SWITCHING MARATHONS (CONV_E16 - CONV_E19)
  // =========================================================================
  {
    id: 'CONV_E16',
    category: 'topic_switch',
    title: 'Cebuano 14-turn domain cycle (Sales -> Inventory -> Utang -> Expenses -> Sales)',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Unsa atong low stock karon?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Kinsa ana ang pinakahalin?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Unsa akong unahon og kompra?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Pila atong gasto karon?', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'Unya gasto gahapon?', expectedKind: 'answer', assertText: [/₱50\.00/] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Pila cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Pila cashless sales?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
    ]
  },
  {
    id: 'CONV_E17',
    category: 'topic_switch',
    title: 'Tagalog 13-turn domain cycle (Sales -> Imbentaryo -> Utang -> Gastos -> Clarification -> Sales)',
    turns: [
      { user: 'Magkano kabuuang sales ngayon?', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Paano kahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Alin ang mas malaki?', expectedKind: 'answer', assertText: [/Mas malaki|higher/i, /₱155\.00/] },
      { user: 'Anong mga paubos na nating paninda?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Alin sa kanila ang pinakamabenta?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Magkano utang ni Juana Cruz?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'Magkano ang kanyang ibinayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'Magkano ang gastos natin ngayon?', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'At noong kahapon ang gastos?', expectedKind: 'answer', assertText: [/₱50\.00/] },
      { user: 'Magkano kita natin ngayon?', expectedKind: 'clarification', assertText: [/sales.*profit/i] },
      { user: 'sales', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Magkano cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
    ]
  },
  {
    id: 'CONV_E18',
    category: 'topic_switch',
    title: 'English 12-turn domain cycle (Sales -> Inventory -> Debt -> Purchases -> Sales)',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'And yesterday?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/higher/i, /₱155\.00/] },
      { user: 'What products are low in stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Which of those is the best seller?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'Total purchases today', expectedKind: 'answer', assertText: [/₱500\.00/] },
      { user: 'And yesterday purchases?', expectedKind: 'answer', assertText: [/₱350\.00/] },
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'How about cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'How about cashless sales?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
    ]
  },
  {
    id: 'CONV_E19',
    category: 'topic_switch',
    title: 'Store overview with multi-domain deep dive sequence',
    turns: [
      { user: 'Kumusta tindahan karon?', expectedKind: 'answer', assertText: [/₱155\.00/, /₱150\.00/] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Unsa akong unahon og kompra?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Kinsa naay utang?', expectedKind: 'answer', assertText: [/Juana Cruz|Debtor Customer/] },
      { user: 'Kinsa pinakadako?', expectedKind: 'answer', assertText: [/Debtor Customer 15|Juana Cruz/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/payment|recorded/i] },
      { user: 'Pila atong gasto karon?', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
    ]
  },

  // =========================================================================
  // CATEGORY 6: MULTI-TURN PAGINATION (CONV_E20 - CONV_E22)
  // =========================================================================
  {
    id: 'CONV_E20',
    category: 'pagination',
    title: 'Active products full multi-turn pagination (forward, backward, boundary)',
    turns: [
      { user: 'Show all products', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 3/i, /Pantry Item/] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/Page 3 of 3/i, /Pantry Item/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 3 of 3/i, /End of list|Katapusan sa lista|Dulo ng listahan|End of debt list|go back/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 2 of 3/i] },
      { user: 'Prev', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/Page 2 of 3/i] },
      { user: 'Balik sa unahan', expectedKind: 'answer', assertText: [/Page 1 of 3/i] },
      { user: 'Show next', expectedKind: 'answer', assertText: [/Page 2 of 3/i] },
      { user: 'Miagi', expectedKind: 'answer', assertText: [/Page 1 of 3/i] },
    ]
  },
  {
    id: 'CONV_E21',
    category: 'pagination',
    title: 'Customer debt multi-turn pagination (Cebuano and English commands)',
    turns: [
      { user: 'Ipakita tanan naay utang', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Juan Cruz/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Dulo ng listahan|bumalik|Katapusan sa lista|End of debt list/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Prev', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Next page', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Juan Cruz/] },
      { user: 'Previous page', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Susunod na pahina', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Juan Cruz/] },
      { user: 'Nakaraan', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Sunod nga pahina', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Juan Cruz/] },
    ]
  },
  {
    id: 'CONV_E22',
    category: 'pagination',
    title: 'Stale debt and credit transactions pagination navigation',
    turns: [
      { user: 'Kinsa dugay na wala kabayad?', expectedKind: 'answer', assertText: [/wala kabayad|stale|debt|customers/i] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/wala kabayad|stale|debt|page/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/wala kabayad|stale|debt|page/i] },
      { user: 'Kinsay nangutang karon?', expectedKind: 'answer', assertText: [/Juan Cruz|utang|nangutang/i] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/nangutang|credit|page/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/nangutang|credit|page/i] },
      { user: 'Show all products', expectedKind: 'answer', assertText: [/Page 1 of 3/i] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 3/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 3/i] },
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    ]
  },

  // =========================================================================
  // CATEGORY 7: CONTEXT RESETS — EXPLICIT & TIMEOUT (CONV_E23 - CONV_E25)
  // =========================================================================
  {
    id: 'CONV_E23',
    category: 'context_resets',
    title: 'Explicit reset commands (new topic, reset, start over)',
    turns: [
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'new topic', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa|What topic/i] },
      { user: 'Unya gahapon?', expectedKind: 'clarification', assertText: [/Unsang hilisgutan|Which topic|Ano ang paksa/i] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'reset', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i] },
      { user: 'Asa mas dako?', expectedKind: 'clarification', assertText: [/Unsang hilisgutan|Which topic|Ano ang paksa/i] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'start over', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i] },
    ]
  },
  {
    id: 'CONV_E24',
    category: 'context_resets',
    title: 'Multilingual reset triggers (bagong paksa, bag-ong hilisgutan)',
    turns: [
      { user: 'Magkano utang ni Juana Cruz?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'bagong paksa', expectedKind: 'clarification', assertText: [/Ano ang paksa|Anong paksa|Which topic|Unsang hilisgutan/i] },
      { user: 'At kahapon?', expectedKind: 'clarification', assertText: [/Ano ang paksa|Anong paksa|Which topic|Unsang hilisgutan/i] },
      { user: 'Magkano kabuuang sales ngayon?', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Paano kahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Alin ang mas malaki?', expectedKind: 'answer', assertText: [/Mas malaki|higher/i, /₱155\.00/] },
      { user: 'bag-ong hilisgutan', expectedKind: 'clarification', assertText: [/Unsang hilisgutan|Which topic|Ano ang paksa|Anong paksa/i] },
      { user: 'Asa mas dako?', expectedKind: 'clarification', assertText: [/Unsang hilisgutan|Which topic|Ano ang paksa|Anong paksa/i] },
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    ]
  },
  {
    id: 'CONV_E25',
    category: 'context_resets',
    title: 'Session inactivity timeout reset (>5 minutes elapsed)',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/], timeOffsetSec: 0 },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/], timeOffsetSec: 30 },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/], timeOffsetSec: 60 },
      // Jump 360 seconds (6 minutes later) -> context must be expired!
      { user: 'Pila ang difference?', expectedKind: 'clarification', assertText: [/Unsang hilisgutan|Which topic|Ano ang paksa/i], timeOffsetSec: 420 },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/], timeOffsetSec: 430 },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/], timeOffsetSec: 440 },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/], timeOffsetSec: 450 },
      // Jump another 360 seconds (6 minutes later)
      { user: 'Next', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i], timeOffsetSec: 810 },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/], timeOffsetSec: 820 },
      { user: 'Pila cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/], timeOffsetSec: 830 },
    ]
  },

  // =========================================================================
  // CATEGORY 8: STALE CONTEXT LEAKAGE GUARDS (CONV_E26 - CONV_E28)
  // =========================================================================
  {
    id: 'CONV_E26',
    category: 'stale_context_guards',
    title: 'Product entity isolation (prevent product leakage into storewide sales)',
    turns: [
      { user: 'Naa pay Coke 1.5L?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      // Next turn: user asks for total store sales. Must NOT leak Coke 1.5L into sales!
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/, /3 resibo|3 receipts/i] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/, /1 resibo|1 receipt/i] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Pila ang difference?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
      { user: 'Naa pay Lucky Me Pancit Canton?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc/] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc/] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Pila cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
    ]
  },
  {
    id: 'CONV_E27',
    category: 'stale_context_guards',
    title: 'Customer debt entity isolation from purchases and expenses',
    turns: [
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      // Next turn: user asks for purchases. Must NOT leak customer into purchases!
      { user: 'Total purchases today', expectedKind: 'answer', assertText: [/₱500\.00/, /purchases|kompra/i] },
      { user: 'And yesterday purchases?', expectedKind: 'answer', assertText: [/₱350\.00/] },
      // Next turn: user asks for expenses. Must NOT leak customer into expenses!
      { user: 'Pila atong gasto karon?', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'Unya gasto gahapon?', expectedKind: 'answer', assertText: [/₱50\.00/] },
      // Next turn: user asks for sales. Must NOT leak customer or expenses into sales!
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Pila pa utang ni Juana Cruz?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
    ]
  },
  {
    id: 'CONV_E28',
    category: 'stale_context_guards',
    title: 'Payment filter isolation across inventory and debt boundaries',
    turns: [
      { user: 'Pila cash sales karon?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Unya cashless sales karon?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      // Switch to inventory: cashless payment filter must NOT restrict inventory!
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Unsa akong unahon og kompra?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      // Switch to customer debt: cashless filter must NOT restrict utang!
      { user: 'Kinsa naay utang?', expectedKind: 'answer', assertText: [/Juana Cruz|Debtor Customer/] },
      { user: 'Kinsa pinakadako?', expectedKind: 'answer', assertText: [/Debtor Customer 15|Juana Cruz/] },
      // Switch back to sales without payment filter: must return complete store sales (₱155.00), not cashless!
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/, /3 resibo|3 receipts/i] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/, /1 resibo|1 receipt/i] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Pila ang difference?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
    ]
  }
];
