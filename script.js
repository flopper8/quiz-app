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

        initTimerCanvas() {
            timerCanvas = document.querySelector('#timer-canvas');
            if (timerCanvas) {
                timerCtx = timerCanvas.getContext('2d');
                console.log('Canvas 2D-контекст отримано:', timerCtx);
                this.drawTimer();
            }
        },

        drawTimer() {
            if (!timerCtx || !timerCanvas) return;

            const width = timerCanvas.width;
            const height = timerCanvas.height;
            const centerX = width / 2;
            const centerY = height / 2;
            const radius = 48;


            const currentQuestion = this.quizQuestions[this.currentQuestionIndex];
            const maxTime = currentQuestion ? currentQuestion.timeLimit : QUESTION_TIME_LIMIT;
            const ratio = Math.max(0, Math.min(1, this.timeLeft / maxTime));

            timerCtx.clearRect(0, 0, width, height);
            timerCtx.save();

            timerCtx.beginPath();
            timerCtx.arc(centerX, centerY, radius, 0, Math.PI * 2);
            timerCtx.strokeStyle = '#e0e0e0';
            timerCtx.lineWidth = 10;
            timerCtx.stroke();


            let strokeColor = '#5e35b1';
            if (ratio <= 0.25) {
                strokeColor = '#b72c39';
            } else if (ratio <= 0.5) {
                strokeColor = '#fbc02d';
            }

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
            const newResult = {
                date: new Date().toLocaleString('uk-UA', {
                    day: '2-digit',
                    month: '2-digit',
                    year: '2-digit',
                    hour: '2-digit',
                    minute: '2-digit'
                }),
                score: this.score,
                total: this.quizQuestions.length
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
            try {
                const response = await fetch('https://opentdb.com/api.php?amount=10&type=multiple', { cache: 'no-store' });
                
                if (!response.ok) {
                    throw new Error(`Помилка сервера: код ${response.status}`);
                }
                
                const data = await response.json();
                

                this.quizQuestions = data.results.map(item => {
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
                alert("Не вдалося завантажити питання вікторини. Будь ласка, перевірте інтернет-з'єднання.");
            }
        }
    },
   async mounted() {

        this.initTimerCanvas();
        document.addEventListener('visibilitychange', this.handleVisibilityChange);
        try {
            await migrateFromLocalStorage();
            await this.loadResults();
        } catch (error) {
            console.error('Помилка ініціалізації IndexedDB:', error);
            this.dbError = 'Не вдалося відкрити локальну базу даних. Можливо, IndexedDB заблокована налаштуваннями браузера.';
        }
        this.loadQuizData();
    },

    // Коректне очищення ресурсів при знищенні екземпляра Vue
    beforeUnmount() {
        this.stopTimer();
        document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }

});
quizApp.mount('main');

/*функцію рендеру (renderQuestions), ручне отримання даних та 
   обробники подій (addEventListener) замінено реактивним компонентом Vue 
   та директивою v-for.

const staticExample = document.querySelector('#static-example');
if (staticExample) {
    staticExample.remove();
}

const API_URL = 'https://opentdb.com/api.php?amount=10&type=multiple';



// Отримую питання для вікторини з публічного API: Open Trivia Database
async function loadQuizData() {
    console.log('Починаємо завантаження даних...');
    
    const submitBtn = document.querySelector('#submit-btn');

    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Завантаження...';
    }


    try {
        const response = await fetch(API_URL, { cache: 'no-store' });

        if (!response.ok) {
            throw new Error(`Помилка сервера: код ${response.status}`);
        }

        console.log('Статус HTTP перевірено, все ОК!');

        const data = await response.json();
        console.log('Отримані дані з API:', data);

        quizQuestions.length = 0; 

        for (const item of data.results) {
            const qText = decodeHTML(item.question);
            const correct = decodeHTML(item.correct_answer);
            const incorrect = item.incorrect_answers.map(ans => decodeHTML(ans));

            const allOptions = [...incorrect, correct];
            
            allOptions.sort(() => Math.random() - 0.5);

            quizQuestions.push({
                question: qText,
                options: allOptions,
                answer: correct
            });
        }
        renderQuestions(quizQuestions);

        const firstQ = quizQuestions[0];
        const questionTitle = document.querySelector('#current-question p');
        if (questionTitle) questionTitle.textContent = firstQ.question;
        
        const radioInputs = document.querySelectorAll('#current-question input[type="radio"]');
        const radioLabels = document.querySelectorAll('#current-question label');
        
        for (let i = 0; i < radioInputs.length; i++) {
            radioInputs[i].value = firstQ.options[i];
            radioLabels[i].textContent = firstQ.options[i];
        }

    } catch (error) {
        console.error('Деталі помилки для розробника:', error);

        const questionsSection = document.querySelector('#all-questions-section');
        
        let errorMsg = document.querySelector('#error-message');
        if (!errorMsg) {
            errorMsg = document.createElement('p');
            errorMsg.id = 'error-message';
            errorMsg.style.color = '#b12323';
            errorMsg.style.fontWeight = 'bold';
            errorMsg.style.textAlign = 'center';
            errorMsg.style.fontSize = '1.2rem';
            
            questionsSection.prepend(errorMsg); 
        }
        errorMsg.textContent = 'Не вдалося завантажити питання вікторини. Будь ласка, перевірте інтернет-з\'єднання та спробуйте пізніше.';
        

        let retryBtn = document.querySelector('#retry-btn');
        if (!retryBtn) {
            retryBtn = document.createElement('button');
            retryBtn.id = 'retry-btn';
            retryBtn.textContent = 'Спробувати знову';
            retryBtn.style.display = 'block';
            retryBtn.style.margin = '10px auto';
            
            
            retryBtn.addEventListener('click', () => {
                errorMsg.remove();
                retryBtn.remove();
                loadQuizData();
            });
            errorMsg.after(retryBtn);
        }

        const currentQuestionSection = document.querySelector('#current-question');
        if (currentQuestionSection) {
            currentQuestionSection.style.display = 'none';
        }
    }finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Відповісти';
        }
    }
}
    loadQuizData();

const listContainer = document.querySelector('#questions-list');


//Функція рендеру: очищає контейнер і динамічно
// виводить список питань вікторини на сторінку.
function renderQuestions(questions) {
    listContainer.innerHTML = '';

    for (const item of questions) {
    const listItem = document.createElement('li');
        listItem.textContent = item.question;

        listItem.dataset.answer = item.answer;

        if (Array.isArray(item.answer)) {
            listItem.classList.add('multiple-choice'); 
        } else {
            listItem.classList.add('answered');  
        }

        listContainer.append(listItem);
    }

const countElement = document.querySelector('#questions-count');
    if (countElement) {
        countElement.textContent = `Кількість питань: ${questions.length}`;
    }

}
renderQuestions(quizQuestions);


// Функція перебирає масив питань вікторини, порівнює жорстко задану 
// відповідь користувача з правильними варіантами та виводить результат у консоль.
function checkAnswers() {
    console.log("=== Запуск вікторини ===");
    
    const userAnswer = "українською"; 
    
    for (const item of quizQuestions) {
        console.log(`Питання: ${item.question}`);
        console.log(`Відповідь гравця: ${userAnswer}`);
        
        let isCorrect = false;

        if (Array.isArray(item.answer)) {
    
            if (item.answer.includes(userAnswer)) {
                isCorrect = true;
            }
        } else {
            if (userAnswer === item.answer) {
                isCorrect = true;
            }
        }
        
        if (isCorrect) {
            console.log("Результат: правильно");
        } else {
            console.log("Результат: неправильно");
        }
        
        console.log("---------------------------");
    }
}
checkAnswers();

// Стрілкова функція для обчислення відсотка правильних відповідей.
// Приймає кількість правильних відповідей та загальну кількість питань, повертаючи округлений відсоток.
const calcScorePercent = (correctCount, total) => Math.round(correctCount / total * 100);

//До прикладу 8 з 10 правильні
const finalScore = calcScorePercent(8, 10);
console.log(`Відсоток правильних відповідей: ${finalScore}%`);


let currentQuestionIndex = 0; 


const historyAttempts = [];

const form = document.querySelector('#quiz-form');

const submitBtn = document.querySelector('#submit-btn');
const nextBtn = document.querySelector('#next-btn');

const historyContainer = document.querySelector('.history-grid');


// Обробник надсилання форми: зупиняє перезавантаження, перевіряє відповідь, 
// зберігає результат в історію та перемикає кнопки вікторини
form.addEventListener('submit', (event) => {
    event.preventDefault();


    const selectedRadio = document.querySelector('input[name="question1"]:checked');

    const userAnswer = selectedRadio.value;

    
    const currentQuestionObj = quizQuestions[currentQuestionIndex];
    let isCorrect = false;
    

    if (Array.isArray(currentQuestionObj.answer)) {
        isCorrect = currentQuestionObj.answer.includes(userAnswer);
    } else {
        isCorrect = (userAnswer === currentQuestionObj.answer);
    }

    const newAttempt = {
        date: new Date().toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' }), 
        result: isCorrect ? "1/1 балів" : "0/1 балів"
    };

    historyAttempts.push(newAttempt);

    renderHistory(historyAttempts);
    
    submitBtn.style.display = 'none';
    nextBtn.style.display = 'block';

    console.log(`Користувач обрав ${userAnswer}`); 
});

// Обробник другої події, очищає форму та повертає інтерфейс 
// до початкового стану для наступного питання
nextBtn.addEventListener('click', () => {

    currentQuestionIndex++; 

    if (currentQuestionIndex < quizQuestions.length) {
        
        const currentObj = quizQuestions[currentQuestionIndex];

        const questionTitle = document.querySelector('#current-question p');
        if (questionTitle) {
            questionTitle.textContent = currentObj.question;
        }

        const radioInputs = document.querySelectorAll('#current-question input[type="radio"]');
        const radioLabels = document.querySelectorAll('#current-question label');

        for (let i = 0; i < radioInputs.length; i++) {
            if (currentObj.options[i]) {
                radioInputs[i].value = currentObj.options[i];
                radioLabels[i].textContent = currentObj.options[i];
            }
        }

        form.reset();
        nextBtn.style.display = 'none';
        submitBtn.style.display = 'block';

        console.log('Інтерфейс скинуто, готові до наступного питання!');
    } else {
        console.log('Вікторину завершено!');
        const questionTitle = document.querySelector('#current-question p');
        if (questionTitle) {
            questionTitle.textContent = "Вікторину завершено! Дякуємо за участь.";
        }
        
        const optionsContainer = document.querySelector('.options');
        if (optionsContainer) {
            optionsContainer.style.display = 'none';
        }

        form.reset();
        nextBtn.style.display = 'none';
        submitBtn.style.display = 'none';
    }
});


function renderHistory(attempts) {
    historyContainer.innerHTML = '';

    for (let i = 0; i < attempts.length; i++) {
        const attempt = attempts[i];
        
        const article = document.createElement('article');
        
        const h3 = document.createElement('h3');
        h3.textContent = `Спроба ${i + 1}: ${attempt.date}`;
        
        const p = document.createElement('p');
        p.textContent = `Результат: ${attempt.result}`;
        
        article.append(h3);
        article.append(p);
        
        historyContainer.append(article);
    }
}
    */

