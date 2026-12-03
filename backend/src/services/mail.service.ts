import nodemailer from 'nodemailer';
import { ENV } from '../config/env';

function createTransport() {
  if (!ENV.SMTP_HOST || !ENV.SMTP_USER || !ENV.SMTP_PASS) {
    return null;
  }

  return nodemailer.createTransport({
    host: ENV.SMTP_HOST,
    port: ENV.SMTP_PORT || 587,
    secure: ENV.SMTP_PORT === 465,
    auth: {
      user: ENV.SMTP_USER,
      pass: ENV.SMTP_PASS
    }
  });
}

function getFromHeader(): string {
  const fromEmail = ENV.MAIL_FROM_EMAIL || ENV.SMTP_USER || 'noreply@aethera.com.br';
  const fromName = ENV.MAIL_FROM_NAME || 'Aethera Benefícios';
  return `"${fromName}" <${fromEmail}>`;
}

export async function sendApprovalEmail(params: {
  to: string;
  fullName: string;
  companyName: string;
  cardNumber: string;
  tempPassword: string;
  expiresAt: string;
}): Promise<void> {
  const subject = 'Sua carteirinha digital do Zhou Restaurante (10% OFF) foi aprovada!';
  const formattedDate = new Date(params.expiresAt).toLocaleDateString('pt-BR');
  const message = `Olá, ${params.fullName}! Sua carteirinha vinculada à empresa ${params.companyName} está ativa (Nº ${params.cardNumber}, válida até ${formattedDate}). Login: ${params.to} | Senha temporária: ${params.tempPassword} (será solicitada a troca no primeiro acesso).`;

  const transporter = createTransport();
  if (!transporter) {
    console.log('[AETHERA MAIL -> APROVAÇÃO ZHOU RESTAURANTE]', {
      to: params.to,
      subject,
      message
    });
    return;
  }

  await transporter.sendMail({
    from: getFromHeader(),
    to: params.to,
    subject,
    text: message
  });
}

export async function sendRejectionEmail(params: {
  to: string;
  fullName: string;
  companyName: string;
  reason: string;
}): Promise<void> {
  const subject = 'Atualização sobre sua solicitação de carteirinha — Zhou Restaurante';
  const message = `Olá, ${params.fullName}. Sua solicitação para a empresa ${params.companyName} não foi aprovada no momento. Motivo: ${params.reason}`;

  const transporter = createTransport();
  if (!transporter) {
    console.log('[AETHERA MAIL -> RECUSA ZHOU RESTAURANTE]', {
      to: params.to,
      subject,
      message
    });
    return;
  }

  await transporter.sendMail({
    from: getFromHeader(),
    to: params.to,
    subject,
    text: message
  });
}