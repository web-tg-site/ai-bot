import { UserLanguage } from '@/generated/prisma/enums';

export function getLocaleTag(lang: UserLanguage): 'ru-RU' | 'en-US' {
    return lang === UserLanguage.EN ? 'en-US' : 'ru-RU';
}

export function formatDate(date: Date, lang: UserLanguage): string {
    return date.toLocaleDateString(getLocaleTag(lang), {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
    });
}

export function formatNumber(n: number, lang: UserLanguage): string {
    return n.toLocaleString(getLocaleTag(lang));
}

/**
 * Bot texts are sent with parse_mode HTML. Telegram turns a bare "@image1"
 * into a mention of a public channel with that username, so users tapping a
 * tag in a guide land in a random channel. Inside <code> Telegram does not
 * link it, and a tap copies the tag instead.
 */
const ATTACHMENT_TAG_RE = /(?<![\w@>])@(image|video|file)(\d+)(?![\w<])/g;

export function codeAttachmentTags(html: string): string {
    return html.replace(ATTACHMENT_TAG_RE, '<code>@$1$2</code>');
}
