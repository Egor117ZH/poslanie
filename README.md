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

### 1. Публичный репозиторий: загрузка без SSH-ключей
В консоли VPS как root:
```bash
id poslanie-deploy >/dev/null 2>&1 || useradd --system --user-group --create-home --home-dir /var/lib/poslanie-deploy --shell /usr/sbin/nologin poslanie-deploy
runuser -u poslanie-deploy -- env GIT_TERMINAL_PROMPT=0 git clone --branch preview --single-branch https://github.com/Egor117ZH/poslanie.git /var/lib/poslanie-deploy/repo
bash /var/lib/poslanie-deploy/repo/deploy/setup-preview.sh
```
Убедиться, что git и Caddy уже установлены. Сервис обновляет только статический каталог site каждые 60 секунд без исполнения кода сайта на сервере. Публикация атомарная через символическую ссылку current. Удалять прежние версии можно вручную после проверки активной версии.
