// Задание 3 (Продвинутый уровень): middleware — логирование, сжатие, лимит запросов, ошибки
const express = require('express');
const compression = require('compression');

const app = express();
const PORT = 3000;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Обёртка, чтобы ошибки async-обработчиков попадали в обработчик ошибок
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const pad = (n) => String(n).padStart(2, '0');
const formatDate = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
  `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

// 1. Middleware логирования
// Формат: [2024-01-15 14:30:25] GET /books 200 - 15ms
function logger(req, res, next) {
  const start = new Date();
  const t0 = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Math.round(Number(process.hrtime.bigint() - t0) / 1e6);
    console.log(
      `[${formatDate(start)}] ${req.method} ${req.originalUrl} ${res.statusCode} - ${ms}ms ` +
        `(начало: ${formatDate(start)}, окончание: ${formatDate(new Date())})`
    );
  });
  next();
}

// 3. Middleware ограничения скорости: не более 100 запросов в минуту с одного IP
function rateLimiter({ windowMs = 60 * 1000, max = 100 } = {}) {
  const hits = new Map(); // ip -> { count, resetAt }
  setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of hits) if (entry.resetAt <= now) hits.delete(ip);
  }, windowMs).unref();

  return (req, res, next) => {
    const now = Date.now();
    let entry = hits.get(req.ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(req.ip, entry);
    }
    entry.count++;

    res.set({
      'X-RateLimit-Limit': String(max),
      'X-RateLimit-Remaining': String(Math.max(0, max - entry.count)),
      'X-RateLimit-Reset': String(Math.ceil(entry.resetAt / 1000)),
    });

    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return next(new HttpError(429, 'Слишком много запросов. Попробуйте позже'));
    }
    next();
  };
}

app.use(logger);
app.use(rateLimiter({ max: Number(process.env.RATE_LIMIT_MAX) || 100 }));
// 2. Сжатие ответов (gzip/deflate, учитывает заголовок Accept-Encoding)
app.use(compression());
app.use(express.json());

// Тестовые данные (100 книг, чтобы ответ был достаточно большим для сжатия)
const books = Array.from({ length: 100 }, (_, i) => ({
  id: i + 1,
  title: `Книга номер ${i + 1}`,
  author: `Автор ${(i % 10) + 1}`,
  year: 1900 + i,
}));

app.get('/', (req, res) => {
  res.json({ message: 'Сервер работает', routes: ['/api/books', '/api/books/1', '/error', '/async-error'] });
});

app.get('/api/books', (req, res) => {
  res.json(books);
});

app.get('/api/books/:id', (req, res, next) => {
  const book = books.find((b) => b.id === Number(req.params.id));
  if (!book) return next(new HttpError(404, 'Книга не найдена'));
  res.json(book);
});

// 5. Маршруты для проверки обработчика ошибок
app.get('/error', () => {
  throw new Error('Тестовая синхронная ошибка');
});

app.get(
  '/async-error',
  asyncHandler(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
    throw new Error('Тестовая асинхронная ошибка');
  })
);

// Несуществующие маршруты
app.use((req, res, next) => next(new HttpError(404, 'Маршрут не найден')));

// 4. Централизованный обработчик ошибок
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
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
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});
