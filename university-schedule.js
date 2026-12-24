import { load } from 'cheerio';
import { monday, validDay } from './public/calendar.js';
import { formatGroup } from './public/study.js';

const clean = text => text.replace(/\s+/g, ' ').trim();
const unique = values => [...new Set(values.map(clean).filter(Boolean))];

export function parseSchedule(html, group) {
  const $ = load(html);
  const title = clean($('h2 strong').first().text());
  if (!title && $('#diss-info').length && !$('.card-sched').length) return null;
  if (formatGroup(title).toUpperCase() !== group.toUpperCase()) {
    throw new Error('Не удалось подтвердить группу');
  }

  const weeks = {};
  const lessons = [];

  const days = $('.tab-pane .card-block');
  if (!days.length) throw new Error('Не найдены таблицы расписания');
  days.each((_, block) => {
    const card = $(block);
    const day = card.attr('class').match(/\bday-(\d{4}-\d{2}-\d{2})\b/)?.[1];
    const week = card.closest('.schedule-first-week').length ? 1 :
      card.closest('.schedule-second-week').length ? 2 : null;
    if (!validDay(day) || !card.find('td.diss').length) throw new Error('Не удалось прочитать день');
    weeks[monday(day)] = week;
    card.find('tr').each((_, row) => {
      const cells = $(row);
      const discipline = cells.find('td.diss');
      if (!clean(discipline.text())) return;
      const teachers = discipline.find('.diss-info').toArray().flatMap(node => $(node).text().split(','));

      discipline.find('.diss-info').replaceWith('<br>');
      const names = unique(discipline.contents().toArray().map(node => $(node).text()));
      const rooms = cells.find('.room-link').toArray().map(node => $(node).text());
      const [start, end] = cells.find('.time').text().match(/(?:[01]\d|2[0-3]):[0-5]\d/g) ?? [];
      if (!names.length || !end || start >= end) throw new Error('Не удалось прочитать пару');
      lessons.push({

        id: -(lessons.length + 1), official: true, day, start, end, interval: 0,
        subject: names.join(' / '), teacher: unique(teachers).join(', '),
        room: unique(rooms).join(', ') || clean(cells.find('.who-where').text()),
        kind: cells.find('.lection.yes').length ? 'Лекция' : 'Занятие',
      });
    });
  });
  return { weeks, lessons };
}

async function fetchSchedule(group) {
  const url = new URL('https://s.kubsau.ru/');
  url.searchParams.set('type_schedule', '1');
  url.searchParams.set('val', group);
  const response = await fetch(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!response.ok) throw new Error(`КубГАУ: HTTP ${response.status}`);
  return parseSchedule(await response.text(), group);
}

const cache = new Map();
export function universitySchedule(group) {
  const cached = cache.get(group);
  if (cached?.expires > Date.now()) return cached.request;
  const request = fetchSchedule(group).catch(error => {
    cache.delete(group);
    throw error;
  });
  if (cache.size >= 200) cache.delete(cache.keys().next().value);
  cache.set(group, { request, expires: Date.now() + 10 * 60_000 });
  return request;
}
