export const SUPPORT_DOCUMENT_URLS = {
    privacyPolicy:
        'https://docs.google.com/document/d/1QJhCyuDMIX2byziv0sKdPtK1AcL6atB2/edit?usp=sharing&ouid=103508047984793413370&rtpof=true&sd=true',
    userAgreement:
        'https://docs.google.com/document/d/18meOR14WZiE3xEKuA-Y8ByaoHhXnuK60/edit?usp=sharing&ouid=103508047984793413370&rtpof=true&sd=true',
    refundPolicy:
        'https://docs.google.com/document/d/1WHx7gXzQnh7fqIgOiv1dbRWZo5ZDL0Kx/edit?usp=sharing&ouid=103508047984793413370&rtpof=true&sd=true',
} as const;

export const SUPPORT_DOCUMENTS = [
    {
        id: 'privacyPolicy',
        title: 'Политика обработки персональных данных',
        url: SUPPORT_DOCUMENT_URLS.privacyPolicy,
    },
    {
        id: 'userAgreement',
        title: 'Пользовательское соглашение',
        url: SUPPORT_DOCUMENT_URLS.userAgreement,
    },
    {
        id: 'refundPolicy',
        title: 'Политика возврата денежных средств',
        url: SUPPORT_DOCUMENT_URLS.refundPolicy,
    },
] as const;
