import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { z } from 'zod';
import { pool, sessions, UserAccount, verifyPassword, hashPassword } from '../db/database';
import { validateBody } from '../middleware/validate';
import { requireAuth, AuthedRequest } from '../middleware/auth';
import { recordAudit } from '../services/audit.service';

const router = Router();

const loginSchema = z.object({
  email: z.string().trim().email('E-mail inválido').max(150),
  password: z.string().min(6, 'Senha inválida').max(128)
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(6).max(128),
  newPassword: z
    .string()
    .min(8, 'A nova senha deve ter ao menos 8 caracteres')
    .max(128)
    .regex(/[A-Z]/, 'Inclua ao menos uma letra maiúscula')
    .regex(/[0-9]/, 'Inclua ao menos um número')
});

router.post('/login', validateBody(loginSchema), async (req: Request, res: Response) => {
  try {
    const emailNormalized = req.body.email.toLowerCase();
    const result = await pool.query<UserAccount>(
      'SELECT id, full_name, email, password_hash, role, must_change_password, created_at FROM users WHERE email = $1',
      [emailNormalized]
    );
    const user = result.rows[0];

    if (!user || !verifyPassword(req.body.password, user.password_hash)) {
      await recordAudit({
        action: 'LOGIN_FAILED',
        actor: emailNormalized,
        targetType: 'session',
        targetId: emailNormalized,
        details: 'Tentativa de login inválida'
      });
      return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const ttlMs = 1000 * 60 * 60 * 12;
    sessions.set(token, {
      token,
      userId: user.id,
      expiresAt: Date.now() + ttlMs
    });

    res.cookie('aethera_session', token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL),
      path: '/',
      maxAge: ttlMs
    });

    await recordAudit({
      action: 'LOGIN_SUCCESS',
      actor: user.email,
      targetType: 'user',
      targetId: user.id,
      details: `Login realizado (${user.role})`
    });

    return res.json({
      token,
      user: {
        id: user.id,
        fullName: user.full_name,
        email: user.email,
        role: user.role,
        mustChangePassword: Boolean(user.must_change_password)
      }
    });
  } catch (err) {
    console.error('[LOGIN ERROR]:', err);
    return res.status(500).json({ error: 'Erro interno ao autenticar.' });
  }
});

router.post('/change-password', requireAuth, validateBody(changePasswordSchema), async (req: AuthedRequest, res: Response) => {
  try {
    const user = req.authUser;
    if (!user) {
      return res.status(401).json({ error: 'Não autenticado.' });
    }

    if (!verifyPassword(req.body.currentPassword, user.password_hash)) {
      return res.status(400).json({ error: 'Senha atual incorreta.' });
    }

    const newHash = hashPassword(req.body.newPassword);
    await pool.query(
      'UPDATE users SET password_hash = $1, must_change_password = FALSE WHERE id = $2',
      [newHash, user.id]
    );

    await recordAudit({
      action: 'PASSWORD_CHANGED',
      actor: user.email,
      targetType: 'user',
      targetId: user.id,
      details: 'Senha atualizada pelo usuário'
    });

    return res.json({ message: 'Senha atualizada com sucesso.' });
  } catch (err) {
    console.error('[CHANGE PW ERROR]:', err);
    return res.status(500).json({ error: 'Erro ao atualizar senha.' });
  }
});

router.post('/logout', requireAuth, (req: AuthedRequest, res: Response) => {
  if (req.sessionToken) {
    sessions.delete(req.sessionToken);
  }
  res.clearCookie('aethera_session', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL),
    path: '/'
  });
  return res.json({ message: 'Sessão encerrada.' });
});

router.get('/me', requireAuth, (req: AuthedRequest, res: Response) => {
  const u = req.authUser;
  if (!u) {
    return res.status(401).json({ error: 'Não autenticado.' });
  }
  return res.json({
    id: u.id,
    fullName: u.full_name,
    email: u.email,
    role: u.role,
    mustChangePassword: Boolean(u.must_change_password)
  });
});

export default router;