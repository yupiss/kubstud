import { escape, icon } from './dashboard.js';
import { buildings, layers } from './campus-geometry.js';

const categories = { all: 'Все', study: 'Корпуса', food: 'Столовые', dorm: 'Общежития', sport: 'Спорт' };
const places = [
  { id: 'gl', code: 'ГЛ', name: 'Главный корпус', aliases: 'гук ректорат главный учебный корпус' },
  { id: 'gd', code: 'ГД', name: 'Гидромелиорация', aliases: 'гидромелиоративный гидромелиорации' },
  { id: 'zoo', code: 'ЗОО', name: 'Зоотехния', aliases: 'зоофак зооинженерный зоотехнии актовый зал библиотека' },
  { id: 'mh', code: 'МХ', name: 'Механизация', aliases: 'механизации' },
  { id: 'el', code: 'ЭЛ', name: 'Энергетика', aliases: 'энергетики электрификации' },
  { id: 'ek', code: 'ЭК', name: 'Экономический корпус', aliases: 'экономика экономического' },
  { id: 'zr', code: 'ЗР', name: 'Защита растений', aliases: 'защиты растений агрохимия' },
  { id: 'vm', code: 'ВМ', name: 'Ветеринарная медицина', aliases: 'ветфак ветеринарной медицины' },
  { id: 'zo', name: 'Заочное обучение', symbol: 'graduation-cap', aliases: 'заочный заочного' },
  { id: 'food', group: 'food', name: 'Комбинат студенческого питания', symbol: 'utensils', aliases: 'еда столовая ксп' },
  { id: 'canteen1', group: 'food', name: 'Столовая № 1 с буфетом' },
  { id: 'canteen2', group: 'food', name: 'Столовая № 2' },
  { id: 'sport', group: 'sport', name: 'Спорткомплекс', symbol: 'dumbbell', aliases: 'соц спортзал спортивный комплекс физкультура' },
  { id: 'pool', group: 'sport', name: 'Бассейн', symbol: 'waves', aliases: 'плавание' },
  ...Array.from({ length: 20 }, (_, i) => ({
    id: `d${i + 1}`, group: 'dorm', code: String(i + 1), name: `Общежитие № ${i + 1}`,
  })),
].map(place => ({ group: 'study', ...place }));

const normalize = value => value.toLowerCase().replaceAll('ё', 'е').replace(/[\s.№#()–—-]+/g, '');
const roomCodes = new Map(places.filter(p => p.group === 'study' && p.code).map(p => [normalize(p.code), p]));
roomCodes.set('гук', roomCodes.get('гл'));
roomCodes.set('соц', places.find(p => p.id === 'sport'));

export function findCampusPlaces(query = '', group = 'all') {
  const terms = query.split(/[,;]+/).map(normalize).filter(Boolean);
  const candidates = places.filter(p => group === 'all' || p.group === group);
  if (!terms.length) return candidates;
  const matches = new Set();
  for (const term of terms) {
    const code = term.replace(/^(?:аудитория|ауд)?\d+/, '').replace(/^корпус/, '');
    const room = roomCodes.get(code);
    if (room) {
      matches.add(room);
      continue;
    }
    const dorm = term.match(/^(?:общежити[еяй]|общага|общ|обш)(\d*)$/);
    const food = term.match(/^столов(?:ая|ые|ых)(\d*)$/);
    for (const p of candidates) {
      if (dorm ? p.group === 'dorm' && (!dorm[1] || p.code === dorm[1])
        : food ? p.group === 'food' && (!food[1] || p.id === `canteen${food[1]}`)
        : normalize(`${p.name} ${p.aliases || ''} ${categories[p.group]}`).includes(term) && !/^\d+$/.test(term)) {
        matches.add(p);
      }
    }
  }
  return candidates.filter(p => matches.has(p));
}

const external = (href, label) => `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
function mapLink(place, query) {
  const point = place && buildings[place.id];
  const params = new URLSearchParams();
  if (point) {
    const [, x, y] = point;
    const coords = `${(38.918 + x / 78690).toFixed(6)},${(45.052 - y / 111130).toFixed(6)}`;
    params.set('ll', coords);
    params.set('pt', coords);
    params.set('z', '18');
  } else {
    params.set('text', `Краснодар КубГАУ ${place?.name || query}`);
  }
  return external(`https://yandex.ru/maps/?${params}`, `${point ? 'Открыть' : 'Искать'} в Яндекс Картах ${icon('arrow-up-right')}`);
}

function marker(place) {
  const { id, code, group, name, symbol } = place;
  const width = code === 'ЗОО' ? 48 : group === 'study' ? 38 : 30;
  const label = code ? `<text y="5">${code}</text>` :
    `<svg class="icon" x="-9" y="-9" width="18" height="18" viewBox="0 0 24 24"><use href="/icons.svg#${symbol}"/></svg>`;
  return `<g class="campus-pin" data-place="${id}" data-group="${group}" data-width="${width}">
    <title>${name}</title><rect x="${-width / 2}" y="-14" width="${width}" height="28" rx="10"/>${label}</g>`;
}

function result(place) {
  const { id, code, name, group, symbol } = place;
  return `<button type="button" class="campus-result" data-place="${id}" data-group="${group}" aria-pressed="false">
    <span class="campus-key">${code || icon(symbol || 'utensils')}</span>
    <span>${name}</span>${icon(buildings[id] ? 'map-pin' : 'arrow-up-right')}</button>`;
}

export function campus(state) {
  const mapped = places.filter(p => buildings[p.id]);
  return `<section class="campus panel" aria-label="Карта кампуса КубГАУ">
    <div class="campus-tools">
      <label class="campus-search">${icon('search')}
        <input type="search" placeholder="Аудитория или место" aria-label="Аудитория или место" autocomplete="off" maxlength="120">
      </label>
      <div class="filters" role="group" aria-label="Категория места">${Object.entries(categories).map(([id, title]) =>
        `<button type="button" data-filter="${id}" aria-pressed="${id === 'all'}">${title}</button>`).join('')}</div>
    </div>
    <div class="campus-body">
      <div class="campus-view">
        <div class="campus-map">
          <svg class="campus-plan" role="group" aria-label="Карта. Стрелки — перемещение, плюс и минус — масштаб, Home — обзор." tabindex="0" xmlns="http://www.w3.org/2000/svg">
            <g class="campus-land" aria-hidden="true">
              ${Object.entries(layers).map(([key, d]) => `<path class="campus-${key}" d="${d}"/>`).join('')}
              ${mapped.map(({ id, group }) => `<path data-place="${id}" data-group="${group}" d="${buildings[id][3]}"/>`).join('')}
              <text transform="translate(280 925) rotate(-47)">ул. Калинина</text>
              <text transform="translate(133 233) rotate(41)">ул. Калинина</text>
            </g>
            <g class="campus-pins" aria-hidden="true">${mapped.map(marker).join('')}</g>
          </svg>
          <div class="campus-controls">
            ${[['in', 'Приблизить', 'plus'], ['out', 'Отдалить', 'minus'], ['fit', 'Показать все результаты', 'scan']].map(([id, label, symbol]) =>
              `<button class="square" type="button" data-map="${id}" title="${label}" aria-label="${label}">${icon(symbol)}</button>`).join('')}
          </div>
          <div class="campus-credit">${external('https://www.openstreetmap.org/copyright', '© OpenStreetMap contributors')}</div>
        </div>
        <div class="campus-detail" role="status"></div>
      </div>
      <div class="campus-list" role="group" aria-label="Места на карте">${places.map(result).join('')}
        <p class="campus-empty muted" hidden>Место не найдено. Укажите номер с кодом корпуса, например 704гл.</p>
      </div>
    </div>
  </section>`;
}

export function setupCampus(page, query = '') {
  const root = page.querySelector('.campus');
  if (!root) return;
  const input = root.querySelector('input');
  const plan = root.querySelector('.campus-plan');
  const land = root.querySelector('.campus-land');
  const list = root.querySelector('.campus-list');
  const detail = root.querySelector('.campus-detail');
  const pins = [...root.querySelectorAll('.campus-pin')];
  const filters = root.querySelectorAll('[data-filter]');
  const marks = root.querySelectorAll('[data-place]');
  let results, active, drag;
  let x, y, zoom, minimum;
  let width = plan.clientWidth, height = plan.clientHeight;

  function draw() {
    x = Math.max(0, Math.min(930, x));
    y = Math.max(0, Math.min(1210, y));
    const left = width / 2 - x * zoom, top = height / 2 - y * zoom;
    land.setAttribute('transform', `translate(${left} ${top}) scale(${zoom})`);

    const shown = [];
    for (const pin of pins) {
      const [, px, py] = buildings[pin.dataset.place];
      const cx = left + px * zoom, cy = top + py * zoom, w = Number(pin.dataset.width);
      const visible = pin.dataset.match === 'true' && !shown.some(p =>
        Math.abs(p.cx - cx) < (p.w + w) / 2 + 3 && Math.abs(p.cy - cy) < 31);
      pin.setAttribute('display', visible ? 'inline' : 'none');
      if (!visible) continue;
      shown.push({ cx, cy, w });
      pin.setAttribute('transform', `translate(${cx} ${cy})`);
    }
    root.querySelector('[data-map="in"]').disabled = zoom >= 4;
    root.querySelector('[data-map="out"]').disabled = zoom <= minimum;
  }

  function fit(items) {
    const points = items.map(p => buildings[p.id]).filter(Boolean);
    if (!points.length) points.push(...Object.values(buildings));
    const xs = points.map(p => p[1]), ys = points.map(p => p[2]);
    const l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
    x = (l + r) / 2;
    y = (t + b) / 2;
    minimum = Math.max(.1, Math.min((width - 84) / 840, (height - 82) / 1070));
    zoom = Math.max(minimum, Math.min(2, (width - 100) / Math.max(1, r - l), (height - 82) / Math.max(1, b - t)));
    draw();
  }

  function select(place) {
    active = place;
    pins.sort((a, b) => Number(b.dataset.place === place?.id) - Number(a.dataset.place === place?.id));
    for (const mark of marks) {
      const selected = mark.dataset.place === place?.id;
      mark.dataset.selected = selected;
      if (mark.matches('button')) mark.setAttribute('aria-pressed', String(selected));
    }
    const title = place ? `${place.group === 'study' && place.code ? place.code + ' · ' : ''}${place.name}` : '';
    if (place) {
      detail.innerHTML = `<div><strong>${title}</strong><small>${buildings[place.id] ? 'Краснодар, ул. Калинина, 13' : 'Точка не подтверждена'}</small></div>${mapLink(place)}`;
    } else if (!results.length) {
      detail.innerHTML = `<strong>Нет на схеме</strong>${mapLink(null, input.value.trim())}`;
    } else {
      detail.innerHTML = `<span>Найдено мест: ${results.length}</span><small>Введите аудиторию с кодом корпуса: 704гл, 13гд или 350зоо</small>`;
    }
    fit(place && buildings[place.id] ? [place] : results);
  }

  function search(group = 'all') {
    results = findCampusPlaces(input.value, group);
    const ids = new Set(results.map(p => p.id));
    for (const filter of filters) filter.setAttribute('aria-pressed', String(filter.dataset.filter === group));
    for (const mark of marks) {
      const match = ids.has(mark.dataset.place);
      mark.dataset.match = match;
      if (mark.matches('button')) mark.hidden = !match;
    }
    list.scrollTop = 0;
    list.querySelector('.campus-empty').hidden = results.length > 0;
    select(results.length === 1 ? results[0] : undefined);
  }

  function control(action) {
    if (action === 'fit') return fit(results);
    zoom = Math.min(4, Math.max(minimum, zoom * (action === 'in' ? 1.5 : 1 / 1.5)));
    draw();
  }

  input.value = query;
  search();
  input.addEventListener('input', () => search());
  root.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { filter, map, place } = button.dataset;
    if (filter) {
      input.value = '';
      search(filter);
    } else if (map) control(map);
    else if (place) {
      select(results.find(p => p.id === place));
      if (plan.getBoundingClientRect().top < 0) plan.scrollIntoView({ block: 'nearest' });
    }
  });
  plan.addEventListener('keydown', event => {
    const steps = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (event.key.startsWith('Arrow') && steps[event.key]) {
      const [dx, dy] = steps[event.key];
      x += dx * 50 / zoom;
      y += dy * 50 / zoom;
      draw();
    } else if (event.key === '+' || event.key === '=') control('in');
    else if (event.key === '-') control('out');
    else if (event.key === 'Home') control('fit');
    else return;
    event.preventDefault();
  });
  plan.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    drag = { id: event.pointerId, x, y, left: event.clientX, top: event.clientY, place: event.target.closest('[data-place]')?.dataset.place };
    plan.setPointerCapture(event.pointerId);
  });
  plan.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.left, dy = event.clientY - drag.top;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    drag.moved = true;
    x = drag.x - dx / zoom;
    y = drag.y - dy / zoom;
    draw();
  });
  plan.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const place = results.find(p => p.id === drag.place);
    if (!drag.moved && place) select(place);
    drag = null;
  });
  plan.addEventListener('lostpointercapture', () => { drag = null; });
  new ResizeObserver(() => {
    if (width === plan.clientWidth && height === plan.clientHeight) return;
    width = plan.clientWidth;
    height = plan.clientHeight;
    fit(active ? [active] : results);
  }).observe(plan);
}
