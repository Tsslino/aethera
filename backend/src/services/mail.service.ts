export async function sendApprovalEmail(params: {
  to: string;
  fullName: string;
  companyName: string;
  cardNumber: string;
  tempPassword: string;
  expiresAt: string;
}): Promise<void> {
  console.log('[AETHERA MAIL -> APROVAÇÃO ZHOU RESTAURANTE]', {
    to: params.to,
    subject: 'Sua carteirinha digital do Zhou Restaurante (10% OFF) foi aprovada!',
    message: `Olá, ${params.fullName}! Sua carteirinha vinculada à empresa ${params.companyName} está ativa (Nº ${params.cardNumber}, válida até ${new Date(params.expiresAt).toLocaleDateString('pt-BR')}). Login: ${params.to} | Senha temporária: ${params.tempPassword} (será solicitada a troca no primeiro acesso).`
  });
}

export async function sendRejectionEmail(params: {
  to: string;
  fullName: string;
  companyName: string;
  reason: string;
}): Promise<void> {
  console.log('[AETHERA MAIL -> RECUSA ZHOU RESTAURANTE]', {
    to: params.to,
    subject: 'Atualização sobre sua solicitação de carteirinha — Zhou Restaurante',
    message: `Olá, ${params.fullName}. Sua solicitação para a empresa ${params.companyName} não foi aprovada no momento. Motivo: ${params.reason}`
  });
}