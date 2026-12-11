
import { $, api, fillSelect, onSubmit } from './common.js';

const login = $('#login');
const register = $('#register');

// Redirect users who are already logged in.
api('GET', '/auth/me')
  .then(() => location.replace('/dashboard'))
  .catch(() => {});

// Load departments for registration.
async function loadDepartments() {
  const departments = await api('GET', '/departments');

  fillSelect($('#r-department'), [
    ['', 'Choose your department'],
    ...departments.map((d) => [d.id, d.name])
  ]);
}

loadDepartments().catch(() => {
  fillSelect($('#r-department'), [
    ['', 'Could not load. Please refresh the page.']
  ]);
});

// Switch between login and registration forms.
for (const button of document.querySelectorAll('[data-switch]')) {
  button.addEventListener('click', () => {
    login.hidden = !login.hidden;
    register.hidden = !register.hidden;

    $('input', login.hidden ? register : login).focus();
  });
}

// Login form submission.
onSubmit(login, async (fields) => {
  await api('POST', '/auth/login', fields);
  location.assign('/dashboard');
});

// Registration form submission.
onSubmit(register, async (fields) => {
  if (!fields.department_id) {
    throw new Error('Choose your department.');
  }

  await api('POST', '/auth/register', fields);
  location.assign('/dashboard');
});

// Show/hide password using the eye button.
const passwordInput = $('#password');
const togglePassword = $('#togglePassword');

togglePassword?.addEventListener('click', () => {
  if (!passwordInput) return;

  const isHidden = passwordInput.type === 'password';

  passwordInput.type = isHidden ? 'text' : 'password';

  togglePassword.setAttribute(
    'aria-label',
    isHidden ? 'Hide password' : 'Show password'
  );

  togglePassword.setAttribute('aria-pressed', String(isHidden));
});
