/**
 * « Explorer » : toutes les façons de regarder sa maison autrement, au même
 * endroit. Un seul bouton dans la barre d'outils, plutôt qu'un par idée.
 */
import { t, type StringKey } from '../i18n';
import { icon } from '../ui/icons';

export interface ExploreItem {
  id: string;
  icon: string;
  /** Couleur de sa vignette. */
  ink: string;
  title: StringKey;
  text: StringKey;
  /** En cours : un nouveau clic l'arrête. */
  on?: boolean;
  run: () => void;
}

export function exploreMenu(items: ExploreItem[], done: () => void): HTMLDivElement {
  const menu = document.createElement('div');
  menu.className = 'ow-surface ow-menu ow-explore';
  menu.setAttribute('role', 'menu');
  const title = document.createElement('div');
  title.className = 'ow-menu-title';
  title.textContent = t('exploreTitle');
  menu.append(title);
  for (const x of items) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ow-menu-item${x.on ? ' ow-on' : ''}`;
    b.dataset.explore = x.id;
    b.setAttribute('role', x.on === undefined ? 'menuitem' : 'menuitemcheckbox');
    if (x.on !== undefined) b.setAttribute('aria-checked', String(x.on));
    const tile = document.createElement('span');
    tile.className = 'ow-explore-tile';
    tile.style.setProperty('--ink', x.ink);
    tile.append(icon(x.icon, 19));
    const words = document.createElement('span'), name = document.createElement('strong'), hint = document.createElement('small');
    name.textContent = t(x.title);
    hint.textContent = t(x.text);
    words.append(name, hint);
    b.append(tile, words);
    b.addEventListener('click', (e) => { e.stopPropagation(); done(); x.run(); });
    menu.append(b);
  }
  return menu;
}
