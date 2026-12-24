/*
 * ISS Track (web): the button on the map that chooses how the Earth is drawn,
 * and the menu it opens. It sits on the map and not in the top bar because
 * full screen hides the bar.
 */
export const VIEWS = {
  flat: {
    name: 'Flat map',
    hint: 'The whole world at once',
    icon: '<rect x="2.5" y="6" width="19" height="12" rx="1"/><path d="M2.5 12h19M9 6v12M15 6v12"/>',
  },
  globe: {
    name: 'Globe',
    hint: 'The Earth and the orbit around it. Drag to turn.',
    icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18"/>',
  },
  place: {
    name: 'From your place',
    hint: 'Centered on you, with true directions and distances',
    icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/><circle cx="12" cy="12" r=".6"/>',
  },
  station: {
    name: 'From the station',
    hint: 'Looking straight down, out to the horizon',
    icon: '<path d="M4 4h4v5H4zM16 4h4v5h-4zM8 6.5h8M12 6.5v4M12 10.5L5 21M12 10.5L19 21M7 18c3 1.6 7 1.6 10 0"/>',
  },
};

// pick(kind) is called with the view someone chose. Returns show(kind),
// which marks the view the map is on.
export function createViewMenu(pick) {
  const button = document.getElementById('view-button');
  const menu = document.getElementById('view-menu');
  const name = document.getElementById('view-name');
  menu.innerHTML = Object.entries(VIEWS).map(([kind, view]) => (
    `<button role="menuitemradio" aria-checked="false" tabindex="-1" data-view="${kind}" title="${view.name.toUpperCase()}: ${view.hint}">`
    + `<svg viewBox="0 0 24 24" aria-hidden="true">${view.icon}</svg>`
    + `<span><b>${view.name}</b><small>${view.hint}</small></span>`
    + '<svg viewBox="0 0 24 24" class="view-check" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg></button>'
  )).join('');
  const rows = [...menu.querySelectorAll('button')];

  function open(yes) {
    menu.hidden = !yes;
    button.setAttribute('aria-expanded', String(yes));
    if (yes) (rows.find((row) => row.getAttribute('aria-checked') === 'true') || rows[0]).focus({ preventScroll: true });
  }

  button.addEventListener('click', () => open(menu.hidden));
  menu.addEventListener('click', (event) => {
    const row = event.target.closest('button[data-view]');
    if (!row) return;
    open(false);
    button.focus({ preventScroll: true });
    pick(row.dataset.view);
  });
  menu.addEventListener('keydown', (event) => {
    const at = rows.indexOf(document.activeElement);
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) rows[(at + step + rows.length) % rows.length].focus();
    else if (event.key === 'Home') rows[0].focus();
    else if (event.key === 'End') rows[rows.length - 1].focus();
    else if (event.key === 'Escape') {
      open(false);
      button.focus({ preventScroll: true });
    } else if (event.key === 'Tab') {
      open(false);
      return;
    } else return;
    event.preventDefault();
  });
  document.addEventListener('pointerdown', (event) => {
    if (!menu.hidden && !menu.contains(event.target) && !button.contains(event.target)) open(false);
  });

  return function show(kind) {
    name.textContent = VIEWS[kind].name;
    button.setAttribute('aria-label', `Map view: ${VIEWS[kind].name}`);
    for (const row of rows) row.setAttribute('aria-checked', String(row.dataset.view === kind));
  };
}
