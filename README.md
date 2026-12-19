# POSLANIE

Конструктор интерактивных цифровых подарков. Ветка `preview` — тестовая первая версия, без оплаты и постоянного хранилища.

- Главная и каталог: романтический, новогодний и день рождения.
- Редактор получателя, отправителя, текста, до 3 фотографий и музыки.
- Интерактивное открытие, локальный предпросмотр, текстовая демо-ссылка. Ссылка не содержит медиа и не является секретной.
- S3, серверная публикация, QR и Robokassa — следующие этапы.

## Запуск локально
```bash
python3 -m http.server 8000 -d site
```
Открыть http://localhost:8000. Тесты модели: `node --test tests/gift.test.mjs`.
Браузерный smoke test: установить Playwright и Chromium, указать путь к браузеру через CHROMIUM_PATH при необходимости, выполнить `node tests/flow.mjs`.

## Тестовый VPS (Ubuntu 24.04, Caddy)
Тестовый HTTP по IP предназначен только для вымышленных данных. HTTPS, S3 и платежи — до коммерческого запуска.

### 1. Создать отдельный ключ (в консоли VPS как root)
```bash
id poslanie-deploy >/dev/null 2>&1 || useradd --system --user-group --create-home --home-dir /var/lib/poslanie-deploy --shell /usr/sbin/nologin poslanie-deploy
install -d -o poslanie-deploy -g poslanie-deploy -m 700 /var/lib/poslanie-deploy/.ssh
test -f /var/lib/poslanie-deploy/.ssh/github_preview || runuser -u poslanie-deploy -- ssh-keygen -q -t ed25519 -N '' -f /var/lib/poslanie-deploy/.ssh/github_preview -C poslanie-preview
cat /var/lib/poslanie-deploy/.ssh/github_preview.pub
```
В GitHub: Settings → Deploy keys → Add deploy key, вставить именно публичный ключ. **Не включать Allow write access.** Никому не передавать приватный ключ.

### 2. Подключить приватный репозиторий
Строка ключа хоста из официальной документации GitHub: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
```bash
printf '%s\n' 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' > /var/lib/poslanie-deploy/.ssh/known_hosts
chown poslanie-deploy:poslanie-deploy /var/lib/poslanie-deploy/.ssh/known_hosts
chmod 600 /var/lib/poslanie-deploy/.ssh/known_hosts
runuser -u poslanie-deploy -- env GIT_SSH_COMMAND='ssh -i /var/lib/poslanie-deploy/.ssh/github_preview -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=/var/lib/poslanie-deploy/.ssh/known_hosts' git clone --branch preview --single-branch git@github.com:Egor117ZH/poslanie.git /var/lib/poslanie-deploy/repo
bash /var/lib/poslanie-deploy/repo/deploy/setup-preview.sh
```
Убедиться, что git и Caddy уже установлены. Сервис обновляет только статический каталог site каждые 60 секунд без исполнения кода сайта на сервере. Публикация атомарная через символическую ссылку current. Удалять прежние версии можно вручную после проверки, какая версия активна.
