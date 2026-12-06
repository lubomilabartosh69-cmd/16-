// Задание 1 (Базовый уровень): простой HTTP-сервер на Express.js
const express = require('express');

const app = express();
const PORT = 3000;

// Данные студента. Контакты при необходимости замените на свои.
const STUDENT = {
  name: 'Бартош Любомила',
  group: 'ББМО-01-23',
  groupNumber: '477',
  email: 'student@example.com',
  github: 'https://github.com/lubomilabartosh69-cmd',
};

const ROUTES = [
  { path: '/', title: 'Главная', desc: 'Информация о лабораторной работе' },
  { path: '/about', title: 'О разработчике', desc: 'Информация о студенте' },
  { path: '/contacts', title: 'Контакты', desc: 'Контактная информация' },
];

function page(title, content) {
  const nav = ROUTES.map((r) => `<a href="${r.path}">${r.title}</a>`).join(' | ');
  return `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    body { font-family: Arial, sans-serif; background: #f3f6fa; margin: 0; }
    nav { background: #2d3748; padding: 14px 24px; }
    nav a { color: #fff; text-decoration: none; margin: 0 6px; }
    .card { background: #fff; max-width: 640px; margin: 40px auto; padding: 28px 36px;
            border-radius: 12px; box-shadow: 0 4px 14px rgba(0,0,0,.12); }
    h1 { color: #2b6cb0; margin-top: 0; }
    .hello { margin: 18px 0; padding: 12px; background: #ebf8ff; border-left: 4px solid #3182ce; }
    li { margin: 6px 0; }
  </style>
</head>
<body>
  <nav>${nav}</nav>
  <div class="card">${content}</div>
</body>
</html>`;
}

function now() {
  return new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Minsk' });
}

app.get('/', (req, res) => {
  const list = ROUTES.map((r) => `<li><a href="${r.path}"><code>${r.path}</code></a> — ${r.desc}</li>`).join('');
  res.send(
    page(
      'Лабораторная работа №16',
      `<h1>Лабораторная работа №16</h1>
       <p><b>Тема:</b> исследование методов создания простого сервера на Express.js</p>
       <p><b>Группа:</b> ${STUDENT.group}</p>
       <p><b>Текущая дата и время:</b> ${now()}</p>
       <div class="hello">Добро пожаловать! Этот сервер работает на Express.js.</div>
       <h3>Доступные маршруты</h3>
       <ul>${list}</ul>`
    )
  );
});

app.get('/about', (req, res) => {
  res.send(
    page(
      'О разработчике',
      `<h1>О разработчике</h1>
       <p><b>Студент:</b> ${STUDENT.name}</p>
       <p><b>Группа:</b> ${STUDENT.group} (группа ${STUDENT.groupNumber})</p>
       <p><b>Работа:</b> лабораторная работа №16, Express.js</p>
       <p><b>Дата и время запроса:</b> ${now()}</p>`
    )
  );
});

app.get('/contacts', (req, res) => {
  res.send(
    page(
      'Контакты',
      `<h1>Контакты</h1>
       <p><b>Email:</b> <a href="mailto:${STUDENT.email}">${STUDENT.email}</a></p>
       <p><b>GitHub:</b> <a href="${STUDENT.github}">${STUDENT.github}</a></p>
       <p><b>Группа:</b> ${STUDENT.group}</p>`
    )
  );
});

// Несуществующие маршруты
app.use((req, res) => {
  res.status(404).send(page('404', '<h1>404</h1><p>Страница не найдена.</p><p><a href="/">На главную</a></p>'));
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});
