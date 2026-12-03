import { Router, Request, Response } from 'express';
import { pool, MemberCard } from '../db/database';
import { requireAuth, AuthedRequest } from '../middleware/auth';
import { recordAudit } from '../services/audit.service';

const router = Router();

router.get('/my-card', requireAuth, async (req: AuthedRequest, res: Response) => {
  try {
    const user = req.authUser;
    if (!user) {
      return res.status(401).json({ error: 'Não autenticado.' });
    }

    const result = await pool.query<MemberCard>(
      'SELECT * FROM member_cards WHERE user_id = $1 ORDER BY issued_at DESC LIMIT 1',
      [user.id]
    );
    const card = result.rows[0];

    if (!card) {
      return res.status(404).json({ error: 'Nenhuma carteirinha ativa vinculada a este usuário.' });
    }

    const expiresMs = new Date(card.expires_at).getTime();
    const expired = Number.isFinite(expiresMs) && expiresMs < Date.now();
    const effectiveStatus = card.status !== 'ativa' ? card.status : expired ? 'vencida' : 'ativa';

    return res.json({
      cardNumber: card.card_number,
      qrToken: card.qr_token,
      fullName: card.full_name,
      companyName: card.company_name,
      headcountRange: card.headcount_range,
      discountPercent: card.discount_percent,
      status: effectiveStatus,
      expiresAt: card.expires_at,
      mustChangePassword: Boolean(user.must_change_password)
    });
  } catch (err) {
    console.error('[MY CARD ERROR]:', err);
    return res.status(500).json({ error: 'Erro ao buscar carteirinha.' });
  }
});

router.get('/verify/:token', async (req: Request, res: Response) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{48}$/.test(token)) {
      return res.status(400).json({
        valid: false,
        status: 'invalida',
        message: 'Código de verificação inválido.'
      });
    }

    const result = await pool.query<MemberCard>('SELECT * FROM member_cards WHERE qr_token = $1 LIMIT 1', [token]);
    const card = result.rows[0];

    if (!card) {
      await recordAudit({
        action: 'QR_CHECK_NOT_FOUND',
        actor: 'caixa_zhou',
        targetType: 'qr_token',
        targetId: `${token.slice(0, 8)}...`,
        details: 'Consulta de QR Code inexistente'
      });
      return res.status(404).json({
        valid: false,
        status: 'invalida',
        message: 'Carteirinha não encontrada.'
      });
    }

    const expiresMs = new Date(card.expires_at).getTime();
    const expired = Number.isFinite(expiresMs) && expiresMs < Date.now();
    let effectiveStatus: 'ativa' | 'revogada' | 'vencida' = 'ativa';
    if (card.status === 'revogada') {
      effectiveStatus = 'revogada';
    } else if (expired) {
      effectiveStatus = 'vencida';
    }

    await recordAudit({
      action: 'QR_CHECK_CASHIER',
      actor: 'caixa_zhou',
      targetType: 'card',
      targetId: card.id,
      details: `Conferência no caixa para ${card.card_number} -> ${effectiveStatus.toUpperCase()}`
    });

    return res.json({
      valid: effectiveStatus === 'ativa',
      status: effectiveStatus,
      discountPercent: effectiveStatus === 'ativa' ? card.discount_percent : 0,
      cardNumber: card.card_number,
      holderName: card.full_name,
      companyName: card.company_name,
      expiresAt: card.expires_at
    });
  } catch (err) {
    console.error('[VERIFY QR ERROR]:', err);
    return res.status(500).json({ error: 'Erro ao verificar carteirinha.' });
  }
});

export default router;