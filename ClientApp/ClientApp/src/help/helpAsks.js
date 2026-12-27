// HELP2: short questions back. When a question fits several answers equally well, the AI may choose one of these instead of guessing;
// the person taps what they mean and gets that answer. Written by us, like the answers: the AI only picks the id.
// Only options that this person may see are shown, and a question with fewer than two of them is not offered.
export const ASKS = [
  {
    id: 'ask-print', q: { en: 'What does not print?', gu: 'શું છપાતું નથી?', hi: 'क्या प्रिंट नहीं हो रहा?' },
    options: [
      { id: 'print-bill-not', label: { en: 'The bill', gu: 'બિલ', hi: 'बिल' } },
      { id: 'kot-not-printing', label: { en: 'The kitchen ticket', gu: 'રસોડાની KOT', hi: 'रसोई का KOT' } },
      { id: 'labels-print', label: { en: 'Price labels', gu: 'ભાવનાં લેબલ', hi: 'दाम के लेबल' } },
    ],
  },
  {
    id: 'ask-printer', q: { en: 'Which printer do you connect?', gu: 'કયું પ્રિન્ટર જોડો છો?', hi: 'कौन सा प्रिंटर जोड़ रहे हैं?' },
    options: [
      { id: 'print-setup-usb', label: { en: 'With a cable (USB)', gu: 'કેબલ વાળું (USB)', hi: 'केबल वाला (USB)' } },
      { id: 'print-setup-bluetooth', label: { en: 'Bluetooth', gu: 'Bluetooth', hi: 'Bluetooth' } },
      { id: 'print-setup-wifi', label: { en: 'Wi-Fi or network', gu: 'Wi-Fi કે નેટવર્ક', hi: 'Wi-Fi या नेटवर्क' } },
      { id: 'print-setup-iphone', label: { en: 'From an iPhone or iPad', gu: 'iPhone કે iPad થી', hi: 'iPhone या iPad से' } },
    ],
  },
  {
    id: 'ask-paper', q: { en: 'What is wrong with the paper?', gu: 'કાગળમાં શું તકલીફ છે?', hi: 'काग़ज़ में क्या दिक्कत है?' },
    options: [
      { id: 'paper-width', label: { en: 'Wrong size, 58 or 80 mm', gu: 'સાઇઝ ખોટી, 58 કે 80 mm', hi: 'साइज़ ग़लत, 58 या 80 mm' } },
      { id: 'print-cut-off', label: { en: 'The side is cut off', gu: 'બાજુ કપાઈ જાય છે', hi: 'किनारा कट जाता है' } },
      { id: 'print-change-paper', label: { en: 'The roll is finished', gu: 'રોલ પૂરો થયો', hi: 'रोल ख़त्म हुआ' } },
      { id: 'print-blank', label: { en: 'It comes out blank', gu: 'કોરો નીકળે છે', hi: 'कोरा निकलता है' } },
    ],
  },
  {
    id: 'ask-cancel', q: { en: 'What do you want to cancel?', gu: 'શું કેન્સલ કરવું છે?', hi: 'क्या कैंसल करना है?' },
    options: [
      { id: 'cancel-items', label: { en: 'One dish of an order', gu: 'ઓર્ડરની એક વાનગી', hi: 'ऑर्डर की एक डिश' } },
      { id: 'cancel-order', label: { en: 'The whole order', gu: 'આખો ઓર્ડર', hi: 'पूरा ऑर्डर' } },
      { id: 'bill-wrong', label: { en: 'A bill', gu: 'બિલ', hi: 'बिल' } },
      { id: 'g-remove-item', label: { en: 'An item on the counter', gu: 'કાઉન્ટર પરની એક આઇટમ', hi: 'काउंटर का एक आइटम' } },
      { id: 'g-clear-bill', label: { en: 'The bill on the counter', gu: 'કાઉન્ટર પરનું બિલ', hi: 'काउंटर का बिल' } },
      { id: 'gr-bill-wrong', label: { en: 'A bill that is saved', gu: 'સેવ થયેલું બિલ', hi: 'सेव हुआ बिल' } },
    ],
  },
  {
    id: 'ask-change-order', q: { en: 'Is the order in the kitchen already?', gu: 'ઓર્ડર રસોડામાં ગયો છે?', hi: 'क्या ऑर्डर रसोई में जा चुका है?' },
    options: [
      { id: 'remove-line', label: { en: 'No, not placed yet', gu: 'ના, હજી મોકલ્યો નથી', hi: 'नहीं, अभी भेजा नहीं' } },
      { id: 'edit-order', label: { en: 'Yes, it is placed', gu: 'હા, મોકલ્યો છે', hi: 'हाँ, भेज दिया' } },
      { id: 'add-more-after-bill', label: { en: 'The bill is made too', gu: 'બિલ પણ બની ગયું', hi: 'बिल भी बन गया' } },
    ],
  },
  {
    id: 'ask-discount', q: { en: 'What about the discount?', gu: 'ડિસ્કાઉન્ટનું શું?', hi: 'डिस्काउंट का क्या?' },
    options: [
      { id: 'bill-discount', label: { en: 'I want to give one', gu: 'આપવું છે', hi: 'देना है' } },
      { id: 'bill-discount-refused', label: { en: 'It is refused', gu: 'ના પાડે છે', hi: 'मना करता है' } },
      { id: 'bill-discount-after', label: { en: 'I forgot it, the bill is made', gu: 'ભૂલી ગયા, બિલ બની ગયું', hi: 'भूल गए, बिल बन गया' } },
      { id: 'g-discount', label: { en: 'At the grocery counter', gu: 'કરિયાણા કાઉન્ટર પર', hi: 'किराना काउंटर पर' } },
      { id: 'go-offer-not', label: { en: 'An offer does not come', gu: 'ઓફર આવતી નથી', hi: 'ऑफ़र नहीं आता' } },
    ],
  },
  {
    id: 'ask-refund', q: { en: 'Which bill is it?', gu: 'કયું બિલ છે?', hi: 'कौन सा बिल है?' },
    options: [
      { id: 'bill-refund-today', label: { en: 'A bill of today', gu: 'આજનું બિલ', hi: 'आज का बिल' } },
      { id: 'bill-refund', label: { en: 'An older bill', gu: 'જૂનું બિલ', hi: 'पुराना बिल' } },
      { id: 'gr-take', label: { en: 'Goods come back to the grocery counter', gu: 'કરિયાણાનો માલ પાછો આવ્યો', hi: 'किराने का सामान वापस आया' } },
      { id: 'gr-no-bill', label: { en: 'There is no bill', gu: 'બિલ નથી', hi: 'बिल नहीं है' } },
    ],
  },
  {
    id: 'ask-pay', q: { en: 'How does the customer pay?', gu: 'ગ્રાહક કેવી રીતે ચૂકવે છે?', hi: 'ग्राहक कैसे दे रहा है?' },
    options: [
      { id: 'bill-pay-cash', label: { en: 'Cash', gu: 'રોકડ', hi: 'नकद' } },
      { id: 'bill-pay-upi', label: { en: 'UPI', gu: 'UPI', hi: 'UPI' } },
      { id: 'bill-pay-parts', label: { en: 'Part cash, part UPI', gu: 'થોડા રોકડા, થોડા UPI', hi: 'कुछ नकद, कुछ UPI' } },
      { id: 'g-pay-cash', label: { en: 'Cash at the counter', gu: 'કાઉન્ટર પર રોકડ', hi: 'काउंटर पर नकद' } },
      { id: 'g-pay-upi', label: { en: 'UPI at the counter', gu: 'કાઉન્ટર પર UPI', hi: 'काउंटर पर UPI' } },
      { id: 'g-pay-parts', label: { en: 'Both together', gu: 'બંને સાથે', hi: 'दोनों साथ' } },
      { id: 'bill-pay-card', label: { en: 'Card', gu: 'કાર્ડ', hi: 'कार्ड' } },
    ],
  },
  {
    id: 'ask-due', q: { en: 'What do you want to do with the due?', gu: 'ઉધારનું શું કરવું છે?', hi: 'उधार का क्या करना है?' },
    options: [
      { id: 'bill-due-put', label: { en: 'Put a bill on due', gu: 'બિલ ઉધાર મૂકવું', hi: 'बिल उधार रखना' } },
      { id: 'bill-due-collect', label: { en: 'The guest pays it', gu: 'મહેમાન ચૂકવે છે', hi: 'मेहमान चुका रहा है' } },
      { id: 'due-who-owes', label: { en: 'See who owes money', gu: 'કોના બાકી છે તે જોવું', hi: 'किसका बाकी है देखना' } },
      { id: 'gk-sell', label: { en: 'Put a bill on khata', gu: 'બિલ ખાતામાં મૂકવું', hi: 'बिल खाते में डालना' } },
      { id: 'gk-pay', label: { en: 'A khata customer pays', gu: 'ખાતાનો ગ્રાહક ચૂકવે છે', hi: 'खाते का ग्राहक चुका रहा है' } },
      { id: 'gk-see', label: { en: 'See the khata of a customer', gu: 'ગ્રાહકનું ખાતું જોવું', hi: 'ग्राहक का खाता देखना' } },
    ],
  },
  {
    id: 'ask-password', q: { en: 'Whose password is it?', gu: 'કોનો પાસવર્ડ છે?', hi: 'किसका पासवर्ड है?' },
    options: [
      { id: 'forgot-password-owner', label: { en: 'I am the owner', gu: 'હું માલિક છું', hi: 'मैं मालिक हूँ' } },
      { id: 'forgot-password-staff', label: { en: 'I work here', gu: 'હું અહીં કામ કરું છું', hi: 'मैं यहाँ काम करता हूँ' } },
      { id: 'staff-reset-password', label: { en: 'One of my staff', gu: 'મારા સ્ટાફનો', hi: 'मेरे स्टाफ़ का' } },
      { id: 'manager-pin', label: { en: 'It asks for a PIN', gu: 'PIN માગે છે', hi: 'PIN माँगता है' } },
    ],
  },
  {
    id: 'ask-price', q: { en: 'Which price do you want to change?', gu: 'કયો ભાવ બદલવો છે?', hi: 'कौन सा दाम बदलना है?' },
    options: [
      { id: 'menu-change-price', label: { en: 'Of a dish on the menu', gu: 'મેનુની વાનગીનો', hi: 'मेनू की डिश का' } },
      { id: 'gp-price-change', label: { en: 'Of one product', gu: 'એક પ્રોડક્ટનો', hi: 'एक प्रोडक्ट का' } },
      { id: 'gp-price-many', label: { en: 'Of many products', gu: 'ઘણી પ્રોડક્ટનો', hi: 'कई प्रोडक्ट का' } },
      { id: 'go-rule-make', label: { en: 'Only for some days', gu: 'થોડા દિવસ માટે જ', hi: 'कुछ दिन के लिए ही' } },
    ],
  },
  {
    id: 'ask-stock', q: { en: 'What happened with the stock?', gu: 'સ્ટોકમાં શું થયું?', hi: 'स्टॉक में क्या हुआ?' },
    options: [
      { id: 'stock-bought', label: { en: 'Goods came in', gu: 'માલ આવ્યો', hi: 'माल आया' } },
      { id: 'stock-count', label: { en: 'The number is wrong', gu: 'આંકડો ખોટો છે', hi: 'गिनती ग़लत है' } },
      { id: 'stock-waste', label: { en: 'Something is spoilt', gu: 'કંઈક બગડ્યું', hi: 'कुछ ख़राब हुआ' } },
      { id: 'gb-enter', label: { en: 'Goods came from the supplier', gu: 'સપ્લાયરનો માલ આવ્યો', hi: 'सप्लायर का माल आया' } },
      { id: 'gs-count', label: { en: 'The number of one product is wrong', gu: 'એક પ્રોડક્ટનો આંકડો ખોટો છે', hi: 'एक प्रोडक्ट की गिनती ग़लत है' } },
      { id: 'gs-damage', label: { en: 'A pack is broken or expired', gu: 'પેકેટ તૂટ્યું કે એક્સપાયર થયું', hi: 'पैकेट टूटा या एक्सपायर हुआ' } },
    ],
  },
  {
    id: 'ask-table', q: { en: 'What about the table?', gu: 'ટેબલનું શું?', hi: 'टेबल का क्या?' },
    options: [
      { id: 'free-table', label: { en: 'It stays busy', gu: 'ખાલી થતું નથી', hi: 'ख़ाली नहीं होती' } },
      { id: 'move-table', label: { en: 'The guests want another one', gu: 'મહેમાનને બીજું જોઈએ', hi: 'मेहमान को दूसरी चाहिए' } },
      { id: 'merge-tables', label: { en: 'Two tables, one bill', gu: 'બે ટેબલ, એક બિલ', hi: 'दो टेबल, एक बिल' } },
      { id: 'reserve-table', label: { en: 'Book one for later', gu: 'પછી માટે બુક કરવું', hi: 'बाद के लिए बुक करना' } },
    ],
  },
  {
    id: 'ask-split', q: { en: 'How do they share the bill?', gu: 'બિલ કેવી રીતે વહેંચે છે?', hi: 'बिल कैसे बाँट रहे हैं?' },
    options: [
      { id: 'split-equal', label: { en: 'Everybody the same', gu: 'બધા સરખું', hi: 'सब बराबर' } },
      { id: 'split-order', label: { en: 'Each pays for their own dishes', gu: 'દરેક પોતાની વાનગીનું', hi: 'हर कोई अपनी डिश का' } },
      { id: 'bill-pay-parts', label: { en: 'One bill, cash and UPI', gu: 'એક બિલ, રોકડ અને UPI', hi: 'एक बिल, नकद और UPI' } },
    ],
  },
  {
    id: 'ask-day', q: { en: 'What do you want to do with the shift?', gu: 'શિફ્ટનું શું કરવું છે?', hi: 'शिफ़्ट का क्या करना है?' },
    options: [
      { id: 'day-open', label: { en: 'Open it', gu: 'ખોલવી', hi: 'खोलना' } },
      { id: 'day-close', label: { en: 'Close it', gu: 'બંધ કરવી', hi: 'बंद करना' } },
      { id: 'day-close-difference', label: { en: 'The cash does not match', gu: 'રોકડ મળતી નથી', hi: 'नकद मेल नहीं खाता' } },
      { id: 'gsh-open', label: { en: 'Open it at the grocery counter', gu: 'કરિયાણા કાઉન્ટર પર ખોલવી', hi: 'किराना काउंटर पर खोलना' } },
      { id: 'gsh-close', label: { en: 'Close it at the grocery counter', gu: 'કરિયાણા કાઉન્ટર પર બંધ કરવી', hi: 'किराना काउंटर पर बंद करना' } },
    ],
  },
  {
    id: 'ask-sales', q: { en: 'Which sales do you want to see?', gu: 'કયું વેચાણ જોવું છે?', hi: 'कौन सी बिक्री देखनी है?' },
    options: [
      { id: 'sales-today', label: { en: 'Of today', gu: 'આજનું', hi: 'आज की' } },
      { id: 'sales-month', label: { en: 'Of a month', gu: 'મહિનાનું', hi: 'महीने की' } },
      { id: 'gst-report', label: { en: 'For GST', gu: 'GST માટે', hi: 'GST के लिए' } },
      { id: 'grp-sales', label: { en: 'Of the grocery shop today', gu: 'કરિયાણા દુકાનનું આજનું', hi: 'किराना दुकान की आज की' } },
      { id: 'grp-best', label: { en: 'The products that sell the most', gu: 'સૌથી વધુ વેચાતી પ્રોડક્ટ', hi: 'सबसे ज़्यादा बिकने वाले प्रोडक्ट' } },
    ],
  },
  {
    id: 'ask-gst', q: { en: 'What about GST?', gu: 'GST નું શું?', hi: 'GST का क्या?' },
    options: [
      { id: 'gst-mode', label: { en: 'Switch it on or off', gu: 'ચાલુ કે બંધ કરવું', hi: 'चालू या बंद करना' } },
      { id: 'gst-wrong', label: { en: 'It is wrong on the bill', gu: 'બિલમાં ખોટું છે', hi: 'बिल में ग़लत है' } },
      { id: 'gst-report', label: { en: 'The report for the accountant', gu: 'એકાઉન્ટન્ટ માટેનો રિપોર્ટ', hi: 'अकाउंटेंट के लिए रिपोर्ट' } },
      { id: 'bill-customer-gst', label: { en: 'The customer\'s GST number', gu: 'ગ્રાહકનો GST નંબર', hi: 'ग्राहक का GST नंबर' } },
    ],
  },
  {
    id: 'ask-language', q: { en: 'Which language do you want to change?', gu: 'કોની ભાષા બદલવી છે?', hi: 'किसकी भाषा बदलनी है?' },
    options: [
      { id: 'change-language', label: { en: 'Of the screen', gu: 'સ્ક્રીનની', hi: 'स्क्रीन की' } },
      { id: 'bill-language', label: { en: 'Of the printed bill', gu: 'છાપેલા બિલની', hi: 'छपे बिल की' } },
      { id: 'menu-gujarati-name', label: { en: 'Of the dish names', gu: 'વાનગીનાં નામની', hi: 'डिश के नामों की' } },
    ],
  },
  {
    id: 'ask-add', q: { en: 'What do you want to add?', gu: 'શું ઉમેરવું છે?', hi: 'क्या जोड़ना है?' },
    options: [
      { id: 'menu-add-item', label: { en: 'A dish', gu: 'વાનગી', hi: 'डिश' } },
      { id: 'gp-add', label: { en: 'A product', gu: 'પ્રોડક્ટ', hi: 'प्रोडक्ट' } },
      { id: 'add-staff', label: { en: 'A staff member', gu: 'સ્ટાફ', hi: 'स्टाफ़' } },
      { id: 'add-table', label: { en: 'A table', gu: 'ટેબલ', hi: 'टेबल' } },
    ],
  },
  {
    id: 'ask-scan', q: { en: 'What happens when you scan?', gu: 'સ્કેન કરો ત્યારે શું થાય છે?', hi: 'स्कैन करने पर क्या होता है?' },
    options: [
      { id: 'g-scan-nothing', label: { en: 'Nothing at all', gu: 'કંઈ જ નહીં', hi: 'कुछ भी नहीं' } },
      { id: 'g-not-found', label: { en: 'It says nothing was found', gu: 'કંઈ મળ્યું નહીં એમ કહે છે', hi: 'कहता है कुछ नहीं मिला' } },
      { id: 'scanner-wrong-letters', label: { en: 'Wrong letters come', gu: 'ખોટા અક્ષર આવે છે', hi: 'ग़लत अक्षर आते हैं' } },
      { id: 'g-find-by-name', label: { en: 'The pack has no barcode', gu: 'પેકેટ પર બારકોડ નથી', hi: 'पैकेट पर बारकोड नहीं है' } },
    ],
  },
  {
    id: 'ask-connection', q: { en: 'What does not work?', gu: 'શું ચાલતું નથી?', hi: 'क्या नहीं चल रहा?' },
    options: [
      { id: 'offline-pos', label: { en: 'The internet is gone', gu: 'ઇન્ટરનેટ નથી', hi: 'इंटरनेट नहीं है' } },
      { id: 'g-offline', label: { en: 'The internet is gone at the grocery counter', gu: 'કરિયાણા કાઉન્ટર પર ઇન્ટરનેટ નથી', hi: 'किराना काउंटर पर इंटरनेट नहीं है' } },
      { id: 'shop-pc-off', label: { en: 'The shop PC is not found', gu: 'શોપ PC મળતું નથી', hi: 'शॉप PC नहीं मिलता' } },
      { id: 'screen-stuck', label: { en: 'The screen hangs', gu: 'સ્ક્રીન અટકી ગઈ', hi: 'स्क्रीन अटक गई' } },
      { id: 'print-bill-not', label: { en: 'The printer', gu: 'પ્રિન્ટર', hi: 'प्रिंटर' } },
    ],
  },
  {
    id: 'ask-install', q: { en: 'Where do you want to install it?', gu: 'ક્યાં ઇન્સ્ટોલ કરવું છે?', hi: 'कहाँ इंस्टॉल करना है?' },
    options: [
      { id: 'app-windows', label: { en: 'On a Windows PC', gu: 'Windows PC પર', hi: 'Windows PC पर' } },
      { id: 'app-android', label: { en: 'On an Android phone', gu: 'Android ફોન પર', hi: 'Android फ़ोन पर' } },
      { id: 'shop-pc-install', label: { en: 'The Shop PC without internet', gu: 'ઇન્ટરનેટ વગરનું શોપ PC', hi: 'बिना इंटरनेट वाला शॉप PC' } },
    ],
  },
  {
    id: 'ask-new-pc', q: { en: 'Is the old PC still working?', gu: 'જૂનું PC હજી ચાલે છે?', hi: 'क्या पुराना PC अब भी चलता है?' },
    options: [
      { id: 'new-pc-old-till', label: { en: 'Yes', gu: 'હા', hi: 'हाँ' } },
      { id: 'new-pc', label: { en: 'No, or it does not matter', gu: 'ના, અથવા ફરક નથી પડતો', hi: 'नहीं, या फ़र्क नहीं पड़ता' } },
      { id: 'backup-restore', label: { en: 'It was the shop PC', gu: 'તે શોપ PC હતું', hi: 'वह शॉप PC था' } },
    ],
  },
];
