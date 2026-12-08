import { $, api, fillSelect, onSubmit } from './common.js';

const login = $('#login');
const register = $('#register');

// Someone who is already logged in goes straight to their page.
api('GET', '/auth/me').then(() => location.replace('/dashboard')).catch(() => {});

async function loadDepartments() {
  const departments = await api('GET', '/departments');
  fillSelect($('#r-department'), [['', 'Choose your department'], ...departments.map((d) => [d.id, d.name])]);
}
loadDepartments().catch(() => fillSelect($('#r-department'), [['', 'Could not load. Please refresh the page.']]));

for (const button of document.querySelectorAll('[data-switch]')) {
  button.addEventListener('click', () => {
    login.hidden = !login.hidden;
    register.hidden = !register.hidden;
    $('input', login.hidden ? register : login).focus();
  });
}

onSubmit(login, async (fields) => {
  await api('POST', '/auth/login', fields);
  location.assign('/dashboard');
});

onSubmit(register, async (fields) => {
  if (!fields.department_id) throw new Error('Choose your department.');
  await api('POST', '/auth/register', fields);
  location.assign('/dashboard');
});
