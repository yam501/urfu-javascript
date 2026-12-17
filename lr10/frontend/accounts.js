const accounts = (() => {
  let access;
  let user;
  let refreshing;

  async function request(path, method = 'GET', data, retry = true) {
    const headers = { 'Content-Type': 'application/json' };
    const protectedRoute = path.startsWith('/me');
    if (protectedRoute) headers.Authorization = 'Bearer ' + access;
    const response = await fetch('/api' + path, {
      method, headers, body: JSON.stringify(data)
    });
    if (response.status === 401 && protectedRoute && retry) {
      await renew();
      return request(path, method, data, false);
    }
    const result = await response.json();
    if (!response.ok) {
      if (response.status === 401 && (protectedRoute || path === '/auth/refresh')) {
        user = access = null;
      }
      throw Object.assign(new Error(result.error), { status: response.status });
    }
    return result;
  }

  function renew() {
    if (!refreshing) {
      refreshing = request('/auth/refresh', 'POST')
        .then(result => { access = result.access; })
        .finally(() => { refreshing = null; });
    }
    return refreshing;
  }

  return {
    code: '123456',
    current: () => user,
    async restore() {
      try {
        await renew();
        user = (await request('/me')).user;
      } catch (error) {
        if (error.status !== 401) throw error;
      }
    },
    async register(data) {
      await request('/register', 'POST', data);
      sessionStorage.setItem('lr10:pending', data.email);
    },
    async confirm({ email, inputCode }) {
      await request('/confirm', 'POST', { email, code: inputCode });
      sessionStorage.removeItem('lr10:pending');
    },
    async login(data) {
      try {
        access = (await request('/login', 'POST', data)).access;
        user = (await request('/me')).user;
        return true;
      } catch (error) {
        if (error.status !== 403) throw error;
        sessionStorage.setItem('lr10:pending', data.email);
        return false;
      }
    },
    async logout() {
      await request('/logout', 'POST');
      user = access = null;
    },
    async update(data) {
      user = (await request('/me', 'PUT', { name: data.name, phone: data.phone })).user;
    },
    changePassword(data) {
      return request('/me/password', 'PUT', data);
    }
  };
})();
