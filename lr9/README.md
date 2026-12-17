# ЛР 9. Серверная часть сервиса управления пользователями

Нужны Node.js 20 и Docker Compose. Из каталога lr9 выполни

```powershell
docker compose up -d --wait
cd backend
npm ci
npm start
```

API работает на http://127.0.0.1:3009/api/health. PostgreSQL доступен на
`127.0.0.1:5439`, база `lr9`, пользователь `student`, пароль `lr9_password`.
Таблицы создаются при запуске сервера. Для остановки нажми Ctrl+C и выполни
`docker compose stop` из lr9.

## Проверка в PowerShell

Во втором терминале выполни команды по порядку. Для повторной регистрации поменяй почту.

```powershell
$api = 'http://127.0.0.1:3009/api'
function Invoke-LabRequest($method, $path, $data, $headers = @{}) {
    $body = ConvertTo-Json $data
    Invoke-RestMethod "$api/$path" -Method $method -ContentType 'application/json; charset=utf-8' -Body $body -Headers $headers
}
$email = 'test@example.ru'
$login = @{email=$email; password='Example123'}
Invoke-LabRequest Post register ($login + @{name='Михаил'; phone='+79000000000'})
Invoke-LabRequest Post confirm @{email=$email; code='123456'}
$session = Invoke-LabRequest Post login $login
$auth = @{Authorization="Bearer $($session.token)"}
Invoke-RestMethod "$api/me" -Headers $auth
Invoke-LabRequest Put me @{name='Михаил Яшин'; phone='+79001234567'} $auth
Invoke-LabRequest Put me/password @{current='Example123'; next='Example456'; repeat='Example456'} $auth
Invoke-LabRequest Post logout @{} $auth
```

До подтверждения почты вход возвращает 403. Повторная регистрация с той же почтой возвращает 409.
Токен действует сутки. Смена пароля завершает остальные сессии, выход завершает текущую.
После выхода запрос профиля с прежним токеном возвращает 401.
