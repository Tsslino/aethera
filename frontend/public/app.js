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

async function verifyQrFromUrl(qrToken) {
  switchTab('caixa-direct');
  const box = document.getElementById('cashier-result');
  box.className = 'cashier-result';
  box.innerHTML = '<p>Validando carteirinha no servidor...</p>';

  const { ok, data } = await apiFetch(`/api/cards/verify/${encodeURIComponent(qrToken)}`);
  if (ok && data.valid) {
    box.classList.add('valid');
    box.innerHTML = `
      <h3>ATIVA — ${data.discountPercent}% OFF</h3>
      <p><strong>Titular:</strong> ${escapeHtml(data.holderName)}</p>
      <p><strong>Empresa:</strong> ${escapeHtml(data.companyName)}</p>
      <p><strong>Carteirinha:</strong> ${escapeHtml(data.cardNumber)} • Validade: ${new Date(data.expiresAt).toLocaleDateString('pt-BR')}</p>
    `;
  } else {
    box.classList.add('invalid');
    box.innerHTML = `
      <h3>${escapeHtml((data.status || 'INATIVA').toUpperCase())} — SEM DESCONTO</h3>
      <p>${escapeHtml(data.message || 'Carteirinha não habilitada para desconto.')}</p>
    `;
  }
}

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
      if (dropzoneText && e.target.files.length > 0) {
        dropzoneText.textContent = `Arquivo selecionado: ${e.target.files[0].name}`;
      }
    });
  }
});

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

async function apiFetch(url, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(url, Object.assign({}, options, { headers }));
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

document.getElementById('request-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fb = document.getElementById('request-feedback');
  fb.textContent = 'Enviando dados e inspecionando comprovante no servidor...';
  fb.className = 'feedback';

  const formData = new FormData(e.target);
  const res = await fetch('/api/requests', { method: 'POST', body: formData });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    fb.textContent = data.error || 'Falha ao enviar solicitação.';
    fb.className = 'feedback err';
    return;
  }

  e.target.reset();
  const dropzoneText = document.querySelector('.dropzone-text strong');
  if (dropzoneText) dropzoneText.textContent = 'Clique para selecionar o arquivo';

  fb.textContent = `Solicitação registrada com sucesso (ID: ${data.request.id}). Status atual: ${data.request.status}. Você receberá um e-mail em breve.`;
  fb.className = 'feedback ok';
});

function renderTokenMatrix(canvas, tokenText) {
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const cells = 21;
  const pad = 12;
  const size = Math.floor((canvas.width - pad * 2) / cells);
  ctx.fillStyle = '#111418';

  const drawFinder = (gx, gy) => {
    ctx.fillRect(pad + gx * size, pad + gy * size, 7 * size, 7 * size);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(pad + (gx + 1) * size, pad + (gy + 1) * size, 5 * size, 5 * size);
    ctx.fillStyle = '#111418';
    ctx.fillRect(pad + (gx + 2) * size, pad + (gy + 2) * size, 3 * size, 3 * size);
  };

  drawFinder(0, 0);
  drawFinder(cells - 7, 0);
  drawFinder(0, cells - 7);

  let bitIdx = 0;
  for (let y = 0; y < cells; y++) {
    for (let x = 0; x < cells; x++) {
      const inTopLeft = x < 8 && y < 8;
      const inTopRight = x >= cells - 8 && y < 8;
      const inBottomLeft = x < 8 && y >= cells - 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;

      const code = tokenText.charCodeAt(bitIdx % tokenText.length) + bitIdx * 7;
      if (code % 2 === 0) {
        ctx.fillRect(pad + x * size, pad + y * size, size - 1, size - 1);
      }
      bitIdx++;
    }
  }
}

document.getElementById('member-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fb = document.getElementById('member-login-feedback');
  const { ok, data } = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: document.getElementById('member-email').value,
      password: document.getElementById('member-password').value
    })
  });
  if (!ok) {
    fb.textContent = data.error || 'Erro ao entrar.';
    fb.className = 'feedback err';
    return;
  }
  setToken(data.token);
  fb.textContent = '';
  loadMemberCard();
});

document.getElementById('change-pw-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fb = document.getElementById('pw-feedback');
  const { ok, data } = await apiFetch('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      currentPassword: document.getElementById('current-pw').value,
      newPassword: document.getElementById('new-pw').value
    })
  });
  if (!ok) {
    fb.textContent = data.error || 'Falha ao trocar senha.';
    fb.className = 'feedback err';
    return;
  }
  fb.textContent = data.message;
  fb.className = 'feedback ok';
  loadMemberCard();
});

async function loadMemberCard() {
  if (!getToken()) {
    document.getElementById('member-login-box').classList.remove('hidden');
    document.getElementById('member-card-area').classList.add('hidden');
    return;
  }

  const { ok, data } = await apiFetch('/api/cards/my-card');
  if (!ok) {
    document.getElementById('member-login-box').classList.remove('hidden');
    document.getElementById('member-card-area').classList.add('hidden');
    return;
  }

  document.getElementById('member-login-box').classList.add('hidden');
  document.getElementById('member-card-area').classList.remove('hidden');
  document.getElementById('must-change-pw-box').classList.toggle('hidden', !data.mustChangePassword);

  document.getElementById('dc-name').textContent = data.fullName;
  document.getElementById('dc-company').textContent = `${data.companyName} (${data.headcountRange})`;
  document.getElementById('dc-number').textContent = data.cardNumber;
  document.getElementById('dc-expires').textContent = new Date(data.expiresAt).toLocaleDateString('pt-BR');
  document.getElementById('dc-status').textContent = data.status.toUpperCase();
  const verifyUrl = `${window.location.origin}/?qr=${data.qrToken}`;
  document.getElementById('dc-token-hint').textContent = `Link QR: ${verifyUrl}`;

  renderTokenMatrix(document.getElementById('qr-canvas'), verifyUrl);
}

document.getElementById('admin-login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fb = document.getElementById('admin-login-feedback');
  const { ok, data } = await apiFetch('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: document.getElementById('admin-email').value,
      password: document.getElementById('admin-password').value
    })
  });
  if (!ok) {
    fb.textContent = data.error || 'Falha no login administrativo.';
    fb.className = 'feedback err';
    return;
  }
  setToken(data.token);
  fb.textContent = '';
  loadAdminOverview();
});

async function loadAdminOverview() {
  if (!getToken()) {
    document.getElementById('admin-login-box').classList.remove('hidden');
    document.getElementById('admin-dashboard').classList.add('hidden');
    return;
  }

  const { ok, data } = await apiFetch('/api/admin/overview');
  if (!ok) {
    document.getElementById('admin-login-box').classList.remove('hidden');
    document.getElementById('admin-dashboard').classList.add('hidden');
    return;
  }

  document.getElementById('admin-login-box').classList.add('hidden');
  document.getElementById('admin-dashboard').classList.remove('hidden');

  renderAdminRequests(data.requests || []);
  renderAdminCompanies(data.companies || []);
  renderAdminCards(data.cards || []);
  renderAuditLogs(data.auditLogs || []);
}

function renderAdminRequests(requests) {
  const container = document.getElementById('admin-requests-list');
  container.innerHTML = '';
  if (!requests.length) {
    container.innerHTML = '<p class="muted">Nenhuma solicitação recebida até o momento.</p>';
    return;
  }

  const reasonOptions = REJECTION_REASONS.map(
    (reason, idx) => `<option value="${idx}">${escapeHtml(reason)}</option>`
  ).join('');

  requests.forEach((r) => {
    const div = document.createElement('div');
    div.className = 'row-item';

    const partnerLabel = r.partnerMatch
      ? `Empresa Whitelist: ${r.partnerMatch.active ? 'Ativa' : 'Suspensa'}`
      : 'Empresa não cadastrada em whitelist';

    const actionsHtml =
      r.status === 'pendente'
        ? `
          <select id="val-${r.id}">
            <option value="12">Validade 12m</option>
            <option value="6">Validade 6m</option>
          </select>
          <button class="btn primary-glow small-btn" onclick="approveReq('${r.id}')">Aprovar</button>
          <select id="rej-reason-${r.id}" style="max-width: 260px;">
            ${reasonOptions}
          </select>
          <button class="btn ghost small-btn" onclick="rejectReq('${r.id}')">Recusar</button>
        `
        : `<span>Status: <strong>${escapeHtml(r.status)}</strong>${r.rejectionReason ? ` — ${escapeHtml(r.rejectionReason)}` : ''}</span>`;

    div.innerHTML = `
      <div>
        <strong>${escapeHtml(r.fullName)}</strong> (${escapeHtml(r.email)})<br/>
        <small class="muted">${escapeHtml(r.companyName)} • Porte: ${escapeHtml(r.headcountRange)} • ${escapeHtml(partnerLabel)}</small>
      </div>
      <div class="inline-form">
        <button class="btn ghost small-btn" onclick="viewProof('${r.id}')">Comprovante</button>
        ${actionsHtml}
      </div>
    `;
    container.appendChild(div);
  });
}

async function viewProof(id) {
  const token = getToken();
  const res = await fetch(`/api/admin/requests/${encodeURIComponent(id)}/proof`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (!res.ok) {
    alert('Não foi possível abrir o comprovante.');
    return;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
}

async function approveReq(id) {
  const validityMonths = Number(document.getElementById(`val-${id}`).value || 12);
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
      `Aprovado! Carteirinha: ${data.card.cardNumber}\nLogin: ${data.devCredentialsNotice.loginEmail}\nSenha temporária: ${data.devCredentialsNotice.temporaryPassword}`
    );
  }
  loadAdminOverview();
}

async function rejectReq(id) {
  const selectEl = document.getElementById(`rej-reason-${id}`);
  const reasonIdx = Number(selectEl ? selectEl.value : 0);
  const reason = REJECTION_REASONS[reasonIdx] || REJECTION_REASONS[0];
  const extraNote = (prompt('Observação complementar (opcional):') || '').trim();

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
}

document.getElementById('add-company-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('company-input-name').value;
  const headcountRange = document.getElementById('company-input-range').value;
  const { ok, data } = await apiFetch('/api/admin/companies', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, headcountRange })
  });
  if (!ok) {
    alert(data.error || 'Erro ao cadastrar empresa.');
    return;
  }
  e.target.reset();
  loadAdminOverview();
});

function renderAdminCompanies(companies) {
  const container = document.getElementById('admin-companies-list');
  container.innerHTML = '';
  companies.forEach((c) => {
    const div = document.createElement('div');
    div.className = 'row-item';
    div.innerHTML = `
      <div>
        <strong>${escapeHtml(c.name)}</strong> • Porte: ${escapeHtml(c.headcountRange)} •
        <span>${c.active ? 'Ativa' : 'Suspensa'}</span>
      </div>
      <button class="btn ghost small-btn" onclick="toggleCompany('${c.id}', ${!c.active})">
        ${c.active ? 'Suspender' : 'Ativar'}
      </button>
    `;
    container.appendChild(div);
  });
}

async function toggleCompany(id, active) {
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
}

function renderAdminCards(cards) {
  const container = document.getElementById('admin-cards-list');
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
        <small class="muted">Status: ${escapeHtml(c.status)} • Validade: ${new Date(c.expiresAt).toLocaleDateString('pt-BR')}</small>
      </div>
      <button class="btn ghost small-btn" onclick="toggleCardStatus('${c.id}')">
        ${c.status === 'ativa' ? 'Revogar' : 'Reativar'}
      </button>
    `;
    container.appendChild(div);
  });
}

async function toggleCardStatus(id) {
  const reason = prompt('Motivo da alteração de status (opcional):') || undefined;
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
}

function renderAuditLogs(logs) {
  const container = document.getElementById('admin-audit-list');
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

function escapeHtml(str) {
  return String(str || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}