import { Injectable } from '@nestjs/common';
import { PrismaService } from '@/common/services/prisma';
import { SupportSource, SupportStatus } from '@/generated/prisma/enums';

type Request = {
    source: SupportSource;
    telegramId?: string;
    email?: string;
    name?: string;
    username?: string;
    text: string;
};

/** Stores conversations with support. Delivery is up to the callers. */
@Injectable()
export class SupportService {
    constructor(private readonly prisma: PrismaService) {}

    /** Returns the ticket: an open one of this bot user goes on. */
    async receive({ text, ...from }: Request): Promise<string> {
        const username = from.username?.replace(/^@/, '') || null;
        const contact = { ...from, name: from.name || null, username };
        // An email on the site is typed by hand, so those are never joined.
        const open = from.telegramId
            ? await this.prisma.supportTicket.findFirst({
                  where: {
                      telegramId: from.telegramId,
                      status: { not: SupportStatus.CLOSED },
                  },
                  orderBy: { updatedAt: 'desc' },
                  select: { id: true },
              })
            : null;
        const messages = { create: { text } };
        const ticket = open
            ? await this.prisma.supportTicket.update({
                  where: { id: open.id },
                  data: {
                      ...contact,
                      status: SupportStatus.WAITING,
                      updatedAt: new Date(),
                      messages,
                  },
              })
            : await this.prisma.supportTicket.create({
                  data: { ...contact, messages },
              });
        return ticket.id;
    }

    async answer(ticketId: string, adminId: string, text: string) {
        await this.prisma.supportTicket.update({
            where: { id: ticketId },
            data: {
                status: SupportStatus.ANSWERED,
                updatedAt: new Date(),
                messages: { create: { text, adminId } },
            },
        });
    }
}
