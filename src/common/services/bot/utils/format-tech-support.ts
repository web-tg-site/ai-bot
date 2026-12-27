export const TECH_SUPPORT_CHAT_ID = -1004482346661;
export const SUPPORT_EMAIL = 'info@endora-ai.com';
export const SUPPORT_FORM_URL = 'https://endora-ai.com/support';
export const TECH_SUPPORT_START_PAYLOAD = 'support';

const MIN_TECH_SUPPORT_TEXT_LENGTH = 5;

type TechSupportUser = {
    first_name?: string;
    last_name?: string;
    username?: string;
};

export const formatTechSupportMessage = (
    user: TechSupportUser,
    text: string,
): string => {
    const name = [user.first_name, user.last_name].filter(Boolean).join(' ');
    const username = user.username ? `@${user.username}` : '';
    const header = [name, username].filter(Boolean).join(' ');

    return `${header}\n${text}`;
};

export { MIN_TECH_SUPPORT_TEXT_LENGTH };
