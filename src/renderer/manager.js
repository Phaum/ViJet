const createButton = document.querySelector('#createButton');
const settingsButton = document.querySelector('#settingsButton');
const closeSettingsButton = document.querySelector('#closeSettingsButton');
const widgetList = document.querySelector('#widgetList');
const emptyState = document.querySelector('#emptyState');
const searchInput = document.querySelector('#searchInput');
const stats = document.querySelector('#stats');
const summary = document.querySelector('#summary');
const configPath = document.querySelector('#configPath');
const autoLaunchInput = document.querySelector('#autoLaunchInput');
const autoLaunchStatus = document.querySelector('#autoLaunchStatus');

const widgetDialog = document.querySelector('#widgetDialog');
const widgetForm = document.querySelector('#widgetForm');
const dialogTitle = document.querySelector('#dialogTitle');
const submitButton = document.querySelector('#submitButton');
const cancelButton = document.querySelector('#cancelButton');
const cancelIcon = document.querySelector('#cancelIcon');
const formError = document.querySelector('#formError');
const settingsDialog = document.querySelector('#settingsDialog');
const widgetActionGrid = document.querySelector('#widgetActionGrid');
const openExternalAction = document.querySelector('#openExternalAction');
const reloadAction = document.querySelector('#reloadAction');
const pickElementAction = document.querySelector('#pickElementAction');
const removeElementAction = document.querySelector('#removeElementAction');
const autoScaleElementAction = document.querySelector('#autoScaleElementAction');
const resetViewAction = document.querySelector('#resetViewAction');
const diagnoseClipboardAction = document.querySelector('#diagnoseClipboardAction');
const zoomOutput = document.querySelector('#zoomOutput');
const opacityOutput = document.querySelector('#opacityOutput');
const backgroundOpacityOutput = document.querySelector('#backgroundOpacityOutput');
const addElementSelectorButton = document.querySelector('#addElementSelectorButton');
const elementSelectorsList = document.querySelector('#elementSelectorsList');

const fields = {
  id: document.querySelector('#widgetId'),
  url: document.querySelector('#urlInput'),
  name: document.querySelector('#nameInput'),
  posX: document.querySelector('#posXInput'),
  posY: document.querySelector('#posYInput'),
  zoom: document.querySelector('#zoomInput'),
  opacity: document.querySelector('#opacityInput'),
  backgroundColor: document.querySelector('#backgroundColorInput'),
  backgroundOpacity: document.querySelector('#backgroundOpacityInput'),
  elementSelector: document.querySelector('#elementSelectorInput'),
  alwaysOnTop: document.querySelector('#alwaysOnTopInput'),
  alwaysOnBottom: document.querySelector('#alwaysOnBottomInput'),
  saveScroll: document.querySelector('#saveScrollInput'),
  isolateElement: document.querySelector('#isolateElementInput'),
  visible: document.querySelector('#visibleInput')
};

let appState = {
  widgets: [],
  settings: {},
  autoLaunchAvailable: false,
  autoLaunchEnabled: false,
  configPath: ''
};
let dialogElementSelectors = [];
let dialogMode = 'create';
let activeSettingsWidgetId = '';

function escapeSearch(value) {
  return String(value || '').trim().toLowerCase();
}

function getFilteredWidgets() {
  const query = escapeSearch(searchInput.value);
  if (!query) {
    return appState.widgets;
  }

  return appState.widgets.filter((widget) => {
    return `${widget.name} ${widget.url}`.toLowerCase().includes(query);
  });
}

function formatDate(value) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(value));
}

function renderStats() {
  const total = appState.widgets.length;
  const visible = appState.widgets.filter((widget) => widget.visible).length;
  const pinned = appState.widgets.filter((widget) => widget.alwaysOnTop).length;
  const autoLaunchEnabled = Boolean(appState.autoLaunchEnabled ?? appState.settings?.autoLaunch);

  summary.textContent = total
    ? `Всего: ${total}, открыто: ${visible}, поверх окон: ${pinned}`
    : 'Диспетчер веб-виджетов';
  stats.textContent = `${visible}/${total} открыто`;
  configPath.textContent = appState.configPath || '';
  autoLaunchInput.checked = autoLaunchEnabled;
  autoLaunchInput.disabled = !appState.autoLaunchAvailable;
  autoLaunchStatus.textContent = appState.autoLaunchAvailable
    ? autoLaunchEnabled
      ? 'Включено'
      : 'Выключено'
    : 'Доступно только в Windows';
}

function createBadge(text, kind) {
  const badge = document.createElement('span');
  badge.className = `badge ${kind || ''}`;
  badge.textContent = text;
  return badge;
}

function createAction(label, title, onClick, variant = 'secondary-button') {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = variant;
  button.textContent = label;
  button.title = title;
  button.addEventListener('click', onClick);
  return button;
}

function renderWidgetCard(widget) {
  const article = document.createElement('article');
  article.className = 'widget-card';

  const preview = document.createElement('div');
  preview.className = 'preview-box';
  preview.textContent = widget.name.slice(0, 2).toUpperCase();

  const content = document.createElement('div');
  content.className = 'card-content';

  const titleRow = document.createElement('div');
  titleRow.className = 'title-row';

  const title = document.createElement('h2');
  const titleButton = document.createElement('button');
  titleButton.type = 'button';
  titleButton.className = 'title-link';
  titleButton.title = 'Открыть сайт в браузере';
  titleButton.textContent = widget.name;
  titleButton.addEventListener('click', () => window.vijet.openExternal(widget.currentUrl || widget.url));
  title.append(titleButton);
  titleRow.append(title);
  titleRow.append(createBadge(widget.visible ? 'Открыт' : 'Скрыт', widget.visible ? 'ok' : 'muted'));
  if (widget.alwaysOnTop) {
    titleRow.append(createBadge('Поверх', 'pin'));
  }
  if (widget.alwaysOnBottom) {
    titleRow.append(createBadge('Снизу', 'muted'));
  }

  const url = document.createElement('p');
  url.className = 'url-line';
  url.textContent = widget.url;

  const meta = document.createElement('p');
  meta.className = 'meta-line';
  const elementCount = Array.isArray(widget.elementSelectors)
    ? widget.elementSelectors.length
    : Number(Boolean(widget.elementSelector));
  const elementMode = widget.isolateElement && elementCount ? `, элементов ${elementCount}` : '';
  meta.textContent = `${widget.width}×${widget.height}, X ${widget.posX}, Y ${widget.posY}, zoom ${widget.zoom}%${elementMode}, обновлен ${formatDate(widget.lastModified)}`;

  content.append(titleRow, url, meta);

  const actions = document.createElement('div');
  actions.className = 'card-actions';
  actions.append(
    createAction(widget.visible ? 'Фокус' : 'Открыть', 'Показать виджет', () => window.vijet.showWidget(widget.id)),
    createAction('Настроить', 'Открыть настройки и параметры виджета', () => openWidgetSettings(widget)),
    createAction('Скрыть', 'Закрыть окно виджета', () => window.vijet.hideWidget(widget.id)),
    createAction('Удалить', 'Удалить виджет', () => deleteWidget(widget), 'danger-button')
  );

  article.append(preview, content, actions);
  return article;
}

function render() {
  renderStats();
  widgetList.replaceChildren();

  const widgets = getFilteredWidgets();
  emptyState.hidden = appState.widgets.length !== 0;
  widgetList.hidden = widgets.length === 0;

  if (appState.widgets.length && widgets.length === 0) {
    const noResults = document.createElement('p');
    noResults.className = 'no-results';
    noResults.textContent = 'Ничего не найдено';
    widgetList.hidden = false;
    widgetList.append(noResults);
    return;
  }

  widgets.forEach((widget) => widgetList.append(renderWidgetCard(widget)));
}

function percent(value) {
  return `${Math.round(Number(value) * 100)}%`;
}

function updateRangeOutputs() {
  zoomOutput.textContent = `${fields.zoom.value}%`;
  opacityOutput.textContent = percent(fields.opacity.value);
  backgroundOpacityOutput.textContent = percent(fields.backgroundOpacity.value);
}

function renderDialogElementSelectors() {
  elementSelectorsList.replaceChildren();

  if (!dialogElementSelectors.length) {
    const empty = document.createElement('p');
    empty.className = 'selector-empty';
    empty.textContent = 'Элементы не выбраны';
    elementSelectorsList.append(empty);
    return;
  }

  dialogElementSelectors.forEach((selector, index) => {
    const row = document.createElement('div');
    row.className = 'selector-item';

    const code = document.createElement('code');
    code.textContent = selector;

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'selector-remove-button';
    removeButton.title = 'Удалить элемент';
    removeButton.textContent = '×';
    removeButton.addEventListener('click', () => {
      dialogElementSelectors = dialogElementSelectors.filter((_item, itemIndex) => itemIndex !== index);
      renderDialogElementSelectors();
    });

    row.append(code, removeButton);
    elementSelectorsList.append(row);
  });
}

function setDialogElementSelectors(widget) {
  dialogElementSelectors = Array.isArray(widget?.elementSelectors)
    ? [...widget.elementSelectors]
    : widget?.elementSelector
      ? [widget.elementSelector]
      : [];
  fields.elementSelector.value = '';
  renderDialogElementSelectors();
}

function addDialogElementSelector() {
  const selector = fields.elementSelector.value.trim();
  if (!selector) {
    return;
  }

  dialogElementSelectors = Array.from(new Set([...dialogElementSelectors, selector]));
  fields.elementSelector.value = '';
  renderDialogElementSelectors();
}

function setFieldValues(widget) {
  fields.id.value = widget?.id || '';
  fields.url.value = widget?.url || '';
  fields.name.value = widget?.name || '';
  fields.posX.value = widget?.posX || 100;
  fields.posY.value = widget?.posY || 100;
  fields.zoom.value = widget?.zoom || 100;
  fields.opacity.value = widget?.opacity ?? 1;
  fields.backgroundColor.value = widget?.backgroundColor || '#ffffff';
  fields.backgroundOpacity.value = widget?.backgroundOpacity ?? 1;
  setDialogElementSelectors(widget);
  fields.alwaysOnTop.checked = Boolean(widget?.alwaysOnTop);
  fields.alwaysOnBottom.checked = Boolean(widget?.alwaysOnBottom);
  fields.saveScroll.checked = widget?.saveScroll ?? true;
  fields.isolateElement.checked = Boolean(widget?.isolateElement);
  fields.visible.checked = widget?.visible ?? true;
  updateRangeOutputs();
}

function setSettingsActionsVisible(isVisible) {
  widgetActionGrid.hidden = !isVisible;
}

function openCreateDialog() {
  dialogMode = 'create';
  activeSettingsWidgetId = '';
  dialogTitle.textContent = 'Новый виджет';
  submitButton.textContent = 'Создать';
  formError.textContent = '';
  setSettingsActionsVisible(false);
  setFieldValues(null);
  widgetDialog.showModal();
  fields.url.focus();
}

function openSettingsDialog(widget) {
  dialogMode = 'settings';
  activeSettingsWidgetId = widget.id;
  dialogTitle.textContent = 'Параметры виджета';
  submitButton.textContent = 'Сохранить';
  formError.textContent = '';
  setSettingsActionsVisible(true);
  setFieldValues(widget);
  if (!widgetDialog.open) {
    widgetDialog.showModal();
  }
  fields.url.focus();
}

function collectForm() {
  const typedSelector = fields.elementSelector.value.trim();
  const elementSelectors = typedSelector
    ? Array.from(new Set([...dialogElementSelectors, typedSelector]))
    : [...dialogElementSelectors];

  return {
    url: fields.url.value,
    name: fields.name.value,
    posX: Number(fields.posX.value),
    posY: Number(fields.posY.value),
    zoom: Number(fields.zoom.value),
    opacity: Number(fields.opacity.value),
    backgroundColor: fields.backgroundColor.value,
    backgroundOpacity: Number(fields.backgroundOpacity.value),
    elementSelectors,
    alwaysOnTop: fields.alwaysOnTop.checked,
    alwaysOnBottom: fields.alwaysOnBottom.checked,
    saveScroll: fields.saveScroll.checked,
    isolateElement: fields.isolateElement.checked,
    visible: fields.visible.checked
  };
}

async function submitForm(event) {
  event.preventDefault();
  formError.textContent = '';
  submitButton.disabled = true;

  try {
    const id = fields.id.value;
    if (id) {
      await window.vijet.updateWidget(id, collectForm());
    } else {
      await window.vijet.createWidget(collectForm());
    }
    closeWidgetDialog();
  } catch (error) {
    formError.textContent = error.message || 'Не удалось сохранить виджет';
  } finally {
    submitButton.disabled = false;
  }
}

async function deleteWidget(widget) {
  const confirmed = confirm(`Удалить виджет "${widget.name}"?`);
  if (!confirmed) {
    return;
  }

  try {
    await window.vijet.deleteWidget(widget.id);
  } catch (error) {
    alert(error.message || 'Не удалось удалить виджет');
  }
}

async function openWidgetSettings(widget) {
  try {
    await window.vijet.showWidget(widget.id);
    await window.vijet.openWidgetSettings(widget.id);
    openSettingsDialog(widget);
  } catch (error) {
    alert(error.message || 'Не удалось открыть настройки виджета');
  }
}

async function openWidgetSettingsById(id) {
  try {
    const widget = await window.vijet.getWidget(id);
    openSettingsDialog(widget);
  } catch (error) {
    alert(error.message || 'Не удалось открыть настройки виджета');
  }
}

async function sendActiveWidgetCommand(command) {
  const id = fields.id.value || activeSettingsWidgetId;
  if (!id) {
    return;
  }

  try {
    await window.vijet.showWidget(id);
    await window.vijet.sendWidgetCommand(id, command);
  } catch (error) {
    formError.textContent = error.message || 'Не удалось отправить команду виджету';
  }
}

function closeWidgetDialog() {
  const id = activeSettingsWidgetId || fields.id.value;
  const shouldCloseSettingsMode = dialogMode === 'settings' && id;
  if (widgetDialog.open) {
    widgetDialog.close();
  }

  if (shouldCloseSettingsMode) {
    window.vijet.closeWidgetSettings(id).catch(() => {});
  }

  activeSettingsWidgetId = '';
  dialogMode = 'create';
  setSettingsActionsVisible(false);
}

async function init() {
  window.vijet.onOpenWidgetSettings(({ id }) => {
    if (id && id !== activeSettingsWidgetId) {
      openWidgetSettingsById(id);
    }
  });
  appState = await window.vijet.getState();
  render();
  window.vijet.onWidgetsChanged((state) => {
    appState = {
      ...state,
      autoLaunchAvailable: state.autoLaunchAvailable ?? appState.autoLaunchAvailable,
      autoLaunchEnabled: state.autoLaunchEnabled ?? state.settings?.autoLaunch ?? appState.autoLaunchEnabled,
      configPath: state.configPath || appState.configPath
    };
    render();
  });
}

createButton.addEventListener('click', openCreateDialog);
settingsButton.addEventListener('click', () => settingsDialog.showModal());
closeSettingsButton.addEventListener('click', () => settingsDialog.close());
autoLaunchInput.addEventListener('change', async () => {
  const previousValue = Boolean(appState.autoLaunchEnabled ?? appState.settings?.autoLaunch);
  autoLaunchInput.disabled = true;

  try {
    const state = await window.vijet.setAutoLaunch(autoLaunchInput.checked);
    appState = {
      ...appState,
      settings: state.settings,
      autoLaunchAvailable: state.autoLaunchAvailable,
      autoLaunchEnabled: state.autoLaunchEnabled
    };
    renderStats();
  } catch (error) {
    autoLaunchInput.checked = previousValue;
    alert(error.message || 'Не удалось изменить автозапуск');
  } finally {
    autoLaunchInput.disabled = !appState.autoLaunchAvailable;
  }
});
cancelButton.addEventListener('click', closeWidgetDialog);
cancelIcon.addEventListener('click', closeWidgetDialog);
widgetDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  closeWidgetDialog();
});
widgetForm.addEventListener('submit', submitForm);
openExternalAction.addEventListener('click', () => window.vijet.openExternal(fields.url.value));
reloadAction.addEventListener('click', () => sendActiveWidgetCommand('reload'));
pickElementAction.addEventListener('click', () => sendActiveWidgetCommand('pick-element'));
removeElementAction.addEventListener('click', () => sendActiveWidgetCommand('remove-element'));
autoScaleElementAction.addEventListener('click', () => sendActiveWidgetCommand('auto-scale-elements'));
resetViewAction.addEventListener('click', () => sendActiveWidgetCommand('reset-view'));
diagnoseClipboardAction.addEventListener('click', () => sendActiveWidgetCommand('diagnose-clipboard'));
searchInput.addEventListener('input', render);
fields.zoom.addEventListener('input', updateRangeOutputs);
fields.opacity.addEventListener('input', updateRangeOutputs);
fields.backgroundOpacity.addEventListener('input', updateRangeOutputs);
fields.elementSelector.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addDialogElementSelector();
  }
});
addElementSelectorButton.addEventListener('click', addDialogElementSelector);
fields.alwaysOnTop.addEventListener('change', () => {
  if (fields.alwaysOnTop.checked) {
    fields.alwaysOnBottom.checked = false;
  }
});
fields.alwaysOnBottom.addEventListener('change', () => {
  if (fields.alwaysOnBottom.checked) {
    fields.alwaysOnTop.checked = false;
  }
});

init().catch((error) => {
  document.body.innerHTML = `<main class="fatal-error">${error.message}</main>`;
});
