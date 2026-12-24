import { courses, faculties, formatGroup } from './study.js';
import { groupPicker, picker } from './picker.js';

const $ = selector => document.querySelector(selector);
const form = $('#auth');
const title = $('#title');
const username = $('#username');
const password = $('#password');
const toggle = $('.reveal');
const submit = $('button[type="submit"]');
const switchMode = $('#switcher button');
const error = $('#error');
const help = $('#help');
const student = $('#student');
const details = $('#details');
const groupName = $('#group-name');
let register = false;

function studentStep(active) {
  form.closest('.card').hidden = active;
  student.hidden = !active;
  (active ? $('#full-name') : username).focus();
}
$('#back').onclick = () => studentStep(false);
$('.help').onclick = () => help.showModal();
$('.close').onclick = () => help.close();
help.onclick = event => {
  const rect = help.getBoundingClientRect();
  if (event.target === help && (event.clientX < rect.left || event.clientX > rect.right ||
      event.clientY < rect.top || event.clientY > rect.bottom)) help.close();
};

function setVisible(visible) {
  password.type = visible ? 'text' : 'password';
  toggle.ariaLabel = visible ? 'Скрыть пароль' : 'Показать пароль';
  $('.reveal use').setAttribute('href', visible ? '#eye-off' : '#eye');
}
toggle.onclick = () => setVisible(password.type === 'password');

function clearError() {
  error.textContent = '';
  form.querySelector('[aria-invalid]')?.removeAttribute('aria-invalid');
}
form.oninput = clearError;

form.onchange = clearError;
picker($('#faculty'), faculties);
picker($('#course'), courses);
groupPicker(groupName, $('#faculty'), $('#course'));

function setMode(isRegister) {
  register = isRegister;
  clearError();
  setVisible(false);
  password.value = '';
  password.autocomplete = register ? 'new-password' : 'current-password';
  password.placeholder = register ? 'Придумайте пароль' : 'Пароль';
  username.placeholder = register ? 'Придумайте логин' : 'Логин';
  $('#notice').hidden = !register;
  for (const pair of [title, submit, switchMode]) {
    pair.firstElementChild.ariaHidden = String(register);
    pair.lastElementChild.ariaHidden = String(!register);
  }
  const heading = register ? title.lastElementChild : title.firstElementChild;
  document.title = `${heading.textContent} — КубСтуд`;
}
switchMode.onclick = event => {
  setMode(!register);
  if (event.detail === 0) username.focus({ preventScroll: true });
};

async function request(action, data) {
  clearError();
  const message = action === 'register' ? $('#details-error') : error;
  message.textContent = '';
  if (action === 'login') submit.ariaBusy = 'true';
  submit.disabled = switchMode.disabled = $('#back').disabled = $('#details .primary').disabled = true;
  try {
    const response = await fetch(`/api/${action}`, data && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const result = await response.json();
    if (!response.ok) message.textContent = result.error;
    else if (result.user) location.replace('/cabinet.html');
  } catch {
    message.textContent = 'Не удалось связаться с сервером. Попробуйте ещё раз.';
  } finally {
    submit.removeAttribute('aria-busy');
    submit.disabled = switchMode.disabled = $('#back').disabled = $('#details .primary').disabled = false;
  }
}

function credentials() {
  return {
    username: username.value.trim(), password: password.value,
    faculty: $('#faculty').value, course: $('#course').value,
  };
}

form.onsubmit = event => {
  event.preventDefault();
  clearError();
  const checks = [
    [username, 'Введите логин.'],
    [password, 'Введите пароль.'],
    [$('#faculty'), 'Выберите факультет.'],
    [$('#course'), 'Выберите курс.'],
  ];
  for (const [input, message] of checks) {
    if (!input.value.trim()) {
      input.setAttribute('aria-invalid', 'true');
      error.textContent = message;
      input.focus();
      return;
    }
  }
  if (!register) return request('login', credentials());
  if (password.value.length < 8) {
    error.textContent = 'Пароль должен содержать не менее 8 символов.';
    password.focus();
    return;
  }
  $('#details-error').textContent = '';
  studentStep(true);
};
details.onsubmit = event => {
  event.preventDefault();
  request('register', {
    ...credentials(), fullName: $('#full-name').value.trim(), groupName: formatGroup(groupName.value),
  });
};
request('session');
