import path from 'node:path';
import JSZip from 'jszip';
import { extractText as extractPdfText } from 'unpdf';
import type { ExtractedWorkSummary, GraderDocumentKind } from '../src/shared/types.ts';

const MAX_EXTRACTED_CHARS = 28000;

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function clampExtractedText(raw: string): { text: string; truncated: boolean } {
  const normalized = raw
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (normalized.length <= MAX_EXTRACTED_CHARS) {
    return { text: normalized, truncated: false };
  }

  return {
    text: normalized.slice(0, MAX_EXTRACTED_CHARS).trimEnd(),
    truncated: true,
  };
}

function extractDrawingMlParagraphs(xml: string): string {
  const paragraphs: string[] = [];
  const pMatches = xml.match(/<a:p\b[\s\S]*?<\/a:p>/g);

  if (pMatches && pMatches.length > 0) {
    for (const pBlock of pMatches) {
      const textParts: string[] = [];
      const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
      let match: RegExpExecArray | null;
      while ((match = tRegex.exec(pBlock)) !== null) {
        const piece = decodeXmlEntities(match[1]);
        if (piece) textParts.push(piece);
      }
      const line = textParts.join('').replace(/\s+/g, ' ').trim();
      if (line) {
        paragraphs.push(line);
      }
    }
  } else {
    const tRegex = /<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g;
    let match: RegExpExecArray | null;
    while ((match = tRegex.exec(xml)) !== null) {
      const piece = decodeXmlEntities(match[1]).replace(/\s+/g, ' ').trim();
      if (piece) paragraphs.push(piece);
    }
  }

  return paragraphs.join('\n');
}

function extractWordMlParagraphs(xml: string): string {
  const withBreaks = xml.replace(/<w:br\b[^>]*\/>/g, '\n').replace(/<w:tab\b[^>]*\/>/g, ' ');
  const paragraphs: string[] = [];
  const pMatches = withBreaks.match(/<w:p\b[\s\S]*?<\/w:p>/g);

  if (pMatches && pMatches.length > 0) {
    for (const pBlock of pMatches) {
      const textParts: string[] = [];
      const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
      let match: RegExpExecArray | null;
      while ((match = tRegex.exec(pBlock)) !== null) {
        const piece = decodeXmlEntities(match[1]);
        if (piece) textParts.push(piece);
      }
      const line = textParts
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{2,}/g, '\n')
        .trim();
      if (line) {
        paragraphs.push(line);
      }
    }
  } else {
    const tRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
    let match: RegExpExecArray | null;
    while ((match = tRegex.exec(withBreaks)) !== null) {
      const piece = decodeXmlEntities(match[1]).trim();
      if (piece) paragraphs.push(piece);
    }
  }

  return paragraphs.join('\n\n');
}

async function extractPptxBuffer(
  buffer: Buffer,
  fileName: string
): Promise<ExtractedWorkSummary> {
  const zip = await JSZip.loadAsync(buffer);
  const slideEntries = Object.keys(zip.files)
    .map((name) => {
      const match = /^ppt\/slides\/slide(\d+)\.xml$/i.exec(name);
      return match ? { name, num: Number(match[1]) } : null;
    })
    .filter((entry): entry is { name: string; num: number } => Boolean(entry))
    .sort((a, b) => a.num - b.num);

  if (slideEntries.length === 0) {
    throw new Error('Could not find any slides inside this PowerPoint (.pptx) file.');
  }

  const sections: string[] = [];

  for (const entry of slideEntries) {
    const slideXml = await zip.file(entry.name)?.async('string');
    const slideText = slideXml ? extractDrawingMlParagraphs(slideXml) : '';

    let notesText = '';
    const relPath = `ppt/slides/_rels/slide${entry.num}.xml.rels`;
    const relXml = await zip.file(relPath)?.async('string');
    if (relXml) {
      const targetMatch = /Target="([^"]*notesSlide\d+\.xml)"/i.exec(relXml);
      if (targetMatch) {
        const normalizedTarget = targetMatch[1].replace(/^(\.\.\/)+/, 'ppt/').replace(/^\/+/, '');
        const notesPath = normalizedTarget.startsWith('ppt/')
          ? normalizedTarget
          : `ppt/${normalizedTarget}`;
        const notesXml = await zip.file(notesPath)?.async('string');
        if (notesXml) {
          notesText = extractDrawingMlParagraphs(notesXml);
        }
      }
    } else {
      const fallbackNotes = await zip
        .file(`ppt/notesSlides/notesSlide${entry.num}.xml`)
        ?.async('string');
      if (fallbackNotes) {
        notesText = extractDrawingMlParagraphs(fallbackNotes);
      }
    }

    const parts = [`[Slide ${entry.num}]`, slideText || '(No text detected on this slide)'];
    if (notesText) {
      parts.push(`[Speaker Notes]: ${notesText}`);
    }
    sections.push(parts.join('\n'));
  }

  const rawCombined = sections.join('\n\n');
  const { text, truncated } = clampExtractedText(rawCombined);

  return {
    fileName,
    kind: 'slides',
    unitCount: slideEntries.length,
    unitLabel: 'slides',
    wordCount: countWords(rawCombined),
    extractedText: text,
    truncated,
  };
}

async function extractDocxBuffer(
  buffer: Buffer,
  fileName: string
): Promise<ExtractedWorkSummary> {
  const zip = await JSZip.loadAsync(buffer);
  const docXml = await zip.file('word/document.xml')?.async('string');
  if (!docXml) {
    throw new Error('Could not find document content inside this Word (.docx) file.');
  }

  const bodyText = extractWordMlParagraphs(docXml);
  if (!bodyText.trim()) {
    throw new Error('This Word (.docx) file appears to contain no readable text.');
  }

  const headerFiles = Object.keys(zip.files)
    .filter((name) => /^word\/header\d*\.xml$/i.test(name))
    .sort();
  const extraParts: string[] = [];
  for (const hf of headerFiles.slice(0, 2)) {
    const hXml = await zip.file(hf)?.async('string');
    const hText = hXml ? extractWordMlParagraphs(hXml) : '';
    if (hText) extraParts.push(hText);
  }

  const combined =
    extraParts.length > 0 ? `${extraParts.join('\n')}\n\n${bodyText}` : bodyText;
  const { text, truncated } = clampExtractedText(combined);
  const paragraphCount = Math.max(1, bodyText.split(/\n{2,}/).filter(Boolean).length);

  return {
    fileName,
    kind: 'document',
    unitCount: paragraphCount,
    unitLabel: 'sections',
    wordCount: countWords(combined),
    extractedText: text,
    truncated,
  };
}

async function extractPdfBuffer(
  buffer: Buffer,
  fileName: string
): Promise<ExtractedWorkSummary> {
  const result = await extractPdfText(new Uint8Array(buffer), { mergePages: false });
  const pages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];
  const cleanedPages = pages.map((page, index) => {
    const body = page.replace(/\s+\n/g, '\n').trim();
    return pages.length > 1 ? `[Page ${index + 1}]\n${body || '(No text on page)'}` : body;
  });

  const combined = cleanedPages.join('\n\n').trim();
  if (!combined) {
    throw new Error(
      'Could not extract selectable text from this PDF. If it is a scanned image PDF, export text or paste the content directly.'
    );
  }

  const { text, truncated } = clampExtractedText(combined);

  return {
    fileName,
    kind: 'pdf',
    unitCount: result.totalPages || pages.length || 1,
    unitLabel: 'pages',
    wordCount: countWords(combined),
    extractedText: text,
    truncated,
  };
}

function extractPlainTextBuffer(
  buffer: Buffer,
  fileName: string,
  kind: GraderDocumentKind = 'text'
): ExtractedWorkSummary {
  const raw = buffer.toString('utf8').trim();
  if (!raw) {
    throw new Error('The uploaded text file is empty.');
  }
  const { text, truncated } = clampExtractedText(raw);
  const sectionCount = Math.max(1, raw.split(/\n{2,}/).filter(Boolean).length);
  return {
    fileName,
    kind,
    unitCount: sectionCount,
    unitLabel: 'sections',
    wordCount: countWords(raw),
    extractedText: text,
    truncated,
  };
}

export async function extractWorkFromFileBuffer(
  buffer: Buffer,
  rawFileName: string
): Promise<ExtractedWorkSummary> {
  const fileName = path.basename(rawFileName).slice(0, 160) || 'submission';
  const ext = path.extname(fileName).toLowerCase();

  if (ext === '.pptx') {
    return extractPptxBuffer(buffer, fileName);
  }
  if (ext === '.docx') {
    return extractDocxBuffer(buffer, fileName);
  }
  if (ext === '.pdf') {
    return extractPdfBuffer(buffer, fileName);
  }
  if (ext === '.txt' || ext === '.md' || ext === '.rtf' || ext === '.csv') {
    return extractPlainTextBuffer(buffer, fileName, 'text');
  }

  // Fallback magic-byte sniffing for ZIP-based Office formats or PDF
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return extractPdfBuffer(buffer, fileName);
  }
  if (buffer.length >= 2 && buffer[0] === 0x50 && buffer[1] === 0x4b) {
    const zip = await JSZip.loadAsync(buffer);
    if (zip.file('word/document.xml')) {
      return extractDocxBuffer(buffer, fileName);
    }
    if (Object.keys(zip.files).some((f) => f.startsWith('ppt/slides/slide'))) {
      return extractPptxBuffer(buffer, fileName);
    }
  }

  throw new Error(
    'Unsupported file type. Upload a PowerPoint (.pptx), Word document (.docx), PDF (.pdf), or text/markdown (.txt, .md) file.'
  );
}

export async function extractWorkFromGoogleUrl(
  rawUrl: string
): Promise<ExtractedWorkSummary> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Enter a valid Google Docs or Google Slides link.');
  }

  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'docs.google.com') {
    throw new Error(
      'Only Google Docs or Google Slides links (https://docs.google.com/...) are supported. For local files, use File Upload.'
    );
  }

  const docMatch = /^\/(?:u\/\d+\/)?document\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/.exec(
    parsed.pathname
  );
  const slidesMatch = /^\/(?:u\/\d+\/)?presentation\/d\/([A-Za-z0-9_-]{10,120})(?:\/|$)/.exec(
    parsed.pathname
  );

  if (!docMatch && !slidesMatch) {
    throw new Error(
      'Paste a direct Google Docs (/document/d/...) or Google Slides (/presentation/d/...) URL.'
    );
  }

  const isSlides = Boolean(slidesMatch);
  const fileId = (slidesMatch?.[1] ?? docMatch?.[1])!;
  const exportUrl = isSlides
    ? `https://docs.google.com/presentation/d/${encodeURIComponent(fileId)}/export/pptx`
    : `https://docs.google.com/document/d/${encodeURIComponent(fileId)}/export?format=docx`;

  const response = await fetch(exportUrl, {
    method: 'GET',
    redirect: 'follow',
    signal: AbortSignal.timeout(15000),
  });

  const finalHost = (() => {
    try {
      return new URL(response.url).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();

  const contentType = (response.headers.get('content-type') || '').toLowerCase();

  if (
    !response.ok ||
    finalHost.includes('accounts.google.com') ||
    contentType.includes('text/html')
  ) {
    throw new Error(
      `That Google ${isSlides ? 'Slides deck' : 'Doc'} is private or restricted. In Google ${isSlides ? 'Slides' : 'Docs'}, either change Share access to "Anyone with the link can view", or choose File > Download (${isSlides ? '.pptx or .pdf' : '.docx or .pdf'}) and upload it here.`
    );
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength === 0) {
    throw new Error('The exported Google file returned empty content.');
  }

  return isSlides
    ? extractPptxBuffer(bytes, 'Google Slides Deck.pptx')
    : extractDocxBuffer(bytes, 'Google Document.docx');
}
