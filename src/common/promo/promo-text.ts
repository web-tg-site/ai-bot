export type PromoFailure =
    | 'NOT_FOUND'
    | 'EXPIRED'
    | 'USED_UP'
    | 'ALREADY_USED'
    | 'LOWER_TARIFF'
    | 'NOT_FOR_TARIFF'
    | 'TOO_MANY_TRIES';

export const PROMO_FAILURE_TEXT: Record<
    'ru' | 'en',
    Record<PromoFailure, string>
> = {
    ru: {
        NOT_FOUND: 'Такого промокода нет. Проверьте, нет ли опечатки.',
        EXPIRED: 'Срок действия промокода закончился.',
        USED_UP: 'Промокод уже использовали максимальное число раз.',
        ALREADY_USED: 'Вы уже использовали этот промокод.',
        LOWER_TARIFF:
            'Сейчас у вас тариф выше, чем в промокоде. Введите код, когда подписка закончится.',
        NOT_FOR_TARIFF: 'На этот тариф скидка по промокоду не действует.',
        TOO_MANY_TRIES: 'Слишком много попыток. Попробуйте через 10 минут.',
    },
    en: {
        NOT_FOUND: 'There is no such promo code. Check it for typos.',
        EXPIRED: 'This promo code has expired.',
        USED_UP: 'This promo code has reached its usage limit.',
        ALREADY_USED: 'You have already used this promo code.',
        LOWER_TARIFF:
            'Your current plan is higher than the one in this code. Enter the code when your subscription ends.',
        NOT_FOR_TARIFF: 'This discount does not apply to the selected plan.',
        TOO_MANY_TRIES: 'Too many attempts. Try again in 10 minutes.',
    },
};

export class PromoError extends Error {
    constructor(readonly reason: PromoFailure) {
        super(reason);
    }

    text(lang: 'ru' | 'en'): string {
        return PROMO_FAILURE_TEXT[lang][this.reason];
    }
}
