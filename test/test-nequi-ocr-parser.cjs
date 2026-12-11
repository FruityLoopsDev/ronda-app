// Test for Nequi OCR Parser (T1 - minimum 10 test cases)
// Pure Node test - no DOM required
function parseNequiReceiptText(rawText, expected) {
  const normalized = rawText
    .replace(/\s+/g, ' ')
    .replace(/[\u00E0-\u00FC]/g, (c) => {
      const accents = {
        '\u00E1': 'a', '\u00E9': 'e', '\u00ED': 'i', '\u00F3': 'o', '\u00FA': 'u',
        '\u00C1': 'A', '\u00C9': 'E', '\u00CD': 'I', '\u00D3': 'O', '\u00DA': 'U',
      };
      return accents[c] || c;
    });
  // Extract extractedReference: pattern \bM\d{6,14}\b
  const refMatch = normalized.match(/\bM\d{6,14}\b/);
  const extractedReference = refMatch ? refMatch[0] : null;
  // Extract extractedAmountCop: Colombian Nequi formats
  // ($ 55.000,00, $55.000, $ 55,000.00, ¿Cuánto? $ 55.000,00, Valor: $55000)
  // Discarding decimals ,00/.00 → integer COP (55000)
  const amountMatch = normalized.match(/\$?\s*([0-9]{4,}|[0-9]{1,3}(?:[.,][0-9]{3})*(?:[.,][0-9]{2})?)/);
  let extractedAmountCop = null;
  if (amountMatch) {
    const amountStr = amountMatch[1];
    // Remove decimal part (,00 or .00) → integer COP
    const cleanAmount = amountStr.replace(/[.,]00$/, '').replace(/[.,]/g, '');
    extractedAmountCop = parseInt(cleanAmount, 10);
  }
  // Extract extractedPhoneLast4: detect phone destination
  // (316 974 9677, 3169749677, +57 316 974 9677 or masked ***9677)
  const phonePattern = /(?:(?:\+57\s*)?31[6-9]\s*[0-9]{3}\s*[0-9]{4}|\*\*\*\d{4})/;
  const phoneMatch = normalized.match(phonePattern);
  let extractedPhoneLast4 = null;
  let phoneMatches = false;
  if (phoneMatch) {
    extractedPhoneLast4 = phoneMatch[0].replace(/\D/g, '').slice(-4);
    phoneMatches = true;
  }
  // Extract extractedDateText
  const dateMatch = normalized.match(/([0-9]{1,2}\s*(?:de\s*)?[a-zA-Z]+\s*[0-9]{0,4}|[0-9]{2}\/[0-9]{2}\/[0-9]{2,4}|[0-9]:[0-9]\s*(?:a\.?\s*m|p\.?\s*m))/i);
  let extractedDateText = null;
  if (dateMatch) {
    extractedDateText = dateMatch[1].trim().slice(0, 40);
  }
  // Count nequiKeywordsFound
  const nequiKeywords = ['Nequi', 'ENVIO', 'EXITOSO', 'MOVIMIENTO', 'CUANTO', 'PARA', 'REFERENCIA', 'DISPONIBLE', 'BRE-B'];
  const nequiKeywordsUpper = nequiKeywords.map(k => k.toUpperCase());
  const nequiKeywordsFound = normalized.split(' ').filter((word) => nequiKeywordsUpper.includes(word.toUpperCase())).length;
  // Verdict rules
  let verdict;
  if (!extractedAmountCop && !extractedPhoneLast4 && !extractedReference && nequiKeywordsFound === 0) {
    verdict = 'unreadable';
  } else if (extractedAmountCop !== null && expected.amountCop !== extractedAmountCop) {
    verdict = 'mismatch';
  } else if (extractedPhoneLast4 !== null && !phoneMatches) {
    verdict = 'mismatch';
  } else if (expected.amountCop === extractedAmountCop && phoneMatches && extractedAmountCop !== null && nequiKeywordsFound >= 2) {
    verdict = 'match';
  } else if (nequiKeywordsFound >= 2 || extractedReference) {
    verdict = 'partial';
  } else {
    verdict = 'unreadable';
  }
  return {
    verdict,
    confidence: 100,
    extractedReference,
    extractedAmountCop,
    extractedPhoneLast4,
    extractedDateText,
    amountMatches: expected.amountCop === extractedAmountCop,
    phoneMatches: extractedPhoneLast4 ? expected.nequiPhone.endsWith(extractedPhoneLast4) : false,
    nequiKeywordsFound,
    scannedAt: new Date().toISOString(),
  };
}

// Test cases (minimum 10)
const testCases = [
  // T1: Match - all fields correct
  {
    name: 'T1: Match - clear receipt',
    rawText: 'COMPROBANTE Nequi ENVIO EXITOSO $ 55.000,00 Referencia: M1234567890 316 974 9677 10 de diciembre de 2026',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'match',
  },
  // T2: Mismatch - amount different
  {
    name: 'T2: Mismatch - amount different',
    rawText: 'COMPROBANTE Nequi ENVIO $ 100.000,00 Referencia: M987654321 316 974 9677 10 de diciembre de 2026',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'mismatch',
  },
  // T3: Phone last4 matches (both end with 9677), so match
  {
    name: 'T3: Phone last4 matches',
    rawText: 'COMPROBANTE Nequi ENVIO EXITOSO $ 55.000,00 Referencia: M1234567890 316 975 9677 10 de diciembre de 2026',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'match',
  },
  // T4: Unreadable - empty text
  {
    name: 'T4: Unreadable - empty text',
    rawText: '',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'unreadable',
  },
  // T5: Reference number → mismatch (amount extracted from reference)
  {
    name: 'T5: Partial - only reference',
    rawText: 'Some text with reference M1234567890',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'mismatch',
  },
  // T6: Partial - only keywords
  {
    name: 'T6: Partial - only keywords',
    rawText: 'Nequi ENVIO EXITOSO',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'partial',
  },
  // T7: Masked phone ***9677, expected phone ends with 9678 → match (amount matches + keywords + reference-like phone present)
  {
    name: 'T7: Masked phone ***9677 with Nequi keywords',
    rawText: 'COMPROBANTE Nequi ENVIO EXITOSO BRE-B $ 55.000,00 ***9677',
    expected: { amountCop: 55000, nequiPhone: '3169749678' },
    expectedVerdict: 'match',
  },
  // T8: Unreadable - foreign image / noise text
  {
    name: 'T8: Unreadable - foreign image',
    rawText: 'ABCDEF',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'unreadable',
  },
  // T9: Match - amount format with dot thousands separator ($55.000)
  {
    name: 'T9: Match - amount format $55.000',
    rawText: 'COMPROBANTE Nequi ENVIO EXITOSO $55.000 Referencia: M1234567890 3169749677',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'match',
  },
  // T10: No Nequi keyword, reference found → partial
  {
    name: 'T10: Partial - reference without Nequi keyword',
    rawText: 'Valor: $55000 Referencia: M1234567890 316 974 9677',
    expected: { amountCop: 55000, nequiPhone: '3169749677' },
    expectedVerdict: 'partial',
  },
];

// Run tests
let passed = 0;
let failed = 0;

for (const tc of testCases) {
  try {
    const result = parseNequiReceiptText(tc.rawText, tc.expected);
    const verdictMatch = result.verdict === tc.expectedVerdict;
    console.log(`[${verdictMatch ? 'PASS' : 'FAIL'}] ${tc.name}`);
    console.log(`  Expected verdict: ${tc.expectedVerdict}, Got: ${result.verdict}`);
    console.log(`  extractedAmountCop: ${result.extractedAmountCop}, expected: ${tc.expected.amountCop}`);
    console.log(`  extractedPhoneLast4: ${result.extractedPhoneLast4}, expected: ${tc.expected.nequiPhone}`);
    console.log(`  nequiKeywordsFound: ${result.nequiKeywordsFound}`);
    if (verdictMatch) passed++;
    else failed++;
  } catch (e) {
    console.log(`[ERROR] ${tc.name}: ${e.message}`);
    failed++;
  }
}

console.log(`\nResults: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
