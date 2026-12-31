/**
 * Texts of system messages. Official tone: facts and dates, no emoji, no
 * exclamation marks. Personal values come in already formatted; the banner
 * above the text never repeats them.
 */
export type Lang = 'ru' | 'en';

const lines = (...parts: (string | false | null | undefined)[]) =>
    parts.filter((part) => part !== false && part != null).join('\n');

export type PaidParams = {
    tariff: string;
    period: string;
    endsAt: string;
    balance: string;
    extended: boolean;
};

export const paidText = (lang: Lang, p: PaidParams) =>
    lang === 'en'
        ? lines(
              p.extended
                  ? '<b>Subscription extended</b>'
                  : `<b>${p.tariff} plan is on</b>`,
              '',
              p.extended
                  ? 'Payment received. The new period is added to your current one, and the first month of tokens is already on your balance.'
                  : 'Payment received. All Endora models are open to you.',
              '',
              `Plan: ${p.tariff}`,
              `Period: ${p.period}`,
              `Valid until: ${p.endsAt}`,
              `Tokens on balance: ${p.balance}`,
          )
        : lines(
              p.extended
                  ? '<b>Подписка продлена</b>'
                  : `<b>Тариф ${p.tariff} подключён</b>`,
              '',
              p.extended
                  ? 'Оплата получена. Новый период добавлен к текущему сроку, токены первого месяца уже на балансе.'
                  : 'Оплата получена, доступ ко всем моделям Endora открыт.',
              '',
              `Тариф: ${p.tariff}`,
              `Период: ${p.period}`,
              `Действует до: ${p.endsAt}`,
              `Токенов на балансе: ${p.balance}`,
          );

export const nextActivatedText = (
    lang: Lang,
    p: { tariff: string; endsAt: string; amount: string },
) =>
    lang === 'en'
        ? lines(
              '<b>A new subscription period has started</b>',
              '',
              'The previous period ended, and we switched on the plan you paid for in advance.',
              '',
              `Plan: ${p.tariff}`,
              `Valid until: ${p.endsAt}`,
              `Tokens added: ${p.amount}`,
          )
        : lines(
              '<b>Начался новый период подписки</b>',
              '',
              'Предыдущий период закончился, и мы подключили тариф, оплаченный заранее.',
              '',
              `Тариф: ${p.tariff}`,
              `Действует до: ${p.endsAt}`,
              `Начислено: ${p.amount} токенов`,
          );

export const notCompletedText = (lang: Lang, p: { tariff: string }) =>
    lang === 'en'
        ? lines(
              '<b>Payment not completed</b>',
              '',
              `The invoice for the ${p.tariff} plan is closed: we did not receive the payment, and the plan is not on.`,
              '',
              'If the money left your account, write to support and attach the receipt. We will check the payment by hand.',
          )
        : lines(
              '<b>Оплата не завершена</b>',
              '',
              `Счёт на тариф ${p.tariff} закрыт: оплата к нам не поступила, тариф не подключён.`,
              '',
              'Если деньги списались, напишите в поддержку и приложите чек. Мы проверим платёж вручную.',
          );

export const usdtPartialText = (
    lang: Lang,
    p: {
        tariff: string;
        paid: string;
        total: string;
        remaining: string;
        network: string;
    },
) =>
    lang === 'en'
        ? lines(
              '<b>Payment received in part</b>',
              '',
              `${p.paid} USDT of ${p.total} USDT arrived for the ${p.tariff} plan. The plan turns on once the remaining ${p.remaining} USDT arrive at the same address in the ${p.network} network.`,
          )
        : lines(
              '<b>Оплата получена не полностью</b>',
              '',
              `По счёту на тариф ${p.tariff} поступило ${p.paid} USDT из ${p.total} USDT. Тариф подключится после доплаты ${p.remaining} USDT на тот же адрес в сети ${p.network}.`,
          );

export const endingText = (
    lang: Lang,
    days: 3 | 1,
    p: { tariff: string; endsAt: string; balance: string },
) => {
    if (lang === 'en')
        return days === 3
            ? lines(
                  '<b>Subscription ends in 3 days</b>',
                  '',
                  `The ${p.tariff} plan is valid until ${p.endsAt}. Extend it before then: the new period starts right after the current one, and unused tokens stay.`,
                  '',
                  `Tokens on balance: ${p.balance}`,
              )
            : lines(
                  '<b>Subscription ends tomorrow</b>',
                  '',
                  `The ${p.tariff} plan is valid until ${p.endsAt}. After that generations stop.`,
                  '',
                  `Extend it today to keep ${p.balance} tokens and carry on without a break.`,
              );
    return days === 3
        ? lines(
              '<b>Подписка закончится через 3 дня</b>',
              '',
              `Тариф ${p.tariff} действует до ${p.endsAt}. Если продлить его до этой даты, новый период начнётся сразу после текущего, а неиспользованные токены сохранятся.`,
              '',
              `Сейчас на балансе: ${p.balance} токенов`,
          )
        : lines(
              '<b>Подписка закончится завтра</b>',
              '',
              `Тариф ${p.tariff} действует до ${p.endsAt}. После этого генерации будут недоступны.`,
              '',
              `Продлите подписку сегодня, чтобы сохранить ${p.balance} токенов и продолжить работу без перерыва.`,
          );
};

export const endedText = (lang: Lang, p: { tariff: string }) =>
    lang === 'en'
        ? lines(
              '<b>Subscription ended</b>',
              '',
              `The ${p.tariff} plan has expired, generations are paused. Chat history and favourites are saved.`,
              '',
              'To carry on, choose a plan. Access opens right after payment.',
          )
        : lines(
              '<b>Подписка закончилась</b>',
              '',
              `Срок тарифа ${p.tariff} истёк, генерации приостановлены. История чатов и избранное сохранены.`,
              '',
              'Чтобы продолжить работу, подключите тариф. Доступ откроется сразу после оплаты.',
          );

export const tokensIssuedText = (
    lang: Lang,
    p: { tariff: string; amount: string; balance: string; nextAt?: string },
) =>
    lang === 'en'
        ? lines(
              '<b>Tokens for the new month are added</b>',
              '',
              `The next part of the ${p.tariff} plan has opened.`,
              '',
              `Added: ${p.amount}`,
              `On balance: ${p.balance}`,
              p.nextAt && `Next part: ${p.nextAt}`,
              '',
              "Last month's tokens are kept.",
          )
        : lines(
              '<b>Начислены токены за новый месяц</b>',
              '',
              `Открылась очередная часть тарифа ${p.tariff}.`,
              '',
              `Начислено: ${p.amount}`,
              `На балансе: ${p.balance}`,
              p.nextAt && `Следующее начисление: ${p.nextAt}`,
              '',
              'Токены прошлого месяца сохранились.',
          );

export type TokensParams = {
    tariff: string;
    left: string;
    endsAt?: string;
    next?: { amount: string; at: string };
};

export const tokensLowText = (lang: Lang, p: TokensParams) =>
    lang === 'en'
        ? lines(
              '<b>Tokens are running low</b>',
              '',
              `Less than 20% of this month's tokens are left: ${p.left}.`,
              '',
              p.next
                  ? `The next ${p.next.amount} tokens open on ${p.next.at}. If you need more now, add one more plan: its first tokens arrive at once.`
                  : 'To keep working without a break, extend the subscription or choose a bigger plan.',
          )
        : lines(
              '<b>Токены заканчиваются</b>',
              '',
              `На балансе осталось меньше 20% токенов этого месяца: ${p.left}.`,
              '',
              p.next
                  ? `Следующие ${p.next.amount} токенов откроются ${p.next.at}. Если нужно больше сейчас, подключите ещё один тариф: его первые токены придут сразу.`
                  : 'Чтобы не прерывать работу, продлите подписку или подключите тариф больше.',
          );

export const tokensOutText = (lang: Lang, p: TokensParams) =>
    lang === 'en'
        ? lines(
              '<b>Tokens have run out</b>',
              '',
              `The ${p.tariff} balance is used up, new generations are unavailable.${p.endsAt ? ` The subscription itself is valid until ${p.endsAt}.` : ''}`,
              '',
              p.next
                  ? `The next ${p.next.amount} tokens open on ${p.next.at}. To carry on sooner, add one more plan: its first tokens arrive at once.`
                  : 'To carry on, choose a plan. Tokens arrive right after payment.',
          )
        : lines(
              '<b>Токены закончились</b>',
              '',
              `Баланс тарифа ${p.tariff} исчерпан, новые генерации недоступны.${p.endsAt ? ` Подписка при этом действует до ${p.endsAt}.` : ''}`,
              '',
              p.next
                  ? `Следующие ${p.next.amount} токенов откроются ${p.next.at}. Чтобы продолжить раньше, подключите ещё один тариф: его первые токены придут сразу.`
                  : 'Чтобы продолжить, подключите тариф. Токены придут сразу после оплаты.',
          );

export const trialActivatedText = (lang: Lang, p: { endsAt: string }) =>
    lang === 'en'
        ? lines(
              '<b>Trial access is on</b>',
              '',
              'For the next 7 days Endora models for text, images, video and audio are open to you.',
              '',
              `Valid until: ${p.endsAt}`,
              'Limits: 50 chat requests, 5 images, 1 video, 2 audio',
          )
        : lines(
              '<b>Тестовый доступ активирован</b>',
              '',
              'Следующие 7 дней вам доступны модели Endora для текста, изображений, видео и аудио.',
              '',
              `Действует до: ${p.endsAt}`,
              'Лимиты: 50 запросов к чат-моделям, 5 изображений, 1 видео, 2 аудио',
          );

export const trialEndingText = (lang: Lang, p: { endsAt: string }) =>
    lang === 'en'
        ? lines(
              '<b>Trial access ends tomorrow</b>',
              '',
              `The trial is valid until ${p.endsAt}. After that generations stop.`,
              '',
              'To carry on, choose a plan. Full access to all 20 models opens right after payment.',
          )
        : lines(
              '<b>Тестовый доступ закончится завтра</b>',
              '',
              `Тестовый период действует до ${p.endsAt}. После этого генерации станут недоступны.`,
              '',
              'Чтобы продолжить работу, выберите тариф. Полный доступ ко всем 20 моделям откроется сразу после оплаты.',
          );

export const trialEndedText = (lang: Lang) =>
    lang === 'en'
        ? lines(
              '<b>Trial access is over</b>',
              '',
              'The trial period has ended, your chat history is saved.',
              '',
              'Full access to all 20 Endora models without trial limits comes with any paid plan.',
          )
        : lines(
              '<b>Тестовый доступ завершён</b>',
              '',
              'Тестовый период закончился, история чатов сохранена.',
              '',
              'Полный доступ ко всем 20 моделям Endora без лимитов теста открыт на любом платном тарифе.',
          );

const MODELS_RU = lines(
    'Тексты: GPT, Claude',
    'Изображения: Midjourney, Nano Banana, Seedream, Flux, Sora',
    'Видео: Kling, Veo, Seedance, Luma, Higgsfield, HeyGen',
    'Аудио: ElevenLabs, Suno',
);
const MODELS_EN = lines(
    'Text: GPT, Claude',
    'Images: Midjourney, Nano Banana, Seedream, Flux, Sora',
    'Video: Kling, Veo, Seedance, Luma, Higgsfield, HeyGen',
    'Audio: ElevenLabs, Suno',
);

/** For those who never switched anything on, 2, 7 and 30 days after the last visit. */
export const trialNotActivatedText = (lang: Lang, days: 2 | 7 | 30) => {
    if (lang === 'en') {
        if (days === 2)
            return lines(
                '<b>Trial access is not activated yet</b>',
                '',
                'You can use Endora models free for 7 days: 50 chat requests, 5 images, 1 video and 2 audio.',
                '',
                'Activation needs no payment and no card.',
            );
        if (days === 7)
            return lines(
                '<b>7-day trial access is still available</b>',
                '',
                'Endora has 20 models under one subscription:',
                MODELS_EN,
                '',
                'Try them free for 7 days.',
            );
        return lines(
            '<b>20 AI models under one subscription</b>',
            '',
            'Endora brings chat models, image, video and audio generation into one Telegram bot. No need to pay for each service separately.',
            '',
            'The 7-day trial is still free for you.',
        );
    }
    if (days === 2)
        return lines(
            '<b>Тестовый доступ ещё не активирован</b>',
            '',
            'В Endora можно 7 дней пользоваться моделями бесплатно: 50 запросов к чат-моделям, 5 изображений, 1 видео и 2 аудио.',
            '',
            'Активация не требует оплаты и привязки карты.',
        );
    if (days === 7)
        return lines(
            '<b>Тестовый доступ на 7 дней по-прежнему доступен</b>',
            '',
            'Внутри Endora 20 моделей по одной подписке:',
            MODELS_RU,
            '',
            'Попробуйте их бесплатно в течение 7 дней.',
        );
    return lines(
        '<b>20 нейросетей по одной подписке</b>',
        '',
        'Endora собирает чат-модели, генерацию изображений, видео и аудио в одном Telegram-боте. Не нужно оплачивать каждый сервис отдельно.',
        '',
        'Тестовый доступ на 7 дней всё ещё доступен вам бесплатно.',
    );
};

/** For those whose trial ended without a purchase, 2 and 7 days later. */
export const trialLapsedText = (lang: Lang, days: 2 | 7) => {
    if (lang === 'en')
        return days === 2
            ? lines(
                  '<b>Access to Endora can be restored</b>',
                  '',
                  'The trial has ended, but your chat history is saved. Choose a plan and carry on from where you stopped.',
                  '',
                  'All 20 models, including GPT, Midjourney, Kling, Veo and ElevenLabs, come under one subscription.',
              )
            : lines(
                  '<b>Endora plans</b>',
                  '',
                  'START, LITE, PRO and BUSINESS differ in the number of tokens per month. All models are available on any plan.',
                  '',
                  'A plan can be paid for 1, 3, 6 or 12 months via SBP, Telegram Stars or USDT.',
              );
    return days === 2
        ? lines(
              '<b>Доступ к Endora можно восстановить</b>',
              '',
              'Тестовый период закончился, но история чатов сохранена. Подключите тариф, и работа продолжится с того же места.',
              '',
              'Все 20 моделей, включая GPT, Midjourney, Kling, Veo и ElevenLabs, доступны по одной подписке.',
          )
        : lines(
              '<b>Тарифы Endora</b>',
              '',
              'START, LITE, PRO и BUSINESS отличаются количеством токенов в месяц. Все модели доступны на любом тарифе.',
              '',
              'Тариф можно оплатить на 1, 3, 6 или 12 месяцев через СБП, Telegram Stars или USDT.',
          );
};

export const BUTTONS = {
    ru: {
        open: 'Открыть Endora',
        tariffs: 'Тарифы',
        chooseTariff: 'Выбрать тариф',
        renew: 'Продлить подписку',
        payAgain: 'Оплатить снова',
        support: 'Поддержка',
        activateTrial: 'Активировать тест',
        remindersOff: 'Не присылать напоминания',
        remindersOffDone: 'Напоминания отключены',
    },
    en: {
        open: 'Open Endora',
        tariffs: 'Plans',
        chooseTariff: 'Choose a plan',
        renew: 'Extend subscription',
        payAgain: 'Pay again',
        support: 'Support',
        activateTrial: 'Activate trial',
        remindersOff: 'Stop reminders',
        remindersOffDone: 'Reminders are off',
    },
} as const;
