const LOGO_URL = 'https://endora-ai.com/email/endora-mark.png';
const FONT = "Onest,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";

export type CodePurpose = 'login' | 'email';

const WORDING = {
    login: {
        subject: 'Код входа в Endora CRM',
        title: 'Вход в Endora CRM',
        note: 'без кода в CRM не попасть',
    },
    email: {
        subject: 'Код для смены почты в Endora CRM',
        title: 'Новая почта для входа',
        note: 'без кода почта не изменится',
    },
} satisfies Record<CodePurpose, object>;

/** Branded code email: dark card, soft orange glow, big copyable code. */
export function renderLoginCodeEmail(
    code: string,
    purpose: CodePurpose = 'login',
) {
    const words = WORDING[purpose];
    const subject = `${words.subject}: ${code}`;
    const text =
        `${words.subject}: ${code}\n\n` +
        `Код действует 10 минут. Если это были не вы, ничего делать не нужно: ${words.note}.\n\n` +
        'Endora · https://crm.endora-ai.com';
    const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><meta name="supported-color-schemes" content="dark"></head>
<body style="margin:0;padding:0;background:#131111;font-family:${FONT};color:#e6e6e6">
<div style="display:none;max-height:0;overflow:hidden">Ваш код: ${code}. Действует 10 минут.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#131111"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#1c1a1a;background-image:radial-gradient(circle at 50% 0%,rgba(246,86,28,.34),rgba(199,20,0,.12) 38%,rgba(246,86,28,0) 64%);border:1px solid #2e2b2b;border-radius:24px">
<tr><td align="center" style="padding:44px 32px 0">
<table role="presentation" cellpadding="0" cellspacing="0"><tr><td align="center" style="width:76px;height:76px;border-radius:22px;background:#f6561c;background-image:linear-gradient(145deg,#ff7a3d,#f6561c 45%,#c71400);box-shadow:0 0 44px rgba(246,86,28,.55)"><img src="${LOGO_URL}" width="40" height="34" alt="Endora" style="display:block;margin:0 auto;border:0"></td></tr></table>
<div style="padding-top:26px;font-size:26px;font-weight:700;letter-spacing:-0.5px;color:#ffffff">${words.title}</div>
<div style="padding-top:8px;font-size:15px;line-height:1.55;color:#9a9494">Ваш одноразовый код</div>
</td></tr>
<tr><td align="center" style="padding:28px 24px"><div style="display:inline-block;padding:16px 26px 16px 32px;background:#231f20;border:1px solid #f6561c;border-radius:16px;color:#ffffff;font-size:38px;line-height:1;font-weight:700;letter-spacing:6px;font-family:'SF Mono',Menlo,Consolas,monospace;-webkit-user-select:all;user-select:all">${code}</div><div style="padding-top:10px;font-size:12px;color:#636366">Нажмите на код дважды, чтобы выделить</div></td></tr>
<tr><td align="center" style="padding:0 32px 40px;font-size:14px;line-height:1.55;color:#9a9494">Действует 10 минут. Если это были не вы, ничего делать не нужно: ${words.note}.</td></tr>
</table>
<div style="padding-top:20px;font-size:12px;color:#636366">Endora · crm.endora-ai.com</div>
</td></tr></table></body></html>`;
    return { subject, text, html };
}
