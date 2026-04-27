const params = new URLSearchParams(window.location.search);
const widgetId = params.get('id');

const siteView = document.querySelector('#siteView');
const widgetTitle = document.querySelector('#widgetTitle');
const widgetNameBadge = document.querySelector('#widgetNameBadge');
const zoomLabel = document.querySelector('#zoomLabel');
const settingsPanel = document.querySelector('#settingsPanel');
const loadError = document.querySelector('#loadError');
const dragZones = document.querySelectorAll('.desktop-drag-zone');

const openExternalButton = document.querySelector('#openExternalButton');
const reloadButton = document.querySelector('#reloadButton');
const pickElementButton = document.querySelector('#pickElementButton');
const removeElementButton = document.querySelector('#removeElementButton');
const autoScaleElementButton = document.querySelector('#autoScaleElementButton');
const zoomOutButton = document.querySelector('#zoomOutButton');
const zoomInButton = document.querySelector('#zoomInButton');
const closeSettingsPanelButton = document.querySelector('#closeSettingsPanelButton');
const minimizeButton = document.querySelector('#minimizeButton');
const closeButton = document.querySelector('#closeButton');
const zoomRange = document.querySelector('#zoomRange');
const zoomOutput = document.querySelector('#zoomOutput');
const saveScrollToggle = document.querySelector('#saveScrollToggle');
const alwaysOnTopToggle = document.querySelector('#alwaysOnTopToggle');
const alwaysOnBottomToggle = document.querySelector('#alwaysOnBottomToggle');
const isolateElementToggle = document.querySelector('#isolateElementToggle');
const elementSelectorInput = document.querySelector('#elementSelectorInput');
const addElementSelectorButton = document.querySelector('#addElementSelectorButton');
const elementSelectorsList = document.querySelector('#elementSelectorsList');
const elementStatus = document.querySelector('#elementStatus');
const opacityRange = document.querySelector('#opacityRange');
const backgroundColorInput = document.querySelector('#backgroundColorInput');
const backgroundOpacityRange = document.querySelector('#backgroundOpacityRange');
const resetViewButton = document.querySelector('#resetViewButton');
const infoUrl = document.querySelector('#infoUrl');
const infoSize = document.querySelector('#infoSize');

let widget = null;
let scrollTimer = null;
let restoreTimer = null;
let selectorTimer = null;
let pageReady = false;
let isDraggingWidget = false;
let authWindowUrl = '';

function getBrowserLikeUserAgent() {
  return navigator.userAgent
    .replace(/\sElectron\/[^\s]+/g, '')
    .replace(/\sViJet\/[^\s]+/g, '')
    .replace(/\sViJet Widget\/[^\s]+/g, '');
}

function getWidgetPartition(id) {
  return `persist:vijet-${String(id).replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function getStartUrl() {
  return widget.currentUrl && !isExternalAuthUrl(widget.currentUrl) ? widget.currentUrl : widget.url;
}

function getUrlOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function getWebviewUrl() {
  try {
    return siteView.getURL?.() || siteView.src || getStartUrl();
  } catch {
    return siteView.src || getStartUrl();
  }
}

function isPrimaryWidgetPage(url = getWebviewUrl()) {
  const widgetOrigin = getUrlOrigin(widget?.url);
  return Boolean(widgetOrigin && getUrlOrigin(url) === widgetOrigin);
}

function isExternalAuthUrl(url) {
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return hostname === 'accounts.google.com' || hostname.endsWith('.accounts.google.com');
  } catch {
    return false;
  }
}

async function openAuthWindow(url) {
  if (!widget || !url || authWindowUrl === url) {
    return;
  }

  authWindowUrl = url;
  setLoadingError('Авторизация Google открыта в отдельном окне. После входа виджет обновится автоматически.');

  try {
    await window.vijet.openWidgetAuth(widget.id, url);
  } catch (error) {
    console.error(`Auth window open failed: ${error.message}`);
    setLoadingError('Не удалось открыть отдельное окно авторизации. Попробуйте открыть сайт во внешнем браузере.');
  } finally {
    setTimeout(() => {
      if (authWindowUrl === url) {
        authWindowUrl = '';
      }
    }, 1500);
  }
}

function applyElementModeInPage(selectors, isolateElement) {
  const styleId = 'vijet-element-mode-style';
  const markerSelector = '[data-vijet-target], [data-vijet-ancestor]';

  if (!window.__vijetElementCopyFallbackInstalled) {
    window.__vijetElementCopyFallbackInstalled = true;
    window.__vijetLastElementCopyClickTarget = null;

    function normalizeCopyText(value) {
      return String(value || '')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function isUsefulCopyText(value) {
      const text = normalizeCopyText(value);
      if (!text) {
        return false;
      }

      if (/[*•●]{3,}/.test(text)) {
        return false;
      }

      return !/^(copy|copied|копировать|скопировано)$/i.test(text);
    }

    function explicitCopyTextFrom(element) {
      let current = element;
      while (current && current.nodeType === Node.ELEMENT_NODE) {
        const candidates = [
          current.getAttribute?.('data-clipboard-text'),
          current.getAttribute?.('data-copy-text'),
          current.getAttribute?.('data-copy'),
          current.getAttribute?.('data-value'),
          current.value
        ];
        const text = candidates.map(normalizeCopyText).find(isUsefulCopyText);
        if (text) {
          return text;
        }
        current = current.parentElement;
      }

      return '';
    }

    function cleanedVisibleTextFrom(element) {
      if (!element || element.nodeType !== Node.ELEMENT_NODE) {
        return '';
      }

      if (element.matches('svg, path, button, [role="button"]')) {
        return '';
      }

      const clone = element.cloneNode(true);
      clone.querySelectorAll('svg, path, button, [role="button"], [aria-hidden="true"], [class*="icon"], [class*="Icon"], [class*="copy"], [class*="Copy"]').forEach((node) => {
        node.remove();
      });

      return normalizeCopyText(clone.textContent);
    }

    function nearestTextAroundClick(element) {
      let current = element;
      const boundary = element?.closest?.('[data-vijet-target]');

      while (current && current.nodeType === Node.ELEMENT_NODE) {
        const text = cleanedVisibleTextFrom(current);
        if (isUsefulCopyText(text)) {
          const lines = text
            .split(/[\r\n]+/)
            .map(normalizeCopyText)
            .filter(isUsefulCopyText);
          return lines.at(-1) || text;
        }

        if (current === boundary) {
          break;
        }
        current = current.parentElement;
      }

      return '';
    }

    document.addEventListener('click', (event) => {
      if (!document.documentElement.hasAttribute('data-vijet-element-mode-active')) {
        return;
      }

      const target = event.target;
      if (target?.closest?.('[data-vijet-target], [data-vijet-target] *')) {
        window.__vijetLastElementCopyClickTarget = target;
      }
    }, true);

    document.addEventListener('copy', (event) => {
      if (!document.documentElement.hasAttribute('data-vijet-element-mode-active')) {
        return;
      }

      if (event.defaultPrevented) {
        return;
      }

      if (String(getSelection?.() || '').trim()) {
        return;
      }

      const rawTarget = event.target;
      const clickTarget = window.__vijetLastElementCopyClickTarget;
      const sourceTarget = clickTarget?.nodeType === Node.ELEMENT_NODE ? clickTarget : rawTarget;
      if (!sourceTarget || sourceTarget.nodeType !== Node.ELEMENT_NODE) {
        return;
      }

      const target = sourceTarget.closest('[data-vijet-target], [data-vijet-target] *')
        || rawTarget?.closest?.('[data-vijet-target], [data-vijet-target] *');
      if (!target) {
        return;
      }

      const textSource = rawTarget?.closest?.('input, textarea, [data-clipboard-text], [data-copy], [data-copy-text], [data-value]')
        || sourceTarget.closest('input, textarea, [data-clipboard-text], [data-copy], [data-copy-text], [data-value]')
        || rawTarget
        || sourceTarget;
      const candidates = [
        explicitCopyTextFrom(textSource),
        explicitCopyTextFrom(sourceTarget),
        textSource.value,
        cleanedVisibleTextFrom(textSource),
        cleanedVisibleTextFrom(rawTarget),
        nearestTextAroundClick(sourceTarget),
        nearestTextAroundClick(rawTarget)
      ];
      const text = candidates
        .map(normalizeCopyText)
        .find(isUsefulCopyText);

      if (!text || !event.clipboardData) {
        return;
      }

      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    });
  }

  document.querySelectorAll(markerSelector).forEach((node) => {
    node.removeAttribute('data-vijet-target');
    node.removeAttribute('data-vijet-ancestor');
  });

  document.documentElement.removeAttribute('data-vijet-element-mode-active');
  document.getElementById(styleId)?.remove();

  const selectorList = Array.isArray(selectors) ? selectors.filter(Boolean) : [selectors].filter(Boolean);

  if (!selectorList.length || !isolateElement) {
    return { ok: true, active: false };
  }

  const targets = [];
  const errors = [];

  for (const selector of selectorList) {
    try {
      const target = document.querySelector(selector);
      if (target) {
        targets.push(target);
      } else {
        errors.push(`Не найден: ${selector}`);
      }
    } catch (error) {
      errors.push(`Некорректный селектор "${selector}": ${error.message}`);
    }
  }

  if (!targets.length) {
    if (errors.length) {
      return { ok: false, message: errors[0] };
    }
    return { ok: false, message: 'Элемент не найден на странице' };
  }

  for (const target of targets) {
    target.setAttribute('data-vijet-target', 'true');
    let parent = target.parentElement;
    while (parent && parent !== document.documentElement) {
      parent.setAttribute('data-vijet-ancestor', 'true');
      parent = parent.parentElement;
    }
  }

  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    html, body {
      background: transparent !important;
      margin: 0 !important;
      padding: 0 !important;
      min-height: 0 !important;
    }

    body > :not([data-vijet-ancestor]):not([data-vijet-target]):not(input):not(textarea):not(select),
    [data-vijet-ancestor] > :not([data-vijet-ancestor]):not([data-vijet-target]) {
      display: none !important;
    }

    body > input:not([data-vijet-ancestor]):not([data-vijet-target]),
    body > textarea:not([data-vijet-ancestor]):not([data-vijet-target]),
    body > select:not([data-vijet-ancestor]):not([data-vijet-target]) {
      position: fixed !important;
      left: -10000px !important;
      top: 0 !important;
      width: 1px !important;
      height: 1px !important;
      margin: 0 !important;
      opacity: 0 !important;
      pointer-events: none !important;
    }

    [data-vijet-ancestor] {
      background: transparent !important;
      margin: 0 !important;
      min-height: 0 !important;
      padding: 0 !important;
    }

    [data-vijet-ancestor]:not(html):not(body):not(table):not(thead):not(tbody):not(tfoot):not(tr):not(ul):not(ol) {
      display: contents !important;
    }

    [data-vijet-target] {
      display: revert !important;
      margin-top: 0 !important;
      position: relative !important;
      z-index: 2147483647 !important;
    }

    [data-vijet-target] * {
      visibility: visible !important;
    }
  `;
  document.documentElement.append(style);
  document.documentElement.setAttribute('data-vijet-element-mode-active', 'true');

  setTimeout(() => {
    targets[0].scrollIntoView({ block: 'start', inline: 'start' });
  }, 50);

  return { ok: true, active: true, found: targets.length, missing: errors.length };
}

function setScrollbarModeInPage(hideScrollbars) {
  const styleId = 'vijet-scrollbar-mode-style';
  document.getElementById(styleId)?.remove();

  if (!hideScrollbars) {
    return { ok: true, hidden: false };
  }

  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    html,
    body,
    * {
      scrollbar-width: none !important;
      -ms-overflow-style: none !important;
    }

    html::-webkit-scrollbar,
    body::-webkit-scrollbar,
    *::-webkit-scrollbar {
      width: 0 !important;
      height: 0 !important;
      display: none !important;
      background: transparent !important;
    }
  `;
  document.documentElement.append(style);

  return { ok: true, hidden: true };
}

function setScalingGuardInPage(isScalingAllowed) {
  window.__vijetScalingAllowed = Boolean(isScalingAllowed);

  if (window.__vijetScalingGuardInstalled) {
    return { ok: true };
  }

  window.__vijetScalingGuardInstalled = true;

  function isZoomKey(event) {
    const key = String(event.key || '').toLowerCase();
    return key === '+' || key === '-' || key === '=' || key === '_' || key === '0';
  }

  function blockIfNeeded(event) {
    if (window.__vijetScalingAllowed) {
      return;
    }

    const isZoomWheel = event.type === 'wheel' && event.ctrlKey;
    const isZoomShortcut = event.type === 'keydown' && (event.ctrlKey || event.metaKey) && isZoomKey(event);

    if (!isZoomWheel && !isZoomShortcut) {
      return;
    }

    event.preventDefault();
    event.stopImmediatePropagation();
  }

  document.addEventListener('wheel', blockIfNeeded, { capture: true, passive: false });
  document.addEventListener('keydown', blockIfNeeded, true);
  window.addEventListener('wheel', blockIfNeeded, { capture: true, passive: false });
  window.addEventListener('keydown', blockIfNeeded, true);

  return { ok: true };
}

function installClipboardDiagnosticsInPage() {
  if (window.__vijetClipboardDiagnosticsInstalled) {
    console.info('[ViJet clipboard] diagnostics already installed');
    return { ok: true, installed: false };
  }

  window.__vijetClipboardDiagnosticsInstalled = true;
  const prefix = '[ViJet clipboard]';

  function describeNode(node) {
    if (!node) {
      return '';
    }

    const parts = [node.localName || node.nodeName];
    if (node.id) {
      parts.push(`#${node.id}`);
    }
    if (node.className && typeof node.className === 'string') {
      parts.push(`.${node.className.trim().replace(/\s+/g, '.')}`);
    }
    return parts.join('');
  }

  console.info(prefix, 'diagnostics installed', {
    url: location.href,
    secureContext: window.isSecureContext,
    hasClipboard: Boolean(navigator.clipboard),
    hasWriteText: Boolean(navigator.clipboard?.writeText),
    hasExecCommand: typeof document.execCommand === 'function'
  });

  if (navigator.permissions?.query) {
    navigator.permissions.query({ name: 'clipboard-write' })
      .then((status) => console.info(prefix, 'permission clipboard-write:', status.state))
      .catch((error) => console.warn(prefix, 'permission query failed:', error?.message || error));
  }

  window.addEventListener('error', (event) => {
    console.error(prefix, 'window error:', event.message, event.filename, event.lineno, event.colno);
  }, true);

  window.addEventListener('unhandledrejection', (event) => {
    console.error(prefix, 'unhandled rejection:', event.reason?.message || event.reason);
  }, true);

  document.addEventListener('click', (event) => {
    const target = event.target;
    const text = String(target?.textContent || target?.ariaLabel || target?.title || '').trim().slice(0, 80);
    console.info(prefix, 'click:', {
      target: describeNode(target),
      text,
      isTrusted: event.isTrusted,
      defaultPrevented: event.defaultPrevented
    });
  }, true);

  document.addEventListener('copy', (event) => {
    console.info(prefix, 'copy event:', {
      target: describeNode(event.target),
      activeElement: describeNode(document.activeElement),
      selection: String(getSelection?.() || '').slice(0, 120),
      defaultPrevented: event.defaultPrevented
    });
  }, true);

  document.addEventListener('copy', (event) => {
    console.info(prefix, 'copy event after handlers:', {
      target: describeNode(event.target),
      activeElement: describeNode(document.activeElement),
      selection: String(getSelection?.() || '').slice(0, 120),
      defaultPrevented: event.defaultPrevented
    });
  });

  if (navigator.clipboard?.writeText && !navigator.clipboard.writeText.__vijetWrapped) {
    const originalWriteText = navigator.clipboard.writeText.bind(navigator.clipboard);
    const wrappedWriteText = async (text) => {
      console.info(prefix, 'navigator.clipboard.writeText called:', {
        length: String(text ?? '').length,
        preview: String(text ?? '').slice(0, 80)
      });

      try {
        const result = await originalWriteText(text);
        console.info(prefix, 'navigator.clipboard.writeText ok');
        return result;
      } catch (error) {
        console.error(prefix, 'navigator.clipboard.writeText failed:', error?.name, error?.message);
        throw error;
      }
    };

    wrappedWriteText.__vijetWrapped = true;
    navigator.clipboard.writeText = wrappedWriteText;
  }

  if (typeof document.execCommand === 'function' && !document.execCommand.__vijetWrapped) {
    const originalExecCommand = document.execCommand.bind(document);
    const wrappedExecCommand = (command, showUi, value) => {
      const normalizedCommand = String(command || '').toLowerCase();
      if (normalizedCommand === 'copy' || normalizedCommand === 'cut') {
        console.info(prefix, `document.execCommand("${normalizedCommand}") called`, {
          activeElement: describeNode(document.activeElement),
          selection: String(getSelection?.() || '').slice(0, 120)
        });
      }

      try {
        const result = originalExecCommand(command, showUi, value);
        if (normalizedCommand === 'copy' || normalizedCommand === 'cut') {
          console.info(prefix, `document.execCommand("${normalizedCommand}") result:`, result);
        }
        return result;
      } catch (error) {
        console.error(prefix, `document.execCommand("${normalizedCommand}") failed:`, error?.name, error?.message);
        throw error;
      }
    };

    wrappedExecCommand.__vijetWrapped = true;
    document.execCommand = wrappedExecCommand;
  }

  return { ok: true, installed: true };
}

function setBackgroundInPage(backgroundColor, backgroundOpacity) {
  const styleId = 'vijet-background-style';
  document.getElementById(styleId)?.remove();

  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    html,
    body {
      background-color: ${backgroundColor} !important;
    }

    body::before {
      position: fixed;
      z-index: -1;
      inset: 0;
      background-color: ${backgroundColor};
      content: "";
      opacity: ${backgroundOpacity};
      pointer-events: none;
    }
  `;
  document.documentElement.append(style);

  return { ok: true };
}

function getFormStateInPage() {
  function cssEscape(value) {
    if (window.CSS?.escape) {
      return CSS.escape(value);
    }
    return String(value).replace(/["\\#.:,[\]>+~*|=]/g, '\\$&');
  }

  function getSelector(element) {
    if (!element || element.nodeType !== Node.ELEMENT_NODE) {
      return '';
    }

    if (element.id) {
      return `#${cssEscape(element.id)}`;
    }

    if (element.name) {
      const tag = element.localName.toLowerCase();
      const selector = `${tag}[name="${String(element.name).replace(/["\\]/g, '\\$&')}"]`;
      try {
        if (document.querySelectorAll(selector).length === 1) {
          return selector;
        }
      } catch {
        // Fall back to a structural selector below.
      }
    }

    const parts = [];
    let current = element;

    while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.body) {
      let part = current.localName.toLowerCase();
      const stableClasses = Array.from(current.classList)
        .filter((className) => !/^(active|selected|hover|focus|open)$/i.test(className))
        .slice(0, 2);

      if (stableClasses.length) {
        part += `.${stableClasses.map(cssEscape).join('.')}`;
      }

      const parent = current.parentElement;
      if (parent) {
        const sameTagSiblings = Array.from(parent.children).filter((child) => child.localName === current.localName);
        if (sameTagSiblings.length > 1) {
          part += `:nth-of-type(${sameTagSiblings.indexOf(current) + 1})`;
        }
      }

      parts.unshift(part);
      const candidate = parts.join(' > ');
      try {
        if (document.querySelectorAll(candidate).length === 1) {
          return candidate;
        }
      } catch {
        // Keep walking upward until a valid unique selector appears.
      }

      current = parent;
    }

    return parts.join(' > ');
  }

  const skippedTypes = new Set(['button', 'file', 'hidden', 'image', 'password', 'reset', 'submit']);

  return Array.from(document.querySelectorAll('input, textarea, select'))
    .filter((control) => !control.disabled && !control.readOnly)
    .map((control) => {
      const selector = getSelector(control);
      if (!selector) {
        return null;
      }

      const tag = control.localName.toLowerCase();
      const type = tag === 'input' ? String(control.type || 'text').toLowerCase() : tag;
      if (skippedTypes.has(type)) {
        return null;
      }

      if (type === 'checkbox' || type === 'radio') {
        return {
          selector,
          kind: type,
          checked: Boolean(control.checked)
        };
      }

      if (tag === 'select' && control.multiple) {
        return {
          selector,
          kind: 'select-multiple',
          values: Array.from(control.selectedOptions).map((option) => option.value)
        };
      }

      return {
        selector,
        kind: 'value',
        type,
        value: String(control.value || '')
      };
    })
    .filter(Boolean)
    .slice(0, 80);
}

function restoreFormStateInPage(formState) {
  if (!Array.isArray(formState) || formState.length === 0) {
    return { ok: true, restored: 0 };
  }

  let restored = 0;
  const events = ['input', 'change', 'keyup'];

  for (const entry of formState) {
    let control = null;
    try {
      control = document.querySelector(entry.selector);
    } catch {
      continue;
    }

    if (!control || control.disabled || control.readOnly) {
      continue;
    }

    if (entry.kind === 'checkbox' || entry.kind === 'radio') {
      control.checked = Boolean(entry.checked);
    } else if (entry.kind === 'select-multiple' && Array.isArray(entry.values)) {
      const selected = new Set(entry.values);
      Array.from(control.options || []).forEach((option) => {
        option.selected = selected.has(option.value);
      });
    } else if ('value' in control) {
      control.value = String(entry.value ?? '');
    } else {
      continue;
    }

    for (const eventName of events) {
      control.dispatchEvent(new Event(eventName, { bubbles: true }));
    }
    restored += 1;
  }

  return { ok: true, restored };
}

function pickElementInPage() {
  return new Promise((resolve) => {
    const overlay = document.createElement('div');
    overlay.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      pointer-events: none;
      border: 2px solid #f59e0b;
      background: rgba(245, 158, 11, 0.12);
      box-shadow: 0 0 0 99999px rgba(0, 0, 0, 0.08);
      display: none;
    `;

    const previousCursor = document.documentElement.style.cursor;
    document.documentElement.style.cursor = 'crosshair';
    document.documentElement.append(overlay);

    function cssEscape(value) {
      if (window.CSS?.escape) {
        return CSS.escape(value);
      }
      return String(value).replace(/["\\#.:,[\]>+~*|=]/g, '\\$&');
    }

    function getSelector(element) {
      if (!element || element.nodeType !== Node.ELEMENT_NODE) {
        return '';
      }

      if (element.id) {
        return `#${cssEscape(element.id)}`;
      }

      const parts = [];
      let current = element;

      while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.body) {
        let part = current.localName.toLowerCase();
        const stableClasses = Array.from(current.classList)
          .filter((className) => !/^(active|selected|hover|focus|open)$/i.test(className))
          .slice(0, 3);

        if (stableClasses.length) {
          part += `.${stableClasses.map(cssEscape).join('.')}`;
        }

        const parent = current.parentElement;
        if (parent) {
          const sameTagSiblings = Array.from(parent.children).filter((child) => child.localName === current.localName);
          if (sameTagSiblings.length > 1) {
            part += `:nth-of-type(${sameTagSiblings.indexOf(current) + 1})`;
          }
        }

        parts.unshift(part);
        const candidate = parts.join(' > ');
        try {
          if (document.querySelectorAll(candidate).length === 1) {
            return candidate;
          }
        } catch {
          // Keep walking upward until the selector becomes valid and unique.
        }

        current = parent;
      }

      return parts.join(' > ');
    }

    function moveOverlay(event) {
      const rect = event.target.getBoundingClientRect();
      overlay.style.display = 'block';
      overlay.style.left = `${rect.left}px`;
      overlay.style.top = `${rect.top}px`;
      overlay.style.width = `${rect.width}px`;
      overlay.style.height = `${rect.height}px`;
    }

    function cleanup() {
      document.removeEventListener('mousemove', moveOverlay, true);
      document.removeEventListener('click', chooseElement, true);
      document.removeEventListener('keydown', cancel, true);
      document.documentElement.style.cursor = previousCursor;
      overlay.remove();
    }

    function chooseElement(event) {
      event.preventDefault();
      event.stopPropagation();
      const selector = getSelector(event.target);
      cleanup();
      resolve(selector);
    }

    function cancel(event) {
      if (event.key !== 'Escape') {
        return;
      }

      event.preventDefault();
      cleanup();
      resolve('');
    }

    document.addEventListener('mousemove', moveOverlay, true);
    document.addEventListener('click', chooseElement, true);
    document.addEventListener('keydown', cancel, true);
  });
}

function removeElementInPage(selectors) {
  return new Promise((resolve) => {
    const selectorList = Array.isArray(selectors) ? selectors.filter(Boolean) : [];
    if (!selectorList.length) {
      resolve({ selector: '', reason: 'empty' });
      return;
    }

    const overlay = document.createElement('div');
    overlay.style.cssText = `
      position: fixed;
      z-index: 2147483647;
      pointer-events: none;
      border: 2px solid #b42318;
      background: rgba(180, 35, 24, 0.14);
      box-shadow: 0 0 0 99999px rgba(0, 0, 0, 0.08);
      display: none;
    `;

    const style = document.createElement('style');
    style.textContent = `
      [data-vijet-remove-target] {
        outline: 2px solid #b42318 !important;
        outline-offset: 2px !important;
        cursor: not-allowed !important;
      }
    `;

    const targets = [];
    selectorList.forEach((selector, index) => {
      try {
        const target = document.querySelector(selector);
        if (target) {
          target.setAttribute('data-vijet-remove-target', String(index));
          targets.push({ selector, target, index });
        }
      } catch {
        // Invalid selectors are ignored in remove-pick mode.
      }
    });

    if (!targets.length) {
      resolve({ selector: '', reason: 'not-found' });
      return;
    }

    const previousCursor = document.documentElement.style.cursor;
    document.documentElement.style.cursor = 'not-allowed';
    document.documentElement.append(style, overlay);

    function findMatchedTarget(rawTarget) {
      return targets.find(({ target }) => target === rawTarget || target.contains(rawTarget));
    }

    function moveOverlay(event) {
      const matched = findMatchedTarget(event.target);
      if (!matched) {
        overlay.style.display = 'none';
        return;
      }

      const rect = matched.target.getBoundingClientRect();
      overlay.style.display = 'block';
      overlay.style.left = `${rect.left}px`;
      overlay.style.top = `${rect.top}px`;
      overlay.style.width = `${rect.width}px`;
      overlay.style.height = `${rect.height}px`;
    }

    function cleanup() {
      document.removeEventListener('mousemove', moveOverlay, true);
      document.removeEventListener('click', chooseElement, true);
      document.removeEventListener('keydown', cancel, true);
      document.documentElement.style.cursor = previousCursor;
      targets.forEach(({ target }) => target.removeAttribute('data-vijet-remove-target'));
      overlay.remove();
      style.remove();
    }

    function chooseElement(event) {
      event.preventDefault();
      event.stopPropagation();
      const matched = findMatchedTarget(event.target);
      cleanup();
      resolve(matched ? { selector: matched.selector, index: matched.index } : { selector: '', reason: 'miss' });
    }

    function cancel(event) {
      if (event.key !== 'Escape') {
        return;
      }

      event.preventDefault();
      cleanup();
      resolve({ selector: '', reason: 'cancel' });
    }

    document.addEventListener('mousemove', moveOverlay, true);
    document.addEventListener('click', chooseElement, true);
    document.addEventListener('keydown', cancel, true);
  });
}

function getSelectedElementMetricsInPage(selectors) {
  const selectorList = Array.isArray(selectors) ? selectors.filter(Boolean) : [];
  const rects = [];

  for (const selector of selectorList) {
    try {
      const target = document.querySelector(selector);
      if (!target) {
        continue;
      }

      const rect = target.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        rects.push({
          left: rect.left,
          top: rect.top,
          right: rect.right,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height
        });
      }
    } catch {
      // Invalid selectors are ignored for autoscale.
    }
  }

  if (!rects.length) {
    return { ok: false, message: 'Элементы не найдены' };
  }

  const left = Math.min(...rects.map((rect) => rect.left));
  const top = Math.min(...rects.map((rect) => rect.top));
  const right = Math.max(...rects.map((rect) => rect.right));
  const bottom = Math.max(...rects.map((rect) => rect.bottom));

  return {
    ok: true,
    count: rects.length,
    width: Math.ceil(right - left),
    height: Math.ceil(bottom - top),
    left: Math.floor(left + window.scrollX),
    top: Math.floor(top + window.scrollY)
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function setLoadingError(message) {
  loadError.hidden = !message;
  loadError.textContent = message || '';
}

function setEditingVisual(isEditing) {
  document.body.classList.toggle('widget-editing', isEditing);
  applyScalingGuard();
}

function isSettingsMode() {
  return document.body.classList.contains('widget-editing');
}

function enterSettingsMode() {
  if (settingsPanel) {
    settingsPanel.hidden = true;
  }
  setEditingVisual(true);
  window.vijet.setWidgetEditing(true);
  applyScrollbarMode();
}

function hideSettingsPanel() {
  if (settingsPanel) {
    settingsPanel.hidden = true;
  }
  setEditingVisual(false);
  window.vijet.setWidgetEditing(false);
  applyScrollbarMode();
}

function openExternalSettings() {
  enterSettingsMode();
  window.vijet.openWidgetSettings(widget.id);
}

function showSettingsPanel() {
  openExternalSettings();
}

function toggleSettingsPanel() {
  openExternalSettings();
}

function dragPoint(event) {
  return {
    screenX: event.screenX,
    screenY: event.screenY
  };
}

function attachWidgetDragging() {
  dragZones.forEach((zone) => {
    zone.addEventListener('pointerdown', async (event) => {
      if (!document.body.classList.contains('widget-editing') || event.button !== 0) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      isDraggingWidget = true;
      zone.setPointerCapture(event.pointerId);
      await window.vijet.beginWidgetDrag(dragPoint(event));
    });

    zone.addEventListener('pointermove', (event) => {
      if (!isDraggingWidget) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      window.vijet.dragWidget(dragPoint(event));
    });

    function finishDrag(event) {
      if (!isDraggingWidget) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      isDraggingWidget = false;
      window.vijet.endWidgetDrag();
    }

    zone.addEventListener('pointerup', finishDrag);
    zone.addEventListener('pointercancel', finishDrag);
    zone.addEventListener('lostpointercapture', () => {
      if (!isDraggingWidget) {
        return;
      }

      isDraggingWidget = false;
      window.vijet.endWidgetDrag();
    });
  });
}

function renderMeta() {
  if (!widget) {
    return;
  }

  if (widgetTitle) {
    widgetTitle.textContent = widget.name;
  }
  widgetNameBadge.textContent = widget.name;
  widgetNameBadge.title = `Открыть сайт в браузере: ${widget.name}`;
  if (zoomLabel) {
    zoomLabel.textContent = `${widget.zoom}%`;
  }
  if (zoomRange) {
    zoomRange.value = widget.zoom;
  }
  if (zoomOutput) {
    zoomOutput.textContent = `${widget.zoom}%`;
  }
  if (saveScrollToggle) {
    saveScrollToggle.checked = Boolean(widget.saveScroll);
  }
  if (alwaysOnTopToggle) {
    alwaysOnTopToggle.checked = Boolean(widget.alwaysOnTop);
  }
  if (alwaysOnBottomToggle) {
    alwaysOnBottomToggle.checked = Boolean(widget.alwaysOnBottom);
  }
  if (isolateElementToggle) {
    isolateElementToggle.checked = Boolean(widget.isolateElement);
  }
  renderElementSelectors();
  if (opacityRange) {
    opacityRange.value = widget.opacity;
  }
  if (backgroundColorInput) {
    backgroundColorInput.value = widget.backgroundColor || '#ffffff';
  }
  if (backgroundOpacityRange) {
    backgroundOpacityRange.value = widget.backgroundOpacity ?? 1;
  }
  applyWidgetBackground();
  if (infoUrl) {
    infoUrl.textContent = getStartUrl();
  }
  if (infoSize) {
    infoSize.textContent = `${widget.width}×${widget.height}`;
  }
  document.title = `ViJet - ${widget.name}`;
}

function getElementSelectors() {
  if (Array.isArray(widget?.elementSelectors)) {
    return widget.elementSelectors;
  }
  return widget?.elementSelector ? [widget.elementSelector] : [];
}

function setElementStatus(message) {
  if (elementStatus) {
    elementStatus.textContent = message;
  }
}

function renderElementSelectors() {
  if (!elementSelectorsList) {
    return;
  }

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

function hexToRgbParts(hex) {
  const normalized = /^#[0-9a-fA-F]{6}$/.test(hex) ? hex : '#ffffff';
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16)
  ];
}

function applyWidgetBackground() {
  const color = widget?.backgroundColor || '#ffffff';
  const alpha = widget?.backgroundOpacity ?? 1;
  const [r, g, b] = hexToRgbParts(color);
  document.body.style.backgroundColor = `rgba(${r}, ${g}, ${b}, ${alpha})`;
  siteView.style.backgroundColor = `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function applyZoom() {
  if (!widget || !siteView.setZoomFactor) {
    return;
  }

  try {
    siteView.setZoomFactor(widget.zoom / 100);
  } catch (error) {
    console.warn(`Zoom failed: ${error.message}`);
  }
}

async function applyElementMode() {
  if (!widget || !siteView.executeJavaScript) {
    return;
  }

  try {
    const result = await siteView.executeJavaScript(
      `(${applyElementModeInPage.toString()})(${JSON.stringify(getElementSelectors())}, ${JSON.stringify(widget.isolateElement)});`
    );

    const selectors = getElementSelectors();
    if (!selectors.length || !widget.isolateElement) {
      setElementStatus('');
    } else if (result?.ok) {
      setElementStatus(`Найдено элементов: ${result.found || selectors.length}`);
    } else {
      setElementStatus(result?.message || 'Не удалось применить селектор');
    }
  } catch (error) {
    setElementStatus(`Не удалось применить селектор: ${error.message}`);
  }
}

async function applyScrollbarMode() {
  if (!siteView.executeJavaScript) {
    return;
  }

  const hideScrollbars = !document.body.classList.contains('widget-editing');

  try {
    await siteView.executeJavaScript(`(${setScrollbarModeInPage.toString()})(${JSON.stringify(hideScrollbars)});`);
  } catch (error) {
    console.warn(`Scrollbar mode failed: ${error.message}`);
  }
}

async function applyScalingGuard() {
  if (!siteView.executeJavaScript) {
    return;
  }

  const isScalingAllowed = isSettingsMode();

  try {
    await siteView.executeJavaScript(`(${setScalingGuardInPage.toString()})(${JSON.stringify(isScalingAllowed)});`);
  } catch (error) {
    console.warn(`Scaling guard failed: ${error.message}`);
  }
}

async function applyPageBackground() {
  if (!siteView.executeJavaScript || !widget) {
    return;
  }

  try {
    await siteView.executeJavaScript(
      `(${setBackgroundInPage.toString()})(${JSON.stringify(widget.backgroundColor || '#ffffff')}, ${JSON.stringify(widget.backgroundOpacity ?? 1)});`
    );
  } catch (error) {
    console.warn(`Background apply failed: ${error.message}`);
  }
}

async function restoreFormState() {
  if (!widget?.formState?.length || !siteView.executeJavaScript || !isPrimaryWidgetPage()) {
    return;
  }

  try {
    await siteView.executeJavaScript(`(${restoreFormStateInPage.toString()})(${JSON.stringify(widget.formState)});`);
  } catch (error) {
    console.warn(`Form state restore failed: ${error.message}`);
  }
}

function restorePageStateSoon() {
  restoreFormState();
  restoreScroll();

  setTimeout(() => {
    restoreFormState();
    restoreScroll();
  }, 1200);
}

async function restoreScroll() {
  if (!widget || !widget.saveScroll) {
    return;
  }

  clearTimeout(restoreTimer);
  restoreTimer = setTimeout(async () => {
    try {
      await siteView.executeJavaScript(`window.scrollTo(${widget.scrollX || 0}, ${widget.scrollY || 0}); true;`);
    } catch (error) {
      console.warn(`Scroll restore failed: ${error.message}`);
    }
  }, 350);
}

async function readScrollPosition() {
  if (!widget || !widget.saveScroll || !siteView.executeJavaScript) {
    return null;
  }

  try {
    return await siteView.executeJavaScript(`(() => {
      const doc = document.scrollingElement || document.documentElement || document.body;
      return {
        scrollX: Math.round(window.scrollX || doc.scrollLeft || 0),
        scrollY: Math.round(window.scrollY || doc.scrollTop || 0)
      };
    })();`);
  } catch {
    return null;
  }
}

async function readFormState() {
  if (!siteView.executeJavaScript || !isPrimaryWidgetPage()) {
    return [];
  }

  try {
    return await siteView.executeJavaScript(`(${getFormStateInPage.toString()})();`);
  } catch {
    return [];
  }
}

function startScrollPolling() {
  clearInterval(scrollTimer);
  scrollTimer = setInterval(async () => {
    if (!pageReady) {
      return;
    }

    const [position, formState] = await Promise.all([readScrollPosition(), readFormState()]);
    if (!widget) {
      return;
    }

    const patch = {};
    if (position && (position.scrollX !== widget.scrollX || position.scrollY !== widget.scrollY)) {
      Object.assign(patch, position);
    }

    const nextFormState = Array.isArray(formState) ? formState : [];
    if (JSON.stringify(nextFormState) !== JSON.stringify(widget.formState || [])) {
      patch.formState = nextFormState;
    }

    if (Object.keys(patch).length) {
      widget = { ...widget, ...patch };
      await window.vijet.updateWidget(widget.id, patch);
    }
  }, 2000);
}

function stopScrollPolling() {
  clearInterval(scrollTimer);
  scrollTimer = null;
}

async function patchWidget(patch) {
  widget = await window.vijet.updateWidget(widget.id, patch);
  renderMeta();
  applyZoom();
  applyWidgetBackground();
  await applyPageBackground();
  await applyElementMode();
}

async function addElementSelector(selector) {
  const nextSelector = String(selector || elementSelectorInput?.value || '').trim();
  if (!nextSelector) {
    return;
  }

  const selectors = Array.from(new Set([...getElementSelectors(), nextSelector]));
  if (elementSelectorInput) {
    elementSelectorInput.value = '';
  }
  await patchWidget({
    elementSelectors: selectors,
    isolateElement: true
  });
}

async function removeElementSelector(index) {
  const selectors = getElementSelectors().filter((_selector, selectorIndex) => selectorIndex !== index);
  await patchWidget({
    elementSelectors: selectors,
    isolateElement: selectors.length ? widget.isolateElement : false
  });
}

async function setZoom(nextZoom) {
  if (!isSettingsMode()) {
    return;
  }

  const zoom = clamp(Math.round(nextZoom / 10) * 10, 50, 200);
  await patchWidget({ zoom });
}

async function autoScaleToElements(options = {}) {
  if (!isSettingsMode()) {
    return;
  }

  const showPanel = options.showPanel ?? true;
  const selectors = getElementSelectors();

    if (!selectors.length) {
      if (showPanel) {
        showSettingsPanel();
        setElementStatus('Нет выбранных элементов для автоскейлинга');
      }
      return;
    }

  try {
    await applyElementMode();
    const metrics = await siteView.executeJavaScript(
      `(${getSelectedElementMetricsInPage.toString()})(${JSON.stringify(selectors)});`
    );

    if (!metrics?.ok || !metrics.width || !metrics.height) {
      if (showPanel) {
        setElementStatus(metrics?.message || 'Не удалось измерить выбранные элементы');
      }
      return;
    }

    const viewportPadding = 16;
    const availableWidth = Math.max(120, window.innerWidth - viewportPadding);
    const availableHeight = Math.max(120, window.innerHeight - viewportPadding);
    const widthScale = availableWidth / metrics.width;
    const heightScale = availableHeight / metrics.height;
    const targetZoom = clamp(Math.floor(Math.min(widthScale, heightScale) * 100 / 10) * 10, 50, 200);

    await patchWidget({
      zoom: targetZoom,
      scrollX: metrics.left,
      scrollY: metrics.top
    });

    setTimeout(() => {
      restoreScroll();
    }, 120);

    if (showPanel) {
      setElementStatus(`Автоскейл: ${targetZoom}%`);
    }
  } catch (error) {
    if (showPanel) {
      setElementStatus(`Не удалось выполнить автоскейлинг: ${error.message}`);
    }
  }
}

async function removeElementByPick(options = {}) {
  const showPanel = options.showPanel ?? true;
  const selectors = getElementSelectors();

  if (!selectors.length) {
    if (showPanel) {
      showSettingsPanel();
      setElementStatus('Нет выбранных элементов для удаления');
    }
    return;
  }

  if (showPanel) {
    showSettingsPanel();
    setElementStatus('Кликните по выбранному элементу для удаления');
  } else {
    setEditingVisual(true);
    window.vijet.setWidgetEditing(true);
  }

  try {
    const result = await siteView.executeJavaScript(`(${removeElementInPage.toString()})(${JSON.stringify(selectors)});`);
    if (!result?.selector && showPanel) {
      setElementStatus(result?.reason === 'cancel' ? 'Удаление отменено' : 'Элемент не выбран');
      return;
    }

    const removeIndex = Number.isInteger(result.index)
      ? result.index
      : selectors.indexOf(result.selector);
    if (removeIndex >= 0) {
      await removeElementSelector(removeIndex);
      if (showPanel) {
        setElementStatus('Элемент удален');
      }
    }
  } catch (error) {
    if (showPanel) {
      setElementStatus(`Не удалось удалить элемент: ${error.message}`);
    }
  }
}

async function pickElement(options = {}) {
  const showPanel = options.showPanel ?? true;
  if (showPanel) {
    showSettingsPanel();
    setElementStatus('Кликните по элементу на странице');
  } else {
    setEditingVisual(true);
    window.vijet.setWidgetEditing(true);
  }

  try {
    const selector = await siteView.executeJavaScript(`(${pickElementInPage.toString()})();`);
    if (!selector) {
      if (showPanel) {
        setElementStatus('Выбор отменен');
      }
      return;
    }

    await patchWidget({
      elementSelectors: Array.from(new Set([...getElementSelectors(), selector])),
      isolateElement: true
    });
  } catch (error) {
    if (showPanel) {
      setElementStatus(`Не удалось выбрать элемент: ${error.message}`);
    }
  }
}

async function resetView() {
  try {
    await siteView.executeJavaScript('window.scrollTo(0, 0); true;');
  } catch {
    // The page can reject injected JavaScript; the saved state is still reset.
  }
  await patchWidget({ zoom: 100, scrollX: 0, scrollY: 0 });
}

async function diagnoseClipboard() {
  try {
    const result = await siteView.executeJavaScript(`(${installClipboardDiagnosticsInPage.toString()})();`);
    console.info('[ViJet clipboard]', result?.installed ? 'diagnostics installed' : 'diagnostics already active');
  } catch (error) {
    console.error(`[ViJet clipboard] diagnostics install failed: ${error.message}`);
  }

  try {
    siteView.openDevTools();
  } catch (error) {
    console.error(`[ViJet clipboard] unable to open DevTools: ${error.message}`);
  }
}

function attachWebviewEvents() {
  siteView.addEventListener('new-window', (event) => {
    event.preventDefault();
    if (event.url && /^https?:\/\//i.test(event.url)) {
      if (isExternalAuthUrl(event.url)) {
        openAuthWindow(event.url);
        return;
      }
      siteView.src = event.url;
    }
  });

  siteView.addEventListener('will-navigate', (event) => {
    if (isExternalAuthUrl(event.url)) {
      event.preventDefault();
      openAuthWindow(event.url);
    }
  });

  siteView.addEventListener('did-start-loading', () => {
    pageReady = false;
  });

  siteView.addEventListener('dom-ready', () => {
    pageReady = true;
    setLoadingError('');
    applyZoom();
    applyWidgetBackground();
    applyPageBackground();
    applyElementMode();
    applyScrollbarMode();
    applyScalingGuard();
    restorePageStateSoon();
  });

  siteView.addEventListener('did-finish-load', () => {
    pageReady = true;
    setLoadingError('');
    applyWidgetBackground();
    applyPageBackground();
    applyElementMode();
    applyScrollbarMode();
    applyScalingGuard();
    restorePageStateSoon();
  });

  siteView.addEventListener('did-navigate', (event) => {
    if (isExternalAuthUrl(event.url)) {
      openAuthWindow(event.url);
      return;
    }
    saveCurrentUrl(event.url);
  });

  siteView.addEventListener('did-navigate-in-page', (event) => {
    if (isExternalAuthUrl(event.url)) {
      openAuthWindow(event.url);
      return;
    }
    saveCurrentUrl(event.url);
  });

  siteView.addEventListener('did-fail-load', (event) => {
    const isCancelled = event.errorCode === -3;
    const isSubframeFailure = event.isMainFrame === false;

    if (isCancelled || isSubframeFailure) {
      return;
    }

    setLoadingError(`Не удалось загрузить страницу: ${event.errorDescription}`);
  });

  siteView.addEventListener('page-title-updated', (event) => {
    if (!widget?.name && event.title && widgetTitle) {
      widgetTitle.textContent = event.title;
    }
  });

  siteView.addEventListener('console-message', (event) => {
    const message = event.message || '';
    if (message.includes('[ViJet clipboard]')) {
      console.log(message);
    }
  });
}

async function init() {
  if (!widgetId) {
    throw new Error('Не указан идентификатор виджета');
  }

  widget = await window.vijet.getWidget(widgetId);
  siteView.setAttribute('partition', getWidgetPartition(widget.id));
  siteView.setAttribute('useragent', getBrowserLikeUserAgent());
  attachWebviewEvents();
  renderMeta();
  siteView.src = getStartUrl();
  startScrollPolling();

  window.vijet.onWidgetUpdated((updated) => {
    if (updated.id !== widgetId) {
      return;
    }
    const urlChanged = widget.url !== updated.url;
    widget = updated;
    renderMeta();
    applyZoom();
    applyWidgetBackground();
    applyPageBackground();
    applyElementMode();
    if (urlChanged) {
      siteView.src = getStartUrl();
    }
  });

  window.vijet.onWidgetCommand(async ({ command, payload }) => {
    if (command === 'reload') {
      siteView.reload();
    } else if (command === 'navigate' && payload?.url) {
      siteView.src = payload.url;
    } else if (command === 'pick-element') {
      await pickElement({ showPanel: false });
    } else if (command === 'remove-element') {
      await removeElementByPick({ showPanel: false });
    } else if (command === 'auto-scale-elements') {
      await autoScaleToElements({ showPanel: false });
    } else if (command === 'reset-view') {
      await resetView();
    } else if (command === 'diagnose-clipboard') {
      await diagnoseClipboard();
    } else if (command === 'set-zoom') {
      await setZoom(Number(payload?.zoom));
    } else if (command === 'minimize') {
      await window.vijet.minimizeWidget();
    } else if (command === 'close-settings') {
      setEditingVisual(false);
    }
  });

  window.vijet.onExternalSettingsOpened(() => {
    if (settingsPanel) {
      settingsPanel.hidden = true;
    }
    setEditingVisual(true);
    applyScrollbarMode();
  });

  window.vijet.onExternalSettingsClosed(() => {
    if (settingsPanel) {
      settingsPanel.hidden = true;
    }
    setEditingVisual(false);
    applyScrollbarMode();
  });
}

async function saveCurrentUrl(url) {
  if (!widget || !url || !/^https?:\/\//i.test(url) || isExternalAuthUrl(url) || url === widget.currentUrl) {
    return;
  }

  widget = { ...widget, currentUrl: url };
  await window.vijet.updateWidget(widget.id, { currentUrl: url });
}

openExternalButton?.addEventListener('click', () => window.vijet.openExternal(getStartUrl()));
widgetNameBadge?.addEventListener('click', () => window.vijet.openExternal(getStartUrl()));
reloadButton?.addEventListener('click', () => siteView.reload());
pickElementButton?.addEventListener('click', pickElement);
removeElementButton?.addEventListener('click', removeElementByPick);
autoScaleElementButton?.addEventListener('click', autoScaleToElements);
zoomOutButton?.addEventListener('click', () => setZoom(widget.zoom - 10));
zoomInButton?.addEventListener('click', () => setZoom(widget.zoom + 10));
closeSettingsPanelButton?.addEventListener('click', hideSettingsPanel);
minimizeButton?.addEventListener('click', () => window.vijet.minimizeWidget());
closeButton?.addEventListener('click', () => window.vijet.hideWidget(widget.id));
zoomRange?.addEventListener('input', () => setZoom(Number(zoomRange.value)));
saveScrollToggle?.addEventListener('change', async () => {
  await patchWidget({ saveScroll: saveScrollToggle.checked });
  if (widget.saveScroll) {
    startScrollPolling();
  } else {
    stopScrollPolling();
  }
});
alwaysOnTopToggle?.addEventListener('change', () => {
  patchWidget({
    alwaysOnTop: alwaysOnTopToggle.checked,
    alwaysOnBottom: alwaysOnTopToggle.checked ? false : widget.alwaysOnBottom
  });
});
alwaysOnBottomToggle?.addEventListener('change', () => {
  patchWidget({
    alwaysOnBottom: alwaysOnBottomToggle.checked,
    alwaysOnTop: alwaysOnBottomToggle.checked ? false : widget.alwaysOnTop
  });
});
isolateElementToggle?.addEventListener('change', () => {
  patchWidget({ isolateElement: isolateElementToggle.checked });
});
elementSelectorInput?.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    addElementSelector();
  }
});
addElementSelectorButton?.addEventListener('click', () => addElementSelector());
opacityRange?.addEventListener('input', () => patchWidget({ opacity: Number(opacityRange.value) }));
backgroundColorInput?.addEventListener('input', () => patchWidget({ backgroundColor: backgroundColorInput.value }));
backgroundOpacityRange?.addEventListener('input', () => patchWidget({ backgroundOpacity: Number(backgroundOpacityRange.value) }));
resetViewButton?.addEventListener('click', resetView);
window.addEventListener('resize', renderMeta);
window.addEventListener('keydown', (event) => {
  const key = String(event.key || '').toLowerCase();
  const isZoomShortcut = (event.ctrlKey || event.metaKey) && ['+', '-', '=', '_', '0'].includes(key);
  if (!isSettingsMode() && isZoomShortcut) {
    event.preventDefault();
    event.stopImmediatePropagation();
    applyZoom();
    return;
  }

  if (event.key === 'Escape') {
    window.vijet.closeWidgetSettings(widget.id);
    hideSettingsPanel();
  }
});
window.addEventListener('wheel', (event) => {
  if (isSettingsMode() || !event.ctrlKey) {
    return;
  }

  event.preventDefault();
  event.stopImmediatePropagation();
  applyZoom();
}, { capture: true, passive: false });
document.addEventListener('pointerdown', (event) => {
  if (
    !settingsPanel ||
    settingsPanel.hidden ||
    settingsPanel.contains(event.target) ||
    event.target.closest('.desktop-drag-zone')
  ) {
    return;
  }

  hideSettingsPanel();
});
attachWidgetDragging();
window.addEventListener('beforeunload', async () => {
  const [position, formState] = await Promise.all([readScrollPosition(), readFormState()]);
  const patch = {};

  if (position) {
    Object.assign(patch, position);
  }
  if (Array.isArray(formState)) {
    patch.formState = formState;
  }

  if (Object.keys(patch).length) {
    await window.vijet.updateWidget(widget.id, patch);
  }
});

init().catch((error) => {
  document.body.innerHTML = `<main class="fatal-error">${error.message}</main>`;
});
