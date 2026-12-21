import { createHash } from 'node:crypto';
import { AppError, invalid } from './errors.ts';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_TEXT = 40_000; // characters; also caps what one comparison can cost

export interface BriefFile {
  filename: string;
  mimeType: 'text/plain' | 'application/pdf';
  bytes: Uint8Array;
  text: string;
  sha256: string;
}

/** Checks the content, not just the extension, and extracts text. Throws a readable AppError. */
export async function readBrief(name: string, bytes: Uint8Array): Promise<BriefFile> {
  const filename = name.replace(/^.*[\\/]/, '').replace(/[\x00-\x1f"]/g, '').slice(0, 150) || 'brief';
  if (bytes.length === 0) throw invalid('That file is empty.');
  if (bytes.length > MAX_FILE_BYTES) throw new AppError(413, 'too_large', 'That file is over the 2 MB limit.');

  const extension = filename.toLowerCase().split('.').pop();
  const looksPdf = new TextDecoder('latin1').decode(bytes.slice(0, 5)) === '%PDF-';
  if (extension === 'pdf' && !looksPdf) throw invalid('That file is named .pdf but is not a PDF.');
  if (extension !== 'pdf' && extension !== 'txt') throw invalid('Upload a .txt file or a text-based .pdf.');
  if (extension === 'txt' && looksPdf) throw invalid('That is a PDF named .txt. Rename it to .pdf and try again.');

  const text = (looksPdf ? await pdfText(bytes) : plainText(bytes)).trim();
  if (!text) {
    throw invalid(looksPdf ? 'No text found in that PDF. Scanned pages are not supported.' : 'That file has no text in it.');
  }
  if (text.length > MAX_TEXT) throw new AppError(413, 'too_large', 'That brief is over 40,000 characters.');
  return {
    filename,
    mimeType: looksPdf ? 'application/pdf' : 'text/plain',
    bytes,
    text,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

function plainText(bytes: Uint8Array): string {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    if (text.includes('\0')) throw new Error('binary');
    return text;
  } catch {
    throw invalid('That .txt file is not readable text. Save it as UTF-8 and try again.');
  }
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    // pdf.js takes ownership of its buffer, so hand it a copy.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    if (pdf.numPages > 50) throw invalid('That PDF has more than 50 pages.');
    const { text } = await extractText(pdf, { mergePages: true });
    return text.replaceAll('\0', '');
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw invalid('That PDF could not be read. It may be damaged or password-protected.');
  }
}
