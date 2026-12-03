import { Request, Response, NextFunction } from 'express';
import { pool, sessions, UserAccount, UserRole } from '../db/database';

export interface AuthedRequest extends Request {
  authUser?: UserAccount;
  sessionToken?: string;
}

export function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
  }

  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const match = cookieHeader.match(/(?:^|;\s*)aethera_session=([^;]+)/);
    if (match) {
      try {
        return decodeURIComponent(match[1]).trim() || null;
      } catch {
        return match[1].trim() || null;
      }
    }
  }

  return null;
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, session] of sessions.entries()) {
    if (session.expiresAt < now) {
      sessions.delete(token);
    }
  }
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  try {
    pruneExpiredSessions();

    const token = extractToken(req);
    if (!token) {
      return res.status(401).json({ error: 'Autenticação obrigatória.' });
    }

    const session = sessions.get(token);
    if (!session || session.expiresAt < Date.now()) {
      if (session) sessions.delete(token);
      return res.status(401).json({ error: 'Sessão inválida ou expirada.' });
    }

    const result = await pool.query<UserAccount>(
      'SELECT id, full_name, email, password_hash, role, must_change_password, created_at FROM users WHERE id = $1',
      [session.userId]
    );
    const user = result.rows[0];
    if (!user) {
      sessions.delete(token);
      return res.status(401).json({ error: 'Usuário não encontrado.' });
    }

    req.authUser = user;
    req.sessionToken = token;
    return next();
  } catch (err) {
    console.error('[REQUIRE AUTH ERROR]:', err);
    return res.status(500).json({ error: 'Erro ao validar sessão.' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser || !roles.includes(req.authUser.role)) {
      return res.status(403).json({ error: 'Acesso negado para este perfil.' });
    }
    return next();
  };
}