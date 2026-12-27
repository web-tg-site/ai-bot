import {
    Body,
    Controller,
    Get,
    HttpCode,
    HttpException,
    HttpStatus,
    Param,
    Post,
    UseGuards,
} from '@nestjs/common';
import { Transform } from 'class-transformer';
import {
    IsBoolean,
    IsEmail,
    IsIn,
    IsOptional,
    IsString,
    IsUUID,
    Length,
    Matches,
    MaxLength,
} from 'class-validator';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { PrismaService } from '@/common/services/prisma';
import { Prisma } from '@/generated/prisma/client';
import { AdminRole } from '@/generated/prisma/enums';
import { AdminAuditService } from './admin-audit.service';
import {
    AdminAuthService,
    type AdminSession,
    rethrowEmailTaken,
} from './admin-auth.service';
import { AdminMailerService } from './admin-mailer.service';
import { AdminGuard, AdminRoles, CurrentAdmin } from './admin.guard';

/** Raster only: an SVG could carry scripts. */
const AVATAR = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
const AVATAR_MAX = 90_000;
const ROLES = Object.values(AdminRole);
const ROLE_NAME: Record<AdminRole, string> = {
    OWNER: 'Владелец',
    MANAGER: 'Менеджер',
    SUPPORT: 'Поддержка',
};

const trim = ({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value;

const lowerTrim = ({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value;

/** `avatar: null` removes the photo, a missing field keeps it. */
class ProfileDto {
    @IsOptional()
    @Transform(trim)
    @IsString()
    @Length(1, 80)
    name?: string;

    @IsOptional()
    @MaxLength(AVATAR_MAX)
    @Matches(AVATAR)
    avatar?: string | null;
}

class UpdateMemberDto extends ProfileDto {
    @IsOptional()
    @Transform(lowerTrim)
    @IsEmail()
    @MaxLength(200)
    email?: string;

    @IsOptional()
    @IsIn(ROLES)
    role?: AdminRole;

    @IsOptional()
    @IsBoolean()
    isActive?: boolean;
}

/** Not a ProfileDto child: it would inherit the optional name. */
class AddMemberDto {
    @Transform(lowerTrim)
    @IsEmail()
    @MaxLength(200)
    email!: string;

    @Transform(trim)
    @IsString()
    @Length(1, 80)
    name!: string;

    @IsOptional()
    @MaxLength(AVATAR_MAX)
    @Matches(AVATAR)
    avatar?: string | null;

    @IsIn(ROLES)
    role!: AdminRole;
}

class NewEmailDto {
    @Transform(lowerTrim)
    @IsEmail()
    @MaxLength(200)
    email!: string;
}

class ConfirmEmailDto {
    @IsUUID()
    challengeId!: string;

    @Matches(/^\d{6}$/)
    code!: string;
}

const MEMBER = {
    id: true,
    email: true,
    name: true,
    avatar: true,
    role: true,
    isActive: true,
    lastLoginAt: true,
    createdAt: true,
} satisfies Prisma.AdminSelect;

function fail(error: string, status: HttpStatus): never {
    throw new HttpException({ error }, status);
}

/** CRM staff: the owner adds people by email, they sign in with a mailed code. */
@Controller('api/admin')
@UseGuards(AdminGuard)
export class AdminTeamController {
    constructor(
        private readonly prisma: PrismaService,
        private readonly audit: AdminAuditService,
        private readonly auth: AdminAuthService,
        private readonly mailer: AdminMailerService,
        @InjectPinoLogger(AdminTeamController.name)
        private readonly logger: PinoLogger,
    ) {}

    @Post('profile')
    @HttpCode(200)
    updateProfile(
        @CurrentAdmin() admin: AdminSession,
        @Body() body: ProfileDto,
    ) {
        return this.prisma.admin.update({
            where: { id: admin.id },
            data: { name: body.name, avatar: body.avatar },
            select: MEMBER,
        });
    }

    @AdminRoles(AdminRole.OWNER)
    @Post('profile/email')
    @HttpCode(200)
    changeEmail(
        @CurrentAdmin() admin: AdminSession,
        @Body() body: NewEmailDto,
    ) {
        return this.auth.startEmailChange(admin, body.email);
    }

    @AdminRoles(AdminRole.OWNER)
    @Post('profile/email/confirm')
    @HttpCode(200)
    async confirmEmail(
        @CurrentAdmin() admin: AdminSession,
        @Body() body: ConfirmEmailDto,
    ) {
        const { email } = await this.auth.confirmEmailChange(
            admin,
            body.challengeId,
            body.code,
        );
        await this.audit.record({
            adminId: admin.id,
            action: 'team.email',
            targetType: 'admin',
            targetId: admin.id,
            payload: { email, previousEmail: admin.email },
        });
        return { email };
    }

    @AdminRoles(AdminRole.OWNER)
    @Get('team')
    async list() {
        const items = await this.prisma.admin.findMany({
            // Rows without an email can never sign in.
            where: { email: { not: null } },
            orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
            select: MEMBER,
        });
        return { items };
    }

    @AdminRoles(AdminRole.OWNER)
    @Post('team')
    async add(@CurrentAdmin() admin: AdminSession, @Body() body: AddMemberDto) {
        const { email, name, role, avatar } = body;
        const member = await this.prisma.admin
            .create({ data: { email, name, role, avatar }, select: MEMBER })
            .catch(rethrowEmailTaken);
        await this.audit.record({
            adminId: admin.id,
            action: 'team.add',
            targetType: 'admin',
            targetId: member.id,
            payload: { email, name, role },
        });
        // The access is already open: they can sign in without the email too.
        await this.mailer
            .sendInvite({
                email,
                name,
                role: ROLE_NAME[role],
                invitedBy: admin.name ?? 'Администратор',
            })
            .catch((err: unknown) =>
                this.logger.error({ err: String(err) }, 'Staff invite failed'),
            );
        return member;
    }

    @AdminRoles(AdminRole.OWNER)
    @Post('team/:id')
    @HttpCode(200)
    async update(
        @CurrentAdmin() admin: AdminSession,
        @Param('id') id: string,
        @Body() body: UpdateMemberDto,
    ) {
        const { email, name, avatar, role, isActive } = body;
        const before = await this.prisma.admin.findUnique({
            where: { id },
            select: MEMBER,
        });
        if (!before) fail('Сотрудник не найден', HttpStatus.NOT_FOUND);
        // Otherwise the only owner could lock everyone out.
        if (
            id === admin.id &&
            ((role && role !== before.role) || isActive === false)
        ) {
            fail(
                'Нельзя изменить собственную роль или закрыть себе доступ',
                HttpStatus.BAD_REQUEST,
            );
        }
        if (id === admin.id && email && email !== before.email) {
            fail('Подтвердите новую почту кодом', HttpStatus.BAD_REQUEST);
        }
        const member = await this.prisma.admin
            .update({
                where: { id },
                data: {
                    email: email ?? undefined,
                    name,
                    avatar,
                    role,
                    isActive,
                },
                select: MEMBER,
            })
            .catch(rethrowEmailTaken);
        await this.audit.record({
            adminId: admin.id,
            action: 'team.update',
            targetType: 'admin',
            targetId: id,
            payload: {
                email: member.email,
                name: member.name,
                role: member.role,
                isActive: member.isActive,
                previousEmail: before.email,
                previousRole: before.role,
                previousIsActive: before.isActive,
            },
        });
        return member;
    }
}
