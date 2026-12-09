const path = require('path');
const express = require('express');
const questions = require('./questions.json');

const app = express();
const PORT = 3000;

// Роздача статичних файлів клієнтської частини (index.html, css/style.css, script.js)
// із батьківської кореневої директорії проєкту E:\quiz-app(PVZ)
app.use(express.static(path.join(__dirname, '..')));

// Ендпоінт списку та фільтрації за категорією
// GET /api/questions — повертає всі питання
// або відфільтровані за query-параметром ?category=...
app.get('/api/questions', (req, res) => {
    const { category } = req.query;

    if (category) {
        const filtered = questions.filter((q) => String(q.category) === String(category));
        return res.json(filtered);
    }

    res.json(questions);
});

// Ендпоінт деталей одного питання за його ID
// GET /api/questions/:id — повертає один запис або статус 404, якщо питання не знайдено
app.get('/api/questions/:id', (req, res) => {
    const question = questions.find((q) => String(q.id) === req.params.id);

    if (!question) {
        return res.status(404).json({ error: 'Питання не знайдено' });
    }

    res.json(question);
});

// Запуск HTTP-сервера на порту 3000
app.listen(PORT, () => {
    console.log(`Сервер запущено на http://localhost:${PORT}`);
});

