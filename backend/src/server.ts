import fs from 'fs';
import path from 'path';
import express, { Request, Response, NextFunction } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { ENV } from './config/env';
import { initDatabase } from './db/database';
import authRoutes from './routes/auth.routes';
import requestsRoutes from './routes/requests.routes';
import cardRoutes from './routes/card.routes';

const app = express();

app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: false
  })
);
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '64kb' }));

app.use('/api', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    await initDatabase();
    return next();
  } catch (err) {
    console.error('[AETHERA DB INIT FAILED]:', err);
    return res.status(500).json({ error: 'Falha ao inicializar o banco de dados.' });
  }
});

const publicSubmitLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas solicitações enviadas. Tente novamente em alguns minutos.' }
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Muitas tentativas de acesso. Aguarde alguns minutos.' }
});

const qrLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Limite de consultas ao caixa atingido. Aguarde 1 minuto.' }
});

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/requests', publicSubmitLimiter);
app.use('/api/cards/verify', qrLimiter);
app.use('/api', requestsRoutes);
app.use('/api/cards', cardRoutes);

// Resolução adaptativa para servir os arquivos estáticos tanto localmente quanto na Vercel
const getFrontendDir = (): string => {
  const localDir = path.resolve(__dirname, '../../frontend/public');
  const bundledDir = path.resolve(__dirname, 'public');
  return fs.existsSync(localDir) ? localDir : bundledDir;
};

const frontendDir = getFrontendDir();
app.use(express.static(frontendDir));

app.get('*', (_req: Request, res: Response) => {
  const indexPath = path.join(frontendDir, 'index.html');
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  return res.status(404).json({ error: 'Frontend estático não encontrado.' });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err && typeof err === 'object' && 'code' in err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Arquivo excede o limite máximo de 5 MB.' });
  }
  console.error('[AETHERA INTERNAL ERROR]:', err);
  return res.status(500).json({ error: 'Erro interno no servidor.' });
});

if (!process.env.VERCEL) {
  initDatabase()
    .then(() => {
      app.listen(ENV.PORT, () => {
        console.log(`Aethera Backend rodando em http://localhost:${ENV.PORT} (Aurora DSQL: ${ENV.DSQL_HOST})`);
      });
    })
    .catch((err) => {
      console.error('[AETHERA DB INIT FAILED]:', err);
      process.exit(1);
    });
}

export default app;