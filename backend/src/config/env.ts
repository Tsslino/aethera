import path from 'path';
import crypto from 'crypto';

function trimEnv(value: string | undefined, fallback: string): string {
  const cleaned = (value ?? fallback).trim();
  return cleaned.length > 0 ? cleaned : fallback;
}

function numberEnv(value: string | undefined, fallback: number): number {
  const parsed = Number((value ?? '').trim());
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const defaultProofsDir = process.env.VERCEL
  ? path.resolve('/tmp', 'aethera-proofs')
  : path.resolve(__dirname, '../../storage/proofs');

const generatedSessionSecret = crypto.randomBytes(32).toString('hex');

export const ENV = {
  PORT: numberEnv(process.env.PORT, 3000),
  NODE_ENV: trimEnv(process.env.NODE_ENV, 'development'),
  AWS_REGION: trimEnv(process.env.AWS_REGION, 'us-east-2'),
  DSQL_HOST: trimEnv(
    process.env.DSQL_HOST,
    '35uixwbbjsxotoikc54rw6463u.dsql.us-east-2.on.aws'
  ),
  DSQL_PORT: numberEnv(process.env.DSQL_PORT, 5432),
  DSQL_DB_NAME: trimEnv(process.env.DSQL_DB_NAME, 'postgres'),
  DSQL_DB_USER: trimEnv(process.env.DSQL_DB_USER, 'admin'),
  SESSION_SECRET: trimEnv(process.env.SESSION_SECRET, generatedSessionSecret),
  ADMIN_EMAIL: trimEnv(process.env.ADMIN_EMAIL, 'gestor@zhourestaurante.com.br').toLowerCase(),
  ADMIN_PASSWORD: trimEnv(process.env.ADMIN_PASSWORD, 'ZhouAdmin#2026!'),
  PROOFS_DIR: trimEnv(process.env.PROOFS_DIR, defaultProofsDir),
  MAX_PROOF_BYTES: 5 * 1024 * 1024,
  DISCOUNT_PERCENT: 10,
  SMTP_HOST: trimEnv(process.env.SMTP_HOST, 'smtp-pulse.com'),
  SMTP_PORT: numberEnv(process.env.SMTP_PORT, 587),
  SMTP_USER: trimEnv(process.env.SMTP_USER, 'tsslino@gmail.com'),
  SMTP_PASS: (process.env.SMTP_PASS || '').trim(),
  MAIL_FROM_EMAIL: trimEnv(process.env.MAIL_FROM_EMAIL, 'tsslino@gmail.com'),
  MAIL_FROM_NAME: trimEnv(process.env.MAIL_FROM_NAME, 'Aethera Benefícios')
};