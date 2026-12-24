export const lessonTypes = ['Лекция', 'Практика', 'Лабораторная', 'Семинар', 'Экзамен', 'Другое'];
export const repeats = ['Однократно', 'Каждую неделю', 'Через неделю'];
const dayMs = 86_400_000;

export function validDay(day) {
  return typeof day === 'string' && /^20\d\d-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) && addDays(day, 0) === day;
}

export function addDays(day, n) {
  return new Date(Date.parse(day) + n * dayMs).toISOString().slice(0, 10);
}

export const diffDays = (a, b) => (Date.parse(a) - Date.parse(b)) / dayMs;
export const monday = day => addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
export const minutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export function studyWeek(day) {
  const sunday = addDays(monday(day), 6);
  const year = Number(sunday.slice(0, 4)) - (sunday.slice(5, 7) < '09' ? 1 : 0);
  return diffDays(monday(day), monday(`${year}-09-01`)) / 7 + 1;
}

export function krasnodarNow(now = new Date()) {
  const local = new Date(+now + 3 * 3600_000).toISOString();
  return { day: local.slice(0, 10), time: local.slice(11, 16) };
}

export function lessonsFor(lessons, day) {
  return lessons.filter(lesson => {
    const distance = diffDays(day, lesson.day);
    return distance === 0 || (distance > 0 && lesson.interval && distance % lesson.interval === 0);
  }).sort((a, b) => a.start.localeCompare(b.start));
}

export function nextLesson(lessons, now) {
  let next;
  for (const lesson of lessons) {
    let day = lesson.day;
    if (day < now.day || (day === now.day && lesson.end <= now.time)) {
      if (!lesson.interval) continue;
      const count = Math.ceil(diffDays(now.day, day) / lesson.interval);
      day = addDays(day, count * lesson.interval);
      if (day === now.day && lesson.end <= now.time) day = addDays(day, lesson.interval);
    }
    if (!next || day < next.day || (day === next.day && lesson.start < next.start)) {
      next = { ...lesson, day };
    }
  }
  return next;
}

export function nextSubjectDay(lessons, subject, afterDay) {
  const key = subject.trim().toLowerCase();
  const matching = lessons.filter(lesson => lesson.subject.toLowerCase() === key);
  return nextLesson(matching, { day: addDays(afterDay, 1), time: '00:00' })?.day;
}

export function formatTime(value) {
  const digits = value.trim().replace(/^(\d{1,2}):?(\d{2})$/, '$1:$2');
  return /^\d:\d\d$/.test(digits) ? `0${digits}` : digits;
}

export function endOfLesson(start) {
  const end = minutes(start) + 90;
  if (end >= 24 * 60) return '23:59';
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
}
