// scripts/fixtures/phase2e1_conversations_corpus.mjs
// Phase 2E.1 Independent Quality Audit: Complex Multi-Turn Dialogues (10–15 turns each)
// Specifically testing pronoun resolution (he, she, siya, iyang), date comparison chaining,
// product/customer entity persistence, topic interruptions, pagination, and context resets.

export const conversationsCorpusPhase2E1 = [
  // =========================================================================
  // 1. PRONOUN RESOLUTION: MALE ENGLISH (he, his, him)
  // =========================================================================
  {
    id: 'CONV_P2E1_01',
    category: 'pronoun_resolution',
    title: 'English male customer pronoun resolution chain (he, his, him) with Juan Cruz',
    turns: [
      { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'How much does he owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/, /₱20\.00/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'How much does he owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    ]
  },

  // =========================================================================
  // 2. PRONOUN RESOLUTION: FEMALE ENGLISH (she, her)
  // =========================================================================
  {
    id: 'CONV_P2E1_02',
    category: 'pronoun_resolution',
    title: 'English female customer pronoun resolution chain (she, her) with Juana Cruz',
    turns: [
      { user: 'How much does Juana Cruz owe?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'How much does she owe?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'When did she last pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/, /₱10\.00/] },
      { user: 'How much did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'When did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'How much did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'How much does Juana Cruz owe?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'When did she last pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'How much did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'How much does she owe?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'When did she last pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'How much did she pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    ]
  },

  // =========================================================================
  // 3. PRONOUN RESOLUTION: CEBUANO / BISAYA (siya, iyang, niya)
  // =========================================================================
  {
    id: 'CONV_P2E1_03',
    category: 'pronoun_resolution',
    title: 'Cebuano customer pronoun memory chain (siya, iyang, niya) with alternating entities',
    turns: [
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Pila pa iyang balanse?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/, /₱20\.00/] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'Pila pa iyang utang?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Pila pa utang ni Juana Cruz?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Pila pa iyang balanse?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/, /₱10\.00/] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'Kanus-a siya nibayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'Pila pa iyang utang?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    ]
  },

  // =========================================================================
  // 4. PRONOUN RESOLUTION: TAGALOG (siya, kanyang, niya)
  // =========================================================================
  {
    id: 'CONV_P2E1_04',
    category: 'pronoun_resolution',
    title: 'Tagalog customer pronoun memory chain (siya, kanyang, niya) with Juana & Juan Cruz',
    turns: [
      { user: 'Magkano utang ni Juana Cruz?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Magkano pa ang kanyang balanse?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/, /₱10\.00/] },
      { user: 'Magkano ang kanyang ibinayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'Kailan siya nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'Magkano ang ibinayad niya?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'Magkano pa ang kanyang utang?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱90\.00/] },
      { user: 'Magkano utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/, /₱20\.00/] },
      { user: 'Magkano ang ibinayad niya?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Magkano pa ang kanyang utang?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kailan siya nagbayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'Magkano ang kanyang ibinayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Magkano pa ang kanyang balanse?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    ]
  },

  // =========================================================================
  // 5. PRONOUN RESOLUTION: SUPERLATIVE DEBTOR CHAIN
  // =========================================================================
  {
    id: 'CONV_P2E1_05',
    category: 'pronoun_resolution',
    title: 'Superlative debtor discovery and subsequent pronoun resolution chain',
    turns: [
      { user: 'Who owes the most debt?', expectedKind: 'answer', assertText: [/Debtor Customer 15/] },
      { user: 'How much does he owe?', expectedKind: 'answer', assertText: [/Debtor Customer 15/, /₱120\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Debtor Customer 15/, /No recorded payment/i] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Debtor Customer 15/, /No recorded payment/i] },
      { user: 'Who owes money?', expectedKind: 'answer', assertText: [/Debtor Customer 15/] },
      { user: 'Kinsa ang pinakadako og utang?', expectedKind: 'answer', assertText: [/Debtor Customer 15/] },
      { user: 'Pila pa iyang utang?', expectedKind: 'answer', assertText: [/Debtor Customer 15/, /₱120\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Debtor Customer 15/, /No recorded payment/i] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Debtor Customer 15/, /No recorded payment/i] },
      { user: 'Who owes the most?', expectedKind: 'answer', assertText: [/Debtor Customer 15/] },
      { user: 'How much does he owe?', expectedKind: 'answer', assertText: [/Debtor Customer 15/, /₱120\.00/] },
    ]
  },

  // =========================================================================
  // 6. DATE COMPARISON CHAINING: ENGLISH MULTI-STEP COMPARATIVE ANALYSIS
  // =========================================================================
  {
    id: 'CONV_P2E1_06',
    category: 'date_comparison_chaining',
    title: 'English deep date comparison chaining across 4 distinct business dates with payment shifts',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/, /3 receipts/i] },
      { user: 'And yesterday?', expectedKind: 'answer', assertText: [/₱80\.00/, /1 receipts/i] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/Higher sales in 2026-10-24/i, /₱155\.00/] },
      { user: 'What is the difference?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
      { user: 'What percentage?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
      { user: 'And 2026-10-22?', expectedKind: 'answer', assertText: [/₱120\.00/, /1 receipts/i] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/Higher sales in 2026-10-24/i, /₱155\.00/] },
      { user: 'What is the difference?', expectedKind: 'answer', assertText: [/\+₱35\.00/] },
      { user: 'And 2026-10-20?', expectedKind: 'answer', assertText: [/₱100\.00/, /1 receipts/i] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/Higher sales in 2026-10-24/i, /₱155\.00/] },
      { user: 'What is the difference?', expectedKind: 'answer', assertText: [/\+₱55\.00/] },
      { user: 'How much cash sales today?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'How about cashless sales today?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'How about credit sales today?', expectedKind: 'answer', assertText: [/UTANG/i, /₱50\.00/] },
      { user: 'What total sales today?', expectedKind: 'answer', assertText: [/₱155\.00/, /3 receipts/i] },
    ]
  },

  // =========================================================================
  // 7. DATE COMPARISON CHAINING: CEBUANO / BISAYA MULTI-PERIOD DELTAS
  // =========================================================================
  {
    id: 'CONV_P2E1_07',
    category: 'date_comparison_chaining',
    title: 'Cebuano sales date chain with algebraic deltas and payment breakdown shifts',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/, /3 resibo/i] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/, /1 resibo/i] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako nga halin sa 2026-10-24/i, /₱155\.00/] },
      { user: 'Pila ang diperensya?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
      { user: 'Pila ka percent?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
      { user: 'Unya adtong 2026-10-22?', expectedKind: 'answer', assertText: [/₱120\.00/, /1 resibo/i] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako nga halin sa 2026-10-24/i, /₱155\.00/] },
      { user: 'Pila ang diperensya?', expectedKind: 'answer', assertText: [/\+₱35\.00/] },
      { user: 'Unya adtong 2026-10-20?', expectedKind: 'answer', assertText: [/₱100\.00/, /1 resibo/i] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako nga halin sa 2026-10-24/i, /₱155\.00/] },
      { user: 'Pila cash sales karon?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Unya cashless sales karon?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'Pila credit sales karon?', expectedKind: 'answer', assertText: [/UTANG/i, /₱50\.00/] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/, /3 resibo/i] },
    ]
  },

  // =========================================================================
  // 8. ENTITY PERSISTENCE: PRODUCT PERSISTENCE & DISAMBIGUATION
  // =========================================================================
  {
    id: 'CONV_P2E1_08',
    category: 'entity_persistence',
    title: 'Product entity persistence across multiple items, low-stock sets, and disambiguation',
    turns: [
      { user: 'Do we have Coke 1.5L in stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc|5 units/i] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc|5 units/i] },
      { user: 'Do we have Lucky Me Pancit Canton in stock?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc|2 units/i] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc|2 units/i] },
      { user: 'Do we have Sardinas 555 in stock?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc|20 units/i] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc|20 units/i] },
      { user: 'What products are low in stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Which of those is the best seller?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'How many units left of those?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'What should I restock first?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'May Coke pa ba?', expectedKind: 'clarification', assertChoices: true },
      { user: '1', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc|5 units/i] },
      { user: 'What is its stock?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc|5 units/i] },
    ]
  },

  // =========================================================================
  // 9. ENTITY PERSISTENCE: CEBUANO PRODUCT REFERENTS (ana, nila)
  // =========================================================================
  {
    id: 'CONV_P2E1_09',
    category: 'entity_persistence',
    title: 'Cebuano product entity persistence and pronoun referent chain (ana, nila)',
    turns: [
      { user: 'Naa pay Coke 1.5L?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc|5 units/i] },
      { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc|5 units/i] },
      { user: 'Naa pay Lucky Me Pancit Canton?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc|2 units/i] },
      { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc|2 units/i] },
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Kinsa ana ang pinakahalin?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Pila nahabilin nila?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Unsa akong unahon og kompra?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Naa pay Sardinas 555?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc|20 units/i] },
      { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Sardinas 555/, /20 pc|20 units/i] },
      { user: 'Naa pay Coke Mismo?', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc|15 units/i] },
      { user: 'Pila pa kabuok ana?', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc|15 units/i] },
    ]
  },

  // =========================================================================
  // 10. TOPIC INTERRUPTIONS: 15-TURN CROSS-DOMAIN MARATHON (ENGLISH)
  // =========================================================================
  {
    id: 'CONV_P2E1_10',
    category: 'topic_interruptions',
    title: 'English 15-turn cross-domain marathon: Sales -> Stock -> Debt -> Expenses -> Purchases -> Sales',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'And yesterday?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/Higher sales in 2026-10-24/i, /₱155\.00/] },
      { user: 'What products are low in stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Which of those is the best seller?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/, /₱20\.00/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Total expenses today', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'And yesterday expenses?', expectedKind: 'answer', assertText: [/₱50\.00/] },
      { user: 'Total purchases today', expectedKind: 'answer', assertText: [/₱500\.00/] },
      { user: 'And yesterday purchases?', expectedKind: 'answer', assertText: [/₱350\.00/] },
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'How much cash sales today?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'How about cashless sales today?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
    ]
  },

  // =========================================================================
  // 11. TOPIC INTERRUPTIONS: 14-TURN CEBUANO / BISAYA RETAIL OPERATIONS CYCLE
  // =========================================================================
  {
    id: 'CONV_P2E1_11',
    category: 'topic_interruptions',
    title: 'Cebuano 14-turn cross-domain operations cycle: Halin -> Stock -> Utang -> Gasto -> Kompra -> Halin',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako nga halin/i, /₱155\.00/] },
      { user: 'Unsa atong low stock karon?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Kinsa ana ang pinakahalin?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'Pila atong gasto karon?', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'Unya gasto gahapon?', expectedKind: 'answer', assertText: [/₱50\.00/] },
      { user: 'Total purchases today', expectedKind: 'answer', assertText: [/₱500\.00/] },
      { user: 'And yesterday purchases?', expectedKind: 'answer', assertText: [/₱350\.00/] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Pila cash sales?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Pila cashless sales?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
    ]
  },

  // =========================================================================
  // 12. PAGINATION: FULL MULTI-TURN NAVIGATION & INTERRUPTION GUARDS
  // =========================================================================
  {
    id: 'CONV_P2E1_12',
    category: 'pagination',
    title: 'Multi-turn product catalog and debtor list pagination with boundary guards and topic reset',
    turns: [
      { user: 'Show all products', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 3/i, /Pantry Item/] },
      { user: 'Next page', expectedKind: 'answer', assertText: [/Page 3 of 3/i, /Pantry Item/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 3 of 3/i, /End of list|Katapusan sa lista|Dulo ng listahan|go back/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 2 of 3/i] },
      { user: 'Prev', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/] },
      { user: 'Who owes money?', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Juan Cruz/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /End of debt list|Dulo ng listahan|Katapusan sa lista/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Prev', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Next', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i] },
    ]
  },

  // =========================================================================
  // 13. PAGINATION: MULTILINGUAL DEBTOR & STALE DEBT NAVIGATION
  // =========================================================================
  {
    id: 'CONV_P2E1_13',
    category: 'pagination',
    title: 'Multilingual customer debt and stale debt pagination stepping (Tagalog / Cebuano / English)',
    turns: [
      { user: 'Ipakita tanan naay utang', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Juan Cruz/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Dulo ng listahan|Katapusan sa lista|End of debt list/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Prev', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Next page', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Juan Cruz/] },
      { user: 'Susunod na pahina', expectedKind: 'answer', assertText: [/Page 2 of 2/i, /Dulo ng listahan|Katapusan sa lista|End of debt list/i] },
      { user: 'Nakaraan', expectedKind: 'answer', assertText: [/Page 1 of 2/i, /Debtor Customer 15/] },
      { user: 'Kinsa dugay na wala kabayad?', expectedKind: 'answer', assertText: [/wala kabayad|stale|debt/i, /Page 1 of 2/i] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/Page 2 of 2/i] },
      { user: 'Miagi', expectedKind: 'answer', assertText: [/Page 1 of 2/i] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Sunod', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i] },
    ]
  },

  // =========================================================================
  // 14. CONTEXT RESETS: 5-MIN INACTIVITY TIMEOUT & EXPLICIT RESETS
  // =========================================================================
  {
    id: 'CONV_P2E1_14',
    category: 'context_resets',
    title: 'Temporal inactivity timeout (300,000ms) and explicit multilingual context reset validation',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/], timeOffsetSec: 0 },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/], timeOffsetSec: 30 },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako/i, /₱155\.00/], timeOffsetSec: 60 },
      // Jump 360 seconds (6 minutes later) -> context must be expired!
      { user: 'Pila ang difference?', expectedKind: 'clarification', assertText: [/Unsang hilisgutan|Which topic|Ano ang paksa/i], timeOffsetSec: 420 },
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/], timeOffsetSec: 430 },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/], timeOffsetSec: 440 },
      { user: 'new topic', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i], timeOffsetSec: 450 },
      { user: 'Unya gahapon?', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i], timeOffsetSec: 460 },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/], timeOffsetSec: 470 },
      { user: 'bag-ong hilisgutan', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i], timeOffsetSec: 480 },
      { user: 'Next', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i], timeOffsetSec: 490 },
      { user: 'Show all products', expectedKind: 'answer', assertText: [/Page 1 of 3/i, /Coke 1\.5L/], timeOffsetSec: 500 },
      { user: 'Next', expectedKind: 'answer', assertText: [/Page 2 of 3/i, /Pantry Item/], timeOffsetSec: 510 },
      // Jump another 360 seconds (6 minutes later) -> pagination context must be expired!
      { user: 'Next', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa/i], timeOffsetSec: 870 },
    ]
  }
];
