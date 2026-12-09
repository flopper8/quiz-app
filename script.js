//Обраний підхід маршрутизації: Hash-based роутинг
//коректно працює при оновленні сторінки (F5) на вкладених
//маршрутах та при локальному відкритті файлу без сервера.

// Обрана технологія: Canvas API + requestAnimationFrame.


// Обраний фреймворк: Vue 3.
// так як дл мене це все в новинку я звернувся до ШІ за порадою
// що саме мені обратиі в чому  перевага обраного варіанта, ось
// що він мені сказав
//Обґрунтування: Vue дозволяє працювати з існиючою HTML-розміткою
//через директиви без необхідності компіляції JSX через Babel у браузері.


const QUESTION_TIME_LIMIT = 25;
let timerCanvas = null;
let timerCtx = null;

let timerAnimationId = null;
let lastFrameTime = null;


const routes = [
    { path: '/', view: (app) => app.renderHome() },
    { path: '/quiz', view: (app) => app.renderQuiz() },
    { path: '/results', view: (app) => app.renderResults() },
    { path: '/results/:id', view: (app, params) => app.renderResultDetail(params.id) }
];

function matchRoute(path) {
    const pathParts = path.split('/').filter(Boolean);

    for (const route of routes) {
        const routeParts = route.path.split('/').filter(Boolean);
        if (routeParts.length !== pathParts.length) continue;

        const params = {};
        const isMatch = routeParts.every((part, i) => {
            if (part.startsWith(':')) {
                params[part.slice(1)] = pathParts[i];
                return true;
            }
            return part === pathParts[i];
        });

        if (isMatch) {
            return { view: route.view, params };
        }
    }

    return null; 
}

console.log('script.js підключено');

function decodeHTML(html) {
    const txt = document.createElement("textarea");
    txt.innerHTML = html;
    return txt.value;
}

const STORAGE_KEY = 'quizResults';

function saveToLocalStorage(items) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
}

function loadFromLocalStorage() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) : [];
    } catch (error) {
        console.error('Пошкоджені дані в localStorage:', error);
        return [];
    }
}

const DB_NAME = 'QuizDB';
const DB_VERSION = 1;
const STORE_NAME = 'results';

//Відкриває базу даних QuizDB та створює object store 'results' при першому запуску
function openDB() {
    return new Promise((resolve, reject) => {
        if (!window.indexedDB) {
            reject(new Error('Ваш браузер не підтримує IndexedDB.'));
            return;
        }

        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

//Додає новий результат або оновлює існуючий запис у сховищі
async function addItem(item) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

// Повертає один конкретний запис за його унікальним числовим id із IndexedDB
async function getItemById(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).get(Number(id));
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => reject(request.error);
    });
}

// Повертає масив усіх збережених результатів проходжень із IndexedDB
async function getAllItems() {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const request = tx.objectStore(STORE_NAME).getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// Видаляє конкретний результат зі сховища за його унікальним id
async function deleteItem(id) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

// Одноразово переносить раніше збережені результати з localStorage в IndexedDB
async function migrateFromLocalStorage() {
    if (localStorage.getItem('migrated') === 'true') {
        return;
    }

    const existingItems = await getAllItems();
    const localItems = loadFromLocalStorage();

    if (existingItems.length === 0 && localItems.length > 0) {
        for (const item of localItems) {
            await addItem(item);
        }
        console.log(`Мігровано ${localItems.length} запис(ів) із localStorage в IndexedDB.`);
    }

    localStorage.setItem('migrated', 'true');
}

const QuizQuestion = {
    props: ['question', 'options', 'questionIndex', 'disabled'], 
    emits: ['answer'],
    template: `
        <div class="quiz-question-item">
            <p style="text-align: center; margin-bottom: 20px; font-weight: bold;">{{ question }}</p>
            
            <div class="options">
                <template v-for="(option, optIndex) in options" :key="optIndex">
                    <input 
                        type="radio" 
                        :id="'q-' + questionIndex + '-opt-' + optIndex" 
                        :name="'question-' + questionIndex" 
                        :value="option" 
                        :disabled="disabled"
                        @change="$emit('answer', option)"
                    >
                    <label :for="'q-' + questionIndex + '-opt-' + optIndex">
                        {{ option }}
                    </label>
                </template>
            </div>
        </div>
    `
};

const quizApp = Vue.createApp({
    
    components: {
        QuizQuestion
    },

    data() {
        return {
            currentView: 'home',       // Активний екран SPA ('home' | 'quiz' | 'results' | 'detail')
            notFoundPath: '',
            selectedCategory: '',      // Обрана категорія питань на стартовому екрані
            categories: [
                { id: '', name: 'Будь-яка категорія' },
                { id: '9', name: 'Загальні знання' },
                { id: '18', name: 'Комп’ютерні науки' },
                { id: '21', name: 'Спорт' },
                { id: '23', name: 'Історія' },
                { id: '27', name: 'Тварини' }
            ],
            isLoadingQuiz: false,
            selectedResult: null,
            score: 0,
            currentQuestionIndex: 0,
            isAnswering: false,
            quizQuestions: [],
            results:[],
            dbError: '' ,
            timeLeft: QUESTION_TIME_LIMIT,
            isTimerPaused: false,  
            isQuizFinished: false, 
            quizRunId: 0
        };
    },

    computed: {
        progressPercentage() {
            if (this.quizQuestions.length === 0) return 0;
            return ((this.currentQuestionIndex + 1) / this.quizQuestions.length) * 100;
        }
    },

    methods: {
        handleAnswer(selectedOption, correctAnswer) {

            if (this.isAnswering || this.isTimerPaused) return;
 
            this.isAnswering = true;
            this.stopTimer();
            this.isTimerPaused = false;

            let isCorrect = (selectedOption === correctAnswer);
            
            if (isCorrect) {
                this.score++; 
            }
            console.log(`Обрано: ${selectedOption}. Правильно? ${isCorrect}. Поточний бал: ${this.score}`);
            

            setTimeout(() => {
                this.nextQuestionOrFinish();
            }, 500);
        },

        // Автоматична реакція, коли час на поточне питання вичерпано
        handleTimeout() {
            if (this.isAnswering || this.quizQuestions.length === 0) return;
            this.isAnswering = true;
            console.log(`Час на питання ${this.currentQuestionIndex + 1} вичерпано!`);

            setTimeout(() => {
                this.nextQuestionOrFinish();
            }, 500);
        },

        // Перехід до наступного питання зі скиданням таймера або завершення вікторини
        nextQuestionOrFinish() {
            if (this.currentQuestionIndex < this.quizQuestions.length - 1) {
                this.currentQuestionIndex++;
                this.isAnswering = false;

                // Беремо ліміт часу для нового питання і перезапускаємо анімацію
                const nextQuestion = this.quizQuestions[this.currentQuestionIndex];
                this.timeLeft = nextQuestion ? nextQuestion.timeLimit : QUESTION_TIME_LIMIT;
                this.drawTimer();
                this.startTimer();
            } else {
                this.stopTimer();
                this.isQuizFinished = true;
                this.isTimerPaused = false;
                this.saveResult();
                alert(`Вікторину завершено! Твій рахунок: ${this.score} з ${this.quizQuestions.length}`);
            }
        },

        // Отримання елемента Canvas та його 2D-контексту з початковим рендерингом
        initTimerCanvas() {
            timerCanvas = document.querySelector('#timer-canvas');
            if (timerCanvas) {
                timerCtx = timerCanvas.getContext('2d');
                console.log('Canvas 2D-контекст отримано:', timerCtx);
                this.drawTimer();
            }
        },

        // Відмальовування кругового таймера зворотного відліку на Canvas
        drawTimer() {
            if (!timerCtx || !timerCanvas) return;

            const width = timerCanvas.width;
            const height = timerCanvas.height;
            const centerX = width / 2;
            const centerY = height / 2;
            const radius = 48;


            // Розрахунок частки залишку часу (від 0 до 1) відносно ліміту поточного питання
            const currentQuestion = this.quizQuestions[this.currentQuestionIndex];
            const maxTime = currentQuestion ? currentQuestion.timeLimit : QUESTION_TIME_LIMIT;
            const ratio = Math.max(0, Math.min(1, this.timeLeft / maxTime));

            // Очищення полотна перед малюванням нового кадру
            timerCtx.clearRect(0, 0, width, height);
            timerCtx.save();

            // Фонове сіре кільце таймера
            timerCtx.beginPath();
            timerCtx.arc(centerX, centerY, radius, 0, Math.PI * 2);
            timerCtx.strokeStyle = '#e0e0e0';
            timerCtx.lineWidth = 10;
            timerCtx.stroke();

// Динамічна зміна кольору дуги залежно від залишку часу (50% — жовтий, 25% — червоний)
            let strokeColor = '#5e35b1';
            if (ratio <= 0.25) {
                strokeColor = '#b72c39';
            } else if (ratio <= 0.5) {
                strokeColor = '#fbc02d';
            }

            // Прогрес-дуга, що починається зверху і зменшується за годинниковою стрілкою
            const startAngle = -Math.PI / 2;
            const endAngle = startAngle + (Math.PI * 2 * ratio);

            if (ratio > 0) {
                timerCtx.beginPath();
                timerCtx.arc(centerX, centerY, radius, startAngle, endAngle);
                timerCtx.strokeStyle = strokeColor;
                timerCtx.lineWidth = 10;
                timerCtx.lineCap = 'round';
                timerCtx.stroke();
            }

            // Відображення залишку секунд по центру кола
            timerCtx.textAlign = 'center';
            timerCtx.textBaseline = 'middle';
            timerCtx.font = '800 28px Nunito, sans-serif';
            timerCtx.fillStyle = '#333333';
            timerCtx.fillText(`${Math.ceil(this.timeLeft)}с`, centerX, centerY );


            timerCtx.restore();
        },
        //Запуск циклу анімації таймера через requestAnimationFrame
        startTimer() {
            this.stopTimer(); 
            lastFrameTime = null;
            timerAnimationId = requestAnimationFrame(this.animateTimer);
        },

        // Зупинка поточного циклу анімації
        stopTimer() {
            if (timerAnimationId !== null) {
                cancelAnimationFrame(timerAnimationId);
                timerAnimationId = null;
            }
            lastFrameTime = null;
        },

        // Покадрове оновлення стану та перемальовування Canvas
        animateTimer(timestamp) {
            if (lastFrameTime === null) {
                lastFrameTime = timestamp;
            }

            // Реальний час, що минув із попереднього кадру (у секундах)
            const deltaSeconds = (timestamp - lastFrameTime) / 1000;
            lastFrameTime = timestamp;

            // Оновлюємо стан і перемальовуємо кадр (clearRect виконується всередині drawTimer)
            this.timeLeft = Math.max(0, this.timeLeft - deltaSeconds);
            this.drawTimer();

            // Продовжуємо анімацію, поки не вийшов час
            if (this.timeLeft > 0) {
                timerAnimationId = requestAnimationFrame(this.animateTimer);
            } else {
                this.stopTimer();
                this.handleTimeout();
            }
        },

        //Постановка таймера на паузу або продовження відліку
        toggleTimer() {
            if (this.isQuizFinished || this.isAnswering || this.quizQuestions.length === 0) return;

            if (this.isTimerPaused) {
                this.isTimerPaused = false;
                this.startTimer();
            } else {
                this.isTimerPaused = true;
                this.stopTimer();
            }
        },

        // Перезапуск вікторини та таймера з першого питання
        restartQuiz() {
            if (this.quizQuestions.length === 0) return;

            this.stopTimer();
            this.score = 0;
            this.currentQuestionIndex = 0;
            this.isAnswering = false;
            this.isTimerPaused = false;
            this.isQuizFinished = false;
            this.quizRunId++;

            this.timeLeft = this.quizQuestions[0]?.timeLimit || QUESTION_TIME_LIMIT;
            this.drawTimer();
            this.startTimer();
        },

        //Зупинка анімації при виході з вкладки/екрана та відновлення при поверненні
        handleVisibilityChange() {
            if (document.hidden) {
                this.stopTimer();
            } else if (
                !this.isTimerPaused &&
                !this.isQuizFinished &&
                !this.isAnswering &&
                this.quizQuestions.length > 0
            ) {
                this.startTimer();
            }
        },

        // View 1: Стартовий екран ('/')
        renderHome() {
            this.stopTimer();
            this.currentView = 'home';
        },

        // View 2: Екран проходження вікторини ('/quiz')
        renderQuiz() {
            this.stopTimer();
            this.currentView = 'quiz';
            this.score = 0;
            this.currentQuestionIndex = 0;
            this.isAnswering = false;
            this.isTimerPaused = false;
            this.isQuizFinished = false;
            this.quizQuestions = [];
            this.quizRunId++;
            this.timeLeft = QUESTION_TIME_LIMIT;

            // Чекаємо, поки Vue відмалює <canvas id="timer-canvas"> у DOM
            this.$nextTick(() => {
                this.initTimerCanvas();
                this.loadQuizData();
            });
        },

        // View 3: Історія результатів зі сховища IndexedDB ('/results')
        async renderResults() {
            this.stopTimer();
            this.currentView = 'results';
            await this.loadResults();
        },

        // View 4: Деталі однієї спроби за її id ('/results/:id')
        async renderResultDetail(id) {
            this.stopTimer();
            this.currentView = 'detail';
            this.selectedResult = null;

            const numericId = Number(id);
            if (!Number.isInteger(numericId) || numericId <= 0) {
                return;
            }

            // Шукаємо в завантаженому списку або запитуємо конкретний запис із IndexedDB
            const cached = this.results.find(item => item.id === numericId);
            if (cached) {
                this.selectedResult = cached;
            } else {
                try {
                    this.selectedResult = await getItemById(numericId);
                } catch (error) {
                    console.error('Помилка читання запису з IndexedDB:', error);
                    this.dbError = 'Не вдалося завантажити деталі спроби з бази даних.';
                }
            }
        },

        // Видалення поточної спроби зі сторінки деталей і повернення до списку
        async deleteSelectedResult(id) {
            await this.deleteResult(id);
            this.navigate('/results');
        },

        // Визначає поточний маршрут за location.hash та викликає відповідну view-функцію
        handleRouteChange() {
            const path = window.location.hash.slice(1) || '/';
            const matched = matchRoute(path);

            if (matched) {
                matched.view(this, matched.params);
            } else {
                this.stopTimer();
                this.notFoundPath = path;
                this.currentView = 'not-found';
            }
        },

        // Програмний перехід на маршрут SPA через оновлення location.hash  
        navigate(rawPath) {
            const cleanPath = rawPath.startsWith('#') ? (rawPath.slice(1) || '/') : rawPath;
            const targetHash = '#' + cleanPath;

            if (window.location.hash === targetHash) {
                this.handleRouteChange();
            } else {
                window.location.hash = targetHash;
            }
        },

        // Перехоплення кліків по внутрішніх посиланнях із атрибутом data-link
        handleLinkClick(event) {
            const link = event.target.closest('a[data-link]');
            if (!link) return;

            event.preventDefault();
            const href = link.getAttribute('href');
            if (href) {
                this.navigate(href);
            }
        },

       async loadResults() {
            try {
                const items = await getAllItems();
                items.sort((a, b) => b.score - a.score);
                this.results = items;
                this.dbError = '';
            } catch (error) {
                console.error('Помилка читання з IndexedDB:', error);
                this.dbError = 'Не вдалося відкрити локальну базу даних. Історія спроб може бути недоступна.';
            }
        },

        async saveResult() {
            const categoryObj = this.categories.find(c => c.id === this.selectedCategory);
            const newResult = {
                date: new Date().toLocaleString('uk-UA', {
                    day: '2-digit',
                    month: '2-digit',
                    year: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit'
                }),
                score: this.score,
                total: this.quizQuestions.length,
                category: categoryObj ? categoryObj.name : 'Будь-яка категорія'
            };

            try {
                await addItem(newResult);
                await this.loadResults();
            } catch (error) {
                console.error('Помилка збереження в IndexedDB:', error);
                this.dbError = 'Не вдалося зберегти результат у локальну базу даних.';
            }
        },

        async deleteResult(id) {
            try {
                await deleteItem(id);
                await this.loadResults();
            } catch (error) {
                console.error('Помилка видалення з IndexedDB:', error);
                this.dbError = 'Не вдалося видалити запис із локальної бази даних.';
            }
        },


       async loadQuizData() {
            this.isLoadingQuiz = true;
            try {
                let rawItems = [];

                try {
                    // 1. Спершу пробуємо отримати питання із зовнішнього API
                    const extCategory = this.selectedCategory ? `&category=${this.selectedCategory}` : '';
                    const extResponse = await fetch(
                        `https://opentdb.com/api.php?amount=10&type=multiple${extCategory}`,
                        {
                            cache: 'no-store',
                            signal: AbortSignal.timeout(4000)
                        }
                    );

                    if (!extResponse.ok) {
                        throw new Error(`Зовнішній API недоступний: ${extResponse.status}`);
                    }

                    const extData = await extResponse.json();
                    if (extData.response_code !== 0 || !Array.isArray(extData.results) || extData.results.length === 0) {
                        throw new Error(`Зовнішній API не повернув питання (код: ${extData.response_code})`);
                    }

                    rawItems = extData.results;
                } catch (networkError) {
                    // 2. Резервний сценарій: якщо немає інтернету чи API впав — беремо з localhost
                    console.warn('Зовнішній API недоступний, завантажуємо локальний резерв:', networkError.message);
                    const localCategory = this.selectedCategory ? `?category=${this.selectedCategory}` : '';
                    const localResponse = await fetch(`/api/questions${localCategory}`, { cache: 'no-store' });

                    if (!localResponse.ok) {
                        throw new Error(`Помилка локального сервера: ${localResponse.status}`);
                    }

                    rawItems = await localResponse.json();
                }

                this.quizQuestions = rawItems.map(item => {
                    const qText = decodeHTML(item.question);
                    const correct = decodeHTML(item.correct_answer);
                    const incorrect = item.incorrect_answers.map(ans => decodeHTML(ans));

                    const allOptions = [...incorrect, correct];
                    allOptions.sort(() => Math.random() - 0.5);

                    return {
                        question: qText,
                        options: allOptions,
                        answer: correct,
                        timeLimit: QUESTION_TIME_LIMIT
                    };
                });

                this.timeLeft = this.quizQuestions[0]?.timeLimit || QUESTION_TIME_LIMIT;
                this.drawTimer();
                this.startTimer();
            } catch (error) {
                console.error('Деталі помилки для розробника:', error);
                alert('Не вдалося завантажити питання ні з мережі, ні з локального сервера.');
            } finally {
                this.isLoadingQuiz = false;
            }
        }
    },
   async mounted() {
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
        document.addEventListener('click', this.handleLinkClick);
        window.addEventListener('hashchange', this.handleRouteChange);

        try {
            await migrateFromLocalStorage();
            await this.loadResults();
        } catch (error) {
            console.error('Помилка ініціалізації IndexedDB:', error);
            this.dbError = 'Не вдалося відкрити локальну базу даних. Можливо, IndexedDB заблокована налаштуваннями браузера.';
        }

        this.handleRouteChange();
    },

    // Коректне очищення ресурсів при знищенні екземпляра Vue
    beforeUnmount() {
        this.stopTimer();
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
        document.removeEventListener('click', this.handleLinkClick);
        window.removeEventListener('hashchange', this.handleRouteChange);
    }

});
quizApp.mount('#app');




