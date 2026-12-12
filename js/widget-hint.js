// Einmal fragen, ob ein Widget auf den Homebildschirm soll: neue Nutzer in der Einführung, bisherige direkt nach „Neu in …“.
// Android legt es mit einem Tipp hin; iPhone/iPad erlauben das Apps nicht → kurze Anleitung.
import { settings, setSetting } from './settings.js';
import { h, updateInert, toast } from './ui.js';
import { t } from './i18n.js';
import { isNative, isAndroid, pinWidget } from './native.js';

// Vorschau: Bildschirmfoto des echten Widgets „Schnellaktionen“
export const widgetPreview = () => h('img', { class: 'wh-widget', src: 'icons/widget-preview.png', alt: '', width: 680, height: 311 });
export const widgetSteps = () => h('ol', { class: 'whatsnew wh-steps' }, (isAndroid()
  ? ['Startbildschirm lange drücken', '„Widgets“ antippen', '2nd Brain suchen und Widget hinziehen']
  : ['Homebildschirm lange drücken', 'Oben links auf + tippen', '2nd Brain suchen und Widget hinzufügen']).map(x => h('li', {}, t(x))));
// Widgets gibt es nur in der App auf iPhone, iPad und Android (nicht im Web, nicht auf dem Mac)
export const widgetsAvailable = () => isNative() && !document.documentElement.classList.contains('mac');

export function showWidgetHint() {
  if (!widgetsAvailable() || settings().widgetAsked) return;
  setSetting('widgetAsked', true);
  const android = isAndroid();
  const close = () => { box.remove(); document.removeEventListener('keydown', onKey, true); updateInert(); };
  const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const steps = widgetSteps();
  const ok = h('button', { type: 'button', class: 'confirm-ok whatsnew-ok', onclick: async () => {
    if (!android) return close();
    if (await pinWidget()) { close(); toast(t('Widget wird hinzugefügt')); }
    else { steps.hidden = false; ok.textContent = t('OK'); ok.onclick = close; } // Startbildschirm kann es nicht → Anleitung
  } }, android ? t('Widget hinzufügen') : t('OK'));
  if (android) steps.hidden = true;
  const box = h('div', { class: 'confirm', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'wh-t' },
    h('div', { class: 'confirm-card' },
      h('h2', { id: 'wh-t' }, t('Schneller zu 2nd Brain')),
      h('p', {}, t('Mit dem Widget auf dem Homebildschirm schreibst du mit einem Tipp – ohne die App zu suchen.')),
      widgetPreview(),
      steps,
      h('div', { class: 'confirm-actions' },
        h('button', { type: 'button', class: 'confirm-cancel', onclick: close }, t('Nicht jetzt')),
        ok)));
  document.addEventListener('keydown', onKey, true);
  document.activeElement?.blur();
  document.body.append(box);
  updateInert();
  ok.focus({ preventScroll: true });
}
