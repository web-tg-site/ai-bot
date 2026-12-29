# API для SWAY Hub

Только чтение, итоги по дням, без данных отдельных пользователей.

`GET https://<backend>/api/hub/v1/stats?from=YYYY-MM-DD&to=YYYY-MM-DD`
Заголовок: `Authorization: Bearer <ключ>`. Ответ `Cache-Control: no-store`.

- Дни по Москве, обе границы включены, пустые дни тоже есть. Без дат: последние 30 дней. Не больше 3 лет, не дальше сегодняшнего дня.
- Неверный или пустой ключ: 401.

## Переменные Railway (сервис ai-bot)

| Переменная | Что это |
|---|---|
| `HUB_API_KEY_SHA256` | SHA-256 ключа хаба в hex. Сам ключ у нас не хранится. Без переменной API отвечает 401. |
| `HUB_EXCLUDE_TELEGRAM_IDS` | Аккаунты команды, через запятую: Telegram id или @username. Их оплаты, регистрации и генерации не считаются. |
| `HUB_STARS_USD_RATE` | Сколько долларов Endora получает за 1 Star. Пока не задано, дни с оплатой в Stars отдают `income: null`. |

## Поля

`now`: `activeSubs` (платные LITE/PRO/BUSINESS сейчас), `activeSubsByTariff`, `activeSubsFree` (выданы вручную в CRM, промокодом на тариф или без оплаты), `expiring` (платные, кончатся за 7 дней).

`days[]`:
- `income`: оплаты дня в копейках рубля. USDT пересчитан по курсу ЦБ на день оплаты. `null`, если курс получить не удалось или пришли Stars без курса. Возвратов в Endora нет.
- `profit`: всегда `null`, расходы Endora не хранит.
- `newClients`: заплатили впервые. `signups`: новые пользователи. `generations`: успешные генерации (ошибки не считаются). `payments`, `activeUsers` (генерировали в этот день), `tokensSpent`, `paidRub`, `paidUsdt`, `paidStars` (суммы как пришли).
