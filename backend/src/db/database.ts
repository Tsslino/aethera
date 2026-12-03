import crypto from 'crypto';
import { Pool } from 'pg';
import { DsqlSigner } from '@aws-sdk/dsql-signer';
import { ENV } from '../config/env';

export type HeadcountRange = '1 a 9' | '10 a 49' | '100+';
export type RequestStatus = 'pendente' | 'aprovado' | 'recusado';
export type CardStatus = 'ativa' | 'revogada';
export type UserRole = 'admin' | 'member';

export interface PartnerCompany {
  id: string;
  name: string;
  normalized_name: string;
  headcount_range: HeadcountRange;
  active: boolean;
  created_at: string;
}

export interface CardRequest {
  id: string;
  full_name: string;
  email: string;
  company_name: string;
  headcount_range: HeadcountRange;
  proof_file_name: string;
  proof_original_name: string;
  proof_mime_type: string;
  status: RequestStatus;
  rejection_reason: string | null;
  created_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
}

export interface UserAccount {
  id: string;
  full_name: string;
  email: string;
  password_hash: string;
  role: UserRole;
  must_change_password: boolean;
  created_at: string;
}

export interface MemberCard {
  id: string;
  user_id: string;
  request_id: string;
  card_number: string;
  qr_token: string;
  full_name: string;
  company_name: string;
  headcount_range: HeadcountRange;
  discount_percent: number;
  status: CardStatus;
  revocation_reason: string | null;
  issued_at: string;
  expires_at: string;
}

export interface AuditLog {
  id: string;
  action: string;
  actor: string;
  target_type: string;
  target_id: string;
  details: string;
  created_at: string;
}

export interface SessionRecord {
  token: string;
  userId: string;
  expiresAt: number;
}

export function hashPassword(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(plain, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function normalizeAwsEnvCredentials(): void {
  if (typeof process.env.AWS_ACCESS_KEY_ID === 'string') {
    process.env.AWS_ACCESS_KEY_ID = process.env.AWS_ACCESS_KEY_ID.trim();
  }
  if (typeof process.env.AWS_SECRET_ACCESS_KEY === 'string') {
    process.env.AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY.trim();
  }
  if (typeof process.env.AWS_SESSION_TOKEN === 'string') {
    const trimmedToken = process.env.AWS_SESSION_TOKEN.trim();
    if (trimmedToken) {
      process.env.AWS_SESSION_TOKEN = trimmedToken;
    } else {
      delete process.env.AWS_SESSION_TOKEN;
    }
  }
}

normalizeAwsEnvCredentials();

const signer = new DsqlSigner({
  hostname: ENV.DSQL_HOST,
  region: ENV.AWS_REGION
});

export const pool = new Pool({
  host: ENV.DSQL_HOST,
  port: ENV.DSQL_PORT,
  database: ENV.DSQL_DB_NAME,
  user: ENV.DSQL_DB_USER,
  ssl: { rejectUnauthorized: true },
  max: process.env.VERCEL ? 2 : 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  password: async () => {
    normalizeAwsEnvCredentials();
    const isAdmin = ENV.DSQL_DB_USER === 'admin';
    return isAdmin ? await signer.getDbConnectAdminAuthToken() : await signer.getDbConnectAuthToken();
  }
});

export const sessions = new Map<string, SessionRecord>();

let initPromise: Promise<void> | null = null;

async function runInitDatabase(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id VARCHAR(64) PRIMARY KEY,
      full_name VARCHAR(160) NOT NULL,
      email VARCHAR(160) NOT NULL UNIQUE,
      password_hash VARCHAR(256) NOT NULL,
      role VARCHAR(20) NOT NULL,
      must_change_password BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMPTZ NOT NULL
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS partner_companies (
      id VARCHAR(64) PRIMARY KEY,
      name VARCHAR(160) NOT NULL,
      normalized_name VARCHAR(160) NOT NULL UNIQUE,
      headcount_range VARCHAR(20) NOT NULL,
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS card_requests (
      id VARCHAR(64) PRIMARY KEY,
      full_name VARCHAR(160) NOT NULL,
      email VARCHAR(160) NOT NULL,
      company_name VARCHAR(160) NOT NULL,
      headcount_range VARCHAR(20) NOT NULL,
      proof_file_name VARCHAR(128) NOT NULL,
      proof_original_name VARCHAR(160) NOT NULL,
      proof_mime_type VARCHAR(64) NOT NULL,
      status VARCHAR(20) NOT NULL,
      rejection_reason VARCHAR(450),
      created_at TIMESTAMPTZ NOT NULL,
      reviewed_at TIMESTAMPTZ,
      reviewed_by VARCHAR(160)
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS member_cards (
      id VARCHAR(64) PRIMARY KEY,
      user_id VARCHAR(64) NOT NULL,
      request_id VARCHAR(64) NOT NULL,
      card_number VARCHAR(40) NOT NULL UNIQUE,
      qr_token VARCHAR(96) NOT NULL UNIQUE,
      full_name VARCHAR(160) NOT NULL,
      company_name VARCHAR(160) NOT NULL,
      headcount_range VARCHAR(20) NOT NULL,
      discount_percent INT NOT NULL,
      status VARCHAR(20) NOT NULL,
      revocation_reason VARCHAR(320),
      issued_at TIMESTAMPTZ NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id VARCHAR(64) PRIMARY KEY,
      action VARCHAR(64) NOT NULL,
      actor VARCHAR(160) NOT NULL,
      target_type VARCHAR(64) NOT NULL,
      target_id VARCHAR(128) NOT NULL,
      details VARCHAR(500) NOT NULL,
      created_at TIMESTAMPTZ NOT NULL
    )
  `);

  if (ENV.ADMIN_EMAIL && ENV.ADMIN_PASSWORD) {
    const adminEmailNormalized = ENV.ADMIN_EMAIL.trim().toLowerCase();
    const existingAdmin = await pool.query('SELECT id FROM users WHERE email = $1', [adminEmailNormalized]);
    if ((existingAdmin.rowCount ?? 0) === 0) {
      await pool.query(
        `INSERT INTO users (id, full_name, email, password_hash, role, must_change_password, created_at)
         VALUES ($1, $2, $3, $4, 'admin', FALSE, $5)`,
        [
          'usr_admin_zhou',
          'Gestor Zhou Restaurante',
          adminEmailNormalized,
          hashPassword(ENV.ADMIN_PASSWORD),
          new Date().toISOString()
        ]
      );
    }
  }

  const initialCompanies: Array<{ name: string; headcountRange: HeadcountRange }> = [
    { name: 'TechFloripa Soluções', headcountRange: '10 a 49' },
    { name: 'Catarina Logística SA', headcountRange: '100+' },
    { name: 'Estúdio Design Ilha', headcountRange: '1 a 9' }
  ];

  for (const c of initialCompanies) {
    const norm = c.name.trim().toLowerCase();
    const found = await pool.query('SELECT id FROM partner_companies WHERE normalized_name = $1', [norm]);
    if ((found.rowCount ?? 0) === 0) {
      await pool.query(
        `INSERT INTO partner_companies (id, name, normalized_name, headcount_range, active, created_at)
         VALUES ($1, $2, $3, $4, TRUE, $5)`,
        [`cmp_${crypto.randomBytes(4).toString('hex')}`, c.name, norm, c.headcountRange, new Date().toISOString()]
      );
    }
  }
}

export async function initDatabase(): Promise<void> {
  if (!initPromise) {
    initPromise = runInitDatabase().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}