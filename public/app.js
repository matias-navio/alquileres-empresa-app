const state = {
  auth: {
    user: null,
    bootstrapRequired: false,
    bootstrapEnabled: false,
  },
  settings: { budgetMin: 0, budgetMax: 0 },
  options: [],
  summary: { totalOptions: 0, averageRanking: 0, averageTotalMensual: 0, topOptionId: null },
  selectedOptionId: null,
  filters: {
    barrio: '',
    zona: '',
    priceMin: '',
    priceMax: '',
    totalMin: '',
    totalMax: '',
    metersMin: '',
    onlyWithAttachments: false,
  },
  editingOption: null,
};

const $ = (selector) => document.querySelector(selector);
const appShell = $('#app-shell');
const authSection = $('#auth-section');
const dialog = $('#option-dialog');
const detailDialog = $('#detail-dialog');
const optionForm = $('#option-form');
const feedbackBox = $('#form-feedback');
const loginFeedback = $('#login-feedback');
const bootstrapFeedback = $('#bootstrap-feedback');

const formatCurrency = (value) =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    maximumFractionDigits: 0,
  }).format(Number(value || 0));

const formatNumber = (value) =>
  new Intl.NumberFormat('es-AR', {
    maximumFractionDigits: 0,
  }).format(Number(value || 0));

const formatDate = (value) => {
  if (!value) return '—';

  return new Intl.DateTimeFormat('es-AR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
};

const isImageAttachment = (attachment) => String(attachment?.mimeType || '').startsWith('image/');

const setFeedback = (element, message = '') => {
  element.textContent = message;
  element.classList.toggle('hidden', !message);
};

const handleUnauthorized = () => {
  state.auth.user = null;
  renderAuthState();
};

const request = async (url, options = {}, { allowUnauthorized = false } = {}) => {
  const response = await fetch(url, options);
  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await response.json() : null;

  if (response.status === 401 && !allowUnauthorized) {
    handleUnauthorized();
    throw new Error(payload?.error || 'Tu sesión expiró. Volvé a ingresar.');
  }

  if (!response.ok) {
    throw new Error(payload?.error || 'No se pudo completar la operación.');
  }

  return payload;
};

const api = {
  getSession() {
    return request('/api/auth/session', {}, { allowUnauthorized: true });
  },
  login(payload) {
    return request('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },
  logout() {
    return request('/api/auth/logout', { method: 'POST' }, { allowUnauthorized: true });
  },
  bootstrap(payload) {
    return request('/api/auth/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },
  getSettings() {
    return request('/api/settings');
  },
  updateSettings(payload) {
    return request('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  },
  getOptions() {
    const params = new URLSearchParams();
    Object.entries(state.filters).forEach(([key, value]) => {
      if (value !== '' && value !== false && value != null) params.set(key, value);
    });
    return request(`/api/options?${params.toString()}`);
  },
  getOption(id) {
    return request(`/api/options/${id}`);
  },
  saveOption(formData, optionId) {
    return request(optionId ? `/api/options/${optionId}` : '/api/options', {
      method: optionId ? 'PUT' : 'POST',
      body: formData,
    });
  },
  deleteOption(optionId) {
    return request(`/api/options/${optionId}`, { method: 'DELETE' });
  },
};

const getBudgetStatus = (option) => {
  if (!state.settings.budgetMax) {
    return {
      label: 'Sin tope',
      tone: 'neutral',
      helper: 'Definí un presupuesto máximo para ver si esta opción entra o no.',
    };
  }

  if (option.totalMensual <= state.settings.budgetMax) {
    return {
      label: 'En presupuesto',
      tone: 'success',
      helper: 'El costo real mensual entra dentro del presupuesto máximo actual.',
    };
  }

  return {
    label: 'Excedido',
    tone: 'warning',
    helper: `Se pasa por ${formatCurrency(option.totalMensual - state.settings.budgetMax)} del presupuesto máximo.`,
  };
};

async function hydrate() {
  if (!state.auth.user) return;

  const [settings, optionsPayload] = await Promise.all([api.getSettings(), api.getOptions()]);
  state.settings = settings;
  state.options = optionsPayload.items;
  state.summary = optionsPayload.summary;

  if (!state.selectedOptionId && state.options[0]) {
    state.selectedOptionId = state.options[0].id;
  }

  if (state.selectedOptionId && !state.options.some((item) => item.id === state.selectedOptionId)) {
    state.selectedOptionId = state.options[0]?.id ?? null;
  }

  render();
}

function renderAuthState() {
  const authenticated = Boolean(state.auth.user);
  authSection.classList.toggle('hidden', authenticated);
  appShell.classList.toggle('hidden', !authenticated);
  $('#bootstrap-form').classList.toggle('hidden', !(state.auth.bootstrapRequired && state.auth.bootstrapEnabled));
  $('#current-user-chip').textContent = authenticated
    ? `${state.auth.user.fullName} · ${state.auth.user.email}`
    : 'Sin sesión';
}

function render() {
  renderAuthState();
  if (!state.auth.user) return;

  $('#budget-min').value = state.settings.budgetMin || '';
  $('#budget-max').value = state.settings.budgetMax || '';
  $('#budget-chip').textContent =
    state.settings.budgetMin || state.settings.budgetMax
      ? `${formatCurrency(state.settings.budgetMin)} → ${formatCurrency(state.settings.budgetMax)}`
      : 'Sin definir';

  $('#selection-chip').textContent = getSelectionLabel();
  $('#active-filters-chip').textContent = getFiltersLabel();

  renderStats();
  renderTable();
  renderFilters();
}

function renderFilters() {
  $('#filter-barrio').value = state.filters.barrio;
  $('#filter-zona').value = state.filters.zona;
  $('#filter-price-min').value = state.filters.priceMin;
  $('#filter-price-max').value = state.filters.priceMax;
  $('#filter-total-min').value = state.filters.totalMin;
  $('#filter-total-max').value = state.filters.totalMax;
  $('#filter-meters-min').value = state.filters.metersMin;
  $('#filter-with-attachments').checked = Boolean(state.filters.onlyWithAttachments);
}

function renderStats() {
  const container = $('#stats-grid');
  const template = $('#stat-card-template');
  container.innerHTML = '';

  const bestOption = state.options[0];
  const cards = [
    {
      label: 'Opciones visibles',
      value: formatNumber(state.summary.totalOptions || 0),
      caption: 'Cantidad de oficinas en la comparativa actual.',
    },
    {
      label: 'Promedio ranking',
      value: `${Number(state.summary.averageRanking || 0).toFixed(1)} pts`,
      caption: 'Puntaje medio de las opciones filtradas.',
    },
    {
      label: 'Costo mensual promedio',
      value: formatCurrency(state.summary.averageTotalMensual || 0),
      caption: 'Incluye alquiler, expensas, impuestos y otros costos.',
    },
    {
      label: 'Mejor opción actual',
      value: bestOption ? `${bestOption.barrio} · ${bestOption.zona}` : '—',
      caption: bestOption ? `Ranking ${bestOption.ranking} pts` : 'Cargá datos para ver el top.',
    },
  ];

  cards.forEach((card) => {
    const node = template.content.cloneNode(true);
    node.querySelector('.stat-label').textContent = card.label;
    node.querySelector('.stat-value').textContent = card.value;
    node.querySelector('.stat-caption').textContent = card.caption;
    container.appendChild(node);
  });
}

function renderTable() {
  const tbody = $('#options-table-body');
  const emptyState = $('#empty-state');
  tbody.innerHTML = '';
  $('#table-count').textContent = `${state.options.length} opciones`;

  if (state.options.length === 0) {
    emptyState.classList.remove('hidden');
    return;
  }

  emptyState.classList.add('hidden');

  state.options.forEach((option) => {
    const budgetStatus = getBudgetStatus(option);
    const tr = document.createElement('tr');
    if (option.id === state.selectedOptionId) tr.classList.add('is-selected');
    tr.setAttribute('aria-selected', String(option.id === state.selectedOptionId));
    tr.innerHTML = `
      <td><span class="ranking-pill">${option.ranking}</span></td>
      <td>
        <div class="office-cell-title">${escapeHtml(option.barrio)}</div>
        <div class="office-cell-meta">${escapeHtml(option.calle)} ${escapeHtml(option.numero)} · ${escapeHtml(option.zona)}</div>
      </td>
      <td><span class="cost-pill ${isOverBudget(option.totalMensual) ? 'over-budget' : 'in-budget'}">
          ${formatCurrency(option.totalMensual)}
        </span></td>
      <td>${formatCurrency(option.precio)}</td>
      <td>${formatNumber(option.metrosCuadrados)}</td>
      <td>${option.attachmentsCount}</td>
      <td><span class="status-pill status-${budgetStatus.tone}">${budgetStatus.label}</span></td>
      <td>
        <div class="table-actions">
          <button class="button button-ghost" type="button" data-action="view" data-id="${option.id}">Ver</button>
          <button class="button button-ghost" type="button" data-action="edit" data-id="${option.id}">Editar</button>
          <button class="button button-danger" type="button" data-action="delete" data-id="${option.id}">Eliminar</button>
        </div>
      </td>
    `;

    tr.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      selectOption(option.id);
    });

    tbody.appendChild(tr);
  });
}

function isOverBudget(totalMensual) {
  return state.settings.budgetMax > 0 && Number(totalMensual) > Number(state.settings.budgetMax);
}

function getSelectionLabel() {
  const selectedOption = state.options.find((option) => option.id === state.selectedOptionId);
  return selectedOption ? `Seleccionada: ${selectedOption.barrio} · ${selectedOption.zona}` : 'Sin selección';
}

function getFiltersLabel() {
  const activeFilters = Object.values(state.filters).filter((value) => value !== '' && value !== false).length;
  return activeFilters > 0 ? `${activeFilters} filtro${activeFilters === 1 ? '' : 's'} activo${activeFilters === 1 ? '' : 's'}` : 'Sin filtros activos';
}

async function openDetailModal(optionId) {
  const container = $('#detail-modal-content');

  try {
    state.selectedOptionId = optionId;
    render();

    const option = await api.getOption(optionId);
    const budgetStatus = getBudgetStatus(option);
    const imageAttachments = option.attachments.filter(isImageAttachment);
    const fileAttachments = option.attachments.filter((attachment) => !isImageAttachment(attachment));

    detailDialog.dataset.optionId = String(option.id);
    container.className = 'detail-layout';
    container.innerHTML = `
      <section class="detail-hero modal-hero">
        <div>
          <div class="eyebrow">Ranking ${option.ranking} pts</div>
          <h3 class="detail-address">${escapeHtml(option.calle)} ${escapeHtml(option.numero)}, ${escapeHtml(option.barrio)}</h3>
          <p class="detail-subtitle">${escapeHtml(option.zona)} · ${escapeHtml(option.contacto)}</p>
        </div>
        <div class="detail-hero-side">
          <span class="chip">${formatCurrency(option.totalMensual)} / mes</span>
          <span class="status-pill status-${budgetStatus.tone}">${budgetStatus.label}</span>
        </div>
      </section>

      <section class="detail-summary-grid detail-summary-grid-wide">
        <article class="detail-box"><span>Total mensual real</span><strong>${formatCurrency(option.totalMensual)}</strong></article>
        <article class="detail-box"><span>Precio base</span><strong>${formatCurrency(option.precio)}</strong></article>
        <article class="detail-box"><span>Metros cuadrados</span><strong>${formatNumber(option.metrosCuadrados)} m²</strong></article>
        <article class="detail-box"><span>Ubicación</span><strong>${option.ubicacionRating}/5</strong></article>
        <article class="detail-box"><span>Adjuntos</span><strong>${option.attachments.length}</strong></article>
        <article class="detail-box"><span>Actualizado</span><strong>${formatDate(option.updatedAt)}</strong></article>
      </section>

      <section class="detail-modal-grid">
        <section class="detail-section detail-section-main">
          <div class="detail-section-heading">
            <h4>Lectura rápida</h4>
            <p class="muted">Ficha pensada para entender si la propiedad cierra o no, sin ruido.</p>
          </div>
          <div class="detail-box detail-highlight">
            <span>Ajuste al presupuesto</span>
            <strong>${budgetStatus.helper}</strong>
          </div>
          <div class="detail-cost-breakdown">
            <article class="detail-box"><span>Expensas</span><strong>${formatCurrency(option.expensas)}</strong></article>
            <article class="detail-box"><span>Impuestos</span><strong>${formatCurrency(option.impuestos)}</strong></article>
            <article class="detail-box"><span>Otros costos</span><strong>${formatCurrency(option.otrosCostos)}</strong></article>
            <article class="detail-box"><span>Contacto</span><strong>${escapeHtml(option.contacto)}</strong></article>
          </div>

          <div class="detail-section-heading">
            <h4>Observaciones</h4>
          </div>
          <div class="detail-box detail-text-box">
            <p class="muted">${escapeHtml(option.observaciones).replace(/\n/g, '<br />')}</p>
          </div>

          <div class="detail-section-heading">
            <h4>Ranking y criterio</h4>
            <p class="muted">Se mantiene la lógica existente, pero con mejor lectura.</p>
          </div>
          <div class="detail-score-grid">
            <article class="detail-box"><span>Precio (40%)</span><strong>${option.rankingBreakdown.price} pts</strong></article>
            <article class="detail-box"><span>Ubicación (30%)</span><strong>${option.rankingBreakdown.location} pts</strong></article>
            <article class="detail-box"><span>m² (20%)</span><strong>${option.rankingBreakdown.meters} pts</strong></article>
            <article class="detail-box"><span>Costo real (10%)</span><strong>${option.rankingBreakdown.realCost} pts</strong></article>
          </div>
          <ul class="detail-list detail-list-compact">
            ${option.rankingExplanation.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </section>

        <section class="detail-section detail-section-side">
          <div class="detail-section-heading">
            <h4>Fotos y adjuntos</h4>
            <p class="muted">Imágenes visibles arriba y archivos descargables abajo.</p>
          </div>
          ${
            imageAttachments.length > 0
              ? `<div class="media-gallery" data-gallery>
                  <a class="media-preview-link" href="${imageAttachments[0].url}" target="_blank" rel="noreferrer" data-gallery-link>
                    <img
                      class="media-preview-image"
                      src="${imageAttachments[0].url}"
                      alt="${escapeHtml(imageAttachments[0].originalName)}"
                      data-gallery-image
                    />
                  </a>
                  <div class="media-thumb-row">
                    ${imageAttachments
                      .map(
                        (attachment, index) => `
                          <button
                            class="media-thumb ${index === 0 ? 'is-active' : ''}"
                            type="button"
                            data-image-url="${attachment.url}"
                            data-image-name="${escapeHtml(attachment.originalName)}"
                          >
                            <img src="${attachment.url}" alt="${escapeHtml(attachment.originalName)}" />
                          </button>
                        `,
                      )
                      .join('')}
                  </div>
                </div>`
              : '<div class="detail-box"><span>Fotos</span><strong>Sin imágenes cargadas.</strong></div>'
          }
          ${
            option.attachments.length > 0
              ? `<div class="attachment-panel">
                  <ul class="attachment-resource-list">
                    ${option.attachments
                      .map(
                        (attachment) => `
                          <li class="attachment-resource-item">
                            <div>
                              <a href="${attachment.url}" target="_blank" rel="noreferrer">${escapeHtml(attachment.originalName)}</a>
                              <p class="muted">${escapeHtml(attachment.mimeType || 'Archivo')} · ${formatFileSize(attachment.size)}</p>
                            </div>
                            <a class="button button-ghost button-inline" href="${attachment.url}" target="_blank" rel="noreferrer">Abrir</a>
                          </li>
                        `,
                      )
                      .join('')}
                  </ul>
                </div>`
              : ''
          }
          ${
            fileAttachments.length === 0 && imageAttachments.length === 0
              ? '<p class="muted">No hay adjuntos para esta oficina.</p>'
              : ''
          }
        </section>
      </section>
    `;

    wireGallery(container);
    if (!detailDialog.open) detailDialog.showModal();
  } catch (_error) {
    container.className = 'detail-empty';
    container.textContent = 'No se pudo cargar el detalle.';
    window.alert('No se pudo cargar el detalle de la oficina.');
  }
}

function wireGallery(container) {
  const gallery = container.querySelector('[data-gallery]');
  if (!gallery) return;

  gallery.addEventListener('click', (event) => {
    const thumb = event.target.closest('[data-image-url]');
    if (!thumb) return;

    const previewImage = gallery.querySelector('[data-gallery-image]');
    const previewLink = gallery.querySelector('[data-gallery-link]');

    gallery.querySelectorAll('.media-thumb').forEach((node) => node.classList.remove('is-active'));
    thumb.classList.add('is-active');

    previewImage.src = thumb.dataset.imageUrl;
    previewImage.alt = thumb.dataset.imageName;
    previewLink.href = thumb.dataset.imageUrl;
  });
}

function selectOption(optionId) {
  state.selectedOptionId = optionId;
  render();
}

function escapeHtml(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatFileSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function resetForm() {
  optionForm.reset();
  $('#option-id').value = '';
  $('#field-expensas').value = 0;
  $('#field-impuestos').value = 0;
  $('#field-otros-costos').value = 0;
  $('#field-ubicacion-rating').value = '3';
  $('#dialog-title').textContent = 'Nueva oficina';
  $('#existing-attachments-list').innerHTML = '<span class="muted">Sin adjuntos cargados.</span>';
  setFeedback(feedbackBox, '');
  state.editingOption = null;
}

async function openDialogForCreate() {
  resetForm();
  dialog.showModal();
}

async function openDialogForEdit(optionId) {
  resetForm();
  const option = await api.getOption(optionId);
  state.editingOption = option;
  $('#dialog-title').textContent = 'Editar oficina';
  $('#option-id').value = option.id;
  $('#field-barrio').value = option.barrio;
  $('#field-calle').value = option.calle;
  $('#field-numero').value = option.numero;
  $('#field-zona').value = option.zona;
  $('#field-precio').value = option.precio;
  $('#field-metros').value = option.metrosCuadrados;
  $('#field-expensas').value = option.expensas;
  $('#field-impuestos').value = option.impuestos;
  $('#field-otros-costos').value = option.otrosCostos;
  $('#field-ubicacion-rating').value = String(option.ubicacionRating);
  $('#field-contacto').value = option.contacto;
  $('#field-observaciones').value = option.observaciones;
  renderExistingAttachments(option.attachments);
  dialog.showModal();
}

function renderExistingAttachments(attachments) {
  const container = $('#existing-attachments-list');
  if (!attachments || attachments.length === 0) {
    container.innerHTML = '<span class="muted">Sin adjuntos cargados.</span>';
    return;
  }

  container.innerHTML = attachments
    .map(
      (attachment) => `
        <div class="attachment-row">
          <a href="${attachment.url}" target="_blank" rel="noreferrer">${escapeHtml(attachment.originalName)}</a>
          <label>
            <input type="checkbox" data-delete-attachment-id="${attachment.id}" />
            <span>Eliminar</span>
          </label>
        </div>
      `,
    )
    .join('');
}

async function handleSettingsSubmit(event) {
  event.preventDefault();
  try {
    state.settings = await api.updateSettings({
      budgetMin: Number($('#budget-min').value || 0),
      budgetMax: Number($('#budget-max').value || 0),
    });
    await hydrate();
  } catch (error) {
    window.alert(error.message);
  }
}

async function handleOptionSubmit(event) {
  event.preventDefault();
  setFeedback(feedbackBox, '');

  const formData = new FormData();
  const optionId = $('#option-id').value;

  [
    'barrio',
    'calle',
    'numero',
    'zona',
    'precio',
    'metrosCuadrados',
    'expensas',
    'impuestos',
    'otrosCostos',
    'ubicacionRating',
    'contacto',
    'observaciones',
  ].forEach((field) => {
    const element = optionForm.elements.namedItem(field);
    formData.append(field, element.value);
  });

  const deleteAttachmentIds = [...document.querySelectorAll('[data-delete-attachment-id]:checked')].map((node) =>
    Number(node.dataset.deleteAttachmentId),
  );
  formData.append('deleteAttachmentIds', JSON.stringify(deleteAttachmentIds));

  [...$('#field-attachments').files].forEach((file) => formData.append('attachments', file));

  try {
    const result = await api.saveOption(formData, optionId);
    dialog.close();
    await hydrate();
    state.selectedOptionId = Number(optionId || result.id);
    render();
  } catch (error) {
    setFeedback(feedbackBox, error.message);
  }
}

function syncFiltersFromForm() {
  state.filters = {
    barrio: $('#filter-barrio').value.trim(),
    zona: $('#filter-zona').value.trim(),
    priceMin: $('#filter-price-min').value,
    priceMax: $('#filter-price-max').value,
    totalMin: $('#filter-total-min').value,
    totalMax: $('#filter-total-max').value,
    metersMin: $('#filter-meters-min').value,
    onlyWithAttachments: $('#filter-with-attachments').checked,
  };
}

async function handleFiltersChange() {
  syncFiltersFromForm();
  await hydrate();
}

async function handleTableAction(event) {
  const button = event.target.closest('button[data-action]');
  if (!button) return;

  const action = button.dataset.action;
  const optionId = Number(button.dataset.id);

  if (action === 'view') {
    await openDetailModal(optionId);
    return;
  }

  if (action === 'edit') {
    await openDialogForEdit(optionId);
    return;
  }

  if (action === 'delete') {
    const confirmed = window.confirm('¿Querés eliminar esta opción y sus adjuntos?');
    if (!confirmed) return;

    try {
      await api.deleteOption(optionId);
      if (state.selectedOptionId === optionId) state.selectedOptionId = null;
      await hydrate();
    } catch (error) {
      window.alert(error.message);
    }
  }
}

async function clearFilters() {
  state.filters = {
    barrio: '',
    zona: '',
    priceMin: '',
    priceMax: '',
    totalMin: '',
    totalMax: '',
    metersMin: '',
    onlyWithAttachments: false,
  };
  renderFilters();
  await hydrate();
}

async function openEditFromDetail() {
  const optionId = Number(detailDialog.dataset.optionId || 0);
  if (!optionId) return;
  detailDialog.close();
  await openDialogForEdit(optionId);
}

async function handleLoginSubmit(event) {
  event.preventDefault();
  setFeedback(loginFeedback, '');

  try {
    const payload = await api.login({
      email: $('#login-email').value.trim(),
      password: $('#login-password').value,
    });

    state.auth.user = payload.user;
    state.auth.bootstrapRequired = false;
    renderAuthState();
    await hydrate();
  } catch (error) {
    setFeedback(loginFeedback, error.message);
  }
}

async function handleBootstrapSubmit(event) {
  event.preventDefault();
  setFeedback(bootstrapFeedback, '');

  try {
    const payload = await api.bootstrap({
      bootstrapToken: $('#bootstrap-token').value,
      fullName: $('#bootstrap-name').value.trim(),
      email: $('#bootstrap-email').value.trim(),
      password: $('#bootstrap-password').value,
    });

    state.auth.user = payload.user;
    state.auth.bootstrapRequired = false;
    renderAuthState();
    await hydrate();
  } catch (error) {
    setFeedback(bootstrapFeedback, error.message);
  }
}

async function handleLogout() {
  try {
    await api.logout();
  } finally {
    state.auth.user = null;
    state.options = [];
    state.selectedOptionId = null;
    renderAuthState();
  }
}

async function initialize() {
  const session = await api.getSession();
  state.auth.user = session.user;
  state.auth.bootstrapRequired = Boolean(session.bootstrapRequired);
  state.auth.bootstrapEnabled = Boolean(session.bootstrapEnabled);
  renderAuthState();

  if (state.auth.user) {
    await hydrate();
  }
}

$('#settings-form').addEventListener('submit', handleSettingsSubmit);
$('#new-option-button').addEventListener('click', openDialogForCreate);
$('#refresh-button').addEventListener('click', hydrate);
$('#close-dialog-button').addEventListener('click', () => dialog.close());
$('#close-detail-button').addEventListener('click', () => detailDialog.close());
$('#detail-edit-button').addEventListener('click', openEditFromDetail);
$('#logout-button').addEventListener('click', handleLogout);
$('#login-form').addEventListener('submit', handleLoginSubmit);
$('#bootstrap-form').addEventListener('submit', handleBootstrapSubmit);
optionForm.addEventListener('submit', handleOptionSubmit);
$('#options-table-body').addEventListener('click', handleTableAction);
$('#clear-filters-button').addEventListener('click', clearFilters);

$('#filters-form').addEventListener('input', () => {
  window.clearTimeout(window.__filtersTimeout__);
  window.__filtersTimeout__ = window.setTimeout(handleFiltersChange, 250);
});

dialog.addEventListener('close', resetForm);
detailDialog.addEventListener('close', () => {
  detailDialog.dataset.optionId = '';
});

initialize().catch((error) => {
  console.error(error);
  window.alert('No se pudieron cargar los datos iniciales.');
});
