// scripts/fixtures/phase2d_conversations_corpus.mjs
// 52 Realistic Multi-turn Conversations for BaligyaPOS Phase 2D Everyday Store Assistant

export const conversationsCorpus = [
  // ==========================================
  // CATEGORY 1: SALES FOLLOW-UPS & COMPARISONS (CONV_01 - CONV_10)
  // ==========================================
  {
    id: 'CONV_01',
    category: 'sales',
    title: 'Conversation A: Sales 5-turn comparison sequence',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/, /3 resibo|3 receipts/i] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/, /1 resibo|1 receipt/i] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/, /\+₱75\.00/] },
      { user: 'Pila ang difference?', expectedKind: 'answer', assertText: [/Diperensya|difference/i, /\+₱75\.00/] },
      { user: 'Pila ka percent?', expectedKind: 'answer', assertText: [/\+93\.8%/, /pagsaka|increase/i] },
    ]
  },
  {
    id: 'CONV_02',
    category: 'sales',
    title: 'Tagalog Sales comparison chain',
    turns: [
      { user: 'Magkano total sales ngayon?', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Paano kahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Alin ang mas malaki?', expectedKind: 'answer', assertText: [/Mas malaki|higher/i, /₱155\.00/] },
      { user: 'Magkano ang diperensya?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
      { user: 'Ilang percent?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
    ]
  },
  {
    id: 'CONV_03',
    category: 'sales',
    title: 'English Sales comparison follow-up',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'How about yesterday?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Which is higher?', expectedKind: 'answer', assertText: [/higher/i, /₱155\.00/] },
      { user: 'What is the difference?', expectedKind: 'answer', assertText: [/\+₱75\.00/] },
      { user: 'What percent?', expectedKind: 'answer', assertText: [/\+93\.8%/] },
    ]
  },
  {
    id: 'CONV_04',
    category: 'sales',
    title: 'Cash vs cashless sales follow-up',
    turns: [
      { user: 'Pila atong cash sales karon?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Unya cashless?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'Pila atong total sales karon?', expectedKind: 'answer', assertText: [/₱155\.00/] },
    ]
  },
  {
    id: 'CONV_05',
    category: 'sales',
    title: 'Taglish cash and cashless breakdown',
    turns: [
      { user: 'Magkano cash benta today?', expectedKind: 'answer', assertText: [/CASH/i, /₱65\.00/] },
      { user: 'Eh ang cashless sales?', expectedKind: 'answer', assertText: [/CASHLESS/i, /₱40\.00/] },
      { user: 'Magkano total sales?', expectedKind: 'answer', assertText: [/₱155\.00/] },
    ]
  },
  {
    id: 'CONV_06',
    category: 'sales',
    title: 'Sales clarification then resolution',
    turns: [
      { user: 'Pila atong kita karon?', expectedKind: 'clarification', assertText: [/sales.*profit/i] },
      { user: 'sales', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
    ]
  },
  {
    id: 'CONV_07',
    category: 'sales',
    title: 'Tagalog sales/profit clarification follow-up',
    turns: [
      { user: 'Magkano benta ngayon?', expectedKind: 'clarification', assertText: [/sales.*profit/i] },
      { user: 'benta', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'At kahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
    ]
  },
  {
    id: 'CONV_08',
    category: 'sales',
    title: 'Transactions count and best day inquiry',
    turns: [
      { user: 'Pila ka transactions karon?', expectedKind: 'answer', assertText: [/3 resibo|3 receipts/i] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/1 resibo|1 receipt/i] },
      { user: 'Unsa nga adlaw pinakadako atong halin karong semanaha?', expectedKind: 'answer', assertText: [/2026-10-24/, /₱155\.00/] },
    ]
  },
  {
    id: 'CONV_09',
    category: 'sales',
    title: 'Sales average and weekly inquiry',
    turns: [
      { user: 'Total sales this week', expectedKind: 'answer', assertText: [/₱335\.00/] },
      { user: 'Average sales kada adlaw this week', expectedKind: 'answer', assertText: [/₱47\.86|₱111\.67|₱33\.57|₱117\.50/] },
      { user: 'Pila nahalin gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
    ]
  },
  {
    id: 'CONV_10',
    category: 'sales',
    title: 'Sales date shift across 3 days',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Unya adtong 2026-10-22?', expectedKind: 'answer', assertText: [/0|Walay|No/i] },
    ]
  },

  // ==========================================
  // CATEGORY 2: INVENTORY & RESTOCKING CHAINS (CONV_11 - CONV_20)
  // ==========================================
  {
    id: 'CONV_11',
    category: 'inventory',
    title: 'Conversation B: Low stock to restock prioritization',
    turns: [
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Kinsa ana ang pinakahalin?', expectedKind: 'answer', assertText: [/Coke 1\.5L|Lucky Me/] },
      { user: 'Pila ilang nahabilin?', expectedKind: 'answer', assertText: [/5 pc/, /2 pc/] },
      { user: 'Unsa akong unahon og kompra?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    ]
  },
  {
    id: 'CONV_12',
    category: 'inventory',
    title: 'Tagalog Low stock chain',
    turns: [
      { user: 'Anong mga paubos na nating tinda?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Alin sa kanila ang pinakamabenta?', expectedKind: 'answer', assertText: [/Coke 1\.5L|Lucky Me/] },
      { user: 'Ilan ang natitira sa kanila?', expectedKind: 'answer', assertText: [/5 pc/, /2 pc/] },
      { user: 'Anong dapat unahing bilhin?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
    ]
  },
  {
    id: 'CONV_13',
    category: 'inventory',
    title: 'English inventory restock follow-up',
    turns: [
      { user: 'What products are low in stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Which of those is the best seller?', expectedKind: 'answer', assertText: [/Coke 1\.5L|Lucky Me/] },
      { user: 'How many are left?', expectedKind: 'answer', assertText: [/5 pc/, /2 pc/] },
      { user: 'What should I restock first?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
    ]
  },
  {
    id: 'CONV_14',
    category: 'inventory',
    title: 'Product stock availability follow-up',
    turns: [
      { user: 'Naa pa tay stock sa Coke Mismo?', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc/] },
      { user: 'Pila pa kabuok nahabilin?', expectedKind: 'answer', assertText: [/15 pc/] },
      { user: 'Unya Coke 1.5L?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
    ]
  },
  {
    id: 'CONV_15',
    category: 'inventory',
    title: 'Top sellers followed by stock check',
    turns: [
      { user: 'Unsa nga products ang kusog mahalin?', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /Lucky Me/] },
      { user: 'Pila ilang stock karon?', expectedKind: 'answer', assertText: [/5 pc/, /2 pc/] },
      { user: 'Naa bay nahurot?', expectedKind: 'answer', assertText: [/2/i] },
    ]
  },
  {
    id: 'CONV_16',
    category: 'inventory',
    title: 'Full catalog count and stock check',
    turns: [
      { user: 'Pila ka produkto naa sa tindahan?', expectedKind: 'answer', assertText: [/5/i, /42 units/] },
      { user: 'Unsa akong daghan og stock?', expectedKind: 'answer', assertText: [/Sardinas 555|Coke Mismo/] },
      { user: 'Pila ka units sa Sardinas 555?', expectedKind: 'answer', assertText: [/20 pc/] },
    ]
  },
  {
    id: 'CONV_17',
    category: 'inventory',
    title: 'Untracked stock query follow-up',
    turns: [
      { user: 'Show inventory', expectedKind: 'answer', assertText: [/Untracked Candy/, /wala gisubay|hindi sinusubaybayan|untracked/i] },
      { user: 'Unsa atong untracked items?', expectedKind: 'answer', assertText: [/Untracked Candy/] },
    ]
  },
  {
    id: 'CONV_18',
    category: 'inventory',
    title: 'Restock insight after top sellers',
    turns: [
      { user: 'Top selling products this week', expectedKind: 'answer', assertText: [/Coke 1\.5L|Lucky Me/] },
      { user: 'What should I prioritize to restock?', expectedKind: 'answer', assertText: [/Lucky Me/, /reorder: 5/] },
    ]
  },
  {
    id: 'CONV_19',
    category: 'inventory',
    title: 'Specific product variant query follow-up',
    turns: [
      { user: 'Stock sa Coke 1.5L', expectedKind: 'answer', assertText: [/Coke 1\.5L: 5 pc/] },
      { user: 'Kusog ba ni mahalin?', expectedKind: 'answer', assertText: [/2 pc/] },
    ]
  },
  {
    id: 'CONV_20',
    category: 'inventory',
    title: 'Slow moving product boundary inquiry',
    turns: [
      { user: 'Unsa atong products nga wala kaayo mahalin?', expectedKind: 'unsupported', assertText: [/Dili suportado|hindi suportado|unsupported/i] },
      { user: 'Unsa na lang atong kusog mahalin?', expectedKind: 'answer', assertText: [/Coke 1\.5L|Lucky Me/] },
    ]
  },

  // ==========================================
  // CATEGORY 3: UTANG & REPAYMENT CHAINS (CONV_21 - CONV_30)
  // ==========================================
  {
    id: 'CONV_21',
    category: 'utang',
    title: 'Conversation C: Utang debtor list to repayment history',
    turns: [
      { user: 'Kinsa naay utang?', expectedKind: 'answer', assertText: [/Juana Cruz.*₱90\.00/, /Juan Cruz.*₱20\.00/] },
      { user: 'Kinsa pinakadako?', expectedKind: 'answer', assertText: [/Juana Cruz.*₱90\.00/] },
      { user: 'Pila iyang utang?', expectedKind: 'answer', assertText: [/Juana Cruz.*₱90\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/, /₱10\.00/] },
      { user: 'Unya kinsay nibayad gahapon?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    ]
  },
  {
    id: 'CONV_22',
    category: 'utang',
    title: 'Tagalog utang debtor to payment chain',
    turns: [
      { user: 'Sino ang may utang?', expectedKind: 'answer', assertText: [/Juana Cruz/, /Juan Cruz/] },
      { user: 'Sino ang pinakamalaki?', expectedKind: 'answer', assertText: [/Juana Cruz/] },
      { user: 'Magkano utang niya?', expectedKind: 'answer', assertText: [/₱90\.00/] },
      { user: 'Kailan siya huling nagbayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'At sino ang nagbayad kahapon?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    ]
  },
  {
    id: 'CONV_23',
    category: 'utang',
    title: 'English debtor ranking to collections chain',
    turns: [
      { user: 'Who owes money?', expectedKind: 'answer', assertText: [/Juana Cruz/, /Juan Cruz/] },
      { user: 'Who owes the most?', expectedKind: 'answer', assertText: [/Juana Cruz/] },
      { user: 'How much does she owe?', expectedKind: 'answer', assertText: [/₱90\.00/] },
      { user: 'When did she last pay?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
      { user: 'Who paid yesterday?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
    ]
  },
  {
    id: 'CONV_24',
    category: 'utang',
    title: 'Individual customer debt to payment follow-up',
    turns: [
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/, /₱20\.00/] },
      { user: 'Pila iyang gibayad?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    ]
  },
  {
    id: 'CONV_25',
    category: 'utang',
    title: 'Oldest debt inquiry to customer balance',
    turns: [
      { user: 'Kinsa pinakadugay naay utang?', expectedKind: 'answer', assertText: [/Juana Cruz|Juan Cruz/, /2026-10-23|2026-10-24/] },
      { user: 'Pila iyang utang?', expectedKind: 'answer', assertText: [/₱90\.00|₱20\.00/] },
    ]
  },
  {
    id: 'CONV_26',
    category: 'utang',
    title: 'New credit transactions today',
    turns: [
      { user: 'Kinsay nangutang karon?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱50\.00/] },
      { user: 'Pila iyang total utang karon?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'Nibayad ba siya karon?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
    ]
  },
  {
    id: 'CONV_27',
    category: 'utang',
    title: 'Total outstanding debt and customer count',
    turns: [
      { user: 'Pila tanan utang sa customers?', expectedKind: 'answer', assertText: [/₱110\.00/, /2/] },
      { user: 'Pila ka customer adunay utang?', expectedKind: 'answer', assertText: [/₱110\.00/, /2/] },
      { user: 'Ipakita tanan naay utang', expectedKind: 'answer', assertText: [/Juana Cruz/, /Juan Cruz/] },
    ]
  },
  {
    id: 'CONV_28',
    category: 'utang',
    title: 'Collections today followed by cash vs cashless',
    turns: [
      { user: 'Pila akong nakolekta nga utang karon?', expectedKind: 'answer', assertText: [/₱20\.00/] },
      { user: 'Pila ang cash collections?', expectedKind: 'answer', assertText: [/₱20\.00/] },
      { user: 'Pila ang cashless collections?', expectedKind: 'answer', assertText: [/₱0\.00/] },
    ]
  },
  {
    id: 'CONV_29',
    category: 'utang',
    title: 'Customer with zero balance inquiry',
    turns: [
      { user: 'Pila utang ni Pedro Santos?', expectedKind: 'answer', assertText: [/Pedro Santos/, /₱0\.00/] },
      { user: 'Naa ba siyay last payment?', expectedKind: 'answer', assertText: [/Pedro Santos/, /No recorded payment|Wala/i] },
    ]
  },
  {
    id: 'CONV_30',
    category: 'utang',
    title: 'Stale debt overdue customers check',
    turns: [
      { user: 'Kinsa dugay na wala kabayad?', expectedKind: 'answer', assertText: [/0 customers|₱0\.00/] },
      { user: 'Kinsa ang pinakadako nila?', expectedKind: 'answer', assertText: [/Juana Cruz|₱0\.00/] },
    ]
  },

  // ==========================================
  // CATEGORY 4: STORE OVERVIEW & DIAGNOSTICS (CONV_31 - CONV_36)
  // ==========================================
  {
    id: 'CONV_31',
    category: 'overview',
    title: 'Conversation D: Store overview sequence',
    turns: [
      { user: 'Bai, kumusta tindahan karon?', expectedKind: 'answer', assertText: [/Completed sales/, /₱155\.00/, /₱150\.00/, /₱110\.00/] },
      { user: 'Unsa akong dapat bantayan?', expectedKind: 'answer', assertText: [/hapit mahurot|nahurot|paubos|low stock/i] },
      { user: 'Unsa nga products?', expectedKind: 'answer', assertText: [/Coke|Lucky Me/] },
      { user: 'Pila ilang stock?', expectedKind: 'answer', assertText: [/5 pc|2 pc/] },
    ]
  },
  {
    id: 'CONV_32',
    category: 'overview',
    title: 'Tagalog Store overview chain',
    turns: [
      { user: 'Kumusta ang tindahan natin ngayon?', expectedKind: 'answer', assertText: [/₱155\.00/, /₱150\.00/] },
      { user: 'Ano ang dapat kong asikasuhin?', expectedKind: 'answer', assertText: [/paubos|low.*stock/i] },
      { user: 'Anong mga paninda?', expectedKind: 'answer', assertText: [/Coke|Lucky Me/] },
    ]
  },
  {
    id: 'CONV_33',
    category: 'overview',
    title: 'English store performance overview',
    turns: [
      { user: 'How is our store doing today?', expectedKind: 'answer', assertText: [/Completed sales/, /₱155\.00/] },
      { user: 'What should I watch out for?', expectedKind: 'answer', assertText: [/low.*stock/i] },
      { user: 'Which products are those?', expectedKind: 'answer', assertText: [/Coke|Lucky Me/] },
    ]
  },
  {
    id: 'CONV_34',
    category: 'overview',
    title: 'Expenses and purchases overview follow-up',
    turns: [
      { user: 'Unsa atong expenses karon?', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'Pila atong kompra karon?', expectedKind: 'answer', assertText: [/₱500\.00/] },
      { user: 'Unsa nga gasto ang pinakadako?', expectedKind: 'answer', assertText: [/Kuryente|₱150\.00/] },
    ]
  },
  {
    id: 'CONV_35',
    category: 'overview',
    title: 'Taglish expenses inquiry sequence',
    turns: [
      { user: 'Magkano nagastos today?', expectedKind: 'answer', assertText: [/₱150\.00/] },
      { user: 'Saan napunta ang gastos?', expectedKind: 'answer', assertText: [/Electricity|Kuryente/] },
      { user: 'At magkano ang purchases?', expectedKind: 'answer', assertText: [/₱500\.00/] },
    ]
  },
  {
    id: 'CONV_36',
    category: 'overview',
    title: 'Suppliers inquiry sequence',
    turns: [
      { user: 'List of suppliers', expectedKind: 'answer', assertText: [/San Miguel|Universal Robina|Coca Cola/i] },
      { user: 'Pila atong purchases gahapon?', expectedKind: 'answer', assertText: [/₱350\.00/] },
    ]
  },

  // ==========================================
  // CATEGORY 5: AMBIGUITY & CLARIFICATION (CONV_37 - CONV_42)
  // ==========================================
  {
    id: 'CONV_37',
    category: 'ambiguity',
    title: 'Conversation E: Product variant disambiguation with numeric pick',
    turns: [
      { user: 'Naa pay Coke?', expectedKind: 'clarification', assertChoices: true },
      { user: '#1', expectedKind: 'answer', assertText: [/Coke 1\.5L/, /5 pc/] },
      { user: 'Pila nahabilin?', expectedKind: 'answer', assertText: [/5 pc/] },
    ]
  },
  {
    id: 'CONV_38',
    category: 'ambiguity',
    title: 'Product variant disambiguation with plain number pick',
    turns: [
      { user: 'May Coke pa ba tayo?', expectedKind: 'clarification', assertChoices: true },
      { user: '2', expectedKind: 'answer', assertText: [/Coke Mismo/, /15 pc/] },
      { user: 'Ilan pa?', expectedKind: 'answer', assertText: [/15 pc/] },
    ]
  },
  {
    id: 'CONV_39',
    category: 'ambiguity',
    title: 'Product partial match confirmation with Lucky Me',
    turns: [
      { user: 'Pila pa kabuok ang Lucky Me?', expectedKind: 'clarification', assertChoices: true },
      { user: '1', expectedKind: 'answer', assertText: [/Lucky Me Pancit Canton/, /2 pc/] },
    ]
  },
  {
    id: 'CONV_40',
    category: 'ambiguity',
    title: 'Customer ambiguous name disambiguation',
    turns: [
      { user: 'Pila utang ni Cruz?', expectedKind: 'clarification', assertChoices: true },
      { user: '#2', expectedKind: 'answer', assertText: [/Juana Cruz|Juan Cruz/] },
    ]
  },
  {
    id: 'CONV_41',
    category: 'ambiguity',
    title: 'Correction follow-up: merchant says "dili, gahapon akong pasabot"',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Dili, gahapon akong pasabot', expectedKind: 'answer', assertText: [/₱80\.00/] },
    ]
  },
  {
    id: 'CONV_42',
    category: 'ambiguity',
    title: 'Tagalog correction follow-up: merchant says "mali, kahapon ibig sabihin ko"',
    turns: [
      { user: 'Total sales ngayon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Mali, kahapon ang ibig kong sabihin', expectedKind: 'answer', assertText: [/₱80\.00/] },
    ]
  },

  // ==========================================
  // CATEGORY 6: PAGINATION & LIST NAVIGATION (CONV_43 - CONV_47)
  // ==========================================
  {
    id: 'CONV_43',
    category: 'pagination',
    title: 'Inventory pagination forward and back in Cebuano',
    turns: [
      { user: 'Ipakita tanang produkto', expectedKind: 'answer', assertText: [/Coke|Lucky Me|Sardinas/] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/Aktibong produkto|Page|pahina/i] },
      { user: 'Balik sa unahan', expectedKind: 'answer', assertText: [/Aktibong produkto|Page|pahina/i] },
    ]
  },
  {
    id: 'CONV_44',
    category: 'pagination',
    title: 'Tagalog pagination forward and previous',
    turns: [
      { user: 'Ipakita lahat ng produkto', expectedKind: 'answer', assertText: [/Coke|Lucky Me|Sardinas/] },
      { user: 'Susunod', expectedKind: 'answer', assertText: [/Aktibong produkto|Page|pahina/i] },
      { user: 'Nakaraan', expectedKind: 'answer', assertText: [/Aktibong produkto|Page|pahina/i] },
    ]
  },
  {
    id: 'CONV_45',
    category: 'pagination',
    title: 'English pagination next and prev',
    turns: [
      { user: 'Show all products', expectedKind: 'answer', assertText: [/Coke|Lucky Me|Sardinas/] },
      { user: 'Next', expectedKind: 'answer', assertText: [/Active products|Page/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/Active products|Page/i] },
    ]
  },
  {
    id: 'CONV_46',
    category: 'pagination',
    title: 'Debt list pagination navigation',
    turns: [
      { user: 'Ipakita tanan naay utang', expectedKind: 'answer', assertText: [/Juana Cruz/, /Juan Cruz/] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/utang|balance/i] },
      { user: 'Previous', expectedKind: 'answer', assertText: [/utang|balance/i] },
    ]
  },
  {
    id: 'CONV_47',
    category: 'pagination',
    title: 'Stale debt list pagination navigation',
    turns: [
      { user: 'Kinsa dugay na wala kabayad?', expectedKind: 'answer', assertText: [/0 customers|₱0\.00/] },
      { user: 'Sunod', expectedKind: 'answer', assertText: [/wala kabayad|stale|debt|page|pahina/i] },
    ]
  },

  // ==========================================
  // CATEGORY 7: TOPIC SWITCHING & RESETS (CONV_48 - CONV_52)
  // ==========================================
  {
    id: 'CONV_48',
    category: 'topic_switch',
    title: 'Topic switch from sales to inventory to debt',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Kinsa naay utang?', expectedKind: 'answer', assertText: [/Juana Cruz/, /Juan Cruz/] },
      { user: 'Pila atong expenses?', expectedKind: 'answer', assertText: [/₱150\.00/] },
    ]
  },
  {
    id: 'CONV_49',
    category: 'topic_switch',
    title: 'Explicit session reset with "reset"',
    turns: [
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'reset', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa|What topic/i] },
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
    ]
  },
  {
    id: 'CONV_50',
    category: 'topic_switch',
    title: 'Explicit session reset with "start over"',
    turns: [
      { user: 'Pila pa utang ni Juan Cruz?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'start over', expectedKind: 'clarification', assertText: [/Which topic|Unsang hilisgutan|Ano ang paksa|What topic/i] },
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
    ]
  },
  {
    id: 'CONV_51',
    category: 'topic_switch',
    title: '10-turn marathon multi-domain store inspection session',
    turns: [
      { user: 'Bai, kumusta tindahan karon?', expectedKind: 'answer', assertText: [/₱155\.00/, /₱150\.00/] },
      { user: 'Total sales karon', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'Unya gahapon?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Asa mas dako?', expectedKind: 'answer', assertText: [/Mas dako|higher/i, /₱155\.00/] },
      { user: 'Unsa atong low stock?', expectedKind: 'answer', assertText: [/Lucky Me/, /Coke 1\.5L/] },
      { user: 'Unsa akong unahon og kompra?', expectedKind: 'answer', assertText: [/Lucky Me|Coke 1\.5L/] },
      { user: 'Kinsa naay utang?', expectedKind: 'answer', assertText: [/Juana Cruz/, /Juan Cruz/] },
      { user: 'Kinsa pinakadako?', expectedKind: 'answer', assertText: [/Juana Cruz/] },
      { user: 'Pila iyang utang?', expectedKind: 'answer', assertText: [/₱90\.00/] },
      { user: 'Kanus-a siya last nibayad?', expectedKind: 'answer', assertText: [/Juana Cruz/, /2026-10-23/] },
    ]
  },
  {
    id: 'CONV_52',
    category: 'topic_switch',
    title: '8-turn multi-domain session with pagination and collections',
    turns: [
      { user: 'Total sales today', expectedKind: 'answer', assertText: [/₱155\.00/] },
      { user: 'How about yesterday?', expectedKind: 'answer', assertText: [/₱80\.00/] },
      { user: 'Who owes money?', expectedKind: 'answer', assertText: [/Juana Cruz/, /Juan Cruz/] },
      { user: 'How much does Juan Cruz owe?', expectedKind: 'answer', assertText: [/Juan Cruz/, /₱20\.00/] },
      { user: 'When did he last pay?', expectedKind: 'answer', assertText: [/Juan Cruz/, /2026-10-24/] },
      { user: 'How much did he pay?', expectedKind: 'answer', assertText: [/₱20\.00/] },
      { user: 'Who paid yesterday?', expectedKind: 'answer', assertText: [/Juana Cruz/, /₱10\.00/] },
      { user: 'What are our expenses today?', expectedKind: 'answer', assertText: [/₱150\.00/] },
    ]
  }
];
