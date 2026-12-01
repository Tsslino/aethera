import crypto from 'crypto';
import { pool } from '../db/database';

export async function recordAudit(params: {
  action: string;
  actor: string;
  targetType: string;
  targetId: string;
  details: string;
}): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_logs (id, action, actor, target_type, target_id, details, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [
        `aud_${crypto.randomBytes(6).toString('hex')}`,
        params.action,
        params.actor,
        params.targetType,
        params.targetId,
        params.details,
        new Date().toISOString()
      ]
    );
  } catch (err) {
    console.error('[AETHERA AUDIT ERROR]:', err);
  }
}