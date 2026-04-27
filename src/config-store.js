const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');

const CONFIG_VERSION = '1.0';

const DEFAULT_SETTINGS = {
  autoSave: true,
  autoSaveInterval: 5000,
  autoLaunch: false,
  theme: 'light'
};

function nowIso() {
  return new Date().toISOString();
}

function normalizeUrl(rawUrl) {
  const candidate = String(rawUrl || '').trim();
  if (!candidate) {
    throw new Error('URL обязателен');
  }

  const withProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(candidate)
    ? candidate
    : `https://${candidate}`;
  const parsed = new URL(withProtocol);

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Поддерживаются только HTTP и HTTPS URL');
  }

  return parsed.toString();
}

function numberInRange(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, parsed));
}

function normalizeColor(value, fallback = '#ffffff') {
  const raw = String(value || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
  }
  return fallback;
}

function inferName(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '') || 'Новый виджет';
  } catch {
    return 'Новый виджет';
  }
}

function normalizeOptionalUrl(rawUrl, fallback) {
  try {
    return normalizeUrl(rawUrl || fallback);
  } catch {
    return fallback;
  }
}

function normalizeFormState(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .slice(0, 80)
    .map((entry) => {
      const selector = String(entry?.selector || '').slice(0, 300);
      const type = String(entry?.type || '').slice(0, 40);

      if (!selector) {
        return null;
      }

      if (entry?.kind === 'checkbox' || entry?.kind === 'radio') {
        return {
          selector,
          kind: entry.kind,
          checked: Boolean(entry.checked)
        };
      }

      if (entry?.kind === 'select-multiple' && Array.isArray(entry.values)) {
        return {
          selector,
          kind: 'select-multiple',
          values: entry.values.map((item) => String(item).slice(0, 1000)).slice(0, 50)
        };
      }

      return {
        selector,
        kind: 'value',
        type,
        value: String(entry?.value ?? '').slice(0, 2000)
      };
    })
    .filter(Boolean);
}

function normalizeElementSelectors(input, existing = {}) {
  const rawSelectors = [];
  const inputHasSelectors = Array.isArray(input.elementSelectors);
  const inputHasLegacySelector = Object.hasOwn(input, 'elementSelector');

  if (inputHasSelectors) {
    rawSelectors.push(...input.elementSelectors);
  } else if (inputHasLegacySelector) {
    rawSelectors.push(input.elementSelector);
  } else if (Array.isArray(existing.elementSelectors)) {
    rawSelectors.push(...existing.elementSelectors);
  }

  if (!inputHasSelectors && !inputHasLegacySelector) {
    rawSelectors.push(existing.elementSelector);
  }

  return Array.from(new Set(
    rawSelectors
      .map((selector) => String(selector || '').trim().slice(0, 500))
      .filter(Boolean)
  )).slice(0, 40);
}

function normalizeWidget(input, existing = {}, options = {}) {
  const normalizedUrl = normalizeUrl(input.url ?? existing.url);
  const currentUrl = normalizeOptionalUrl(input.currentUrl ?? existing.currentUrl, normalizedUrl);
  const elementSelectors = normalizeElementSelectors(input, existing);
  const createdAt = existing.createdAt || input.createdAt || nowIso();
  const lastModified = options.preserveLastModified
    ? input.lastModified || existing.lastModified || createdAt
    : nowIso();
  const alwaysOnBottom = Boolean(input.alwaysOnBottom ?? existing.alwaysOnBottom ?? false);
  const alwaysOnTop = alwaysOnBottom
    ? false
    : Boolean(input.alwaysOnTop ?? existing.alwaysOnTop ?? false);

  return {
    id: existing.id || input.id || randomUUID(),
    name: String(input.name ?? existing.name ?? '').trim() || inferName(normalizedUrl),
    url: normalizedUrl,
    currentUrl,
    width: Math.round(numberInRange(input.width ?? existing.width, 800, 240, 10000)),
    height: Math.round(numberInRange(input.height ?? existing.height, 600, 180, 10000)),
    posX: Math.round(numberInRange(input.posX ?? existing.posX, 100, -20000, 20000)),
    posY: Math.round(numberInRange(input.posY ?? existing.posY, 100, -20000, 20000)),
    zoom: Math.round(numberInRange(input.zoom ?? existing.zoom, 100, 50, 200)),
    scrollX: Math.round(numberInRange(input.scrollX ?? existing.scrollX, 0, 0, 1000000)),
    scrollY: Math.round(numberInRange(input.scrollY ?? existing.scrollY, 0, 0, 1000000)),
    visible: Boolean(input.visible ?? existing.visible ?? true),
    alwaysOnTop,
    alwaysOnBottom,
    opacity: numberInRange(input.opacity ?? existing.opacity, 1, 0.2, 1),
    backgroundColor: normalizeColor(input.backgroundColor ?? existing.backgroundColor, '#ffffff'),
    backgroundOpacity: numberInRange(input.backgroundOpacity ?? existing.backgroundOpacity, 1, 0, 1),
    saveScroll: Boolean(input.saveScroll ?? existing.saveScroll ?? true),
    formState: normalizeFormState(input.formState ?? existing.formState),
    elementSelectors,
    elementSelector: elementSelectors[0] || '',
    isolateElement: Boolean(input.isolateElement ?? existing.isolateElement ?? false),
    createdAt,
    lastModified
  };
}

class ConfigStore {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, 'vijet-config.json');
    this.data = {
      version: CONFIG_VERSION,
      widgets: [],
      settings: { ...DEFAULT_SETTINGS }
    };
    this.saveTimer = null;
  }

  async load() {
    try {
      const raw = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.data = {
        version: parsed.version || CONFIG_VERSION,
        widgets: Array.isArray(parsed.widgets)
          ? parsed.widgets.map((widget) => normalizeWidget(widget, {}, { preserveLastModified: true }))
          : [],
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) }
      };
    } catch (error) {
      if (error.code !== 'ENOENT') {
        console.warn(`Unable to read ViJet config: ${error.message}`);
      }
      await this.saveNow();
    }

    return this.getSnapshot();
  }

  getSnapshot() {
    return JSON.parse(JSON.stringify(this.data));
  }

  getWidget(id) {
    return this.data.widgets.find((widget) => widget.id === id) || null;
  }

  createWidget(input) {
    const widget = normalizeWidget(input);
    this.data.widgets.push(widget);
    this.saveSoon();
    return { ...widget };
  }

  updateWidget(id, patch) {
    const index = this.data.widgets.findIndex((widget) => widget.id === id);
    if (index === -1) {
      throw new Error('Виджет не найден');
    }

    const merged = { ...this.data.widgets[index], ...patch };
    if (Object.hasOwn(patch, 'url') && !Object.hasOwn(patch, 'currentUrl')) {
      merged.currentUrl = patch.url;
    }

    const widget = normalizeWidget(merged, this.data.widgets[index]);
    this.data.widgets[index] = widget;
    this.saveSoon();
    return { ...widget };
  }

  deleteWidget(id) {
    const before = this.data.widgets.length;
    this.data.widgets = this.data.widgets.filter((widget) => widget.id !== id);
    if (this.data.widgets.length === before) {
      throw new Error('Виджет не найден');
    }
    this.saveSoon();
  }

  updateSettings(patch) {
    this.data.settings = {
      ...this.data.settings,
      ...patch,
      autoSave: Boolean(patch.autoSave ?? this.data.settings.autoSave),
      autoLaunch: Boolean(patch.autoLaunch ?? this.data.settings.autoLaunch)
    };
    this.saveSoon();
    return { ...this.data.settings };
  }

  async saveNow() {
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, `${JSON.stringify(this.data, null, 2)}\n`, 'utf8');
  }

  saveSoon() {
    if (!this.data.settings.autoSave) {
      return;
    }

    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveNow().catch((error) => {
        console.error(`Unable to save ViJet config: ${error.message}`);
      });
    }, 250);
  }
}

module.exports = {
  ConfigStore,
  normalizeWidget,
  normalizeUrl
};
