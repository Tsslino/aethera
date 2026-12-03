import path from 'path';
import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import multer from 'multer';
import { z } from 'zod';
import {
  pool,
  HeadcountRange,
  CardRequest,
  PartnerCompany,
  MemberCard,
  UserAccount,
  hashPassword
} from '../db/database';
import { ENV } from '../config/env';
import { validateBody } from '../middleware/validate';
import { requireAuth, requireRole, AuthedRequest } from '../middleware/auth';
import { saveProofSecurely, resolveProofPath } from '../services/file.service';
import { sendApprovalEmail, sendRejectionEmail } from '../services/mail.service';
import { recordAudit } from '../services/audit.service';

const router = Router();

export const REJECTION_REASONS = [
  'Comprovante inválido (documento não aceito, fora do prazo de validade ou em nome de terceiros).',
  'Imagem borrada ou distorcida (qualidade da foto ou arquivo impede a leitura nítida das informações).',
  'Dados divergentes (as informações digitadas no formulário não batem com os dados descritos no documento).',
  'Documento cortado ou incompleto (bordas do documento foram cortadas na foto, ou faltam páginas/verso).',
  'Documento rasurado ou danificado (presença de rasuras, rasgos, plastificação danificada ou adulterações visualmente perceptíveis).'
] as const;

const proofsBaseDir = process.env.VERCEL
  ? path.resolve('/tmp', 'aethera-proofs')
  : ENV.PROOFS_DIR;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: ENV.MAX_PROOF_BYTES }
});

const headcountSchema = z.enum(['1 a 9', '10 a 49', '100+']);

const createRequestSchema = z.object({
  fullName: z.string().trim().min(3, 'Informe seu nome completo').max(140),
  email: z.string().trim().email('E-mail inválido').max(150),
  companyName: z.string().trim().min(2, 'Informe a empresa').max(150),
  headcountRange: headcountSchema
});

const rejectSchema = z.object({
  reason: z.string().trim().min(5, 'Selecione ou informe o motivo da recusa').max(600),
  extraNote: z.string().trim().max(300).optional()
});

const approveSchema = z.object({
  validityMonths: z.coerce
    .number()
    .refine((v) => v === 6 || v === 12, 'Validade deve ser 6 ou 12 meses')
    .default(12)
});

const companyCreateSchema = z.object({
  name: z.string().trim().min(2).max(150),
  headcountRange: headcountSchema
});

const companyStatusSchema = z.object({
  active: z.boolean()
});

const revokeSchema = z.object({
  reason: z.string().trim().min(3).max(300).optional()
});

function handleUpload(req: Request, res: Response, next: (err?: unknown) => void) {
  upload.single('proof')(req, res, (err: unknown) => {
    if (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Arquivo excede o limite máximo de 5 MB.' });
      }
      return res.status(400).json({ error: 'Falha ao processar o arquivo enviado.' });
    }
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Anexe um comprovante de vínculo (PDF, JPG ou PNG).' });
    }
    return next();
  });
}

router.post(
  '/requests',
  handleUpload,
  validateBody(createRequestSchema),
  async (req: Request, res: Response) => {
    try {
      const saved = saveProofSecurely(req.file!.buffer, proofsBaseDir);
      const emailNormalized = req.body.email.toLowerCase();

      const existingPending = await pool.query(
        `SELECT id FROM card_requests WHERE email = $1 AND status = 'pendente' LIMIT 1`,
        [emailNormalized]
      );
      if ((existingPending.rowCount ?? 0) > 0) {
        return res.status(409).json({
          error: 'Já existe uma solicitação pendente para este e-mail.'
        });
      }

      const id = `req_${crypto.randomBytes(6).toString('hex')}`;
      const createdAt = new Date().toISOString();

      await pool.query(
        `INSERT INTO card_requests
         (id, full_name, email, company_name, headcount_range, proof_file_name, proof_original_name, proof_mime_type, status, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pendente', $9)`,
        [
          id,
          req.body.fullName,
          emailNormalized,
          req.body.companyName,
          req.body.headcountRange,
          saved.storedFileName,
          req.file!.originalname.slice(0, 120),
          saved.mimeType,
          createdAt
        ]
      );

      await recordAudit({
        action: 'REQUEST_CREATED',
        actor: emailNormalized,
        targetType: 'card_request',
        targetId: id,
        details: `Solicitação para ${req.body.companyName} (${req.body.headcountRange})`
      });

      return res.status(201).json({
        message: 'Solicitação enviada para análise.',
        request: {
          id,
          fullName: req.body.fullName,
          companyName: req.body.companyName,
          headcountRange: req.body.headcountRange,
          status: 'pendente',
          createdAt
        }
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'INVALID_FILE_SIGNATURE') {
        return res.status(400).json({
          error: 'Arquivo inválido. Apenas PDF, JPG ou PNG reais são aceitos.'
        });
      }
      console.error('[CREATE REQUEST ERROR]:', err);
      return res.status(500).json({ error: 'Erro ao processar solicitação.' });
    }
  }
);

router.get('/admin/overview', requireAuth, requireRole('admin'), async (_req: AuthedRequest, res: Response) => {
  try {
    const [reqRes, compRes, cardRes, logRes] = await Promise.all([
      pool.query<CardRequest>('SELECT * FROM card_requests ORDER BY created_at DESC'),
      pool.query<PartnerCompany>('SELECT * FROM partner_companies ORDER BY created_at DESC'),
      pool.query<MemberCard>('SELECT * FROM member_cards ORDER BY issued_at DESC'),
      pool.query('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 80')
    ]);

    const companiesMap = new Map<string, PartnerCompany>();
    for (const c of compRes.rows) {
      companiesMap.set(c.normalized_name, c);
    }

    const cardsByRequest = new Map<string, MemberCard>();
    for (const cd of cardRes.rows) {
      cardsByRequest.set(cd.request_id, cd);
    }

    const enrichedRequests = reqRes.rows.map((r) => {
      const partner = companiesMap.get(r.company_name.trim().toLowerCase()) || null;
      const issuedCard = cardsByRequest.get(r.id) || null;
      return {
        id: r.id,
        fullName: r.full_name,
        email: r.email,
        companyName: r.company_name,
        headcountRange: r.headcount_range,
        status: r.status,
        rejectionReason: r.rejection_reason,
        createdAt: r.created_at,
        partnerMatch: partner
          ? { id: partner.id, name: partner.name, active: partner.active, headcountRange: partner.headcount_range }
          : null,
        card: issuedCard
          ? {
              id: issuedCard.id,
              cardNumber: issuedCard.card_number,
              status: issuedCard.status,
              expiresAt: issuedCard.expires_at,
              revocationReason: issuedCard.revocation_reason
            }
          : null
      };
    });

    return res.json({
      requests: enrichedRequests,
      companies: compRes.rows.map((c) => ({
        id: c.id,
        name: c.name,
        headcountRange: c.headcount_range,
        active: c.active,
        createdAt: c.created_at
      })),
      cards: cardRes.rows.map((cd) => ({
        id: cd.id,
        cardNumber: cd.card_number,
        fullName: cd.full_name,
        companyName: cd.company_name,
        headcountRange: cd.headcount_range,
        status: cd.status,
        expiresAt: cd.expires_at,
        revocationReason: cd.revocation_reason
      })),
      auditLogs: logRes.rows.map((l) => ({
        id: l.id,
        action: l.action,
        actor: l.actor,
        targetType: l.target_type,
        targetId: l.target_id,
        details: l.details,
        createdAt: l.created_at
      }))
    });
  } catch (err) {
    console.error('[ADMIN OVERVIEW ERROR]:', err);
    return res.status(500).json({ error: 'Erro ao carregar painel administrativo.' });
  }
});

router.get('/admin/requests/:id/proof', requireAuth, requireRole('admin'), async (req: AuthedRequest, res: Response) => {
  try {
    const result = await pool.query<CardRequest>(
      'SELECT id, full_name, proof_file_name, proof_mime_type FROM card_requests WHERE id = $1',
      [req.params.id]
    );
    const item = result.rows[0];
    if (!item) {
      return res.status(404).json({ error: 'Solicitação não encontrada.' });
    }

    const filePath = resolveProofPath(item.proof_file_name, proofsBaseDir);
    await recordAudit({
      action: 'PROOF_ACCESSED',
      actor: req.authUser!.email,
      targetType: 'card_request',
      targetId: item.id,
      details: `Visualizou comprovante de ${item.full_name}`
    });

    res.type(item.proof_mime_type);
    return res.sendFile(filePath);
  } catch {
    return res.status(400).json({ error: 'Comprovante indisponível.' });
  }
});

router.post(
  '/admin/requests/:id/approve',
  requireAuth,
  requireRole('admin'),
  validateBody(approveSchema),
  async (req: AuthedRequest, res: Response) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const reqResult = await client.query<CardRequest>(
        'SELECT * FROM card_requests WHERE id = $1 FOR UPDATE',
        [req.params.id]
      );
      const item = reqResult.rows[0];
      if (!item) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Solicitação não encontrada.' });
      }
      if (item.status !== 'pendente') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Esta solicitação já foi analisada.' });
      }

      const tempPassword = `Zhou#${crypto.randomBytes(4).toString('hex')}1A`;
      const userResult = await client.query<UserAccount>('SELECT id FROM users WHERE email = $1', [item.email]);
      let userId: string;

      if ((userResult.rowCount ?? 0) === 0) {
        userId = `usr_${crypto.randomBytes(6).toString('hex')}`;
        await client.query(
          `INSERT INTO users (id, full_name, email, password_hash, role, must_change_password, created_at)
           VALUES ($1, $2, $3, $4, 'member', TRUE, $5)`,
          [userId, item.full_name, item.email, hashPassword(tempPassword), new Date().toISOString()]
        );
      } else {
        userId = userResult.rows[0].id;
        await client.query(
          'UPDATE users SET password_hash = $1, must_change_password = TRUE WHERE id = $2',
          [hashPassword(tempPassword), userId]
        );
      }

      const randomDigits = crypto.randomInt(100000, 999999);
      const year = new Date().getFullYear();
      const cardNumber = `ZHOU-${year}-${randomDigits}`;
      const qrToken = crypto.randomBytes(24).toString('hex');
      const cardId = `crd_${crypto.randomBytes(6).toString('hex')}`;

      const now = new Date();
      const expires = new Date(now);
      expires.setMonth(expires.getMonth() + Number(req.body.validityMonths));

      await client.query(
        `INSERT INTO member_cards
         (id, user_id, request_id, card_number, qr_token, full_name, company_name, headcount_range, discount_percent, status, issued_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'ativa', $10, $11)`,
        [
          cardId,
          userId,
          item.id,
          cardNumber,
          qrToken,
          item.full_name,
          item.company_name,
          item.headcount_range,
          ENV.DISCOUNT_PERCENT,
          now.toISOString(),
          expires.toISOString()
        ]
      );

      await client.query(
        `UPDATE card_requests SET status = 'aprovado', reviewed_at = $1, reviewed_by = $2 WHERE id = $3`,
        [now.toISOString(), req.authUser!.email, item.id]
      );

      await client.query('COMMIT');

      await sendApprovalEmail({
        to: item.email,
        fullName: item.full_name,
        companyName: item.company_name,
        cardNumber,
        tempPassword,
        expiresAt: expires.toISOString()
      });

      await recordAudit({
        action: 'REQUEST_APPROVED',
        actor: req.authUser!.email,
        targetType: 'card',
        targetId: cardId,
        details: `Aprovou ${item.full_name} (${cardNumber}) — validade ${req.body.validityMonths}m`
      });

      return res.json({
        message: 'Solicitação aprovada, carteirinha emitida e e-mail enviado.',
        card: { id: cardId, cardNumber, expiresAt: expires.toISOString() },
        devCredentialsNotice: {
          loginEmail: item.email,
          temporaryPassword: tempPassword
        }
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[APPROVE REQUEST ERROR]:', err);
      return res.status(500).json({ error: 'Erro ao aprovar solicitação.' });
    } finally {
      client.release();
    }
  }
);

router.post(
  '/admin/requests/:id/reject',
  requireAuth,
  requireRole('admin'),
  validateBody(rejectSchema),
  async (req: AuthedRequest, res: Response) => {
    try {
      const reqResult = await pool.query<CardRequest>('SELECT * FROM card_requests WHERE id = $1', [req.params.id]);
      const item = reqResult.rows[0];
      if (!item) {
        return res.status(404).json({ error: 'Solicitação não encontrada.' });
      }
      if (item.status !== 'pendente') {
        return res.status(409).json({ error: 'Esta solicitação já foi analisada.' });
      }

      const finalReason = req.body.extraNote
        ? `${req.body.reason} Observação: ${req.body.extraNote}`
        : req.body.reason;

      const reviewedAt = new Date().toISOString();
      await pool.query(
        `UPDATE card_requests SET status = 'recusado', rejection_reason = $1, reviewed_at = $2, reviewed_by = $3 WHERE id = $4`,
        [finalReason, reviewedAt, req.authUser!.email, item.id]
      );

      await sendRejectionEmail({
        to: item.email,
        fullName: item.full_name,
        companyName: item.company_name,
        reason: finalReason
      });

      await recordAudit({
        action: 'REQUEST_REJECTED',
        actor: req.authUser!.email,
        targetType: 'card_request',
        targetId: item.id,
        details: `Recusou ${item.full_name}. Motivo: ${finalReason}`
      });

      return res.json({ message: 'Solicitação recusada e e-mail de notificação enviado.' });
    } catch (err) {
      console.error('[REJECT REQUEST ERROR]:', err);
      return res.status(500).json({ error: 'Erro ao recusar solicitação.' });
    }
  }
);

router.patch(
  '/admin/cards/:id/status',
  requireAuth,
  requireRole('admin'),
  validateBody(revokeSchema),
  async (req: AuthedRequest, res: Response) => {
    try {
      const cardRes = await pool.query<MemberCard>('SELECT * FROM member_cards WHERE id = $1', [req.params.id]);
      const card = cardRes.rows[0];
      if (!card) {
        return res.status(404).json({ error: 'Carteirinha não encontrada.' });
      }

      const nextStatus = card.status === 'ativa' ? 'revogada' : 'ativa';
      const reason =
        nextStatus === 'revogada' ? req.body.reason || 'Revogada pela administração' : null;

      await pool.query(
        'UPDATE member_cards SET status = $1, revocation_reason = $2 WHERE id = $3',
        [nextStatus, reason, card.id]
      );

      await recordAudit({
        action: nextStatus === 'revogada' ? 'CARD_REVOKED' : 'CARD_REACTIVATED',
        actor: req.authUser!.email,
        targetType: 'card',
        targetId: card.id,
        details: `${card.card_number} -> ${nextStatus} (${reason || 'Ativada'})`
      });

      return res.json({ message: `Carteirinha agora está ${nextStatus}.` });
    } catch (err) {
      console.error('[CARD STATUS ERROR]:', err);
      return res.status(500).json({ error: 'Erro ao alterar status da carteirinha.' });
    }
  }
);

router.post(
  '/admin/companies',
  requireAuth,
  requireRole('admin'),
  validateBody(companyCreateSchema),
  async (req: AuthedRequest, res: Response) => {
    try {
      const normalized = req.body.name.trim().toLowerCase();
      const exists = await pool.query('SELECT id FROM partner_companies WHERE normalized_name = $1', [normalized]);
      if ((exists.rowCount ?? 0) > 0) {
        return res.status(409).json({ error: 'Empresa já cadastrada na lista.' });
      }

      const id = `cmp_${crypto.randomBytes(4).toString('hex')}`;
      const createdAt = new Date().toISOString();

      await pool.query(
        `INSERT INTO partner_companies (id, name, normalized_name, headcount_range, active, created_at)
         VALUES ($1, $2, $3, $4, TRUE, $5)`,
        [id, req.body.name.trim(), normalized, req.body.headcountRange as HeadcountRange, createdAt]
      );

      await recordAudit({
        action: 'COMPANY_ADDED',
        actor: req.authUser!.email,
        targetType: 'company',
        targetId: id,
        details: `Cadastrou empresa ${req.body.name.trim()} (${req.body.headcountRange})`
      });

      return res.status(201).json({ company: { id, name: req.body.name.trim(), active: true } });
    } catch (err) {
      console.error('[ADD COMPANY ERROR]:', err);
      return res.status(500).json({ error: 'Erro ao cadastrar empresa.' });
    }
  }
);

router.patch(
  '/admin/companies/:id',
  requireAuth,
  requireRole('admin'),
  validateBody(companyStatusSchema),
  async (req: AuthedRequest, res: Response) => {
    try {
      const compRes = await pool.query<PartnerCompany>('SELECT * FROM partner_companies WHERE id = $1', [
        req.params.id
      ]);
      const company = compRes.rows[0];
      if (!company) {
        return res.status(404).json({ error: 'Empresa não encontrada.' });
      }

      await pool.query('UPDATE partner_companies SET active = $1 WHERE id = $2', [
        Boolean(req.body.active),
        company.id
      ]);

      await recordAudit({
        action: 'COMPANY_UPDATED',
        actor: req.authUser!.email,
        targetType: 'company',
        targetId: company.id,
        details: `${company.name} -> ${req.body.active ? 'ativa' : 'suspensa'}`
      });

      return res.json({ company: { id: company.id, active: Boolean(req.body.active) } });
    } catch (err) {
      console.error('[UPDATE COMPANY ERROR]:', err);
      return res.status(500).json({ error: 'Erro ao atualizar empresa.' });
    }
  }
);

export default router;