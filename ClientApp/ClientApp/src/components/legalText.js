// LEGAL1 (22 Dec 2026): DRAFT wording for Vyom Solutions. A lawyer or CA reads it before the first paying business; until then the
// page says so. English only for now. A section is [heading, [paragraphs]]; an array among the paragraphs is a list.

export const LEGAL = {
  terms: {
    title: 'Terms of service',
    updated: '22 December 2026',
    sections: [
      ['Who we are and what these terms cover', [
        'AllInOne POS is provided by Vyom Solutions, Gujarat, India ("we", "us").',
        'These terms apply to every business that uses AllInOne POS ("you"):',
        [
          'the cloud service at vyompos.in',
          'the Android and Windows apps',
          'the shop-PC (offline) edition',
        ],
        'Together these are "the Service". The Privacy Policy is part of these terms.',
        'You accept these terms when you start a free trial, pay for a plan, or install the Service. If you accept for a business, you confirm that you are at least 18 years old and allowed to act for that business.',
      ]],
      ['Accounts and staff', [
        'Give true details at sign-up: business name, owner name, mobile number and email. Keep them up to date.',
        'You are responsible for everything done with your owner, manager and staff logins, PINs and devices. Keep passwords and PINs private. Remove staff who leave.',
        'One free trial per business and per mobile number.',
      ]],
      ['Plans, prices and payment', [
        'Plans and prices are shown on the pricing page and in Admin > Subscription. Prices are in Indian rupees, paid in advance, monthly or yearly, by UPI or bank transfer. GST is added where it applies.',
        'Launch offer: the first 10 businesses that start paying get the launch price shown on the pricing page for their first year. After that the normal price applies.',
        'We tell you at least 30 days before a price change. A change applies from your next payment.',
        'Payments are not refunded, including for unused days, unless we agree in writing or the law requires it.',
        'If a payment is late, the Service keeps working for the grace days shown on your subscription page. After that, new orders, bills and payments stop until you pay. Your records stay viewable and exportable.',
      ]],
      ['Your taxes and legal duties are your responsibility', [
        'AllInOne POS records your orders and bills and prints them. It is not a tax filing, accounting or legal advice service. Reports are a help, not a tax return.',
        'You alone are responsible for:',
        [
          'the prices, tax rates, HSN/SAC codes, GSTIN, FSSAI number, drug licence and other details you enter or print',
          'choosing the right tax mode',
          'filing correct GST, income tax and other returns',
          'keeping your records for as long as the law requires',
          'checking your figures with your accountant',
        ],
        'You must have every licence and registration your business needs.',
      ]],
      ['Honest records', [
        'You must record every sale in the Service, including cash sales.',
        'You must not use the Service, or ask us or anyone else, to:',
        [
          'hide or under-report sales',
          'keep a second or parallel set of bills',
          'delete, change or re-number issued bills to lower tax',
          'show different figures to tax authorities',
          'help anyone else do any of these',
        ],
        'If we reasonably believe the Service is being used in this way, we may suspend your account at once. We keep the records as section 9 says, and we may report the matter where the law requires it.',
      ]],
      ['How AllInOne POS protects your records', [
        'These rules are built into the Service, for both cloud and shop PC:',
        [
          'an issued bill cannot be deleted, and its amount cannot be changed',
          'a cancellation is a void with a reason and the approver\'s name',
          'a correction is a credit note',
          'bill numbers run without gaps for each outlet and financial year',
          'there is no bulk delete of bills',
          'voids, credit notes, menu price and tax changes, and staff and settings changes are written to an activity log',
        ],
        'The Service gives nobody a way to edit or delete the activity log, and we do not change it.',
        'Our support team can never change your bills, payments or activity log (see section 11).',
      ]],
      ['Your data', [
        'Your menu, products, orders, bills, staff and customer details ("Your Data") belong to you.',
        'You give us a limited permission to store, process, back up and show Your Data only to run, secure and support the Service for you. That permission ends when your data is deleted under section 9.',
        'We do not sell Your Data, and we do not use it for advertising.',
        'Under the Digital Personal Data Protection Act, 2023:',
        [
          'for your guests\' details (names, phone numbers, addresses), you are the Data Fiduciary and we process them for you',
          'you must have a lawful reason or consent to collect them',
          'you must answer your guests\' requests',
        ],
        'The Service lets you record consent for loyalty and messages.',
        'We may use counts and anonymous statistics that name no business or person, for example the number of bills per day across the Service, to improve the Service.',
      ]],
      ['Security, backups and availability', [
        'We protect the cloud service with encrypted connections (HTTPS), access controls, daily backups and monitoring.',
        'If we become aware of a security breach that affects Your Data, we tell you without undue delay and report it to the authorities where the law requires.',
        'We work to keep the cloud service running at all times. It can still be interrupted, for example by internet, power, cloud provider or update problems, so we cannot promise uninterrupted service. Keep the offline order queue on, or use the shop-PC edition, if you cannot bill without internet.',
        'We release updates regularly and try to avoid rush hours.',
      ]],
      ['Keeping and exporting records', [
        'While your account is active, we keep all your bills, credit notes, payments and activity log.',
        'After your account closes, whether you close it or it stays unpaid for 30 days after it stopped working:',
        [
          'you have 30 days to export Your Data',
          'after that, we delete Your Data, except a read-only copy of bills, credit notes, payments and the activity log, which we keep for 8 years from the end of the financial year they belong to',
          'we use that copy only to meet legal duties and to answer your own export requests',
        ],
        'Guests\' personal details that are not on a kept bill are deleted after the export window.',
        'GST and income-tax law also require you to keep your own records. Export them before you leave.',
      ]],
      ['Requests from authorities', [
        'We give Your Data to tax, police, court or other government authorities only when a valid legal order or notice requires it, and only what it asks for.',
        'We tell you about the request unless the law forbids it.',
      ]],
      ['Support access', [
        'When you ask for help, our support team may open your business in a time-limited support mode. Every visit is shown in your activity log.',
        'Support cannot take payments, refunds or voids, and cannot change staff, passwords, bills or the activity log.',
        'You can turn support access off in Settings. We may then be unable to help with some problems.',
      ]],
      ['Shop-PC (offline) edition and Windows app', [
        'In the shop-PC edition, Your Data is stored only on your own computer.',
        'We receive nothing from it except a licence check and what you turn on, such as daily totals or an encrypted backup. Only you have the key to that backup, so we cannot read it.',
        'Because we hold no copy, we cannot restore your bills, and requests from authorities go to you. You are responsible for:',
        [
          'that computer, its security and its backups',
          'keeping records for the years the law requires',
          'any decision to delete your own data',
        ],
        'The record rules in section 6 are part of the licence. The yearly licence file is for the computer and business it was issued to. Do not copy, change or share it.',
        'When the licence ends, you can still view and export your bills, but new orders stop.',
      ]],
      ['Hardware and third-party services', [
        'You are responsible for your own devices, printers, scanners, scales, cash drawers, card machines and internet.',
        'We test common models and give setup help, but we cannot promise that every device works.',
        'Some features use third-party services: UPI apps and banks, Telegram, Google Gemini for menu scan, Pixabay for photos, and app stores. Those services follow their own terms, and we are not responsible for them.',
        'Menu scan and other automatic suggestions can be wrong. Check them before you save.',
      ]],
      ['Fair use', [
        'Use the Service only for your lawful business.',
        'Do not:',
        [
          'try to reach another business\'s data',
          'test or attack the Service\'s security without our written permission',
          'overload or disrupt the Service',
          'copy, reverse-engineer or resell the Service or its apps',
          'remove our notices',
        ],
      ]],
      ['Our software and name', [
        'The Service, its apps, code and designs, and the names AllInOne POS and Vyom Solutions, belong to us.',
        'You get a personal, non-transferable right to use the Service while your plan or licence is active.',
        'If you send us ideas or feedback, we may use them freely.',
      ]],
      ['Suspension and ending', [
        'You can stop using the Service at any time.',
        'We may suspend or close an account in these cases:',
        [
          'after notice, for non-payment',
          'at once, for a serious breach of sections 5 or 14, for a security risk, or when the law requires it',
        ],
        'Otherwise we give at least 30 days\' notice.',
        'If we ever stop offering the Service, we give at least 90 days\' notice and a way to export Your Data.',
      ]],
      ['Warranty', [
        'We provide the Service with reasonable skill and care. Apart from that, and as far as the law allows, it is provided "as is" and "as available".',
        'We do not promise that it will be error-free or always available, or that it suits every business.',
      ]],
      ['Limit of liability', [
        'As far as the law allows:',
        [
          'we are not liable for indirect or consequential losses, such as lost profit, lost business, lost goodwill or data you did not export or back up',
          'we are not liable for tax, interest, penalties or other consequences of figures you entered, of the way you used the Service, or of a breach of sections 4 or 5',
          'our total liability for all claims is limited to the fees you paid us in the 12 months before the claim',
        ],
        'Nothing limits liability that cannot be limited by law.',
      ]],
      ['Your promise to cover us (indemnity)', [
        'You will compensate us for losses, fines and reasonable legal costs that arise from any of these:',
        [
          'your breach of these terms, especially sections 4, 5 and 14',
          'your business\'s taxes and licences',
          'your guests\' or staff\'s claims about your business',
          'the content you put into the Service',
        ],
      ]],
      ['Events outside our control', [
        'Neither side is responsible for delays caused by events outside its reasonable control. Examples are natural disasters, epidemics, war, government action, power, internet or cloud-provider failures, and strikes.',
      ]],
      ['Changes to these terms', [
        'We will tell you in the app at least 15 days before these terms change. The change does not apply to a period you have already paid for.',
        'Changes the law requires may apply sooner.',
        'If you do not accept a change, you can stop using the Service before it applies.',
      ]],
      ['General', [
        'These terms, the Privacy Policy and the pricing page are the whole agreement between us.',
        'If a part is found invalid, the rest stays in force.',
        'We may transfer this agreement to a business that takes over the Service, and we will tell you. You may transfer it only with our written consent.',
        'Notices to you go to your account email, the app or your mobile number. Notices to us go to vyomsolutions.pos@gmail.com.',
      ]],
      ['Law, disputes and contact', [
        'Indian law governs these terms.',
        'If there is a dispute, we first try to settle it by talking, for 30 days.',
        'After that, the courts in Gujarat have exclusive jurisdiction.',
        'Support: +91 79841 06327 (WhatsApp), vyomsolutions.pos@gmail.com. Support hours are 10 AM–1 PM and 6–8 PM IST.',
        'Complaints: write to vyomsolutions.pos@gmail.com. We reply within 15 days.',
      ]],
    ],
  },
  privacy: {
    title: 'Privacy policy',
    updated: '22 December 2026',
    sections: [
      ['What we collect', [
        'Business and owner details (name, email, mobile number), staff accounts (names, sign-in emails; passwords and PINs are stored only as one-way hashes), menus, products, orders, bills and payment records, guest and customer names, phone numbers or addresses if your staff or your customers enter them, guest feedback, and technical logs (IP address, browser and error details).',
      ]],
      ['Why we use it', [
        'To run AllInOne POS for you, keep sign-in secure, give support, manage your subscription and fix errors. We do not sell data and we do not show ads.',
      ]],
      ['Your customers\' data', [
        'For the details of your own customers (for example a phone number on a takeaway order or a khata), your business decides why they are collected and we process them only on your behalf, as the Digital Personal Data Protection Act, 2023 describes. Collect a customer\'s phone number only with their consent.',
      ]],
      ['Where it is stored', [
        'The cloud version runs on Amazon Web Services servers, currently in Sydney, Australia. All connections use HTTPS and we take daily backups.',
        'In the shop-PC edition your bills and your customers\' details stay on your own PC. We do not receive them unless you turn on a sharing option, such as daily totals or an encrypted backup that only you can open. Our cloud only checks the licence and sends updates.',
      ]],
      ['Who else handles it', [
        'Amazon Web Services (hosting and backups), Google Gemini (only the menu photos you upload, to read the dishes), Pixabay (only the dish names you look for, to find photos) and Telegram (our own service alerts to our team). Each handles the data only to provide that service to us.',
      ]],
      ['Requests from authorities', [
        'We give data to tax, police, court or other government authorities only when a valid legal order or notice requires it, and only what it asks for. We tell you about the request unless the law forbids it.',
      ]],
      ['How long we keep it', [
        'As long as your account is open. After an account closes you have 30 days to export your data. After that we delete it, except a read-only copy of bills, credit notes, payments and the activity log, which we keep for 8 years from the end of the financial year they belong to, as the terms of service say.',
        'Names, phone numbers and addresses of your customers that are not on a kept bill are deleted after the 30 days. Older backup copies are replaced over time.',
      ]],
      ['Your rights', [
        'You can ask to see, correct or delete personal data, or raise a complaint. Write to vyomsolutions.pos@gmail.com. We reply within 15 days.',
      ]],
      ['Cookies', [
        'We use only a sign-in cookie and a saved language choice. There are no tracking or advertising cookies.',
      ]],
      ['Children', [
        'AllInOne POS accounts are for adults running a business, not for people under 18.',
      ]],
      ['Changes to this policy', [
        'We will tell you in the app before this policy changes in an important way.',
      ]],
    ],
  },
};
