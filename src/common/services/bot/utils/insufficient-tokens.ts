import type { UserModelService } from '@/common/models/user';
import type { I18nBundle } from '../i18n/types';

/** "Not enough tokens", with the date of the next monthly share if any. */
export async function insufficientTokensText(
    users: Pick<UserModelService, 'getUserByTelegramId' | 'getLockedTokens'>,
    telegramId: number,
    i18n: I18nBundle,
): Promise<string> {
    const user = await users.getUserByTelegramId(String(telegramId));
    const locked = user ? await users.getLockedTokens(user.id) : null;
    return locked
        ? i18n.aiResult.insufficientTokensLocked(locked)
        : i18n.aiResult.insufficientTokens;
}
