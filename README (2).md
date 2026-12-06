# Лабораторная работа №16
Исследование методов создания простого сервера с использованием фреймворка Express.js

**Студент:** Бартош Любомила, группа 477 (ББМО-01-23)

## Запуск

```bash
npm install
npm run task1   # или task2 ... task5
```

Все серверы работают на http://localhost:3000, запускать их нужно по одному (остановка: Ctrl+C).

## Что реализовано

| Файл | Задание | Что внутри |
|------|---------|------------|
| `task1.js` | 1 (базовый) | Страницы `/`, `/about`, `/contacts`, список маршрутов, дата и время |
| `task2.js` | 2 (средний) | CRUD `/api/books`, поиск `/api/books/search?author=`, ошибки 404 и 400 |
| `task3.js` | 3 (продвинутый) | Логирование, сжатие (gzip/deflate), лимит 100 запросов/мин (429), обработчик ошибок, `/error`, `/async-error` |
| `task4.js` | 4 (сложный) | Фильтры, пагинация, сортировка, поиск, `/api/books/stats`, проверка дубликатов, лог в `logs/operations.log` |
| `task5.js` | 5 (экспертный) | 100 книг по группе, JWT, роли, Joi, кэш 5 минут, экспорт/импорт CSV, рекомендации, Swagger `/api-docs` |

## Проверка

### Задание 1
Откройте в браузере `/`, `/about`, `/contacts`.

### Задание 2
```
GET    /api/books
GET    /api/books/1
GET    /api/books/search?author=Толстой
POST   /api/books         {"title":"Преступление и наказание","author":"Достоевский","year":1866}
PUT    /api/books/1       {"title":"Новое название","year":2024}
DELETE /api/books/1
GET    /api/books/999     -> 404
POST   /api/books         {"title":""} -> 400
```

### Задание 3
```
GET /api/books            (в консоли: [дата время] GET /api/books 200 - 5ms)
GET /api/books/999        -> {"error":"Книга не найдена","status":404}
GET /error                -> 500
GET /async-error          -> 500
```
Сжатие: `curl -H "Accept-Encoding: gzip" -I http://localhost:3000/api/books` (заголовок `Content-Encoding: gzip`).
Лимит: `set RATE_LIMIT_MAX=5` (Windows cmd) и `npm run task3`, после 5 запросов будет 429 с заголовками `X-RateLimit-*` и `Retry-After`.

### Задание 4
```
GET /api/books?author=Толстой
GET /api/books?year=1869
GET /api/books?yearFrom=1800&yearTo=1900
GET /api/books?limit=5&page=2
GET /api/books?sort=title    GET /api/books?sort=-year
GET /api/books?search=война
GET /api/books/stats
POST /api/books  {"title":"Отцы и дети","author":"Тургенев","year":1862}  -> 409 (дубликат)
```

### Задание 5
Откройте http://localhost:3000/api-docs: там можно протестировать все маршруты.

1. `POST /auth/login` с телом `{"email":"admin@example.com","password":"admin123"}` (или `user@example.com` / `user123`).
2. Скопируйте `token`, нажмите **Authorize** и вставьте его.
3. Проверьте `GET /api/books?limit=5&sort=-year`, `GET /api/books/1`, `POST /api/books/1/reviews`, `GET /api/books/export?format=csv`, `GET /api/books/recommendations`, `GET /api/books/available`, `GET /api/admin/stats`.

Права: добавление, изменение и удаление книг, импорт и `/api/admin/*` доступны только администратору (обычному пользователю вернётся 403). Повторный GET-запрос в течение 5 минут отдаётся из кэша (заголовок `X-Cache: HIT`).

## Фиксация изменений (Git)

Проще всего через сайт GitHub:

1. Создайте репозиторий (New repository, без README), нажмите **creating a new file**, создайте `README.md` и сделайте Commit в `main`.
2. **Add file → Upload files**, перетащите `task1.js`…`task5.js`, `package.json`, `README.md`, `.gitignore`.
3. Внизу выберите **Create a new branch for this commit and start a pull request**, название ветки `lab16`, нажмите **Propose changes**.
4. Нажмите **Create pull request**. Ссылку на него и сдайте.

Через терминал:

```bash
git init
git checkout -b lab16
git add .
git commit -m "Лабораторная работа №16: сервер на Express.js (задания 1-5)"
git remote add origin <URL_репозитория>
git push -u origin lab16
```
