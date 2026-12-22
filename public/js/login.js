(() => {
  const form = document.querySelector('#gate'),
    { username, password, again } = form.elements;
  const submit = form.querySelector('[type=submit]'),
    error = form.querySelector('#feedback'),
    eye = form.querySelector('#eye'),
    modes = [...form.querySelectorAll('.modes button')];
  const params = new URLSearchParams(location.search);
  let next = '/profile',
    register = false,
    busy = false;
  try {
    const dest = new URL(params.get('next') || next, location.origin);
    if (
      dest.origin === location.origin &&
      /^\/(?:profile|annual\/?|community|surveys?|shop|chat|verify|stats|collection)?$/.test(
        dest.pathname,
      )
    )
      next = dest.pathname + dest.search + dest.hash;
  } catch {}
  const annual = next.startsWith('/annual');
  function change(i) {
    if (busy) return;
    register = !!i;
    modes.forEach((b, j) => b.setAttribute('aria-pressed', i === j));
    again.parentElement.hidden = again.disabled = !register;
    again.required = register;
    password.autocomplete = register ? 'new-password' : 'current-password';
    password.type = again.type = 'password';
    eye.textContent = '显示';
    password.minLength = register ? 6 : 1;
    username.pattern = register ? '[A-Za-z0-9_]{3,16}' : '.+';
    error.textContent = '';
    submit.textContent = register ? '注册并登录' : annual ? '登录并翻开纪念册' : '登录';
    document.querySelector('#guide').textContent = register
      ? '用户名限 3–16 位字母、数字或下划线，密码至少 6 位。'
      : annual
        ? '使用游戏账号确认身份，登录后自动返回新春纪念册。'
        : '使用 Minecraft 游戏账号登录';
  }
  function changeAfterRegistration() {
    busy = false;
    change(0);
    password.value = again.value = '';
  }
  change(0);
  modes.forEach((b, i) => (b.onclick = () => change(i)));
  eye.onclick = () => {
    password.type = again.type = password.type === 'text' ? 'password' : 'text';
    eye.textContent = password.type === 'text' ? '隐藏' : '显示';
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (busy) return;
    if (register && password.value !== again.value) {
      error.textContent = '两次密码不一致';
      return;
    }
    busy = submit.disabled = true;
    error.textContent = '';
    submit.textContent = '正在确认…';
    try {
      const d = await fetch(register ? '/api/auth/register' : '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.value.trim(),
          password: password.value,
          gameFirst: true,
        }),
      }).then((r) => r.json());
      if (!d.ok) error.textContent = d.error || '请重试';
      else if (annual && !d.from_game) {
        if (register) changeAfterRegistration();
        error.textContent =
          d.from_game === false
            ? '请确认游戏密码，或稍后重试游戏验证。'
            : '注册成功。游戏账号同步后，请用游戏密码登录。';
      } else {
        submit.textContent = '登录成功';
        location.replace(next);
        return;
      }
    } catch {
      error.textContent = '暂时无法连接，稍后再试';
    }
    busy = submit.disabled = false;
    submit.textContent = register ? '注册并登录' : annual ? '登录并翻开纪念册' : '登录';
  };
  if (!params.has('verify'))
    fetch('/api/auth/me')
      .then((r) => r.json())
      .then((d) => {
        if (d.ok && !busy) location.replace(next);
      })
      .catch(() => {});
})();
