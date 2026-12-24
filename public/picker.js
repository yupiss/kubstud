import { formatGroup, groupHints } from './study.js';

let opened;
let sequence = 0;

function position() {
  if (!opened) return;
  const { anchor, list, close } = opened;
  if (!anchor.isConnected) return close();
  const box = anchor.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const bottom = top + (viewport?.height ?? innerHeight);
  if (box.bottom < top || box.top > bottom) return close();
  const above = bottom - box.bottom < 270 && box.top - top > bottom - box.bottom;
  const space = (above ? box.top - top : bottom - box.bottom) - 14;
  const width = Math.min(innerWidth - 24, Math.max(box.width, 190));
  list.classList.toggle('above', above);
  Object.assign(list.style, {
    width: `${width}px`,
    left: `${Math.max(12, Math.min(box.left, innerWidth - width - 12))}px`,
    top: above ? 'auto' : `${box.bottom + 6}px`,
    bottom: above ? `${innerHeight - box.top + 6}px` : 'auto',
    maxHeight: `${Math.max(44, Math.min(space, 264))}px`,
  });
}

window.addEventListener('resize', position);
window.visualViewport?.addEventListener('resize', position);
window.visualViewport?.addEventListener('scroll', position);
document.addEventListener('scroll', event => {
  if (opened && event.target !== opened.list) position();
}, true);
document.addEventListener('pointerdown', event => {
  if (opened && !opened.anchor.contains(event.target) && !opened.list.contains(event.target)) opened.close();
}, true);

const normalize = text => text.toLowerCase().replaceAll('ё', 'е').trim();

export function picker(input, source, { custom = false, format = text => text.trim(), search = normalize } = {}) {
  const anchor = input.parentElement;
  let list = input.hasAttribute('aria-controls') && document.getElementById(input.getAttribute('aria-controls'));
  if (!list) {
    list = document.createElement('ul');
    list.id = `choices-${++sequence}`;
    list.role = 'listbox';
    list.ariaLabel = input.labels[0]?.textContent.trim() || 'Варианты';
    input.closest('label').after(list);
    input.setAttribute('aria-controls', list.id);
  }
  list.popover = 'manual';
  list.hidden = true;
  input.role = 'combobox';
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.ariaExpanded = 'false';
  if (!input.readOnly) input.setAttribute('aria-autocomplete', 'list');
  let selected = input.value;
  let options = [];
  let active = -1;

  function highlight(index) {
    list.children[active]?.classList.remove('active');
    active = index;
    const option = list.children[index];
    if (!option) return input.removeAttribute('aria-activedescendant');
    option.classList.add('active');
    input.setAttribute('aria-activedescendant', option.id);
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
    }
  }

  function hide() {
    if (opened?.list === list) opened = null;
    if (list.matches(':popover-open')) list.hidePopover();
    list.hidden = true;
    input.ariaExpanded = 'false';
    highlight(-1);
  }

  function close() {
    hide();
    if (custom) selected = format(input.value);
    input.value = selected;
    input.title = selected;
    input.setSelectionRange(0, 0);
  }

  function choose(value) {
    selected = input.value = value;
    close();
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function open(query = '') {
    if (opened && opened.list !== list) opened.close();
    const items = typeof source === 'function' ? source() : source;
    const term = search(query);
    options = term ? items.filter(item => search(item).includes(term)) : items;
    if (!options.length && custom) return hide();
    const entries = options.map((value, i) => {
      const li = document.createElement('li');
      li.id = `${list.id}-${i}`;
      li.role = 'option';
      li.ariaSelected = String(value === selected);
      li.textContent = value;
      li.onclick = () => choose(value);
      return li;
    });
    if (!entries.length) {
      const empty = document.createElement('li');
      empty.ariaDisabled = 'true';
      empty.textContent = 'Ничего не найдено';
      entries.push(empty);
    }
    list.replaceChildren(...entries);
    opened = { anchor, list, close };
    position();
    list.hidden = false;
    if (!list.matches(':popover-open')) list.showPopover();
    input.ariaExpanded = 'true';
    list.scrollTop = 0;
    highlight(query ? (custom ? -1 : 0) : options.indexOf(input.value));
    if (active > 0) list.scrollTop = list.children[active].offsetTop - list.clientHeight / 3;
  }

  list.onmousedown = event => event.preventDefault();
  anchor.onmousedown = event => {
    if (event.target !== input) event.preventDefault();
  };
  input.addEventListener('blur', close);
  anchor.onclick = event => {
    if (event.target !== input) {
      event.preventDefault();
      input.focus();
    }
    if (!list.hidden) return close();
    open();
    if (!input.readOnly && !list.hidden) input.select();
  };
  input.addEventListener('input', () => open(input.value));
  input.onkeydown = event => {
    const key = event.key;
    if (key === 'Escape' && !list.hidden) {
      event.preventDefault();
      input.value = selected;
      close();
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      if (list.hidden) open();
      if (!options.length) return;
      const last = options.length - 1;
      if (key === 'ArrowDown') highlight(active >= last ? 0 : active + 1);
      else highlight(active <= 0 ? last : active - 1);
    } else if (key === 'Enter' || (key === ' ' && input.readOnly)) {
      if (key === 'Enter' && list.hidden && (custom || selected)) return;
      event.preventDefault();
      if (list.hidden) open();
      else if (options[active]) choose(options[active]);
      else if (custom) close();
    } else if (input.readOnly && /^[1-9]$/.test(key) && source[Number(key) - 1]?.startsWith(key)) {
      choose(source[Number(key) - 1]);
    }
  };
}

export function groupPicker(input, faculty, course) {
  picker(input, () => groupHints(input.value, faculty.value, course.value), {
    custom: true, format: formatGroup, search: text => normalize(text).replace(/[\s-]/g, ''),
  });
}
