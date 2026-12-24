export const faculties = [
  'Агрономии и экологии',
  'Агрохимии и защиты растений',
  'Архитектурно-строительный',
  'Гидромелиорации',
  'Землеустроительный',
  'Институт ветеринарной медицины, зоотехнии и биотехнологии',
  'Институт цифровой экономики и инноваций',
  'Механизации',
  'Пищевых технологий',
  'Плодоовощеводства и виноградарства',
  'Прикладной информатики',
  'Управления',
  'Учетно-финансовый',
  'Финансы и кредит',
  'Экономический',
  'Энергетики',
  'Юридический',
];

export const courses = Array.from({ length: 6 }, (_, i) => `${i + 1} курс`);

export function formatGroup(value) {
  const code = value.trim().toUpperCase();
  const match = code.match(/^([А-ЯЁA-Z]+)[\s-]*(\d{2})[\s-]*(\d{1,2})$/);
  return match ? `${match[1]}${match[2]}${match[3].padStart(2, '0')}` : value.trim();
}

export function scheduleLink(group) {
  return `/schedule.html?group=${encodeURIComponent(group)}`;
}

export async function shareSchedule(group, notify) {
  const url = new URL(scheduleLink(group), location.origin).href;
  try {
    if (navigator.share) return await navigator.share({ title: `КубСтуд · ${group}`, url });
    await navigator.clipboard.writeText(url);
    notify('Ссылка на расписание скопирована');
  } catch (error) {
    if (error.name !== 'AbortError') window.prompt('Скопируйте ссылку на расписание', url);
  }
}

export async function publicSchedule(group) {
  const response = await fetch(`/api/schedule?group=${encodeURIComponent(group)}`);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Не удалось загрузить расписание.');
  return { ...result, offline: response.headers.get('X-Offline') === '1' };
}

export function lastGroup(group) {
  try {
    if (group) localStorage.setItem('kubstud.group', group);
    return localStorage.getItem('kubstud.group');
  } catch { return ''; }
}

export function groupHints(value, faculty, course, now = new Date()) {
  const code = value.trim().toUpperCase().replace(/[\s-]/g, '');
  const prefix = code.match(/^[А-ЯЁA-Z]+/)?.[0] ||
    (faculty === 'Прикладной информатики' ? 'ПИ' : '');
  const year = now.getFullYear() - (now.getMonth() < 8 ? 1 : 0) - parseInt(course, 10) + 1;
  if (!prefix || !year) return [];
  const intake = code.match(/\d{2}/)?.[0] || String(year).slice(-2);
  return Array.from({ length: 10 }, (_, i) => `${prefix}${intake}${String(i + 1).padStart(2, '0')}`);
}
