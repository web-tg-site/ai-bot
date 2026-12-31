import { Markup } from 'telegraf';
import { I18nBundle } from '../i18n';

export const getSubActivateKeyboard = (i18n: I18nBundle) =>
    Markup.keyboard([[i18n.buttons.start]]).resize();
