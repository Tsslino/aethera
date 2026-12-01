import path from 'path';
import crypto from 'crypto';

export const ENV = {
  PORT: Number(process.env.PORT || 3000),
  NODE_ENV: process.env.NODE_ENV || 'development',
  AWS_REGION: process.env.AWS_REGION || 'us-east-2',
  DSQL_HOST:
    process.env.DSQL_HOST || '35uixwbbjsxotoikc54rw6463u.dsql.us-east-2.on.aws',
  DSQL_PORT: Number(process.env.DSQL_PORT || 5432),
  DSQL_DB_NAME: process.env.DSQL_DB_NAME || 'postgres',
  DSQL_DB_USER: process.env.DSQL_DB_USER || 'admin',
  SESSION_SECRET: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  ADMIN_EMAIL: (process.env.ADMIN_EMAIL || 'gestor@zhourestaurante.com.br').toLowerCase(),
  ADMIN_PASSWORD: process.env.ADMIN_PASSWORD || 'ZhouAdmin#2026!',
  PROOFS_DIR: path.resolve(__dirname, '../../storage/proofs'),
  MAX_PROOF_BYTES: 5 * 1024 * 1024,
  DISCOUNT_PERCENT: 10,
  SMTP_HOST: process.env.SMTP_HOST || 'smtp-pulse.com',
  SMTP_PORT: Number(process.env.SMTP_PORT || 587),
  SMTP_USER: process.env.SMTP_USER || 'tsslino@gmail.com',
  SMTP_PASS: process.env.SMTP_PASS || '',
  MAIL_FROM_EMAIL: process.env.MAIL_FROM_EMAIL || 'tsslino@gmail.com',
  MAIL_FROM_NAME: process.env.MAIL_FROM_NAME || 'Aethera Benefícios'
};