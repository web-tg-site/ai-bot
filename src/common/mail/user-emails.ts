const SITE_URL = 'https://endora-ai.com';
const LOGO_URL = `${SITE_URL}/email/endora-mark.png`;
const TEXT =
    "'Retni Sans',Onest,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
const HEADING = `'Fivo Sans',${TEXT}`;

export type UserEmail = {
    subject: string;
    /** Shown by mail apps next to the subject. */
    preheader: string;
    title: string;
    lead?: string;
    hero?: { value: string; caption: string; isCode?: boolean };
    /** Free text, line breaks are kept. */
    message?: string;
    quote?: { title: string; text: string };
    rows?: [label: string, value: string][];
    note?: string;
    button?: { text: string; url: string };
    /** Why this person gets the email. */
    reason: string;
};

const escape = (value: string) =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

export const formatNumber = (value: number) =>
    value.toLocaleString('ru-RU').replace(/\s/g, '\u00A0');

const date = (value: Date) =>
    value.toLocaleDateString('ru-RU', { timeZone: 'Europe/Moscow' });

function plural(value: number, one: string, few: string, many: string) {
    const tens = value % 100;
    const units = value % 10;
    if (tens > 10 && tens < 20) return many;
    if (units === 1) return one;
    return units > 1 && units < 5 ? few : many;
}

const tokens = (value: number) => plural(value, 'токен', 'токена', 'токенов');

const PAID_REASON = 'Вы указали эту почту при оплате Endora.';
const ACCOUNT_REASON = 'Эта почта привязана к вашему аккаунту Endora.';

type Links = { app: string; tariffs: string };

export const paymentEmail = (
    p: {
        tariff: string;
        period: string;
        tokensNow: number;
        amount: string;
        method: string;
        endsAt: Date;
    },
    links: Links,
): UserEmail => ({
    subject: `Тариф ${p.tariff} подключён`,
    preheader: `Оплата прошла. ${formatNumber(p.tokensNow)} ${tokens(p.tokensNow)} уже на балансе.`,
    title: `Тариф ${p.tariff} подключён`,
    lead: 'Оплата прошла, можно пользоваться.',
    hero: {
        value: formatNumber(p.tokensNow),
        caption: `${tokens(p.tokensNow)} уже на балансе`,
    },
    rows: [
        ['Оплачено', p.amount],
        ['Способ', p.method],
        ['Период', p.period],
        ['Действует до', date(p.endsAt)],
    ],
    button: { text: 'Открыть Endora', url: links.app },
    reason: PAID_REASON,
});

export const paymentFailedEmail = (
    p: { tariff: string; period: string; amount: string },
    links: Links,
): UserEmail => ({
    subject: `Оплата тарифа ${p.tariff} не завершена`,
    preheader: 'Деньги к нам не поступили, тариф не подключён.',
    title: 'Оплата не завершена',
    lead: 'Деньги к нам не поступили. Тариф пока не подключён.',
    hero: { value: p.amount, caption: `тариф ${p.tariff}, ${p.period}` },
    note: 'Если банк списал деньги, ответьте на это письмо.',
    button: { text: 'Оплатить ещё раз', url: links.tariffs },
    reason: PAID_REASON,
});

export const giftEmail = (
    p: { code: string; tokens: number; balance: number; endsAt: Date },
    links: Links,
): UserEmail => ({
    subject: `Вам начислено ${formatNumber(p.tokens)} ${tokens(p.tokens)}`,
    preheader: `Промокод ${p.code} сработал.`,
    title: 'Промокод сработал',
    lead: 'Подарок уже на вашем балансе.',
    hero: { value: `+${formatNumber(p.tokens)}`, caption: tokens(p.tokens) },
    rows: [
        ['Промокод', p.code],
        ['Всего на балансе', formatNumber(p.balance)],
        ['Можно потратить до', date(p.endsAt)],
    ],
    button: { text: 'Открыть Endora', url: links.app },
    reason: ACCOUNT_REASON,
});

export const monthlyTokensEmail = (
    p: { tariff: string; amount: number; balance: number; nextAt?: Date },
    links: Links,
): UserEmail => ({
    subject: `Новый месяц: +${formatNumber(p.amount)} ${tokens(p.amount)}`,
    preheader: `Теперь на балансе ${formatNumber(p.balance)}.`,
    title: 'Токены на новый месяц',
    lead: `Открылась новая часть тарифа ${p.tariff}.`,
    hero: { value: `+${formatNumber(p.amount)}`, caption: tokens(p.amount) },
    rows: [
        ['Всего на балансе', formatNumber(p.balance)],
        ...(p.nextAt
            ? ([['Следующая часть', date(p.nextAt)]] as [string, string][])
            : []),
    ],
    button: { text: 'Открыть Endora', url: links.app },
    reason: ACCOUNT_REASON,
});

export const lowTokensEmail = (
    p: { left: number; images: number; videos: number; nextAt?: Date },
    links: Links,
): UserEmail => ({
    subject: `Осталось ${formatNumber(p.left)} ${tokens(p.left)}`,
    preheader: `Хватит примерно на ${p.images} изображений.`,
    title: 'Токены заканчиваются',
    lead: 'Использовано 80% токенов этого месяца.',
    hero: {
        value: formatNumber(p.left),
        caption: `${tokens(p.left)} осталось`,
    },
    rows: [
        ['Хватит на изображения', `≈ ${p.images}`],
        ['Или на видео по 3 секунды', `≈ ${p.videos}`],
        ...(p.nextAt
            ? ([['Новые токены', date(p.nextAt)]] as [string, string][])
            : []),
    ],
    button: { text: 'Добавить токены', url: links.tariffs },
    reason: ACCOUNT_REASON,
});

export const endingEmail = (
    p: { tariff: string; days: number; left: number; endsAt: Date },
    links: Links,
): UserEmail => {
    const days = `${p.days} ${plural(p.days, 'день', 'дня', 'дней')}`;
    return {
        subject: `Тариф ${p.tariff} закончится через ${days}`,
        preheader: `Продлите до ${date(p.endsAt)}, чтобы сохранить токены.`,
        title: 'Подписка скоро закончится',
        lead: `Продлите тариф до ${date(p.endsAt)}, и неиспользованные токены останутся у вас.`,
        hero: { value: days, caption: `до конца тарифа ${p.tariff}` },
        rows: [
            [
                'Сгорит без продления',
                `${formatNumber(p.left)} ${tokens(p.left)}`,
            ],
        ],
        note: 'Автосписания нет: деньги без вас не спишутся.',
        button: { text: 'Продлить тариф', url: links.tariffs },
        reason: ACCOUNT_REASON,
    };
};

export const endedEmail = (
    p: { tariff: string; endedAt: Date },
    links: Links,
): UserEmail => ({
    subject: `Тариф ${p.tariff} закончился`,
    preheader: 'История и избранное сохранились.',
    title: 'Подписка закончилась',
    lead: 'История чатов и избранное сохранились. Подключите тариф, чтобы продолжить.',
    hero: { value: p.tariff, caption: `действовал до ${date(p.endedAt)}` },
    button: { text: 'Выбрать тариф', url: links.tariffs },
    reason: ACCOUNT_REASON,
});

export const confirmEmail = (p: { code: string }): UserEmail => ({
    subject: `Код подтверждения: ${p.code}`,
    preheader: 'Код действует 10 минут.',
    title: 'Подтвердите почту',
    lead: 'Введите код в Endora, чтобы привязать почту.',
    hero: { value: p.code, caption: 'действует 10 минут', isCode: true },
    note: 'Если это были не вы, ничего делать не нужно.',
    reason: 'Эту почту указали в настройках Endora.',
});

export const staffInviteEmail = (p: {
    name: string;
    role: string;
    invitedBy: string;
    email: string;
}): UserEmail => ({
    subject: 'Вам открыли доступ в Endora CRM',
    preheader: 'Вход по коду из письма, пароль не нужен.',
    title: 'Доступ в Endora CRM',
    lead: 'Введите свою почту на странице входа, и мы пришлём код. Пароль не нужен.',
    hero: { value: p.role, caption: 'ваша роль' },
    rows: [
        ['Имя', p.name],
        ['Почта для входа', p.email],
        ['Доступ открыл', p.invitedBy],
    ],
    button: { text: 'Войти в CRM', url: 'https://crm.endora-ai.com' },
    reason: 'Вас добавили в команду Endora.',
});

export const supportReplyEmail = (p: {
    answer: string;
    question: string;
}): UserEmail => ({
    subject: 'Ответ поддержки Endora',
    preheader: p.answer.replace(/\s+/g, ' ').slice(0, 120),
    title: 'Ответ поддержки',
    message: p.answer,
    quote: { title: 'Вы писали', text: p.question },
    note: 'Есть ещё вопросы? Ответьте на это письмо.',
    reason: 'Вы оставили эту почту в обращении в поддержку Endora.',
});

/** Not every mail app understands white-space. */
const multiline = (text: string) => escape(text).replace(/\n/g, '<br>');

const row = (
    [label, value]: [string, string],
    index: number,
) => `<tr><td style="padding:13px 0;font-size:15px;line-height:1.4;color:#9a9494;${index ? 'border-top:1px solid #322e2e' : ''}">${escape(label)}</td>
<td align="right" style="padding:13px 0 13px 16px;font-size:15px;line-height:1.4;color:#ffffff;${index ? 'border-top:1px solid #322e2e' : ''}">${escape(value)}</td></tr>`;

/** One layout for every letter to a user: mail apps need tables and inline styles. */
export function renderUserEmail(email: UserEmail) {
    const { subject, preheader, title, lead, hero, rows, note, button } = email;
    const { message, quote } = email;

    const text = [
        title,
        lead,
        hero && `${hero.value} (${hero.caption})`,
        message,
        quote && `${quote.title}:\n${quote.text}`,
        rows?.map(([label, value]) => `${label}: ${value}`).join('\n'),
        note,
        button && `${button.text}: ${button.url}`,
        email.reason,
    ]
        .filter(Boolean)
        .join('\n\n');

    const heroSize = hero && hero.value.length > 8 ? 44 : 60;
    const heroHtml = !hero
        ? ''
        : hero.isCode
          ? `<div style="display:inline-block;padding:18px 24px 18px 32px;background:#231f20;border:1px solid #f6561c;border-radius:16px;color:#ffffff;font-size:38px;line-height:1;font-weight:700;letter-spacing:8px;font-family:'SF Mono',Menlo,Consolas,monospace">${escape(hero.value)}</div>`
          : `<div style="font-family:${HEADING};font-size:${heroSize}px;line-height:1;font-weight:500;letter-spacing:-1.5px;color:#ffffff">${escape(hero.value)}</div>`;

    const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"><title>${escape(subject)}</title>
<style>@font-face{font-family:'Fivo Sans';src:url(${SITE_URL}/fonts/FivoSans/FivoSans-Medium.otf) format('opentype');font-weight:500}</style></head>
<body style="margin:0;padding:0;background:#131111;font-family:${TEXT};color:#e6e6e6">
<div style="display:none;max-height:0;overflow:hidden">${escape(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#131111"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#1c1a1a;background-image:radial-gradient(circle at 50% 0%,rgba(246,86,28,.30),rgba(199,20,0,.11) 36%,rgba(246,86,28,0) 62%);border:1px solid #2e2b2b;border-radius:24px">
<tr><td align="center" style="padding:36px 28px 0"><img src="${LOGO_URL}" width="44" height="37" alt="Endora" style="display:block;border:0"></td></tr>
<tr><td align="center" style="padding:24px 28px 0">
<div style="font-family:${HEADING};font-size:26px;line-height:1.15;font-weight:500;letter-spacing:-0.4px;color:#ffffff">${escape(title)}</div>
${lead ? `<div style="max-width:380px;padding-top:10px;text-wrap:balance;font-size:16px;line-height:1.5;color:#b3adad">${escape(lead)}</div>` : ''}
</td></tr>
${hero ? `<tr><td align="center" style="padding:36px 20px 0">${heroHtml}<div style="padding-top:12px;font-size:15px;line-height:1.4;color:#f6561c">${escape(hero.caption)}</div></td></tr>` : ''}
${message ? `<tr><td style="padding:28px 28px 0;font-size:16px;line-height:1.6;color:#ffffff">${multiline(message)}</td></tr>` : ''}
${quote ? `<tr><td style="padding:28px 28px 0"><div style="padding:16px 20px;background:#231f20;border-radius:16px;font-size:14px;line-height:1.5;color:#9a9494"><span style="color:#7a7575">${escape(quote.title)}</span><br>${multiline(quote.text)}</div></td></tr>` : ''}
${rows ? `<tr><td style="padding:32px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#231f20;border-radius:16px"><tr><td style="padding:4px 20px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows.map(row).join('')}</table></td></tr></table></td></tr>` : ''}
${note ? `<tr><td align="center" style="padding:24px 36px 0;font-size:14px;line-height:1.5;color:#9a9494">${escape(note)}</td></tr>` : ''}
${button ? `<tr><td align="center" style="padding:28px 28px 0"><a href="${escape(button.url)}" style="display:block;padding:17px 24px;background:#ffffff;border-radius:60px;color:#000000;font-size:16px;line-height:1.2;font-weight:600;text-decoration:none">${escape(button.text)}</a></td></tr>` : ''}
<tr><td style="height:36px;font-size:0;line-height:0">&nbsp;</td></tr>
</table>
<div style="max-width:460px;padding-top:20px;font-size:12px;line-height:1.6;color:#7a7575">${escape(email.reason)}<br>Endora · endora-ai.com</div>
</td></tr></table></body></html>`;

    return { subject, text, html };
}
