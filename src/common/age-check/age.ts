export const ADULT_AGE = 18;

/**
 * Version of the consent text shown in the mini-app. Bump it when the wording
 * changes, so each stored answer says which text the user accepted.
 */
export const AGE_CONSENT_TERMS_VERSION = '2026-12-28';

/** Mini-app deep link (`?startapp=`) that opens Seedream with the age check. */
export const AGE_CHECK_START_PARAM = 'age_check';

export type AgeCheckStatus = 'none' | 'confirmed' | 'underage';

/** Parses `YYYY-MM-DD` into a UTC date; null if it isn't a real past date. */
export function parseBirthDate(value: string, now = new Date()): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
    if (!match) return null;
    const [year, month, day] = match.slice(1).map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }
    if (year < 1900 || date.getTime() > now.getTime()) return null;
    return date;
}

/** Full years between the birth date and `now`, by the UTC calendar. */
export function ageOn(birthDate: Date, now = new Date()): number {
    let age = now.getUTCFullYear() - birthDate.getUTCFullYear();
    const beforeBirthday =
        now.getUTCMonth() < birthDate.getUTCMonth() ||
        (now.getUTCMonth() === birthDate.getUTCMonth() &&
            now.getUTCDate() < birthDate.getUTCDate());
    if (beforeBirthday) age -= 1;
    return age;
}
