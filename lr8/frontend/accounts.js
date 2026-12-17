const accounts = (() => {
  const code = '123456';
  const key = email => 'lr8:user:' + email.trim().toLowerCase();
  const read = email => JSON.parse(localStorage.getItem(key(email)));
  const save = user => localStorage.setItem(key(user.email), JSON.stringify(user));

  async function hash(password, salt) {
    const bytes = new TextEncoder().encode(password);
    const secret = await crypto.subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits({
      name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 600000, hash: 'SHA-256'
    }, secret, 256);
    return btoa(String.fromCharCode(...new Uint8Array(bits)));
  }

  function checkPassword(password) {
    if (password.length < 8 || !/[a-zа-яё]/i.test(password) || !/\d/.test(password)) {
      throw Error('Пароль должен содержать минимум 8 символов, букву и цифру.');
    }
  }

  function details({name, phone}) {
    name = name.trim();
    phone = phone.trim();
    if (name.length < 2) throw Error('Введи имя из двух или более символов.');
    if (!/^\+?[\d ()-]+$/.test(phone) || !/^\d{9,15}$/.test(phone.replace(/\D/g, ''))) {
      throw Error('Проверь номер телефона. Нужно от 9 до 15 цифр.');
    }
    return { name, phone };
  }

  return {
    code,
    async register(data) {
      const profile = details(data);
      const email = data.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error('Проверь адрес почты.');
      checkPassword(data.password);
      const salt = crypto.randomUUID();
      const passwordHash = await hash(data.password, salt);
      if (read(email)) throw Error('Эта почта уже зарегистрирована.');
      save({ ...profile, email, salt, passwordHash, confirmed: false });
      sessionStorage.setItem('lr8:pending', email);
    },
    confirm({email, inputCode}) {
      const user = read(email);
      if (!user) throw Error('Адрес не зарегистрирован.');
      if (inputCode !== code) throw Error('Неверный код. Попробуй ещё раз.');
      user.confirmed = true;
      save(user);
      sessionStorage.removeItem('lr8:pending');
    },
    async login({email, password}) {
      const user = read(email);
      if (!user || await hash(password, user.salt) !== user.passwordHash) {
        throw Error('Неверная почта или пароль.');
      }
      if (!user.confirmed) {
        sessionStorage.setItem('lr8:pending', user.email);
        return false;
      }
      sessionStorage.setItem('lr8:session', user.email);
      return true;
    },
    logout() {
      sessionStorage.removeItem('lr8:session');
    },
    current() {
      const email = sessionStorage.getItem('lr8:session');
      const user = email && read(email);
      if (!user?.confirmed) return null;
      return { name: user.name, phone: user.phone, email: user.email };
    },
    update(data) {
      const user = read(this.current().email);
      save({ ...user, ...details(data) });
    },
    async changePassword({current, next, repeat}) {
      const user = read(this.current().email);
      if (await hash(current, user.salt) !== user.passwordHash) throw Error('Текущий пароль неверный.');
      if (next !== repeat) throw Error('Новые пароли не совпадают.');
      if (current === next) throw Error('Новый пароль совпадает с текущим.');
      checkPassword(next);
      const salt = crypto.randomUUID();
      const passwordHash = await hash(next, salt);
      save({ ...read(user.email), salt, passwordHash });
    }
  };
})();
