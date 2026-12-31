import { ru } from '../i18n/locales/ru';

export const FREE_SUB_TEXT = ru.freeSub.text;
export const generateFreeSubActivateText = (endsAt: string) =>
    ru.freeSub.activateText(endsAt);
