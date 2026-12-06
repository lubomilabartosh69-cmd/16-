// Задание 5 (Экспертный уровень): полноценное REST API библиотеки
// Генерация данных по группе, JWT, роли, Swagger (/api-docs), Joi, кэш (5 минут), CSV/JSON
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const Joi = require('joi');
const swaggerUi = require('swagger-ui-express');

const app = express();
const PORT = 3000;
const GROUP = 'ББМО-01-23';
const BOOKS_COUNT = 100;
const JWT_SECRET = process.env.JWT_SECRET || 'lab16-dev-secret-change-me';
const CACHE_TTL_MS = 5 * 60 * 1000;
const CURRENT_YEAR = new Date().getFullYear();

app.use(express.json());

class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

// =====================================================================
// 1. Генерация данных на основе номера группы
// =====================================================================
function seedFromString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GENRES = ['роман', 'фантастика', 'детектив', 'фэнтези', 'историческая проза', 'поэзия', 'научпоп', 'приключения'];

// Прилагательные в трёх родах (м, ж, ср) и существительные с указанием рода
const ADJECTIVES = [
  ['Тихий', 'Тихая', 'Тихое'], ['Последний', 'Последняя', 'Последнее'], ['Старый', 'Старая', 'Старое'],
  ['Далёкий', 'Далёкая', 'Далёкое'], ['Забытый', 'Забытая', 'Забытое'], ['Северный', 'Северная', 'Северное'],
  ['Тёмный', 'Тёмная', 'Тёмное'], ['Золотой', 'Золотая', 'Золотое'], ['Загадочный', 'Загадочная', 'Загадочное'],
  ['Белый', 'Белая', 'Белое'], ['Вечный', 'Вечная', 'Вечное'], ['Холодный', 'Холодная', 'Холодное'],
];
const NOUNS = [
  ['дом', 0], ['город', 0], ['остров', 0], ['поезд', 0], ['сад', 0], ['путь', 0], ['ветер', 0],
  ['дорога', 1], ['река', 1], ['зима', 1], ['башня', 1], ['тайна', 1], ['песня', 1], ['ночь', 1],
  ['море', 2], ['письмо', 2], ['зеркало', 2], ['лето', 2], ['окно', 2], ['озеро', 2],
];
const SURNAMES = ['Иванов', 'Петров', 'Сидоров', 'Смирнов', 'Кузнецов', 'Попов', 'Васильев', 'Новиков', 'Фёдоров', 'Морозов', 'Волков', 'Соколов'];
const FIRST_NAMES = ['Александр', 'Алексей', 'Андрей', 'Дмитрий', 'Иван', 'Максим', 'Николай', 'Сергей', 'Владимир', 'Павел'];

function isbnCheckDigit(d12) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d12[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10;
}
const formatIsbn = (d) => `${d.slice(0, 3)}-${d[3]}-${d.slice(4, 9)}-${d.slice(9, 12)}-${d[12]}`;

function isValidIsbn13(value) {
  const d = String(value).replace(/-/g, '');
  return /^\d{13}$/.test(d) && isbnCheckDigit(d.slice(0, 12)) === Number(d[12]);
}

function generateIsbn(rnd, used) {
  for (;;) {
    let d = '9785';
    for (let i = 0; i < 8; i++) d += Math.floor(rnd() * 10);
    d += isbnCheckDigit(d);
    if (!used.has(d)) {
      used.add(d);
      return formatIsbn(d);
    }
  }
}

function generateBooks(group, count) {
  const rnd = mulberry32(seedFromString(group));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

  // Пул авторов, у каждого свой «любимый» жанр
  const authors = Array.from({ length: 25 }, () => ({
    name: `${pick(SURNAMES)} ${pick(FIRST_NAMES)}`,
    genre: pick(GENRES),
  }));

  const usedTitles = new Set();
  const usedIsbn = new Set();
  const readers = ['Анна Смирнова', 'Иван Петров', 'Мария Кузнецова', 'Сергей Волков'];
  const list = [];

  for (let id = 1; id <= count; id++) {
    let title;
    do {
      const adj = pick(ADJECTIVES);
      const [noun, gender] = pick(NOUNS);
      title = `${adj[gender]} ${noun}`;
    } while (usedTitles.has(title));
    usedTitles.add(title);

    const author = pick(authors);
    const borrowed = rnd() < 0.25;
    list.push({
      id,
      title,
      author: author.name,
      year: 1950 + Math.floor(rnd() * (CURRENT_YEAR - 1950 + 1)),
      genre: rnd() < 0.7 ? author.genre : pick(GENRES),
      isbn: generateIsbn(rnd, usedIsbn),
      available: !borrowed,
      borrowedBy: borrowed ? pick(readers) : null,
      reviews: [],
    });
  }
  return list;
}

let books = generateBooks(GROUP, BOOKS_COUNT);
let nextBookId = books.length + 1;
let nextReviewId = 1;

// =====================================================================
// Пользователи (в памяти). Администратор создаётся при запуске.
// =====================================================================
const users = [
  { id: 1, email: 'admin@example.com', name: 'Администратор', role: 'admin', passwordHash: bcrypt.hashSync('admin123', 10) },
  { id: 2, email: 'user@example.com', name: 'Читатель', role: 'user', passwordHash: bcrypt.hashSync('user123', 10) },
];
let nextUserId = 3;

// =====================================================================
// 6. Валидация (Joi, с кастомными правилами для ISBN, года, жанра)
// =====================================================================
const isbnRule = Joi.string().custom((value, helpers) => (isValidIsbn13(value) ? value : helpers.error('isbn.invalid')))
  .messages({ 'isbn.invalid': 'Некорректный ISBN-13 (нужно 13 цифр с верной контрольной цифрой)' });
const yearRule = Joi.number().integer().min(1000).max(CURRENT_YEAR)
  .messages({ 'number.max': `Год издания не может быть больше ${CURRENT_YEAR}`, 'number.min': 'Год издания не может быть меньше 1000' });
const genreRule = Joi.string().valid(...GENRES).messages({ 'any.only': `Жанр должен быть одним из: ${GENRES.join(', ')}` });

const schemas = {
  register: Joi.object({
    email: Joi.string().email().required(),
    password: Joi.string().min(6).max(100).required(),
    name: Joi.string().trim().min(2).max(100).required(),
  }),
  login: Joi.object({ email: Joi.string().email().required(), password: Joi.string().required() }),
  bookCreate: Joi.object({
    title: Joi.string().trim().min(1).max(200).required(),
    author: Joi.string().trim().min(1).max(200).required(),
    year: yearRule.required(),
    genre: genreRule.required(),
    isbn: isbnRule,
  }),
  bookUpdate: Joi.object({
    title: Joi.string().trim().min(1).max(200),
    author: Joi.string().trim().min(1).max(200),
    year: yearRule,
    genre: genreRule,
    isbn: isbnRule,
  }).min(1),
  review: Joi.object({
    rating: Joi.number().integer().min(1).max(5).required(),
    comment: Joi.string().trim().max(1000).allow(''),
  }),
  role: Joi.object({ role: Joi.string().valid('user', 'admin').required() }),
  list: Joi.object({
    author: Joi.string().trim(),
    genre: genreRule,
    search: Joi.string().trim(),
    year: Joi.number().integer(),
    yearFrom: Joi.number().integer(),
    yearTo: Joi.number().integer(),
    available: Joi.boolean(),
    sort: Joi.string().pattern(/^-?(id|title|author|year|genre)(,-?(id|title|author|year|genre))*$/)
      .messages({ 'string.pattern.base': 'sort: допустимые поля id, title, author, year, genre (например -year,title)' }),
    limit: Joi.number().integer().min(1).max(100).default(10),
    page: Joi.number().integer().min(1).default(1),
  }),
  recommendations: Joi.object({ genre: genreRule }),
  export: Joi.object({ format: Joi.string().valid('json', 'csv').default('json') }),
};

// validate(schema, 'body' | 'query') -> результат кладётся в req.valid[source]
const validate = (schema, source = 'body') => (req, res, next) => {
  const { error, value } = schema.validate(req[source], { abortEarly: false, stripUnknown: true });
  if (error) {
    return next(new HttpError(400, 'Ошибка валидации', error.details.map((d) => d.message)));
  }
  req.valid = req.valid || {};
  req.valid[source] = value;
  next();
};

// =====================================================================
// 2. Аутентификация и авторизация (JWT)
// =====================================================================
function authenticate(req, res, next) {
  const [type, token] = (req.get('Authorization') || '').split(' ');
  if (type !== 'Bearer' || !token) {
    return next(new HttpError(401, 'Требуется токен: заголовок Authorization: Bearer <token>'));
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch (e) {
    next(new HttpError(401, 'Недействительный или просроченный токен'));
  }
}

const requireRole = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : next(new HttpError(403, 'Недостаточно прав для этой операции'));

// =====================================================================
// 7. Кэширование GET-запросов (in-memory, 5 минут)
// =====================================================================
const cache = new Map();

function cached(req, res, next) {
  const key = `${req.user.id}:${req.originalUrl}`;
  const entry = cache.get(key);
  if (entry && entry.expiresAt > Date.now()) {
    res.set('X-Cache', 'HIT');
    return res.status(200).json(entry.body);
  }
  res.set('X-Cache', 'MISS');
  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode === 200) cache.set(key, { body, expiresAt: Date.now() + CACHE_TTL_MS });
    return originalJson(body);
  };
  next();
}
const invalidateCache = () => cache.clear();

// =====================================================================
// Вспомогательные функции
// =====================================================================
const avgRating = (b) =>
  b.reviews.length ? Math.round((b.reviews.reduce((s, r) => s + r.rating, 0) / b.reviews.length) * 100) / 100 : null;

function bookView(b, withReviews = false) {
  const { reviews, ...rest } = b;
  const out = { ...rest, reviewsCount: reviews.length, avgRating: avgRating(b) };
  if (withReviews) out.reviews = reviews;
  return out;
}

function findBook(idParam) {
  const id = Number(idParam);
  const book = Number.isInteger(id) ? books.find((b) => b.id === id) : undefined;
  if (!book) throw new HttpError(404, 'Книга не найдена');
  return book;
}

// Фильтрация + поиск + сортировка + пагинация
function queryBooks(q) {
  let result = [...books];
  if (q.author) result = result.filter((b) => b.author.toLowerCase().includes(q.author.toLowerCase()));
  if (q.genre) result = result.filter((b) => b.genre === q.genre);
  if (q.year !== undefined) result = result.filter((b) => b.year === q.year);
  if (q.yearFrom !== undefined) result = result.filter((b) => b.year >= q.yearFrom);
  if (q.yearTo !== undefined) result = result.filter((b) => b.year <= q.yearTo);
  if (q.available !== undefined) result = result.filter((b) => b.available === q.available);
  if (q.search) {
    const s = q.search.toLowerCase();
    result = result.filter((b) => b.title.toLowerCase().includes(s) || b.author.toLowerCase().includes(s));
  }
  if (q.sort) {
    const rules = q.sort.split(',').map((raw) => ({ field: raw.replace(/^-/, ''), dir: raw.startsWith('-') ? -1 : 1 }));
    result.sort((a, b) => {
      for (const { field, dir } of rules) {
        const cmp = typeof a[field] === 'string' ? a[field].localeCompare(b[field], 'ru') : a[field] - b[field];
        if (cmp !== 0) return cmp * dir;
      }
      return 0;
    });
  }
  const total = result.length;
  return {
    total,
    page: q.page,
    limit: q.limit,
    pages: Math.ceil(total / q.limit),
    data: result.slice((q.page - 1) * q.limit, q.page * q.limit).map((b) => bookView(b)),
  };
}

// CSV
const csvEscape = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const endRow = () => {
    row.push(field);
    field = '';
    if (row.some((x) => x !== '')) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
    } else field += c;
  }
  endRow();
  return rows;
}

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// =====================================================================
// Маршруты: /auth
// =====================================================================
const auth = express.Router();

auth.post('/register', validate(schemas.register), asyncHandler(async (req, res) => {
  const { email, password, name } = req.valid.body;
  if (users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
    throw new HttpError(409, 'Пользователь с таким email уже существует');
  }
  const user = { id: nextUserId++, email, name, role: 'user', passwordHash: await bcrypt.hash(password, 10) };
  users.push(user);
  res.status(201).json({ message: 'Регистрация прошла успешно', user: { id: user.id, email, name, role: user.role } });
}));

auth.post('/login', validate(schemas.login), asyncHandler(async (req, res) => {
  const { email, password } = req.valid.body;
  const user = users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, 'Неверный email или пароль');
  }
  const token = jwt.sign({ id: user.id, email: user.email, name: user.name, role: user.role }, JWT_SECRET, { expiresIn: '2h' });
  res.json({ token, tokenType: 'Bearer', expiresIn: '2h', user: { id: user.id, email: user.email, name: user.name, role: user.role } });
}));

app.use('/auth', auth);

// =====================================================================
// Маршруты: /api/books (все защищены JWT)
// =====================================================================
const booksRouter = express.Router();
booksRouter.use(authenticate);

// GET /api/books — фильтрация, пагинация, сортировка, поиск
booksRouter.get('/', validate(schemas.list, 'query'), cached, (req, res) => {
  res.json(queryBooks(req.valid.query));
});

// 4. Расширенные возможности (идут ДО /:id)
booksRouter.get('/export', validate(schemas.export, 'query'), (req, res) => {
  const list = books.map((b) => bookView(b));
  if (req.valid.query.format === 'csv') {
    const cols = ['id', 'title', 'author', 'year', 'genre', 'isbn', 'available', 'borrowedBy', 'reviewsCount', 'avgRating'];
    const lines = [cols.join(',')].concat(list.map((b) => cols.map((c) => csvEscape(b[c])).join(',')));
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="books.csv"');
    return res.send('﻿' + lines.join('\n'));
  }
  res.set('Content-Disposition', 'attachment; filename="books.json"');
  res.json(list);
});

// POST /api/books/import — тело запроса: CSV-текст (Content-Type: text/csv), только администратор
// Колонки: title,author,year,genre[,isbn]
booksRouter.post('/import', requireRole('admin'), express.text({ type: ['text/csv', 'text/plain', 'application/csv'], limit: '1mb' }), (req, res) => {
  if (typeof req.body !== 'string' || req.body.trim() === '') {
    throw new HttpError(400, 'Отправьте CSV в теле запроса с заголовком Content-Type: text/csv');
  }
  const rows = parseCsv(req.body);
  const header = rows.shift().map((h) => h.trim().toLowerCase());
  for (const required of ['title', 'author', 'year', 'genre']) {
    if (!header.includes(required)) throw new HttpError(400, `В CSV нет обязательной колонки "${required}"`);
  }
  const rnd = Math.random;
  const usedIsbn = new Set(books.map((b) => b.isbn.replace(/-/g, '')));
  const result = { added: 0, skipped: 0, errors: [] };

  rows.forEach((cells, idx) => {
    const line = idx + 2;
    const raw = {};
    header.forEach((h, i) => { if ((cells[i] || '').trim() !== '') raw[h] = cells[i].trim(); });
    if (raw.year !== undefined) raw.year = Number(raw.year);
    const { error, value } = schemas.bookCreate.validate(raw, { abortEarly: false, stripUnknown: true });
    if (error) {
      result.errors.push({ line, errors: error.details.map((d) => d.message) });
      return;
    }
    const isbn = value.isbn ? formatIsbn(value.isbn.replace(/-/g, '')) : generateIsbn(rnd, usedIsbn);
    const dup = books.some((b) => b.isbn === isbn || (b.title.toLowerCase() === value.title.toLowerCase() && b.author.toLowerCase() === value.author.toLowerCase()));
    if (dup) { result.skipped++; return; }
    usedIsbn.add(isbn.replace(/-/g, ''));
    books.push({ id: nextBookId++, ...value, isbn, available: true, borrowedBy: null, reviews: [] });
    result.added++;
  });

  invalidateCache();
  res.status(201).json(result);
});

// GET /api/books/recommendations[?genre=роман]
booksRouter.get('/recommendations', validate(schemas.recommendations, 'query'), cached, (req, res) => {
  const reviewedIds = new Set();
  const likedGenres = new Set();
  for (const b of books) {
    for (const r of b.reviews) {
      if (r.userId === req.user.id) {
        reviewedIds.add(b.id);
        if (r.rating >= 4) likedGenres.add(b.genre);
      }
    }
  }
  let basedOn;
  let genres;
  if (req.valid.query.genre) {
    genres = [req.valid.query.genre];
    basedOn = `жанр "${req.valid.query.genre}"`;
  } else if (likedGenres.size) {
    genres = [...likedGenres];
    basedOn = `ваши оценки (жанры: ${genres.join(', ')})`;
  } else {
    genres = null;
    basedOn = 'самые популярные книги (у вас пока нет оценок)';
  }
  const data = books
    .filter((b) => !reviewedIds.has(b.id) && (!genres || genres.includes(b.genre)))
    .sort((a, b) => (avgRating(b) || 0) - (avgRating(a) || 0) || a.id - b.id)
    .slice(0, 10)
    .map((b) => bookView(b));
  res.json({ basedOn, data });
});

// GET /api/books/available — не взятые читателями
booksRouter.get('/available', validate(schemas.list, 'query'), cached, (req, res) => {
  res.json(queryBooks({ ...req.valid.query, available: true }));
});

// GET /api/books/:id — книга с отзывами
booksRouter.get('/:id', cached, (req, res) => {
  res.json(bookView(findBook(req.params.id), true));
});

// POST /api/books — только администратор
booksRouter.post('/', requireRole('admin'), validate(schemas.bookCreate), (req, res) => {
  const data = req.valid.body;
  if (books.some((b) => b.title.toLowerCase() === data.title.toLowerCase() && b.author.toLowerCase() === data.author.toLowerCase())) {
    throw new HttpError(409, 'Такая книга (название + автор) уже существует');
  }
  const usedIsbn = new Set(books.map((b) => b.isbn.replace(/-/g, '')));
  let isbn;
  if (data.isbn) {
    isbn = formatIsbn(data.isbn.replace(/-/g, ''));
    if (usedIsbn.has(isbn.replace(/-/g, ''))) throw new HttpError(409, 'Книга с таким ISBN уже существует');
  } else {
    isbn = generateIsbn(Math.random, usedIsbn);
  }
  const book = { id: nextBookId++, ...data, isbn, available: true, borrowedBy: null, reviews: [] };
  books.push(book);
  invalidateCache();
  res.status(201).json(bookView(book));
});

// PUT /api/books/:id — только администратор
booksRouter.put('/:id', requireRole('admin'), validate(schemas.bookUpdate), (req, res) => {
  const book = findBook(req.params.id);
  const data = req.valid.body;
  if (data.isbn) {
    data.isbn = formatIsbn(data.isbn.replace(/-/g, ''));
    if (books.some((b) => b.id !== book.id && b.isbn === data.isbn)) throw new HttpError(409, 'Книга с таким ISBN уже существует');
  }
  Object.assign(book, data);
  invalidateCache();
  res.json(bookView(book));
});

// DELETE /api/books/:id — только администратор
booksRouter.delete('/:id', requireRole('admin'), (req, res) => {
  const book = findBook(req.params.id);
  books = books.filter((b) => b.id !== book.id);
  invalidateCache();
  res.json({ message: 'Книга успешно удалена', id: book.id });
});

// POST /api/books/:id/reviews — отзыв (один от пользователя на книгу)
booksRouter.post('/:id/reviews', validate(schemas.review), (req, res) => {
  const book = findBook(req.params.id);
  if (book.reviews.some((r) => r.userId === req.user.id)) {
    throw new HttpError(409, 'Вы уже оставляли отзыв на эту книгу');
  }
  const review = {
    id: nextReviewId++,
    userId: req.user.id,
    userName: req.user.name,
    rating: req.valid.body.rating,
    comment: req.valid.body.comment || '',
    createdAt: new Date().toISOString(),
  };
  book.reviews.push(review);
  invalidateCache();
  res.status(201).json(review);
});

// POST /api/books/:id/borrow и /return — чтобы наличие книг реально менялось
booksRouter.post('/:id/borrow', (req, res) => {
  const book = findBook(req.params.id);
  if (!book.available) throw new HttpError(409, 'Книга уже взята читателем');
  book.available = false;
  book.borrowedBy = req.user.name;
  invalidateCache();
  res.json(bookView(book));
});

booksRouter.post('/:id/return', (req, res) => {
  const book = findBook(req.params.id);
  if (book.available) throw new HttpError(409, 'Книга и так находится в библиотеке');
  if (book.borrowedBy !== req.user.name && req.user.role !== 'admin') {
    throw new HttpError(403, 'Вернуть книгу может только взявший её читатель или администратор');
  }
  book.available = true;
  book.borrowedBy = null;
  invalidateCache();
  res.json(bookView(book));
});

app.use('/api/books', booksRouter);

// =====================================================================
// Маршруты: /api/admin (только администраторы)
// =====================================================================
const admin = express.Router();
admin.use(authenticate, requireRole('admin'));

admin.get('/users', (req, res) => {
  res.json(users.map(({ passwordHash, ...u }) => u));
});

admin.put('/users/:id/role', validate(schemas.role), (req, res) => {
  const user = users.find((u) => u.id === Number(req.params.id));
  if (!user) throw new HttpError(404, 'Пользователь не найден');
  user.role = req.valid.body.role;
  const { passwordHash, ...safe } = user;
  res.json(safe);
});

admin.get('/stats', (req, res) => {
  const byGenre = {};
  for (const b of books) byGenre[b.genre] = (byGenre[b.genre] || 0) + 1;
  res.json({
    users: users.length,
    books: books.length,
    availableBooks: books.filter((b) => b.available).length,
    reviews: books.reduce((s, b) => s + b.reviews.length, 0),
    byGenre,
  });
});

app.use('/api/admin', admin);

// =====================================================================
// 5. Swagger-документация: /api-docs
// =====================================================================
const idParam = { name: 'id', in: 'path', required: true, schema: { type: 'integer' }, description: 'ID' };
const q = (name, type, description) => ({ name, in: 'query', required: false, schema: { type }, description });
const body = (ref) => ({ required: true, content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } } });
const ok = (description, ref) => ({
  description,
  ...(ref ? { content: { 'application/json': { schema: { $ref: `#/components/schemas/${ref}` } } } } : {}),
});
const err = (description) => ({ description, content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } });
const secured = [{ bearerAuth: [] }];
const listParams = [
  q('author', 'string', 'Фильтр по автору (часть имени)'), q('genre', 'string', `Жанр: ${GENRES.join(', ')}`),
  q('search', 'string', 'Поиск по названию или автору'), q('year', 'integer', 'Точный год издания'),
  q('yearFrom', 'integer', 'Год издания от'), q('yearTo', 'integer', 'Год издания до'),
  q('available', 'boolean', 'Только доступные/взятые'), q('sort', 'string', 'Например: title, -year, author,-year'),
  q('limit', 'integer', 'Записей на странице (по умолчанию 10, максимум 100)'), q('page', 'integer', 'Номер страницы (с 1)'),
];

const swaggerSpec = {
  openapi: '3.0.0',
  info: {
    title: 'Library API (ЛР16, Express.js)',
    version: '1.0.0',
    description:
      'REST API библиотеки. Войдите через POST /auth/login (admin@example.com / admin123 или user@example.com / user123), ' +
      'скопируйте token и нажмите «Authorize».',
  },
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'string' }, status: { type: 'integer' }, details: { type: 'array', items: { type: 'string' } } } },
      Register: { type: 'object', required: ['email', 'password', 'name'], properties: { email: { type: 'string', example: 'ivan@example.com' }, password: { type: 'string', example: 'secret123' }, name: { type: 'string', example: 'Иван Петров' } } },
      Login: { type: 'object', required: ['email', 'password'], properties: { email: { type: 'string', example: 'admin@example.com' }, password: { type: 'string', example: 'admin123' } } },
      BookInput: { type: 'object', required: ['title', 'author', 'year', 'genre'], properties: { title: { type: 'string', example: 'Мастер и Маргарита' }, author: { type: 'string', example: 'Булгаков' }, year: { type: 'integer', example: 1967 }, genre: { type: 'string', enum: GENRES }, isbn: { type: 'string', example: '978-5-17-090535-2', description: 'Необязательно, если не указан — генерируется' } } },
      BookUpdate: { type: 'object', properties: { title: { type: 'string' }, author: { type: 'string' }, year: { type: 'integer' }, genre: { type: 'string', enum: GENRES }, isbn: { type: 'string' } } },
      Book: { type: 'object', properties: { id: { type: 'integer' }, title: { type: 'string' }, author: { type: 'string' }, year: { type: 'integer' }, genre: { type: 'string' }, isbn: { type: 'string' }, available: { type: 'boolean' }, borrowedBy: { type: 'string', nullable: true }, reviewsCount: { type: 'integer' }, avgRating: { type: 'number', nullable: true } } },
      BookList: { type: 'object', properties: { total: { type: 'integer' }, page: { type: 'integer' }, limit: { type: 'integer' }, pages: { type: 'integer' }, data: { type: 'array', items: { $ref: '#/components/schemas/Book' } } } },
      ReviewInput: { type: 'object', required: ['rating'], properties: { rating: { type: 'integer', minimum: 1, maximum: 5, example: 5 }, comment: { type: 'string', example: 'Отличная книга' } } },
      Role: { type: 'object', required: ['role'], properties: { role: { type: 'string', enum: ['user', 'admin'] } } },
    },
  },
  paths: {
    '/auth/register': { post: { tags: ['Auth'], summary: 'Регистрация пользователя', requestBody: body('Register'), responses: { 201: ok('Успешная регистрация'), 400: err('Ошибка валидации'), 409: err('Email уже занят') } } },
    '/auth/login': { post: { tags: ['Auth'], summary: 'Вход, возвращает JWT', requestBody: body('Login'), responses: { 200: ok('JWT-токен'), 401: err('Неверный email или пароль') } } },
    '/api/books': {
      get: { tags: ['Books'], summary: 'Список книг (фильтрация, пагинация, сортировка, поиск)', security: secured, parameters: listParams, responses: { 200: ok('Список', 'BookList'), 401: err('Нет токена') } },
      post: { tags: ['Books'], summary: 'Добавить книгу (admin)', security: secured, requestBody: body('BookInput'), responses: { 201: ok('Создана', 'Book'), 400: err('Ошибка валидации'), 403: err('Не администратор'), 409: err('Дубликат') } },
    },
    '/api/books/{id}': {
      get: { tags: ['Books'], summary: 'Книга с отзывами читателей', security: secured, parameters: [idParam], responses: { 200: ok('Книга'), 404: err('Не найдена') } },
      put: { tags: ['Books'], summary: 'Обновить книгу (admin)', security: secured, parameters: [idParam], requestBody: body('BookUpdate'), responses: { 200: ok('Обновлена', 'Book'), 400: err('Ошибка валидации'), 403: err('Не администратор'), 404: err('Не найдена') } },
      delete: { tags: ['Books'], summary: 'Удалить книгу (admin)', security: secured, parameters: [idParam], responses: { 200: ok('Удалена'), 403: err('Не администратор'), 404: err('Не найдена') } },
    },
    '/api/books/{id}/reviews': { post: { tags: ['Books'], summary: 'Добавить отзыв', security: secured, parameters: [idParam], requestBody: body('ReviewInput'), responses: { 201: ok('Отзыв добавлен'), 400: err('Ошибка валидации'), 404: err('Книга не найдена'), 409: err('Отзыв уже есть') } } },
    '/api/books/{id}/borrow': { post: { tags: ['Books'], summary: 'Взять книгу', security: secured, parameters: [idParam], responses: { 200: ok('Книга выдана', 'Book'), 409: err('Книга уже взята') } } },
    '/api/books/{id}/return': { post: { tags: ['Books'], summary: 'Вернуть книгу', security: secured, parameters: [idParam], responses: { 200: ok('Книга возвращена', 'Book'), 409: err('Книга и так в библиотеке') } } },
    '/api/books/export': { get: { tags: ['Extra'], summary: 'Экспорт всех книг в CSV или JSON', security: secured, parameters: [{ name: 'format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } }], responses: { 200: ok('Файл') } } },
    '/api/books/import': { post: { tags: ['Extra'], summary: 'Импорт книг из CSV (admin). Колонки: title,author,year,genre[,isbn]', security: secured, requestBody: { required: true, content: { 'text/csv': { schema: { type: 'string', example: 'title,author,year,genre\nНовая книга,Автор Тест,2020,роман' } } } }, responses: { 201: ok('Результат импорта'), 400: err('Некорректный CSV'), 403: err('Не администратор') } } },
    '/api/books/recommendations': { get: { tags: ['Extra'], summary: 'Рекомендации на основе жанра', security: secured, parameters: [q('genre', 'string', 'Жанр (если не указан — по вашим оценкам)')], responses: { 200: ok('Рекомендации') } } },
    '/api/books/available': { get: { tags: ['Extra'], summary: 'Доступные книги (не взятые читателями)', security: secured, parameters: listParams, responses: { 200: ok('Список', 'BookList') } } },
    '/api/admin/users': { get: { tags: ['Admin'], summary: 'Список пользователей (admin)', security: secured, responses: { 200: ok('Пользователи'), 403: err('Не администратор') } } },
    '/api/admin/users/{id}/role': { put: { tags: ['Admin'], summary: 'Изменить роль пользователя (admin)', security: secured, parameters: [idParam], requestBody: body('Role'), responses: { 200: ok('Обновлён'), 404: err('Не найден') } } },
    '/api/admin/stats': { get: { tags: ['Admin'], summary: 'Статистика (admin)', security: secured, responses: { 200: ok('Статистика') } } },
  },
};

app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

app.get('/', (req, res) => {
  res.json({ message: 'Library API', docs: '/api-docs', login: 'POST /auth/login' });
});

// =====================================================================
// Ошибки
// =====================================================================
app.use((req, res, next) => next(new HttpError(404, 'Маршрут не найден')));

app.use((e, req, res, next) => {
  let status = e.status || 500;
  let message = e.message;
  if (e.type === 'entity.parse.failed') {
    status = 400;
    message = 'Некорректный JSON в теле запроса';
  }
  if (status >= 500) {
    console.error(e);
    message = 'Внутренняя ошибка сервера';
  }
  const payload = { error: message, status };
  if (e.details) payload.details = e.details;
  res.status(status).json(payload);
});

app.listen(PORT, () => {
  console.log(`Сгенерировано книг: ${books.length} (группа ${GROUP})`);
  console.log(`Сервер запущен: http://localhost:${PORT}`);
  console.log(`Документация Swagger: http://localhost:${PORT}/api-docs`);
  console.log('Тестовые пользователи: admin@example.com / admin123, user@example.com / user123');
});
