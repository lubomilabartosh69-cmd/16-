// Задание 4 (Сложный уровень): API библиотеки — фильтрация, пагинация, сортировка, поиск, статистика
const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = 3000;
const CURRENT_YEAR = new Date().getFullYear();

app.use(express.json());

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- Логирование операций в файл ----------
const LOG_DIR = path.join(__dirname, 'logs');
const LOG_FILE = path.join(LOG_DIR, 'operations.log');
fs.mkdirSync(LOG_DIR, { recursive: true });

function logOperation(action, details) {
  const line = `[${new Date().toISOString()}] ${action} ${JSON.stringify(details)}\n`;
  fs.appendFile(LOG_FILE, line, (err) => {
    if (err) console.error('Не удалось записать лог:', err.message);
  });
}

// ---------- Данные ----------
let books = [
  { id: 1, title: 'Война и мир', author: 'Толстой', year: 1869, genre: 'роман' },
  { id: 2, title: 'Анна Каренина', author: 'Толстой', year: 1877, genre: 'роман' },
  { id: 3, title: 'Преступление и наказание', author: 'Достоевский', year: 1866, genre: 'роман' },
  { id: 4, title: 'Идиот', author: 'Достоевский', year: 1869, genre: 'роман' },
  { id: 5, title: 'Мастер и Маргарита', author: 'Булгаков', year: 1967, genre: 'роман' },
  { id: 6, title: 'Собачье сердце', author: 'Булгаков', year: 1925, genre: 'повесть' },
  { id: 7, title: 'Евгений Онегин', author: 'Пушкин', year: 1833, genre: 'поэзия' },
  { id: 8, title: 'Капитанская дочка', author: 'Пушкин', year: 1836, genre: 'повесть' },
  { id: 9, title: 'Ревизор', author: 'Гоголь', year: 1836, genre: 'драма' },
  { id: 10, title: 'Мёртвые души', author: 'Гоголь', year: 1842, genre: 'поэма' },
  { id: 11, title: 'Вишнёвый сад', author: 'Чехов', year: 1904, genre: 'драма' },
  { id: 12, title: 'Отцы и дети', author: 'Тургенев', year: 1862, genre: 'роман' },
];
let nextId = 13;

// ---------- Вспомогательные функции ----------
const SORT_FIELDS = ['id', 'title', 'author', 'year', 'genre'];

function intParam(value, name, { min = -Infinity, max = Infinity } = {}) {
  if (!/^-?\d+$/.test(String(value))) throw new HttpError(400, `Параметр "${name}" должен быть целым числом`);
  const n = Number(value);
  if (n < min || n > max) throw new HttpError(400, `Параметр "${name}" должен быть от ${min} до ${max}`);
  return n;
}

// Валидация входных данных. partial=true для PUT
function validateBook(body, partial = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Тело запроса должно быть JSON-объектом');
  }
  const { title, author, year, genre } = body;
  if (!partial || title !== undefined) {
    if (typeof title !== 'string' || title.trim() === '') throw new HttpError(400, 'Название не должно быть пустым');
    if (title.trim().length > 200) throw new HttpError(400, 'Название слишком длинное (максимум 200 символов)');
  }
  if (!partial || author !== undefined) {
    if (typeof author !== 'string' || author.trim() === '') throw new HttpError(400, 'Автор не должен быть пустым');
  }
  if (!partial || year !== undefined) {
    if (!Number.isInteger(year) || year < 1 || year > CURRENT_YEAR) {
      throw new HttpError(400, `Год должен быть целым числом от 1 до ${CURRENT_YEAR}`);
    }
  }
  if (genre !== undefined && (typeof genre !== 'string' || genre.trim() === '')) {
    throw new HttpError(400, 'Жанр должен быть непустой строкой');
  }
  if (partial && [title, author, year, genre].every((v) => v === undefined)) {
    throw new HttpError(400, 'Нужно передать хотя бы одно поле: title, author, year или genre');
  }
}

function isDuplicate(title, author, exceptId = null) {
  const t = title.trim().toLowerCase();
  const a = author.trim().toLowerCase();
  return books.some((b) => b.id !== exceptId && b.title.toLowerCase() === t && b.author.toLowerCase() === a);
}

function findBook(idParam) {
  const id = Number(idParam);
  const book = Number.isInteger(id) ? books.find((b) => b.id === id) : undefined;
  if (!book) throw new HttpError(404, 'Книга не найдена');
  return book;
}

// ---------- Маршруты ----------
const router = express.Router();

// GET /api/books?author=&year=&yearFrom=&yearTo=&search=&sort=&limit=&page=
router.get('/', (req, res) => {
  const { author, search, sort } = req.query;
  let result = [...books];

  // Фильтрация
  if (author) {
    const q = String(author).toLowerCase();
    result = result.filter((b) => b.author.toLowerCase().includes(q));
  }
  if (req.query.year !== undefined) {
    const year = intParam(req.query.year, 'year');
    result = result.filter((b) => b.year === year);
  }
  if (req.query.yearFrom !== undefined) {
    const yearFrom = intParam(req.query.yearFrom, 'yearFrom');
    result = result.filter((b) => b.year >= yearFrom);
  }
  if (req.query.yearTo !== undefined) {
    const yearTo = intParam(req.query.yearTo, 'yearTo');
    result = result.filter((b) => b.year <= yearTo);
  }

  // Поиск по названию или автору
  if (search) {
    const q = String(search).toLowerCase();
    result = result.filter((b) => b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q));
  }

  // Сортировка: sort=title | sort=-year | sort=author,-year
  if (sort) {
    const rules = String(sort)
      .split(',')
      .map((raw) => ({ field: raw.replace(/^-/, ''), dir: raw.startsWith('-') ? -1 : 1 }));
    const bad = rules.find((r) => !SORT_FIELDS.includes(r.field));
    if (bad) throw new HttpError(400, `Недопустимое поле сортировки "${bad.field}". Доступно: ${SORT_FIELDS.join(', ')}`);
    result.sort((a, b) => {
      for (const { field, dir } of rules) {
        const x = a[field];
        const y = b[field];
        const cmp = typeof x === 'string' ? x.localeCompare(y, 'ru') : x - y;
        if (cmp !== 0) return cmp * dir;
      }
      return 0;
    });
  }

  // Пагинация
  const limit = req.query.limit !== undefined ? intParam(req.query.limit, 'limit', { min: 1, max: 100 }) : 10;
  const page = req.query.page !== undefined ? intParam(req.query.page, 'page', { min: 1 }) : 1;
  const total = result.length;

  res.json({
    total,
    page,
    limit,
    pages: Math.ceil(total / limit),
    data: result.slice((page - 1) * limit, page * limit),
  });
});

// GET /api/books/stats (до /:id!)
router.get('/stats', (req, res) => {
  const byAuthor = {};
  const byGenre = {};
  for (const b of books) {
    byAuthor[b.author] = (byAuthor[b.author] || 0) + 1;
    const g = b.genre || 'не указан';
    byGenre[g] = (byGenre[g] || 0) + 1;
  }
  const years = books.map((b) => b.year);
  res.json({
    total: books.length,
    byAuthor,
    oldestYear: years.length ? Math.min(...years) : null,
    newestYear: years.length ? Math.max(...years) : null,
    byGenre,
  });
});

// GET /api/books/:id
router.get('/:id', (req, res) => {
  res.json(findBook(req.params.id));
});

// POST /api/books
router.post('/', (req, res) => {
  validateBook(req.body);
  const { title, author, year, genre } = req.body;
  if (isDuplicate(title, author)) throw new HttpError(409, 'Такая книга (название + автор) уже существует');
  const book = { id: nextId++, title: title.trim(), author: author.trim(), year };
  if (genre !== undefined) book.genre = genre.trim();
  books.push(book);
  logOperation('CREATE', book);
  res.status(201).json(book);
});

// PUT /api/books/:id
router.put('/:id', (req, res) => {
  const book = findBook(req.params.id);
  validateBook(req.body, true);
  const title = req.body.title !== undefined ? req.body.title.trim() : book.title;
  const author = req.body.author !== undefined ? req.body.author.trim() : book.author;
  if (isDuplicate(title, author, book.id)) throw new HttpError(409, 'Такая книга (название + автор) уже существует');
  book.title = title;
  book.author = author;
  if (req.body.year !== undefined) book.year = req.body.year;
  if (req.body.genre !== undefined) book.genre = req.body.genre.trim();
  logOperation('UPDATE', book);
  res.json(book);
});

// DELETE /api/books/:id
router.delete('/:id', (req, res) => {
  const book = findBook(req.params.id);
  books = books.filter((b) => b.id !== book.id);
  logOperation('DELETE', { id: book.id, title: book.title });
  res.json({ message: 'Книга успешно удалена', id: book.id });
});

app.use('/api/books', router);

app.use((req, res, next) => next(new HttpError(404, 'Маршрут не найден')));

app.use((err, req, res, next) => {
  let status = err.status || 500;
  let message = err.message;
  if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Некорректный JSON в теле запроса';
  }
  if (status >= 500) {
    console.error(err);
    message = 'Внутренняя ошибка сервера';
  }
  res.status(status).json({ error: message, status });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}/api/books`);
  console.log(`Операции пишутся в файл: ${LOG_FILE}`);
});
