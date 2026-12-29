import { codeAttachmentTags } from './format';
import { getToolInstruction } from './index';
import { AiToolId } from '@/common/services/ai/types';
import { UserLanguage } from '@/generated/prisma/enums';

describe('codeAttachmentTags', () => {
    it('wraps attachment tags so Telegram does not link them', () => {
        expect(codeAttachmentTags('@image1 — фон, @video2 и @file1.')).toBe(
            '<code>@image1</code> — фон, <code>@video2</code> и <code>@file1</code>.',
        );
    });

    it('does not double-wrap or touch other mentions', () => {
        const done = '<code>@image1</code>';
        expect(codeAttachmentTags(done)).toBe(done);
        expect(codeAttachmentTags('@endora_bot')).toBe('@endora_bot');
        expect(codeAttachmentTags('@images1')).toBe('@images1');
    });

    it('leaves no bare tags in tool guides', () => {
        for (const lang of [UserLanguage.RU, UserLanguage.EN]) {
            for (const toolId of Object.values(AiToolId)) {
                const text = getToolInstruction(toolId, lang) ?? '';
                const bare = text.replace(/<code>[^<]*<\/code>/g, '');
                expect(bare).not.toMatch(/@(image|video|file)\d/);
            }
        }
    });
});
