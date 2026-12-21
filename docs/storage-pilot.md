# Тестовое хранилище POSLANIE

Пилот хранит готовые подарки в приватном бакете Timeweb Cloud `poslanie-gifts`. Точка входа S3 — `https://s3.twcstorage.ru`, регион — `ru-1`. Вход автора в пилот требует отдельного случайного кода. Для проверки используйте вымышленные имена и созданные для теста изображения.

У `poslanie-app` должны быть права «Чтение и запись» только на `poslanie-gifts`. API работает с префиксом `poslanie/pilot/v1/`. Пилот поддерживает бакет без истории версий, чтобы удаление убирало физические объекты. Если версионирование уже включали, сохраняются предыдущие версии, и сервис откажется запускаться с этим бакетом. [Права пользователей Timeweb](https://timeweb.cloud/docs/s3-storage/manage-storage/additional-users) · [Версионирование в Timeweb](https://timeweb.cloud/docs/s3-storage/supported-features/s3-object-versioning)

## Установка на VPS

Понадобятся Node.js 24 LTS, pnpm 11, существующий Caddy, OpenSSL и шрифт `DejaVuSans.ttf` из пакета Ubuntu `fonts-dejavu-core`. Команды выполняются в консоли VPS. Установка зависимостей `pnpm` выполняется от пользователя `poslanie-deploy`.

```bash
sudo -u poslanie-deploy git -C /var/lib/poslanie-deploy/repo fetch --no-tags origin preview
sudo -u poslanie-deploy git -C /var/lib/poslanie-deploy/repo rev-parse --verify FETCH_HEAD
```

Укажите проверенный SHA релиза из `preview` вместо `SHA_РЕЛИЗА` и выполните команды. Каталог `current` переключается только после установки зависимостей.

```bash
set -o pipefail
release=SHA_РЕЛИЗА
repo=/var/lib/poslanie-deploy/repo
target=/opt/poslanie-storage/releases/$release
sudo install -d -m 755 -o root -g root /opt/poslanie-storage/releases
sudo install -d -m 755 -o poslanie-deploy -g poslanie-deploy "$target"
sudo -u poslanie-deploy git -C "$repo" archive "$release" deploy server site | sudo -u poslanie-deploy tar -xf - -C "$target"
sudo -u poslanie-deploy -H pnpm --dir "$target/server" install --prod --frozen-lockfile --package-import-method=copy
sudo chown -R root:root "$target"
sudo ln -sfn "$target" /opt/poslanie-storage/.next
sudo mv -Tf /opt/poslanie-storage/.next /opt/poslanie-storage/current
```

## Ввод ключей

Запустите скрипт через `sudo`. Вставьте в два скрытых поля значения S3 Access Key и S3 Secret Key пользователя `poslanie-app`. Скрипт запишет их и два отдельных локальных секрета в `/etc/poslanie/storage.env` с правами `0600`. Systemd передаёт значения в окружение процесса. В GitHub, браузерном коде и командах с аргументами ключей нет.

```bash
sudo bash /opt/poslanie-storage/current/deploy/set-storage-env.sh
sudo install -m 644 /opt/poslanie-storage/current/deploy/poslanie-storage.service /etc/systemd/system/poslanie-storage.service
sudo systemctl daemon-reload
sudo systemctl enable --now poslanie-storage.service
curl -fsS http://127.0.0.1:8788/api/storage/status
```

В существующий HTTPS-блок `poslanie.store` в Caddyfile добавьте содержимое фрагмента `deploy/storage.caddy`. Оставьте существующие маршруты и корень `/var/www/poslanie/current`. Для маршрута хранилища отключите журналирование URL запросов, если на сайте включён access log: запрос медиа содержит ограниченную по сроку ссылку. Приложение само не логирует URL, авторизационные заголовки и содержимое запросов.

```bash
sudo caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
sudo systemctl reload caddy
curl -fsS https://poslanie.store/api/storage/status
```

Статический сайт по-прежнему обновляется своим таймером. Бэкенд обновляется отдельной установкой релиза и `sudo systemctl restart poslanie-storage.service`. SQLite с состояниями, сроками и хешами ссылок хранится в `/var/lib/poslanie-storage/`. Медиа и сценарии лежат в S3. При переносе сервиса перенесите индекс вместе с конфигурацией, иначе связь с существующими подарками и автоматическая очистка потеряются.

## Проверка с вымышленными данными

Команда ниже использует ключи через окружение systemd, пишет одну сгенерированную картинку в S3, проверяет отказ без авторизации, подписанное чтение и удаление. Ключи и подписанный URL в вывод не попадают.

```bash
sudo systemd-run --pipe --wait --collect \
  -p EnvironmentFile=/etc/poslanie/storage.env \
  -p 'Environment=PATH=/usr/local/bin:/usr/bin' \
  /usr/bin/env node /opt/poslanie-storage/current/server/smoke-timeweb.mjs
```

Для проверки интерфейса откройте быстрый предпросмотр или подтвердите сценарий в полном редакторе и выберите «Опубликовать тестовый подарок». Код пилота можно прочитать владельцу сервера в своей консоли командой `sudo grep '^POSLANIE_PILOT_TOKEN=' /etc/poslanie/storage.env`. Введите только значение после знака `=` в поле «Код пилота». В отдельном окне откройте ссылку получателя, а в ссылке управления проверьте отзыв, замену ссылки и удаление. Ссылку управления храните отдельно от ссылки получателя.

## Поведение пилота

- Хранение отсчитывается с публикации. В интерфейсе можно выбрать от 1 до 30 дней хранения и от 1 до 30 дней действия ссылки, по умолчанию 30 дней. Ссылка истекает самое позднее вместе с хранением. API по-прежнему принимает срок ссылки в часах, от 1 до 720.
- В панели управления можно изменить срок действующей ссылки с момента сохранения, оставив адрес прежним. При сокращении хранения сервер при необходимости сокращает срок ссылки. Если доступ уже закрыт, создатель может выпустить новую ссылку.
- Сервер блокирует просмотр, медиа и экспорт до даты открытия и после истечения срока. Отзыв перестаёт разрешать новые запросы сразу. У уже скачанной копии остаётся её содержимое.
- Очистка каждые 60 секунд закрывает просроченные подарки и удаляет файлы по префиксу подарка. Неудачные удаления повторяются. Если VPS был выключен, очистка начнётся после запуска.
- Фото JPG, PNG или WebP до 8 МБ и 24 мегапикселей пересобираются в WebP до 1600 px без данных EXIF. Музыка MP3, WAV и OGG до 15 МБ. Общий предел — 24 МБ медиа и 18 файлов на один тестовый подарок.
- HTML включает интерфейс, иллюстрации, загруженные фото и музыку, которые читаются без сети. ZIP включает HTML и исходные файлы подарка после обработки. PDF передаёт текст и загруженные изображения. Архив медиа содержит отдельные файлы. Скачивания в браузере уже выданных копий отозвать нельзя.
- Автор задаёт, показывать ли получателю предусмотренный экспорт. Это управляет серверной выдачей архивов, но не мешает сохранить уже показанное изображение средствами браузера.

Локальная интеграционная проверка: `node --test server/storage.test.mjs` после установки зависимостей. Она запускает API и тестовый S3-совместимый HTTP-стенд на loopback. Установите `POSLANIE_BROWSER_TEST=1` при наличии Playwright и Chromium, чтобы проверить автономный HTML в браузере с заблокированной сетью.

## Резервное копирование SQLite

На VPS таймер `poslanie-sqlite-backup.timer` запускает копирование ежедневно с 03:35 до 03:40 по Москве. Процесс создаёт согласованный SQLite-снимок через online backup API, сжимает его и сохраняет в приватном S3 под отдельным префиксом `poslanie/backups/sqlite/v1/`. Остаются семь последних дневных снимков. Очистка выполняется после успешной загрузки и проверки восстановленной базы.

Проверка скачивает снимок из S3 и восстанавливает его во временный файл. Она сверяет контрольную сумму, проверяет целостность SQLite и наличие таблиц подарков, ссылок и тестовых заказов. При создании копии также сверяется число строк в этих таблицах. В рабочую базу тест восстановления ничего не записывает. Копия содержит индекс SQLite, а сценарии и медиа по-прежнему хранятся как отдельные объекты S3.

```bash
sudo systemctl list-timers --all poslanie-sqlite-backup.timer
sudo journalctl -u poslanie-sqlite-backup.service -n 20 --no-pager
sudo systemctl start poslanie-sqlite-backup.service
sudo systemd-run --pipe --wait --collect \
  -p EnvironmentFile=/etc/poslanie/storage.env \
  /usr/local/bin/node /usr/local/lib/poslanie/backup-sqlite.mjs verify-latest
```

Для установки на новом VPS скопируйте скрипт из `deploy/backup-sqlite.mjs` в `/usr/local/lib/poslanie/`, а две единицы systemd из `deploy/` — в `/etc/systemd/system/`. Выполните `systemctl daemon-reload`, запустите пробное копирование и включите таймер командой `systemctl enable --now poslanie-sqlite-backup.timer`. Скопированные файлы принадлежат root. Снимок ограничен 16 МБ, чтобы исключить непредвиденный рост использования памяти и хранилища. При приближении к пределу пересмотрите размер и политику хранения.
