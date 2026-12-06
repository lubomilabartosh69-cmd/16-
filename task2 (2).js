// Задание 2 (Средний уровень): REST API для книг (GET/POST/PUT/DELETE, поиск по автору)
const express = require('express');

const app = express();
const PORT = 3000;

app.use(express.json());

// "База данных" в памяти
let books = [
  { id: 1, title: 'Война и мир', author: 'Толстой', year: 1869 },
  { id: 2, title: 'Анна Каренина', author: 'Толстой', year: 1877 },
  { id: 3, title: 'Преступление и наказание', author: 'Достоевский', year: 1866 },
  { id: 4, title: 'Мастер и Маргарита', author: 'Булгаков', year: 1967 },
];
let nextId = 5;

const CURRENT_YEAR = new Date().getFullYear();

// Возвращает текст ошибки или null. partial=true для PUT (поля необязательны)
function validateBook(body, partial = false) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return 'Тело запроса должно быть JSON-объектом';
  }
  const { title, author, year } = body;
  if (!partial || title !== undefined) {
    if (typeof title !== 'string' || title.trim() === '') return 'Поле "title" обязательно (непустая строка)';
  }
  if (!partial || author !== undefined) {
    if (typeof author !== 'string' || author.trim() === '') return 'Поле "author" обязательно (непустая строка)';
  }
  if (!partial || year !== undefined) {
    if (!Number.isInteger(year) || year < 1 || year > CURRENT_YEAR) {
      return `Поле "year" обязательно (целое число от 1 до ${CURRENT_YEAR})`;
    }
  }
  if (partial && title === undefined && author === undefined && year === undefined) {
    return 'Нужно передать хотя бы одно поле: title, author или year';
  }
  return null;
}

function findIndexById(idParam) {
  const id = Number(idParam);
  return Number.isInteger(id) ? books.findIndex((b) => b.id === id) : -1;
}

function sendError(res, status, error) {
  res.status(status).json({ error, status });
}

// GET /api/books
app.get('/api/books', (req, res) => {
  res.json(books);
});

// GET /api/books/search?author=Толстой  (маршрут должен идти ДО /api/books/:id)
app.get('/api/books/search', (req, res) => {
  const { author } = req.query;
  if (typeof author !== 'string' || author.trim() === '') {
    return sendError(res, 400, 'Укажите query-параметр "author"');
  }
  const q = author.trim().toLowerCase();
  res.json(books.filter((b) => b.author.toLowerCase().includes(q)));
});

// GET /api/books/:id
app.get('/api/books/:id', (req, res) => {
  const i = findIndexById(req.params.id);
  if (i === -1) return sendError(res, 404, 'Книга не найдена');
  res.json(books[i]);
});

// POST /api/books
app.post('/api/books', (req, res) => {
  const error = validateBook(req.body);
  if (error) return sendError(res, 400, error);
  const book = {
    id: nextId++,
    title: req.body.title.trim(),
    author: req.body.author.trim(),
    year: req.body.year,
  };
  books.push(book);
  res.status(201).json(book);
});

// PUT /api/books/:id
app.put('/api/books/:id', (req, res) => {
  const i = findIndexById(req.params.id);
  if (i === -1) return sendError(res, 404, 'Книга не найдена');
  const error = validateBook(req.body, true);
  if (error) return sendError(res, 400, error);
  const updated = { ...books[i] };
  if (req.body.title !== undefined) updated.title = req.body.title.trim();
  if (req.body.author !== undefined) updated.author = req.body.author.trim();
  if (req.body.year !== undefined) updated.year = req.body.year;
  books[i] = updated;
  res.json(updated);
});

// DELETE /api/books/:id
app.delete('/api/books/:id', (req, res) => {
  const i = findIndexById(req.params.id);
  if (i === -1) return sendError(res, 404, 'Книга не найдена');
  books.splice(i, 1);
  res.json({ message: 'Книга успешно удалена' });
});

// Несуществующие маршруты
app.use((req, res) => sendError(res, 404, 'Маршрут не найден'));

// Обработчик ошибок (в том числе некорректного JSON в теле запроса)
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') return sendError(res, 400, 'Некорректный JSON в теле запроса');
  console.error(err);
  sendError(res, err.status || 500, err.status && err.status < 500 ? err.message : 'Внутренняя ошибка сервера');
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}/api/books`);
});
