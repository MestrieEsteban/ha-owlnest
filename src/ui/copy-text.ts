/** Copie un texte, même là où le presse-papiers est interdit (Home Assistant en http). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* on passe par la sélection */ }
  const area = document.createElement('textarea');
  area.style.cssText = 'position:fixed;left:-999px;top:0;opacity:0;';
  area.value = text;
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* rien d'autre à tenter */ }
  area.remove();
  return ok;
}
