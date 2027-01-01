import { AiToolId } from '@/common/services/ai/types';

/** Tools where prompts can address attachments by @image1 / @video1 / @file1. */
const REFERENCE_TOOLS = new Set<AiToolId>([
    AiToolId.CLAUDE_SONNET,
    AiToolId.GPT_IMAGES,
    AiToolId.MIDJOURNEY,
    AiToolId.NANO_BANANA,
    AiToolId.SEEDREAM,
    AiToolId.FLUX,
    AiToolId.KLING,
    AiToolId.KLING_MOTION,
    AiToolId.VEO,
    AiToolId.HIGGSFIELD,
    AiToolId.SEEDANCE,
    AiToolId.LUMA_RAY,
]);

const REFERENCE_HINT_RU = `Как работать с референсами
Во время написания промта нажми на нужное изображение, видео или файл — Endora сама добавит его номер в текст.

- 🖼️ нажал на изображение 1 → @image1
- 🖼️ нажал на изображение 2 → @image2
- 🎬 нажал на видео → @video1
- 📄 нажал на файл → @file1

После тега напиши, что нужно взять или сделать. Например:
@image1 — возьми фон.
@image2 — возьми персонажа.
Объедини их в одно изображение.

Так Endora понимает, какой именно материал нужно использовать.`;

const REFERENCE_HINT_EN = `How to work with references
While writing the prompt, tap the image, video or file you need — Endora adds its number to the text for you.

- 🖼️ tapped image 1 → @image1
- 🖼️ tapped image 2 → @image2
- 🎬 tapped a video → @video1
- 📄 tapped a file → @file1

After the tag, write what to take or do. For example:
@image1 — take the background.
@image2 — take the character.
Combine them into one image.

That is how Endora knows which material to use.`;

const RU: Partial<Record<AiToolId, string>> = {
    [AiToolId.GPT_LITE]: `⚡ GPT Lite
Быстрый и экономный GPT для повседневных вопросов. Одно сообщение обычно стоит 1 токен, поэтому можно общаться почти без ограничений.
• ✍️ Тексты, посты, письма и идеи
• 💡 Объяснит сложное простыми словами
• 📄 Разберёт документ или код
• 📷 Посмотрит на фото
• 🔎 Найдёт свежую информацию в интернете

Картинки рисуют GPT и Sora, сложные задачи лучше решать в GPT или Claude.`,
    [AiToolId.GPT]: `🤖 ChatGPT
Умный помощник в чате: отвечает на вопросы, помогает с текстами и создаёт изображения.
• ✍️ Напиши текст, пост, письмо или сценарий — поможет создать или улучшить
• 💡 Объяснит сложное простыми словами
• 🖼️ Создаст изображение по описанию — можно указать размер, например 1:1 или 16:9
• 📄 Разберёт документ, таблицу или код
• 📷 Посмотрит на фото и расскажет, что на нём
• 🎬 Расшифрует речь из видео и сделает краткое содержание
• 🔄 Продолжай диалог — «сделай короче», «перепиши проще» и другие правки

Как пользоваться?
1. Напиши задачу своими словами. Чем подробнее — тем лучше ответ.
2. Выбери формат ответа: текстом, голосом или текстом и голосом.
3. При желании прикрепи до 10 фото, видео или файлов («Фото, видео, файлы») в одном запросе. Или нажми «Вставить», если текст уже скопирован.
4. Отправь.
5. Нужно поправить? Просто напиши, что изменить.

Под готовым изображением появятся кнопки «Отправить в чат» и «Скачать».

Как работать с референсами?
К запросу можно прикрепить до 10 фото, видео или документов. Чтобы ChatGPT понял, какой файл для чего, у каждого есть своя метка (тег). Теги можно использовать и когда файл один:
• 🖼️ фото → @image1, @image2…
• 🎬 видео → @video1…
• 📄 документ → @file1…
Чтобы добавить тег, во время написания запроса нужно нажать на нужный файл — Endora сама вставит его в текст. После тега пишется, что с этим файлом сделать.
Пример: @image1 — взять фон. @image2 — взять персонажа. Объединить их в одно изображение.

Так Endora понимает, какой именно материал нужно использовать.`,

    [AiToolId.CLAUDE_SONNET]: `🧠 Claude Sonnet
Умный помощник в чате — особенно удобен для длинных текстов и сложных разборов.

- 📚 Хорошо читает большие документы
- 📄 Разбирает PDF, Word, Excel и PowerPoint
- ✍️ Помогает писать и править тексты
- 💻 Разбирает код и сложные задачи
- 📎 Можно прикрепить до 10 фото или документов (видео Claude не читает)
- 🎯 Отвечает спокойно и по делу

Как пользоваться
1. Напиши, что нужно.
2. Добавь фото или документ, если они важны («Фото и документы»).
3. Скажи, в каком виде хочешь ответ (список, план, коротко).
4. Отправь.
5. Нужно уточнить? Просто продолжай диалог в чате.`,

    [AiToolId.GPT_IMAGES]: `🖼️ Sora
Создавай и редактируй изображения по тексту с помощью Sora.

- ✍️ Опиши идею — Sora создаст новую картинку
- 📸 Добавь до 10 фото в качестве примеров или референсов
- 🔤 Хорошо пишет текст на картинке (вывески, надписи)
- 📐 Выбери разрешение: Авто, 1K, 1.5K или 2K
- 📐 Формат кадра: 9:16, 16:9 или 1:1
- 🔄 Продолжай редактирование — после генерации просто напиши, что изменить. Без новых файлов Sora продолжит с предыдущего кадра и постарается сохранить лица и композицию

Как пользоваться
1. Опиши, что нужно на картинке.
2. При желании добавь фото-примеры.
3. Выбери формат и разрешение.
4. Запусти генерацию.
5. Не понравился результат? Опиши, что изменить, и запусти снова — без новых фото правка идёт от прошлого кадра.`,

    [AiToolId.MIDJOURNEY]: `🎨 Midjourney
Рисует картинки по описанию — сначала показывает сетку из 4 вариантов.

- ✍️ Опиши, что хочешь увидеть — получишь 4 картинки сразу
- 📸 Можно прикрепить до 10 фото-референсов
- 📐 Выбери разрешение: 720p, 1K или 2K
- 📐 Формат кадра задаёт пропорции картинки

Как пользоваться
1. Опиши картинку простыми словами.
2. При необходимости прикрепи фото.
3. Выбери формат и разрешение.
4. Запусти генерацию и подожди сетку.
5. Нажми #1, #2, #3 или #4 — выбери один кадр.`,

    [AiToolId.NANO_BANANA]: `🍌 Nano Banana
Создавай и редактируй изображения с помощью Nano Banana.

- ✍️ Опиши идею словами — Nano Banana создаст изображение по твоему запросу
- 📸 Добавь своё фото — можно изменить изображение, заменить детали или полностью преобразовать его
- 🖼️ Добавь до 14 изображений в качестве примеров или референсов
- 🎥 Прикрепи короткое видео — модель поймёт его содержание и создаст изображение на его основе
- 📐 Выбери разрешение: 512p, 1K, 2K или 4K
- 🌐 Поиск в интернете включён автоматически — Nano Banana может использовать актуальную информацию, например новости, погоду, логотипы и другие данные
- 🔄 Продолжай редактирование — после генерации просто напиши, что нужно изменить. Если не добавлять новые файлы, модель продолжит работать с предыдущим изображением

Как пользоваться
1. Напиши, что хочешь создать или изменить.
2. При необходимости нажми «Добавить фото/видео» и прикрепи файлы.
3. Выбери формат и разрешение изображения.
4. Запусти генерацию.
5. Не понравился результат? Просто напиши, что нужно изменить — Nano Banana продолжит редактирование.`,

    [AiToolId.SEEDREAM]: `🌱 Seedream
Создавай и редактируй изображения — удобна для рекламы, товаров и красивых фото.

- ✍️ Опиши идею — Seedream создаст картинку по тексту
- 📸 Добавь своё фото — можно изменить или доработать изображение
- 🖼️ Прикрепи примеры для более точного результата
- 📐 Выбери размер: 2K или 4K

Как пользоваться
1. Выбери размер картинки.
2. При желании добавь своё фото или примеры.
3. Напиши, что хочешь получить.
4. Запусти генерацию.`,

    [AiToolId.FLUX]: `⚡ Flux
Делает реалистичные картинки и умеет несколько режимов под разные задачи.

- 🎨 «Генерация» — обычная картинка по тексту (можно с фото)
- 🔍 «Резкость» — сделать размытое фото чётче (текст не нужен)
- 👗 «Примерка» — человек + фото одежды
- 🖼️ «Расширить» — добавить место вокруг фото
- 📐 Выбери разрешение: 768p, 1K или 1.5K
- 📐 Формат кадра задаёт пропорции картинки

Как пользоваться
1. Выбери режим.
2. Добавь нужные фото (кнопка подскажет, какие).
3. Если режим просит — напиши текст.
4. Выбери формат и разрешение и запусти генерацию.`,

    [AiToolId.KLING]: `🎥 Kling
Создавай короткие видео по тексту или фото с помощью Kling.

- ✍️ Опиши сцену — получишь видео
- 📸 1 фото — видео начнётся с него
- 🔄 2 фото — плавный переход от первого кадра ко второму
- 🖼️ До 4 фото — несколько примеров сразу
- 🎬 1 видео — референс стиля, движения и работы камеры: получишь новый ролик, снятый «как этот»
- 📐 Разрешение: 720p или 1080p (1080p дороже)
- 🔊 «Звук: вкл» — модель сама добавит звук
- 🚫 Негативный промпт — напиши, чего избегать при генерации видео

Видео-референс: что нужно знать
- Ровно один клип, 3–10 секунд, до 200 МБ, 700–2160 px по стороне
- Промпт обязателен — опиши, что должно быть в новом ролике
- Звук с видео-референсом не генерируется (ограничение Kling)
- Длительность результата — 5 или 10 секунд

Как пользоваться
1. При желании добавь до 4 фото или одно видео.
2. Напиши, что происходит в ролике.
3. Выбери формат, длительность, 720p/1080p и звук.
4. Запусти генерацию.`,

    [AiToolId.KLING_MOTION]: `💃 Kling Motion
Переносит движение из видео на человека с фото.

- 📸 Нужно фото человека и короткое видео с движением
- 🕺 Человек на фото начнёт двигаться как в видео
- ⏱️ «Поза с фото» — короткие клипы (до ~10 сек)
- 🎞️ «Поза из видео» — можно подлиннее (до ~30 сек)
- 🔊 Можно оставить звук с видео движения
- 📐 Разрешение: 720p или 1080p

Как пользоваться
1. Загрузи фото персонажа.
2. Загрузи видео с движением.
3. Выбери позу и разрешение.
4. При желании допиши описание сцены.
5. Запусти генерацию.`,

    [AiToolId.VEO]: `🌟 Veo
Создавай короткие видео по тексту — звук в ролике уже есть сам по себе.

- ✍️ Опиши сцену — получишь видео на 4, 6 или 8 секунд
- 📐 Формат: широкий (16:9) или вертикальный сторис (9:16)
- 🎞️ Разрешение: 720p, 1080p или 4K
- ⏱️ 720p — 4/6/8 сек; 1080p и 4K — только 8 сек
- 📸 Одно фото — видео начнётся с этого кадра
- 🔄 Два фото — плавный переход от первого ко второму (только 8 сек)
- 🖼️ До 3 фото-примеров — «как должно выглядеть»
- 🚫 Негативный промпт — напиши, чего избегать при генерации видео

Как пользоваться
1. Выбери формат и разрешение.
2. При желании прикрепи фото.
3. Напиши, что происходит в ролике.
4. Запусти генерацию и подожди.`,

    [AiToolId.HIGGSFIELD]: `🎞️ Higgsfield
Создавай видео с красивым движением камеры — как снято режиссёром.

- 📸 Можно оживить фото
- 🎥 Можно выбрать эффект или движение камеры
- 📱 Подходит для рекламы и соцсетей
- ✍️ Промпт необязателен, если есть фото и/или эффект

Как пользоваться
1. Добавь фото.
2. При желании выбери эффект и формат.
3. Промпт можно не писать — или опиши сцену текстом без фото.
4. Запусти генерацию.`,

    [AiToolId.HEYGEN]: `🗣️ HeyGen
Создавай видео с виртуальным ведущим: готовый аватар или своё фото — говорящий персонаж.

- ✍️ Текст — сценарий: ведущий произнесёт его в ролике
- 🎤 Аудио — можно загрузить свою запись; речь возьмётся из файла
- 👤 Аватар — готовый виртуальный ведущий из каталога HeyGen
- 📸 Своё фото — говорящий персонаж; при своём фото «Аватар» недоступен
- 🎙️ Голос — тембр, если нет своего аудио
- ⚙️ Настройки — субтитры, фон, версию, выразительность и другие параметры

⚙️ Настройки: что за что отвечает
- 🧠 Версия аватара — влияет на качество генерации, реалистичность лица, мимики и движений. Чем выше версия модели, тем естественнее результат.
- 💬 Субтитры — текст речи прямо на видео
- 🎨 Фон — как в кадре, прозрачный или другой цвет
- 😊 Выразительность — эмоциональность мимики. Есть у Версии 2 и у своего фото
- ⏱️ Скорость речи — быстрее или медленнее; со своим аудио не нужна
- 🎶 Высота тона — выше или ниже голос; со своим аудио не нужна
- 🤚 Описание движения — жесты и поза. Например: «лёгкий наклон головы, естественные движения рук, спокойная поза». Для Версии 1 недоступно

🎬 Как создать видео
1. Добавь речь — текст сценария или аудиофайл.
2. Выбери ведущего — аватар и голос или своё фото.
3. При желании открой «Настройки» — субтитры, фон, версию, выразительность и остальное.
4. Запусти генерацию — HeyGen сделает видео с виртуальным ведущим.`,

    [AiToolId.TOPAZ]: `✨ Topaz
Не рисует новое — улучшает уже готовое фото или видео.

- 🔍 Делает картинку или видео чётче и чище
- 📐 Можно увеличить размер (×2, ×4, ×6)
- 🎞️ Подходит, если ролик мыльный или мелкий

Как пользоваться
1. Загрузи фото или видео.
2. Выбери, во сколько раз улучшить.
3. Запусти обработку и подожди.`,

    [AiToolId.SEEDANCE]: `🌊 Seedance
Создавай видео и опирайся сразу на много файлов — текст, фото, видео и звук.

- 📎 Можно дать текст + фото + видео + звук вместе
- ⏱️ Ролики до 30 секунд
- ⏩ Можно продолжить уже готовое видео
- 🖼️ Много примеров сразу (десятки фото, несколько видео и аудио)
- 📐 Разрешение: 480p, 720p или 1080p (чем выше, тем дороже)

Как пользоваться
1. Выбери формат и длительность.
2. При желании добавь фото, видео или звук.
3. Напиши, что должно получиться.
4. Выбери разрешение и запусти.`,

    [AiToolId.LUMA_RAY]: `🎥 Luma Ray
Оживляет картинку или видео-референс в короткое кинематографичное видео.

- 📸 Можно начать с одного фото
- 🎬 Видео + текст — правка исходного ролика (длина как у исходника, не удлиняет)
- 🔄 Можно задать начало и конец (два кадра)
- ⏱️ Без видео: 5 или 10 секунд
- ✍️ Опиши, куда едет камера и что делает объект

Как пользоваться
1. При желании добавь фото или видео.
2. Напиши движение объекта и камеры.
3. Выбери формат и разрешение (длительность — если нет видео-референса).
4. Запусти генерацию.`,

    [AiToolId.ELEVENLABS_VOICE]: `🎙️ ElevenLabs
Превращает написанный текст в речь — выбери голос и озвучь.

- ✍️ Пишешь текст — получаешь голос, который его читает
- 🗣️ Можно выбрать разных дикторов
- 🎬 Подходит для роликов, озвучки и подкастов

Как пользоваться
1. Впиши текст.
2. Выбери голос.
3. Запусти генерацию.`,

    [AiToolId.VOICE_CLONE]: `🎤 Клон голоса
Учится на короткой записи и потом говорит твоим голосом.

- 📎 Загружаешь образец голоса
- ✍️ Пишешь любой новый текст
- 🔊 Получаешь озвучку «как будто это сказал тот же человек»

Как пользоваться
1. Загрузи короткую чистую запись голоса.
2. Впиши текст.
3. Запусти генерацию.`,

    [AiToolId.VIDEO_TO_AUDIO]: `🔊 Озвучка к видео
Переводит речь в видео или аудио на другой язык — дубляж тем же голосом.

- 🎬 Загружаешь ролик, где кто-то говорит
- 🌍 Указываешь язык (по умолчанию русский): en, «на английском», es, de…
- ⚠️ Нужен ролик с голосом. Беззвучное видео озвучить не получится — звуки и эффекты делай в «Генерации звуков»

Как пользоваться
1. Загрузи видео или аудио с речью.
2. При желании укажи язык.
3. Запусти генерацию.`,

    [AiToolId.SOUND_GENERATOR]: `🔔 Генерация звуков
Создаёт звуковой эффект по описанию.

- ✍️ Напиши звук словами — получишь аудиофайл
- 💡 Примеры: «дождь по крыше», «шаги по снегу», «дверь скрипит»
- ⏱️ Можно выбрать длительность

Как пользоваться
1. Опиши звук как слышишь его в голове.
2. Выбери длительность.
3. Запусти генерацию.`,

    [AiToolId.SUNO]: `🎵 Suno
Создавай готовую песню или музыку — без инструментов и студии.

- ✍️ Опиши идею песни — получишь трек
- 🎸 Можно задать жанр и настроение
- 📝 Можно написать свой текст куплетов
- 🎹 Можно сделать просто музыку без слов (инструментал)

Когда песня готова, под ней появляются четыре кнопки. Они дорабатывают выбранный трек.

- ⏭ Extend — продолжить трек дальше в том же стиле. Можно описать продолжение или оставить поле пустым.
- 🎤 Cover — перепеть в другом стиле. Мелодия остаётся, меняется жанр. Напишите стиль, например «джаз» или «оркестр».
- 🗣️ Vocals — добавить пение к музыке без слов. Нужен текст, который спеть. Готовый вокал эта кнопка не заменяет.
- 🎚️ Stems — разделить трек на два файла: чистый вокал и музыку без голоса.

Как пользоваться
1. Опиши тему или идею песни.
2. При желании впиши свой текст.
3. Выбери жанр, настроение и длительность.
4. Запусти генерацию.`,
};

const EN: Partial<Record<AiToolId, string>> = {
    [AiToolId.GPT_LITE]: `⚡ GPT Lite
A fast, low-cost GPT for everyday questions. A message usually costs 1 token, so you can chat almost without limits.
- ✍️ Texts, posts, emails and ideas
- 💡 Explains complex things simply
- 📄 Reads documents and code
- 📷 Looks at photos
- 🔎 Searches the web for fresh info

For pictures use GPT or Sora; for hard tasks, GPT or Claude.`,
    [AiToolId.GPT]: `🤖 GPT
A smart chat assistant — answers questions and helps with any task.

- ✍️ Write a text, post, email or script — GPT will help create or improve it
- 💡 Explains complex things in simple words
- 📄 Parses documents, spreadsheets or code
- 📷 Looks at a photo and tells you what's in it
- 🎬 Can review a short video
- 🔄 Continue the dialogue — "make it shorter", "rewrite more gently" and other edits

How to use
1. Describe your task in your own words.
2. The more detail you provide, the better the answer.
3. Optionally attach up to 10 photos, videos or files ("Photos, video, files").
4. Send.
5. Need changes? Just say what to fix — GPT will continue the conversation.`,

    [AiToolId.CLAUDE_SONNET]: `🧠 Claude Sonnet
A smart chat assistant — especially good for long texts and complex analysis.

- 📚 Reads large documents well
- 📄 Reads PDF, Word, Excel and PowerPoint
- ✍️ Helps write and edit texts
- 💻 Breaks down code and complex tasks
- 📎 You can attach up to 10 photos or documents (Claude cannot read video)
- 🎯 Responds calmly and to the point

How to use
1. Write what you need.
2. Add a photo or document if they matter ("Photos and documents").
3. Say what format you want (list, plan, brief).
4. Send.
5. Need to clarify? Just continue the chat.`,

    [AiToolId.GPT_IMAGES]: `🖼️ Sora
Create and edit images from text with Sora.

- ✍️ Describe your idea — Sora will create a new image
- 📸 Add up to 10 photos as examples or references
- 🔤 Great at text on images (signs, labels)
- 📐 Choose resolution: Auto, 1K, 1.5K or 2K
- 📐 Frame aspect: 9:16, 16:9 or 1:1
- 🔄 Keep editing — after generation, just write what to change. Without new files, Sora continues from the previous frame and tries to keep faces and composition

How to use
1. Describe what should be in the image.
2. Optionally add photo references.
3. Choose format and resolution.
4. Run generation.
5. Not happy with the result? Describe what to change and run again — without new photos, the edit continues from the last frame.`,

    [AiToolId.MIDJOURNEY]: `🎨 Midjourney
Draws images from descriptions — first shows a grid of 4 variants.

- ✍️ Describe what you want to see — get 4 images at once
- 📸 Add up to 10 photo references — the model will use them in generation
- ⬆️ U1–U4 — pick and upscale one of the four
- 🔀 V1–V4 — create similar variants of the selected one
- ↔️ You can pan the frame or zoom out
- 🖌️ You can mask an area and repaint only that part
- 📐 Choose resolution: 720p, 1K or 2K
- 📐 Frame aspect sets the image proportions

How to use
1. Describe the image in simple words.
2. Optionally attach photo references.
3. Choose format and resolution.
4. Run generation and wait for the grid.
5. Tap U to pick one image, or V for similar variants.
6. Want to refine? Use pan, zoom or inpaint.`,

    [AiToolId.NANO_BANANA]: `🍌 Nano Banana
Create and edit images with Nano Banana.

- ✍️ Describe your idea in words — Nano Banana will create an image from your prompt
- 📸 Add your photo — change the image, replace details or fully transform it
- 🖼️ Add up to 14 images as examples or references
- 🎥 Attach a short video — the model understands its content and creates an image based on it
- 📐 Choose resolution: 512p, 1K, 2K or 4K
- 🌐 Web search is on automatically — Nano Banana can use up-to-date info like news, weather, logos and more
- 🔄 Keep editing — after generation, just write what to change. Without new files, the model continues with the previous image

How to use
1. Write what you want to create or change.
2. If needed, tap "Add photo/video" and attach files.
3. Choose image format and resolution.
4. Run generation.
5. Not happy with the result? Just write what to change — Nano Banana will continue editing.`,

    [AiToolId.SEEDREAM]: `🌱 Seedream
Create and edit images — great for ads, products and beautiful photos.

- ✍️ Describe your idea — Seedream creates an image from text
- 📸 Add your photo — change or refine the image
- 🖼️ Attach references for a more accurate result
- 📐 Choose size: 2K or 4K

How to use
1. Choose image size.
2. Optionally add your photo or references.
3. Write what you want to get.
4. Run generation.`,

    [AiToolId.FLUX]: `⚡ Flux
Creates realistic images with several modes for different tasks.

- 🎨 "Generate" — regular image from text (photo optional)
- 🔍 "Sharpen" — make a blurry photo sharper (no text needed)
- 👗 "Try-on" — person + clothing photo
- 🖼️ "Expand" — add space around the photo
- 📐 Choose resolution: 768p, 1K or 1.5K
- 📐 Frame aspect sets the image proportions

How to use
1. Choose a mode.
2. Add the required photos (the button will hint which ones).
3. If the mode asks — write a prompt.
4. Choose format and resolution and run generation.`,

    [AiToolId.KLING]: `🎥 Kling
Create short videos from text or photos with Kling.

- ✍️ Describe the scene — get a video
- 📸 1 photo — video starts from it
- 🔄 2 photos — smooth transition from first to last frame
- 🖼️ Up to 4 photos — multiple references at once
- 🎬 1 video — a style, motion and camera reference: you get a new clip shot "like this one"
- 📐 Resolution: 720p or 1080p (1080p costs more)
- 🔊 "Sound: on" — the model adds audio
- 🚫 Negative prompt — write what to avoid when generating the video

Reference video: what to know
- Exactly one clip, 3–10 seconds, up to 200 MB, 700–2160 px per side
- A prompt is required — describe what the new clip should show
- Sound is not generated with a reference video (Kling limitation)
- Output duration is 5 or 10 seconds

How to use
1. Optionally add up to 4 photos or one video.
2. Describe what happens in the clip.
3. Choose format, duration, 720p/1080p and sound.
4. Run generation.`,

    [AiToolId.KLING_MOTION]: `💃 Kling Motion
Transfers motion from a video onto a person in a photo.

- 📸 You need a person photo and a short motion video
- 🕺 The person in the photo will move like in the video
- ⏱️ "Pose from photo" — short clips (up to ~10 sec)
- 🎞️ "Pose from video" — longer clips (up to ~30 sec)
- 🔊 You can keep sound from the motion video
- 📐 Resolution: 720p or 1080p

How to use
1. Upload a character photo.
2. Upload a motion video.
3. Choose pose mode and resolution.
4. Optionally add a scene description.
5. Run generation.`,

    [AiToolId.VEO]: `🌟 Veo
Create short videos from text — audio is included in the clip.

- ✍️ Describe the scene — get a 4, 6 or 8 second video
- 📐 Format: widescreen (16:9) or vertical stories (9:16)
- 🎞️ Resolution: 720p, 1080p or 4K
- ⏱️ 720p — 4/6/8s; 1080p and 4K — 8s only
- 📸 One photo — video starts from that frame
- 🔄 Two photos — smooth transition from first to second (8 seconds only)
- 🖼️ Up to 3 reference photos — "how it should look"
- 🚫 Negative prompt — write what to avoid when generating the video

How to use
1. Choose format and resolution.
2. Optionally attach photos.
3. Describe what happens in the clip.
4. Run generation and wait.`,

    [AiToolId.HIGGSFIELD]: `🎞️ Higgsfield
Create videos with beautiful camera movement — like a director shot it.

- 📸 You can animate a photo
- 🎥 You can choose an effect or camera movement
- 📱 Great for ads and social media
- ✍️ Prompt is optional when you have a photo and/or effect

How to use
1. Add a photo.
2. Optionally pick an effect and format.
3. You can skip the prompt — or describe the scene in text without a photo.
4. Run generation.`,

    [AiToolId.HEYGEN]: `🗣️ HeyGen
Create videos with a virtual host: a catalog avatar or your photo as a talking character.

- ✍️ Text — the script the host speaks in the video
- 🎤 Audio — upload your own recording; speech comes from the file
- 👤 Avatar — a face from the HeyGen catalog
- 📸 Your photo — a talking character; the Avatar picker is unavailable then
- 🎙️ Voice — timbre when you are not using your own audio
- ⚙️ Settings — captions, background, avatar version, expressiveness and more

⚙️ Settings: what each control does
- 🧠 Avatar — face realism and motion. The avatar version (3–5) affects generation quality and how natural the facial expressions, movements, and the avatar itself look
- 💬 Captions — speech text shown on the video
- 🎨 Background — as in the frame, transparent, or a solid color
- 😊 Expressiveness — how emotional the face is. Available for Version 2 and your photo
- ⏱️ Speech speed — faster or slower; not used with your own audio
- 🎶 Pitch — higher or lower voice; not used with your own audio
- 🤚 Motion description — gestures and pose. Example: “slight head tilt, natural hand motion, calm posture”. Unavailable for Version 1

🎬 How to create a video
1. Add speech — script text or an audio file.
2. Choose a host — avatar and voice, or your photo.
3. Optionally open Settings — captions, background, avatar version, expressiveness and the rest.
4. Run generation — HeyGen builds the video with the virtual host.`,

    [AiToolId.TOPAZ]: `✨ Topaz
Doesn't create new content — improves existing photos or videos.

- 🔍 Makes images or videos sharper and cleaner
- 📐 You can upscale (×2, ×4, ×6)
- 🎞️ Great when a clip is blurry or too small

How to use
1. Upload a photo or video.
2. Choose how much to upscale.
3. Run processing and wait.`,

    [AiToolId.SEEDANCE]: `🌊 Seedance
Create videos using many files at once — text, photos, video and audio.

- 📎 You can combine text + photos + video + audio
- ⏱️ Clips up to 30 seconds
- ⏩ You can continue an existing video
- 🖼️ Many references at once (dozens of photos, several videos and audio files)
- 📐 Resolution: 480p, 720p or 1080p (higher costs more)

How to use
1. Choose format and duration.
2. Optionally add photos, video or audio.
3. Describe what you want to get.
4. Choose resolution and run.`,

    [AiToolId.LUMA_RAY]: `🎥 Luma Ray
Animates a photo or video reference into a short cinematic clip.

- 📸 You can start from one photo
- 🎬 Video + text — edits the source clip (same length, does not extend)
- 🔄 You can set start and end frames (two images)
- ⏱️ Without video: 5 or 10 seconds
- ✍️ Describe where the camera moves and what the subject does

How to use
1. Optionally add a photo or video.
2. Describe object and camera motion.
3. Choose format and resolution (duration only if there is no video reference).
4. Run generation.`,

    [AiToolId.ELEVENLABS_VOICE]: `🎙️ ElevenLabs
Turns written text into speech — pick a voice and narrate.

- ✍️ You write text — get a voice that reads it
- 🗣️ Choose from different narrators
- 🎬 Great for videos, voice-over and podcasts

How to use
1. Enter your text.
2. Choose a voice.
3. Run generation.`,

    [AiToolId.VOICE_CLONE]: `🎤 Voice Clone
Learns from a short recording and then speaks in that voice.

- 📎 Upload a voice sample
- ✍️ Write any new text
- 🔊 Get narration "as if the same person said it"

How to use
1. Upload a short clean voice recording.
2. Enter your text.
3. Run generation.`,

    [AiToolId.VIDEO_TO_AUDIO]: `🔊 Video Voice-over
Translates speech in a video or audio file into another language, keeping the same voice.

- 🎬 Upload a clip where someone speaks
- 🌍 Specify a language (Russian by default): en, "in English", es, de…
- ⚠️ The clip needs a voice. A silent video cannot be voiced — make sounds and effects in Sound Generation

How to use
1. Upload a video or audio file with speech.
2. Optionally specify a language.
3. Run generation.`,

    [AiToolId.SOUND_GENERATOR]: `🔔 Sound Generation
Creates a sound effect from a description.

- ✍️ Describe a sound in words — get an audio file
- 💡 Examples: "rain on a roof", "footsteps in snow", "a creaking door"
- ⏱️ You can choose duration

How to use
1. Describe the sound as you hear it in your head.
2. Choose duration.
3. Run generation.`,

    [AiToolId.SUNO]: `🎵 Suno
Create a finished song or music — no instruments or studio needed.

- ✍️ Describe a song idea — get a track
- 🎸 Set genre and mood
- 📝 Write your own lyrics
- 🎹 Or make instrumental music without words

When the song is ready, four buttons appear under it. They refine the selected track.

- ⏭ Extend — continue the track in the same style. Describe the continuation, or leave the field empty.
- 🎤 Cover — resing it in another style. The melody stays, the genre changes. Write a style, for example “jazz” or “orchestra”.
- 🗣️ Vocals — add singing to instrumental music. Lyrics are required. This does not replace vocals that are already in the song.
- 🎚️ Stems — split the track into two files: isolated vocals and music without the voice.

How to use
1. Describe the theme or song idea.
2. Optionally enter your lyrics.
3. Choose genre, mood and duration.
4. Run generation.`,
};

export function getEditorGuideText(
    toolId: AiToolId,
    locale: 'ru-RU' | 'en-US',
): string | undefined {
    const en = locale === 'en-US';
    const base = (en ? EN : RU)[toolId];
    if (!base || !REFERENCE_TOOLS.has(toolId)) {
        return base;
    }
    return `${base}\n\n${en ? REFERENCE_HINT_EN : REFERENCE_HINT_RU}`;
}
