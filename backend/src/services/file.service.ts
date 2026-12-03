import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { ENV } from '../config/env';

export function detectRealFileType(buffer: Buffer): { ext: '.pdf' | '.jpg' | '.png'; mime: string } | null {
  if (buffer.length < 4) return null;

  if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
    return { ext: '.pdf', mime: 'application/pdf' };
  }

  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }

  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { ext: '.png', mime: 'image/png' };
  }

  return null;
}

function resolveBaseDir(baseDir?: string): string {
  if (baseDir && baseDir.trim().length > 0) {
    return baseDir.trim();
  }
  if (process.env.VERCEL) {
    return path.resolve('/tmp', 'aethera-proofs');
  }
  return ENV.PROOFS_DIR;
}

export function saveProofSecurely(
  buffer: Buffer,
  baseDir?: string
): { storedFileName: string; mimeType: string } {
  const realType = detectRealFileType(buffer);
  if (!realType) {
    throw new Error('INVALID_FILE_SIGNATURE');
  }

  const targetDir = resolveBaseDir(baseDir);
  fs.mkdirSync(targetDir, { recursive: true });
  const storedFileName = `${crypto.randomBytes(16).toString('hex')}${realType.ext}`;
  const fullPath = path.join(targetDir, storedFileName);

  const resolvedBase = path.resolve(targetDir);
  const resolvedTarget = path.resolve(fullPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('INVALID_PATH');
  }

  fs.writeFileSync(resolvedTarget, buffer, { mode: 0o600 });
  return { storedFileName, mimeType: realType.mime };
}

export function resolveProofPath(storedFileName: string, baseDir?: string): string {
  const safeName = path.basename(storedFileName);
  if (safeName !== storedFileName || !/^[a-f0-9]{32}\.(pdf|jpg|png)$/.test(safeName)) {
    throw new Error('INVALID_FILENAME');
  }
  const targetDir = resolveBaseDir(baseDir);
  const fullPath = path.resolve(targetDir, safeName);
  const basePath = path.resolve(targetDir);
  if (!fullPath.startsWith(basePath + path.sep)) {
    throw new Error('PATH_TRAVERSAL');
  }
  return fullPath;
}