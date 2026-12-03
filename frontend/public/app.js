const TOKEN_KEY = 'aethera_session_token';

const REJECTION_REASONS = [
  'Comprovante inválido (documento não aceito, fora do prazo de validade ou em nome de terceiros).',
  'Imagem borrada ou distorcida (qualidade da foto ou arquivo impede a leitura nítida das informações).',
  'Dados divergentes (as informações digitadas no formulário não batem com os dados descritos no documento).',
  'Documento cortado ou incompleto (bordas do documento foram cortadas na foto, ou faltam páginas/verso).',
  'Documento rasurado ou danificado (presença de rasuras, rasgos, plastificação danificada ou adulterações visualmente perceptíveis).'
];

function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

function setToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabName}`);
  });

  if (tabName === 'carteirinha') loadMemberCard();
  if (tabName === 'admin') loadAdminOverview();
}

async function apiFetch(url, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, Object.assign({}, options, { headers }));
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function setButtonBusy(btn, busy, busyText) {
  if (!btn) return;
  if (busy) {
    btn.dataset.origText = btn.textContent;
    btn.disabled = true;
    if (busyText) btn.textContent = busyText;
  } else {
    btn.disabled = false;
    if (btn.dataset.origText) {
      btn.textContent = btn.dataset.origText;
      delete btn.dataset.origText;
    }
  }
}

async function verifyQrFromUrl(qrToken) {
  switchTab('caixa-direct');
  const box = document.getElementById('cashier-result');
  if (!box) return;

  box.className = 'cashier-result';
  box.innerHTML = '<p>Validando carteirinha no servidor...</p>';

  const { ok, data } = await apiFetch(`/api/cards/verify/${encodeURIComponent(qrToken)}`);
  if (ok && data.valid) {
    box.classList.add('valid');
    box.innerHTML = `
      <h3>ATIVA — ${escapeHtml(String(data.discountPercent ?? ''))}% OFF</h3>
      <p><strong>Titular:</strong> ${escapeHtml(data.holderName)}</p>
      <p><strong>Empresa:</strong> ${escapeHtml(data.companyName)}</p>
      <p><strong>Carteirinha:</strong> ${escapeHtml(data.cardNumber)} • Validade: ${escapeHtml(new Date(data.expiresAt).toLocaleDateString('pt-BR'))}</p>
    `;
  } else {
    box.classList.add('invalid');
    box.innerHTML = `
      <h3>${escapeHtml((data.status || 'INATIVA').toUpperCase())} — SEM DESCONTO</h3>
      <p>${escapeHtml(data.message || 'Carteirinha não habilitada para desconto.')}</p>
    `;
  }
}

function renderTokenMatrix(canvas, tokenText) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cells = 21;
  const pad = 12;
  const size = Math.floor((canvas.width - pad * 2) / cells);
  if (size <= 0) return;

  ctx.fillStyle = '#111418';

  const drawFinder = (gx, gy) => {
    ctx.fillStyle = '#111418';
    ctx.fillRect(pad + gx * size, pad + gy * size, 7 * size, 7 * size);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(pad + (gx + 1) * size, pad + (gy + 1) * size, 5 * size, 5 * size);
    ctx.fillStyle = '#111418';
    ctx.fillRect(pad + (gx + 2) * size, pad + (gy + 2) * size, 3 * size, 3 * size);
  };

  drawFinder(0, 0);
  drawFinder(cells - 7, 0);
  drawFinder(0, cells - 7);

  const safeToken = String(tokenText || 'AETHERA');
  let bitIdx = 0;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const inTopLeft = x < 8 && y < 8;
      const inTopRight = x >= cells - 8 && y < 8;
      const inBottomLeft = x < 8 && y >= cells - 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;

      const code = safeToken.charCodeAt(bitIdx % safeToken.length) + bitIdx * 7;
      if (code % 2 === 0) {
        ctx.fillStyle = '#111418';
        ctx.fillRect(pad + x * size, pad + y * size, Math.max(1, size - 1), Math.max(1, size - 1));
      }
      bitIdx++;
    }
  }
}

// Inicialização da Página
window.addEventListener('load', () => {
  const params = new URLSearchParams(window.location.search);
  const qrParam = params.get('qr');
  if (qrParam) {
    verifyQrFromUrl(qrParam.trim());
    return;
  }

  const hash = window.location.hash.replace('#', '');
  if (hash === 'admin') switchTab('admin');

  const fileInput = document.getElementById('proof');
  if (fileInput) {
    fileInput.addEventListener('change', (e) => {
      const dropzoneText = document.querySelector('.dropzone-text strong');
      if (dropzoneText && e.target.files && e.target.files.length > 0) {
        dropzoneText.textContent = `Arquivo selecionado: ${e.target.files[0].name}`;
      }
    });
  }
});

// Navegação pelas abas
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// Submit do Formulário de Solicitação
const requestForm = document.getElementById('request-form');
if (requestForm) {
  requestForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const fb = document.getElementById('request-feedback');

    if (fb) {
      fb.textContent = 'Enviando dados e inspecionando comprovante no servidor...';
      fb.className = 'feedback';
    }

    await setButtonBusy(submitBtn, true, 'Enviando...');

    try {
      const formData = new FormData(form);
      const res = await fetch('/api/requests', { method: 'POST', body: formData });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (fb) {
          fb.textContent = data.error || 'Falha ao enviar solicitação.';
          fb.className = 'feedback err';
        }
        return;
      }

      form.reset();
      const dropzoneText = document.querySelector('.dropzone-text strong');
      if (dropzoneText) dropzoneText.textContent = 'Clique para selecionar o arquivo';

      if (fb) {
        const reqId = data.request?.id ?? '';
        const reqStatus = data.request?.status ?? '';
        fb.textContent = `Solicitação registrada com sucesso (ID: ${reqId}). Status atual: ${reqStatus}. Você receberá um e-mail em breve.`;
        fb.className = 'feedback ok';
      }
    } finally {
      await setButtonBusy(submitBtn, false);
    }
  });
}

// Login do Colaborador (Membro)
const memberLoginForm = document.getElementById('member-login-form');
if (memberLoginForm) {
  memberLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
    const fb = document.getElementById('member-login-feedback');
    const emailEl = document.getElementById('member-email');
    const passwordEl = document.getElementById('member-password');

    await setButtonBusy(submitBtn, true, 'Entrando...');
    try {
      const { ok, data } = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailEl ? emailEl.value : '',
          password: passwordEl ? passwordEl.value : ''
        })
      });

      if (!ok) {
        if (fb) {
          fb.textContent = data.error || 'Erro ao entrar.';
          fb.className = 'feedback err';
        }
        return;
      }
      setToken(data.token);
      if (fb) fb.textContent = '';
      loadMemberCard();
    } finally {
      await setButtonBusy(submitBtn, false);
    }
  });
}

// Troca de Senha Obrigatória / Opcional
const changePwForm = document.getElementById('change-pw-form');
if (changePwForm) {
  changePwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
    const fb = document.getElementById('pw-feedback');
    const currentPwEl = document.getElementById('current-pw');
    const newPwEl = document.getElementById('new-pw');

    await setButtonBusy(submitBtn, true, 'Salvando...');
    try {
      const { ok, data } = await apiFetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: currentPwEl ? currentPwEl.value : '',
          newPassword: newPwEl ? newPwEl.value : ''
        })
      });

      if (!ok) {
        if (fb) {
          fb.textContent = data.error || 'Falha ao trocar senha.';
          fb.className = 'feedback err';
        }
        return;
      }
      if (fb) {
        fb.textContent = data.message;
        fb.className = 'feedback ok';
      }
      loadMemberCard();
    } finally {
      await setButtonBusy(submitBtn, false);
    }
  });
}

// Carregar Carteirinha Digital do Membro
async function loadMemberCard() {
  const loginBox = document.getElementById('member-login-box');
  const cardArea = document.getElementById('member-card-area');

  if (!getToken()) {
    if (loginBox) loginBox.classList.remove('hidden');
    if (cardArea) cardArea.classList.add('hidden');
    return;
  }

  const { ok, data } = await apiFetch('/api/cards/my-card');
  if (!ok) {
    if (loginBox) loginBox.classList.remove('hidden');
    if (cardArea) cardArea.classList.add('hidden');
    return;
  }

  if (loginBox) loginBox.classList.add('hidden');
  if (cardArea) cardArea.classList.remove('hidden');

  const mustChangeBox = document.getElementById('must-change-pw-box');
  if (mustChangeBox) mustChangeBox.classList.toggle('hidden', !data.mustChangePassword);

  const setElText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  setElText('dc-name', data.fullName || '');
  setElText('dc-company', `${data.companyName || ''} (${data.headcountRange || ''})`);
  setElText('dc-number', data.cardNumber || '');
  setElText('dc-expires', data.expiresAt ? new Date(data.expiresAt).toLocaleDateString('pt-BR') : '');
  setElText('dc-status', (data.status || '').toUpperCase());

  const verifyUrl = `${window.location.origin}/?qr=${encodeURIComponent(data.qrToken || '')}`;
  setElText('dc-token-hint', `Link QR: ${verifyUrl}`);

  const qrCanvas = document.getElementById('qr-canvas');
  if (qrCanvas) renderTokenMatrix(qrCanvas, verifyUrl);
}

// Login Administrativo
const adminLoginForm = document.getElementById('admin-login-form');
if (adminLoginForm) {
  adminLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
    const fb = document.getElementById('admin-login-feedback');
    const emailEl = document.getElementById('admin-email');
    const passwordEl = document.getElementById('admin-password');

    await setButtonBusy(submitBtn, true, 'Entrando...');
    try {
      const { ok, data } = await apiFetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailEl ? emailEl.value : '',
          password: passwordEl ? passwordEl.value : ''
        })
      });

      if (!ok) {
        if (fb) {
          fb.textContent = data.error || 'Falha no login administrativo.';
          fb.className = 'feedback err';
        }
        return;
      }
      setToken(data.token);
      if (fb) fb.textContent = '';
      loadAdminOverview();
    } finally {
      await setButtonBusy(submitBtn, false);
    }
  });
}

// Carregar Dados do Painel Admin
async function loadAdminOverview() {
  const loginBox = document.getElementById('admin-login-box');
  const dashboard = document.getElementById('admin-dashboard');

  if (!getToken()) {
    if (loginBox) loginBox.classList.remove('hidden');
    if (dashboard) dashboard.classList.add('hidden');
    return;
  }

  const { ok, data } = await apiFetch('/api/admin/overview');
  if (!ok) {
    if (loginBox) loginBox.classList.remove('hidden');
    if (dashboard) dashboard.classList.add('hidden');
    return;
  }

  if (loginBox) loginBox.classList.add('hidden');
  if (dashboard) dashboard.classList.remove('hidden');

  renderAdminRequests(data.requests || []);
  renderAdminCompanies(data.companies || []);
  renderAdminCards(data.cards || []);
  renderAuditLogs(data.auditLogs || []);
}

function renderAdminRequests(requests) {
  const container = document.getElementById('admin-requests-list');
  if (!container) return;
  container.innerHTML = '';

  if (!requests.length) {
    container.innerHTML = '<p class="muted">Nenhuma solicitação recebida até o momento.</p>';
    return;
  }

  const reasonOptions = REJECTION_REASONS.map(
    (reason, idx) => `<option value="${idx}">${escapeHtml(reason)}</option>`
  ).join('');

  requests.forEach((r) => {
    const safeId = escapeHtml(r.id);
    const div = document.createElement('div');
    div.className = 'row-item';

    const partnerLabel = r.partnerMatch
      ? `Empresa Whitelist: ${r.partnerMatch.active ? 'Ativa' : 'Suspensa'}`
      : 'Empresa não cadastrada em whitelist';

    const actionsHtml =
      r.status === 'pendente'
        ? `
          <select id="val-${safeId}">
            <option value="12">Validade 12m</option>
            <option value="6">Validade 6m</option>
          </select>
          <button type="button" class="btn primary-glow small-btn" data-action="approve" data-id="${safeId}">Aprovar</button>
          <select id="rej-reason-${safeId}" style="max-width: 260px;">
            ${reasonOptions}
          </select>
          <button type="button" class="btn ghost small-btn" data-action="reject" data-id="${safeId}">Recusar</button>
        `
        : `<span>Status: <strong>${escapeHtml(r.status)}</strong>${r.rejectionReason ? ` — ${escapeHtml(r.rejectionReason)}` : ''}</span>`;

    div.innerHTML = `
      <div>
        <strong>${escapeHtml(r.fullName)}</strong> (${escapeHtml(r.email)})<br/>
        <small class="muted">${escapeHtml(r.companyName)} • Porte: ${escapeHtml(r.headcountRange)} • ${escapeHtml(partnerLabel)}</small>
      </div>
      <div class="inline-form">
        <button type="button" class="btn ghost small-btn" data-action="proof" data-id="${safeId}">Comprovante</button>
        ${actionsHtml}
      </div>
    `;

    div.querySelectorAll('button[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = btn.dataset.action;
        const reqId = btn.dataset.id;
        if (action === 'proof') viewProof(reqId, btn);
        if (action === 'approve') approveReq(reqId, btn);
        if (action === 'reject') rejectReq(reqId, btn);
      });
    });

    container.appendChild(div);
  });
}

async function viewProof(id, btn) {
  const token = getToken();
  await setButtonBusy(btn, true, 'Abrindo...');
  try {
    const res = await fetch(`/api/admin/requests/${encodeURIComponent(id)}/proof`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!res.ok) {
      alert('Não foi possível abrir o comprovante.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const parsed = new URL(url);
    if (parsed.protocol === 'blob:') {
      window.open(parsed.href, '_blank', 'noopener');
    }
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } finally {
    await setButtonBusy(btn, false);
  }
}

async function approveReq(id, btn) {
  const valEl = document.getElementById(`val-${id}`);
  const validityMonths = Number(valEl ? valEl.value : 12);

  await setButtonBusy(btn, true, 'Aprovando...');
  try {
    const { ok, data } = await apiFetch(`/api/admin/requests/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ validityMonths })
    });
    if (!ok) {
      alert(data.error || 'Erro ao aprovar.');
      return;
    }
    if (data.devCredentialsNotice) {
      alert(
        `Aprovado! Carteirinha: ${data.card?.cardNumber || ''}\nLogin: ${data.devCredentialsNotice.loginEmail}\nSenha temporária: ${data.devCredentialsNotice.temporaryPassword}`
      );
    }
    loadAdminOverview();
  } finally {
    await setButtonBusy(btn, false);
  }
}

async function rejectReq(id, btn) {
  const selectEl = document.getElementById(`rej-reason-${id}`);
  const reasonIdx = Number(selectEl ? selectEl.value : 0);
  const reason = REJECTION_REASONS[reasonIdx] || REJECTION_REASONS[0];
  const extraNote = (prompt('Observação complementar (opcional):') || '').trim();

  await setButtonBusy(btn, true, 'Recusando...');
  try {
    const { ok, data } = await apiFetch(`/api/admin/requests/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reason,
        extraNote: extraNote || undefined
      })
    });
    if (!ok) {
      alert(data.error || 'Erro ao recusar.');
      return;
    }
    alert('Solicitação recusada e e-mail com o motivo enviado.');
    loadAdminOverview();
  } finally {
    await setButtonBusy(btn, false);
  }
}

// Cadastro de Empresa
const addCompanyForm = document.getElementById('add-company-form');
if (addCompanyForm) {
  addCompanyForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const submitBtn = form.querySelector('button[type="submit"]');
    const nameEl = document.getElementById('company-input-name');
    const rangeEl = document.getElementById('company-input-range');

    const name = nameEl ? nameEl.value : '';
    const headcountRange = rangeEl ? rangeEl.value : '';

    await setButtonBusy(submitBtn, true, 'Cadastrando...');
    try {
      const { ok, data } = await apiFetch('/api/admin/companies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, headcountRange })
      });
      if (!ok) {
        alert(data.error || 'Erro ao cadastrar empresa.');
        return;
      }
      form.reset();
      loadAdminOverview();
    } finally {
      await setButtonBusy(submitBtn, false);
    }
  });
}

function renderAdminCompanies(companies) {
  const container = document.getElementById('admin-companies-list');
  if (!container) return;
  container.innerHTML = '';

  companies.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'row-item';
    div.innerHTML = `
      <div>
        <strong>${escapeHtml(c.name)}</strong> • Porte: ${escapeHtml(c.headcountRange)} •
        <span>${c.active ? 'Ativa' : 'Suspensa'}</span>
      </div>
      <button type="button" class="btn ghost small-btn" data-action="toggle-company">
        ${c.active ? 'Suspender' : 'Ativar'}
      </button>
    `;
    const btn = div.querySelector('button[data-action="toggle-company"]');
    if (btn) {
      btn.addEventListener('click', () => toggleCompany(c.id, !c.active, btn));
    }
    container.appendChild(div);
  });
}

async function toggleCompany(id, active, btn) {
  await setButtonBusy(btn, true, 'Salvando...');
  try {
    const { ok, data } = await apiFetch(`/api/admin/companies/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active })
    });
    if (!ok) {
      alert(data.error || 'Erro ao atualizar empresa.');
      return;
    }
    loadAdminOverview();
  } finally {
    await setButtonBusy(btn, false);
  }
}

function renderAdminCards(cards) {
  const container = document.getElementById('admin-cards-list');
  if (!container) return;
  container.innerHTML = '';

  if (!cards.length) {
    container.innerHTML = '<p class="muted">Nenhuma carteirinha emitida ainda.</p>';
    return;
  }
  cards.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'row-item';
    div.innerHTML = `
      <div>
        <strong>${escapeHtml(c.cardNumber)}</strong> — ${escapeHtml(c.fullName)} (${escapeHtml(c.companyName)})<br/>
        <small class="muted">Status: ${escapeHtml(c.status)} • Validade: ${escapeHtml(new Date(c.expiresAt).toLocaleDateString('pt-BR'))}</small>
      </div>
      <button type="button" class="btn ghost small-btn" data-action="toggle-card">
        ${c.status === 'ativa' ? 'Revogar' : 'Reativar'}
      </button>
    `;
    const btn = div.querySelector('button[data-action="toggle-card"]');
    if (btn) {
      btn.addEventListener('click', () => toggleCardStatus(c.id, btn));
    }
    container.appendChild(div);
  });
}

async function toggleCardStatus(id, btn) {
  const reason = prompt('Motivo da alteração de status (opcional):') || undefined;
  await setButtonBusy(btn, true, 'Salvando...');
  try {
    const { ok, data } = await apiFetch(`/api/admin/cards/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    if (!ok) {
      alert(data.error || 'Erro ao alterar status.');
      return;
    }
    loadAdminOverview();
  } finally {
    await setButtonBusy(btn, false);
  }
}

function renderAuditLogs(logs) {
  const container = document.getElementById('admin-audit-list');
  if (!container) return;
  container.innerHTML = '';

  logs.forEach((l) => {
    const div = document.createElement('div');
    div.textContent = `[${new Date(l.createdAt).toLocaleString('pt-BR')}] ${l.action} | ${l.actor} | ${l.details}`;
    container.appendChild(div);
  });
}

async function logoutSession() {
  await apiFetch('/api/auth/logout', { method: 'POST' });
  setToken('');
  loadMemberCard();
  loadAdminOverview();
}