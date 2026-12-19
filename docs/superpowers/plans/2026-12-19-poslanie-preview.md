# POSLANIE Preview Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** рабочий интерактивный прототип.
**Architecture:** статический сайт, модель подарка отдельно от UI, Caddy обслуживает site.
**Tech Stack:** HTML, CSS, JS ES modules, node:test, Chromium.
**Spec:** docs/superpowers/specs/2026-12-19-poslanie-mvp-design.md

## Global Constraints
- Три шаблона, русский интерфейс, без реальных платежей и хранения пользовательских материалов.
- Тёмный кинематографичный дизайн; лёгкие локальные изображения.
- Ссылки только текстовые демо; фото и музыка не передаются получателю.

## Review Focus
- Некорректная ссылка не ломает страницу; неизвестный шаблон отвергается.
- Длинный и потенциально опасный текст отображается буквально.
- Мобильная ширина 390px не вызывает горизонтальной прокрутки.
- Редактор открывает интерактивную сцену; текстовая ссылка воспроизводит содержание.
- Сторонние данные и секреты не коммитятся.

### Task 1: Модель
- [ ] RED: tests/gift.test.mjs проверяет каталог, валидацию и ссылку.
- [ ] GREEN: site/gift.mjs экспортирует TEMPLATES, normalizeDraft, encodeGift, decodeGift.
- [ ] node --test tests/gift.test.mjs → все тесты проходят.

### Task 2: Интерфейс и редактор
- [ ] RED: tests/flow.mjs проверяет выбор шаблона, редактор, открытие, ссылку и мобильную версию.
- [ ] GREEN: site/index.html, site/styles.css, site/app.mjs, site/assets.
- [ ] node tests/flow.mjs → все проверки проходят.

### Task 3: Деплой
- [ ] README и deploy/setup-preview.sh документируют установку отдельного read-only ключа, pull, Caddy и timer.
- [ ] bash -n deploy/setup-preview.sh, проверка ограничений, подтверждение GitHub.
