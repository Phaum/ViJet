const params = new URLSearchParams(window.location.search);
const widgetId = params.get('id');

const widgetTitle = document.querySelector('#widgetTitle');
const widgetUrl = document.querySelector('#widgetUrl');
const urlInput = document.querySelector('#urlInput');
const nameInput = document.querySelector('#nameInput');
const posXInput = document.querySelector('#posXInput');
const posYInput = document.querySelector('#posYInput');
const zoomLabel = document.querySelector('#zoomLabel');
const zoomRange = document.querySelector('#zoomRange');
const zoomOutput = document.querySelector('#zoomOutput');
const saveScrollToggle = document.querySelector('#saveScrollToggle');
const alwaysOnTopToggle = document.querySelector('#alwaysOnTopToggle');
const alwaysOnBottomToggle = document.querySelector('#alwaysOnBottomToggle');
const isolateElementToggle = document.querySelector('#isolateElementToggle');
const elementSelectorInput = document.querySelector('#elementSelectorInput');
const addElementSelectorButton = document.querySelector('#addElementSelectorButton');
const elementSelectorsList = document.querySelector('#elementSelectorsList');
const opacityRange = document.querySelector('#opacityRange');
const backgroundColorInput = document.querySelector('#backgroundColorInput');
const backgroundOpacityRange = document.querySelector('#backgroundOpacityRange');
const statusLine = document.querySelector('#statusLine');
const infoUrl = document.querySelector('#infoUrl');
const infoSize = document.querySelector('#infoSize');

const openExternalButton = document.querySelector('#openExternalButton');
const reloadButton = document.querySelector('#reloadButton');
const pickElementButton = document.querySelector('#pickElementButton');
const removeElementButton = document.querySelector('#removeElementButton');
const autoScaleElementButton = document.querySelector('#autoScaleElementButton');
const zoomOutButton = document.querySelector('#zoomOutButton');
const zoomInButton = document.querySelector('#zoomInButton');
const minimizeButton = document.querySelector('#minimizeButton');
const hideWidgetButton = document.querySelector('#hideWidgetButton');
const closeSettingsButton = document.querySelector('#closeSettingsButton');
const resetViewButton = document.querySelector('#resetViewButton');

let widget = null;
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function startUrl() {
  return widget?.currentUrl || widget?.url || '';
}

function render() {
  if (!widget) {
    return;
  }

  widgetTitle.textContent = widget.name;
  widgetUrl.textContent = startUrl();
  urlInput.value = widget.url || '';
  nameInput.value = widget.name || '';
  posXInput.value = widget.posX;
  posYInput.value = widget.posY;
  zoomLabel.textContent = `${widget.zoom}%`;
  zoomRange.value = widget.zoom;
  zoomOutput.textContent = `${widget.zoom}%`;
  saveScrollToggle.checked = Boolean(widget.saveScroll);
  alwaysOnTopToggle.checked = Boolean(widget.alwaysOnTop);
  alwaysOnBottomToggle.checked = Boolean(widget.alwaysOnBottom);
  isolateElementToggle.checked = Boolean(widget.isolateElement);
  renderElementSelectors();
  opacityRange.value = widget.opacity;
  backgroundColorInput.value = widget.backgroundColor || '#ffffff';
  backgroundOpacityRange.value = widget.backgroundOpacity ?? 1;
  infoUrl.textContent = startUrl();
  infoSize.textContent = `${widget.width}×${widget.height}`;
  document.title = `Параметры - ${widget.name}`;
}

function getElementSelectors() {
  if (Array.isArray(widget?.elementSelectors)) {
    return widget.elementSelectors;
  }
  return widget?.elementSelector ? [widget.elementSelector] : [];
}

function renderElementSelectors() {
  const selectors = getElementSelectors();
  elementSelectorsList.replaceChildren();

  if (!selectors.length) {
    const empty = document.createElement('p');
    empty.className = 'selector-empty';
    empty.textContent = 'Элементы не выбраны';
    elementSelectorsList.append(empty);
    return;
  }

  selectors.forEach((selector, index) => {
    const row = document.createElement('div');
    row.className = 'selector-item';

    const code = document.createElement('code');
    code.textContent = selector;

    const removeButton = document.createElement('button');
    removeButton.type = 'button';
    removeButton.className = 'selector-remove-button';
    removeButton.title = 'Удалить элемент';
    removeButton.textContent = '×';
    removeButton.addEventListener('click', () => removeElementSelector(index));

    row.append(code, removeButton);
    elementSelectorsList.append(row);
  });
}

async function updateWidget(patch) {
  widget = await window.vijet.updateWidget(widget.id, patch);
  render();
  return widget;
}

async function updateWidgetFromInputs(patch) {
  statusLine.textContent = '';

  try {
    await updateWidget(patch);
  } catch (error) {
    statusLine.textContent = error.message || 'Не удалось сохранить параметры';
    render();
  }
}

async function setZoom(nextZoom) {
  const zoom = clamp(Math.round(nextZoom / 10) * 10, 50, 200);
  await updateWidget({ zoom });
}

async function addElementSelector() {
  const selector = elementSelectorInput.value.trim();
  if (!selector) {
    return;
  }

  const selectors = Array.from(new Set([...getElementSelectors(), selector]));
  elementSelectorInput.value = '';
  statusLine.textContent = '';
  await updateWidget({
    elementSelectors: selectors,
    isolateElement: true
  });
}

async function removeElementSelector(index) {
  const selectors = getElementSelectors().filter((_selector, selectorIndex) => selectorIndex !== index);
  await updateWidget({
    elementSelectors: selectors,
    isolateElement: selectors.length ? widget.isolateElement : false
  });
}

function sendCommand(command, payload) {
  return window.vijet.sendWidgetCommand(widget.id, command, payload);
}

async function init() {
  if (!widgetId) {
    throw new Error('Не указан идентификатор виджета');
  }

  widget = await window.vijet.getWidget(widgetId);
  render();

  window.vijet.onWidgetUpdated((updated) => {
    if (updated.id !== widgetId) {
      return;
    }

    widget = updated;
    render();
  });
}

openExternalButton.addEventListener('click', () => window.vijet.openExternal(startUrl()));
reloadButton.addEventListener('click', () => sendCommand('reload'));
pickElementButton.addEventListener('click', async () => {
  statusLine.textContent = 'Кликните по элементу в окне виджета';
  await sendCommand('pick-element');
});
removeElementButton.addEventListener('click', async () => {
  statusLine.textContent = 'Кликните по выбранному элементу для удаления';
  await sendCommand('remove-element');
});
autoScaleElementButton.addEventListener('click', async () => {
  statusLine.textContent = 'Автоскейлинг выбранных элементов';
  await sendCommand('auto-scale-elements');
});
zoomOutButton.addEventListener('click', () => setZoom(widget.zoom - 10));
zoomInButton.addEventListener('click', () => setZoom(widget.zoom + 10));
minimizeButton.addEventListener('click', () => sendCommand('minimize'));
hideWidgetButton.addEventListener('click', () => window.vijet.hideWidget(widget.id));
closeSettingsButton.addEventListener('click', () => window.vijet.closeWidgetSettings(widget.id));
urlInput.addEventListener('change', () => updateWidgetFromInputs({ url: urlInput.value }));
nameInput.addEventListener('change', () => updateWidgetFromInputs({ name: nameInput.value }));
posXInput.addEventListener('change', () => updateWidgetFromInputs({ posX: Number(posXInput.value) }));
posYInput.addEventListener('change', () => updateWidgetFromInputs({ posY: Number(posYInput.value) }));
zoomRange.addEventListener('input', () => setZoom(Number(zoomRange.value)));
saveScrollToggle.addEventListener('change', () => updateWidget({ saveScroll: saveScrollToggle.checked }));
alwaysOnTopToggle.addEventListener('change', () => updateWidget({
  alwaysOnTop: alwaysOnTopToggle.checked,
  alwaysOnBottom: alwaysOnTopToggle.checked ? false : widget.alwaysOnBottom
}));
alwaysOnBottomToggle.addEventListener('change', () => updateWidget({
  alwaysOnBottom: alwaysOnBottomToggle.checked,
  alwaysOnTop: alwaysOnBottomToggle.checked ? false : widget.alwaysOnTop
}));
isolateElementToggle.addEventListener('change', () => updateWidget({ isolateElement: isolateElementToggle.checked }));
elementSelectorInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addElementSelector();
  }
});
addElementSelectorButton.addEventListener('click', addElementSelector);
opacityRange.addEventListener('input', () => updateWidget({ opacity: Number(opacityRange.value) }));
backgroundColorInput.addEventListener('input', () => updateWidget({ backgroundColor: backgroundColorInput.value }));
backgroundOpacityRange.addEventListener('input', () => updateWidget({ backgroundOpacity: Number(backgroundOpacityRange.value) }));
resetViewButton.addEventListener('click', () => sendCommand('reset-view'));

init().catch((error) => {
  document.body.innerHTML = `<main class="settings-shell">${error.message}</main>`;
});
