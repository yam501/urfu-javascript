const app = document.querySelector('#app');

function field(label, name, type, autocomplete, placeholder, extra = '') {
  return `<label>${label}
    <input required name="${name}" type="${type}" autocomplete="${autocomplete}"
           placeholder="${placeholder}" ${extra}>
  </label>`;
}

const nameField = field('Имя', 'name', 'text', 'name', 'Михаил', 'maxlength="80"');
const phone = field('Телефон', 'phone', 'tel', 'tel', '+7 900 000-00-00');
const email = field('Электронная почта', 'email', 'email', 'email', 'mail@example.ru');
const password = field('Пароль', 'password', 'password', 'current-password', 'Введи пароль');
const hint = 'От 8 символов, хотя бы одна буква и цифра';
const loginLink = '<a href="#login">Войти</a>';

function form(fields, button, footer = '') {
  return `<form>${fields}
    <div role="status"></div>
    <button>${button}</button>
  </form>${footer ? `<footer>${footer}</footer>` : ''}`;
}

function message(text, success = false) {
  const status = app.querySelector('[role=status]');
  status.classList.toggle('success', success);
  status.textContent = text;
}

function render() {
  const user = accounts.current();
  const route = location.hash.slice(1);
  const page = user ? (route === 'security' ? 'security' : 'profile')
    : ['login', 'confirm'].includes(route) ? route : 'register';
  const titles = {
    register: 'Регистрация', confirm: 'Подтверждение почты', login: 'Вход',
    profile: 'Личный кабинет', security: 'Личный кабинет'
  };
  document.title = titles[page];
  app.innerHTML = `<h1>${titles[page]}</h1>`;
  if (page === 'register') {
    app.innerHTML += form(nameField + phone + email +
      field('Пароль', 'password', 'password', 'new-password', 'Придумай пароль') +
      `<small>${hint}</small>`, 'Создать аккаунт', 'Уже есть аккаунт? ' + loginLink);
  } else if (page === 'login') {
    app.innerHTML += form(email + password, 'Войти',
      'Нет аккаунта? <a href="#register">Зарегистрироваться</a>');
  } else if (page === 'confirm') {
    app.innerHTML += `<p>Учебное письмо с кодом <strong>${accounts.code}</strong></p>` +
      form(email + field('Код из письма', 'inputCode', 'text', 'one-time-code', '000000',
        'inputmode="numeric" maxlength="6"'), 'Подтвердить почту', loginLink);
    app.querySelector('[name=email]').value = sessionStorage.getItem('lr10:pending') || '';
  } else {
    app.innerHTML += `<nav><a href="#profile">Общие данные</a>
      <a href="#security">Безопасность</a></nav>`;
    if (page === 'profile') {
      app.innerHTML += form(nameField + phone + email, 'Сохранить изменения');
      app.querySelector('[name=email]').readOnly = true;
      for (const key of Object.keys(user)) app.querySelector('[name=' + key + ']').value = user[key];
    } else {
      app.innerHTML += form(
        field('Текущий пароль', 'current', 'password', 'current-password', 'Введи пароль') +
        field('Новый пароль', 'next', 'password', 'new-password', 'Придумай пароль') +
        `<small>${hint}</small>` +
        field('Повтори пароль', 'repeat', 'password', 'new-password', 'Повтори новый пароль'),
        'Сменить пароль');
    }
    app.querySelector('nav a[href="#' + page + '"]').setAttribute('aria-current', 'page');
    app.insertAdjacentHTML('beforeend', '<footer><a href="#login">Выйти из аккаунта</a></footer>');
    app.querySelector('footer a').onclick = async event => {
      event.preventDefault();
      try {
        await accounts.logout();
        navigate('login');
      } catch (error) {
        message(error.message);
      }
    };
  }

  const currentForm = app.querySelector('form');
  currentForm.onsubmit = async event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(currentForm));
    const button = currentForm.querySelector('button');
    button.disabled = true;
    try {
      if (page === 'register') {
        await accounts.register(data);
        navigate('confirm');
      } else if (page === 'confirm') {
        await accounts.confirm(data);
        navigate('login');
        app.querySelector('[name=email]').value = data.email;
        message('Почта подтверждена. Введи пароль для входа.', true);
      } else if (page === 'login') {
        navigate(await accounts.login(data) ? 'profile' : 'confirm');
      } else if (page === 'profile') {
        await accounts.update(data);
        render();
        message('Изменения сохранены.', true);
      } else {
        await accounts.changePassword(data);
        currentForm.reset();
        message('Пароль изменён.', true);
      }
    } catch (error) {
      if (error.status === 401 && user) navigate('login');
      message(error.message);
    } finally {
      button.disabled = false;
    }
  };
}

function navigate(page) {
  history.replaceState(null, '', '#' + page);
  render();
}

async function start() {
  try {
    await accounts.restore();
    render();
  } catch (error) {
    navigate('login');
    message(error.message);
  }
  window.addEventListener('hashchange', render);
}

start();
