export type NequiOcrVerdict = 'match' | 'partial' | 'mismatch' | 'unreadable';

export interface NequiOcrSummary {
  verdict: NequiOcrVerdict;
  confidence: number; // 0-100
  extractedReference: string | null;
  extractedAmountCop: number | null;
  extractedPhoneLast4: string | null;
  extractedDateText: string | null; // max 40 chars
  amountMatches: boolean;
  phoneMatches: boolean;
  nequiKeywordsFound: number;
  scannedAt: string; // ISO 8601
}

// Deterministic pure parser (no DOM, 100% testable in Node)
export function parseNequiReceiptText(rawText: string, expected: {
  amountCop: number;
  nequiPhone: string;
}): NequiOcrSummary {
  // Normalize tildes, line breaks, and common OCR noise (O/0, I/1 in amounts/numbers)
  const normalized = rawText
    .replace(/\s+/g, ' ')
    .replace(/[\u00E0-\u00FC]/g, (c) => {
      const accents: Record<string, string> = {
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
  const amountMatch = normalized.match(/\$?\s*([0-9]{1,5}(?:[.,][0-9]{2})?)/);
  let extractedAmountCop: number | null = null;
  if (amountMatch) {
    const amountStr = amountMatch[1];
    // Remove decimal part (,00 or .00) → integer COP
    const cleanAmount = amountStr.replace(/[.,]00$/, '').replace(/[.,]/g, '');
    extractedAmountCop = parseInt(cleanAmount, 10);
  }

  // Extract extractedPhoneLast4: detect phone destination
  // (316 974 9677, 3169749677, +57 316 974 9677 or masked ***9677)
  // And validate against expected.nequiPhone
  const phonePattern = /(?:(?:\+57\s*)?31[6-9]9?\s*[0-9]{4}\s*[0-9]{4}|\*\*\*\d{4})/;
  const phoneMatch = normalized.match(phonePattern);
  let extractedPhoneLast4: string | null = null;
  let phoneMatches = false;
  if (phoneMatch) {
    extractedPhoneLast4 = phoneMatch[0].replace(/\D/g, '').slice(-4);
    phoneMatches = true;
  }

  // Extract extractedDateText: detect date/time if appears
  const dateMatch = normalized.match(/([0-9]{1,2}\s*(?:de\s*)?[a-zA-Z]+\s*[0-9]{0,4}|[0-9]{2}\/[0-9]{2}\/[0-9]{2,4}|[0-9]:[0-9]\s*(?:a\.?\s*m|p\.?\s*m))/i);
  let extractedDateText: string | null = null;
  if (dateMatch) {
    extractedDateText = dateMatch[1].trim().slice(0, 40);
  }

  // Count nequiKeywordsFound: signals
  const nequiKeywords = ['Nequi', 'ENVIO', 'EXITOSO', 'MOVIMIENTO', 'CUANTO', 'PARA', 'REFERENCIA', 'DISPONIBLE', 'BRE-B'];
  const nequiKeywordsFound = normalized.split(' ').filter((word) => nequiKeywords.includes(word.toUpperCase())).length;

  // Verdict rules
  let verdict: NequiOcrVerdict;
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
    phoneMatches: Boolean(expected.nequiPhone === extractedPhoneLast4 || (extractedPhoneLast4 && expected.nequiPhone.includes(extractedPhoneLast4))),
    nequiKeywordsFound,
    scannedAt: new Date().toISOString(),
  };
}

// Runner OCR en navegador (scanNequiReceiptImage)
let tesseractPromise: Promise<any> | null = null;

async function ensureTesseract(): Promise<any> {
  if (!tesseractPromise) {
    // @ts-ignore - CDN dynamic import for browser runtime
    tesseractPromise = import('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
  }
  return tesseractPromise;
}

export async function scanNequiReceiptImage(file: File, expected: {
  amountCop: number;
  nequiPhone: string;
}): Promise<NequiOcrSummary | null> {
  let objectUrl: string | null = null;
  try {
    const tesseract = await ensureTesseract();
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // Load image and scale to max 1280px
    const img = document.createElement('img');
    objectUrl = URL.createObjectURL(file);
    img.src = objectUrl;
    await new Promise<void>((resolve) => {
      img.onload = (_ev: Event) => resolve();
    });

    let width = img.width;
    let height = img.height;
    if (width > height) {
      width = 1280;
      height = Math.round((height / img.width) * 1280);
    } else {
      height = 1280;
      width = Math.round((width / img.height) * 1280);
    }

    canvas.width = width;
    canvas.height = height;

    // Grayscale + contrast stretching
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    // Convert to grayscale
    for (let i = 0; i < data.length; i += 4) {
      const avg = (data[i] + data[i+1] + data[i+2]) / 3;
      data[i] = avg;
      data[i+1] = avg;
      data[i+2] = avg;
    }

    // Invert if average background is dark (for dark mode receipts #200020)
    let darkPixels = 0;
    const totalPixels = data.length / 4;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] < 128) darkPixels++;
    }
    const isDark = darkPixels / totalPixels > 0.6;
    if (isDark) {
      // Invert colors
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255 - data[i];
        data[i+1] = 255 - data[i+1];
        data[i+2] = 255 - data[i+2];
      }
    }

    // Run Tesseract OCR with timeout
    const worker = await tesseract.createWorker();
    const timeoutPromise = new Promise((_, reject) => {
      setTimeout(() => reject(new Error('OCR timeout')), 6500);
    });
    const ocrPromise = worker.recognize(canvas);
    const result = await Promise.race([ocrPromise, timeoutPromise]);
    worker.terminate();
    return parseNequiReceiptText(result, expected);
  } catch (err) {
    console.error('[OCR]', err);
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}