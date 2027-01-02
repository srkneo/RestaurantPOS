// HELP5 (25 Dec 2026): every command of the Help box, one line each. A new command is one more line here; the list, the search in three
// languages, the grey hint, the roles and the tests follow from it.
//   id     never changes; say: the English sentence that the look-up (HELP3) or the change (HELP4) reads. {} is what is typed behind
//          the command. Without {} the command needs nothing more and opens at once.
//   does   'change:<kind>' (changeParse.js), 'look:<kind>[:<topic>]' (lookParse.js) or 'list' (the changes made here): it also says
//          who may use the command, with the same roles and features as the change or the look-up itself. 'feedback:<kind>' is for
//          everybody in the shop and opens the card with exactly the words behind the command.
//   en, gu, hi   the name on the screen; also: other first words, typed in English letters too
//   hint   what to type next, grey in the box (HINTS)
export const COMMANDS = [
  { id: 'order', does: 'look:order:state', say: 'order {}', en: 'find order', gu: 'ઓર્ડર શોધો', hi: 'ऑर्डर ढूँढें', also: 'order; order status; order shodho; order dhundo', hint: 'order' },
  { id: 'cancel-order', does: 'change:order-cancel', say: 'cancel order {}', en: 'cancel order', gu: 'ઓર્ડર રદ કરો', hi: 'ऑर्डर रद्द करें', also: 'order cancel; order rad karo; order radd karo', hint: 'order' },
  { id: 'move-order', does: 'change:order-move', say: 'move order {}', en: 'move table', gu: 'ટેબલ બદલો', hi: 'टेबल बदलें', also: 'move order; change table; shift table; table badlo', hint: 'move' },
  { id: 'dish-quantity', does: 'change:order-quantity', say: 'change quantity in order {}', en: 'change quantity', gu: 'સંખ્યા બદલો', hi: 'मात्रा बदलें', also: 'quantity; sankhya badlo; matra badlo', hint: 'quantity' },
  { id: 'open-orders', does: 'look:open', say: 'which orders are open', en: 'open orders', gu: 'ચાલુ ઓર્ડર', hi: 'चालू ऑर्डर', also: 'orders open; pending orders; chalu order; baki order' },
  { id: 'why-cancelled', does: 'look:order:who', say: 'who cancelled order {}', en: 'who cancelled order', gu: 'ઓર્ડર કોણે રદ કર્યો', hi: 'ऑर्डर किसने रद्द किया', also: 'cancelled order; order kone rad karyo; order kisne cancel kiya', hint: 'orderNumber' },
  { id: 'table', does: 'look:table', say: 'table {}', en: 'find table', gu: 'ટેબલ જુઓ', hi: 'टेबल देखें', also: 'table; table status; table juo; table dekho', hint: 'table' },
  { id: 'bill', does: 'look:bill:state', say: 'bill {}', en: 'find bill', gu: 'બિલ શોધો', hi: 'बिल ढूँढें', also: 'bill; bill status; bill shodho; bill dhundo', hint: 'bill' },
  { id: 'bill-discount', does: 'look:bill:discount', say: 'who gave discount on bill {}', en: 'who gave discount', gu: 'ડિસ્કાઉન્ટ કોણે આપ્યું', hi: 'छूट किसने दी', also: 'discount; discount kone aapyu; discount kisne diya', hint: 'billNumber' },
  { id: 'unpaid-bills', does: 'look:unpaid', say: 'which bills are unpaid', en: 'unpaid bills', gu: 'બાકી બિલ', hi: 'बाकी बिल', also: 'bills not paid; baki bill' },
  { id: 'pay-method', does: 'change:pay-method', say: 'change payment of bill {}', en: 'correct payment', gu: 'પેમેન્ટ સુધારો', hi: 'भुगतान ठीक करें', also: 'cash to upi; upi to cash; change payment; payment sudharo; payment theek karo', hint: 'payment' },
  { id: 'held-bills', does: 'look:held', say: 'which bills are on hold', en: 'bills on hold', gu: 'હોલ્ડ પરના બિલ', hi: 'होल्ड वाले बिल', also: 'held bills; hold bill' },
  { id: 'remove-held', does: 'change:held-remove', say: 'remove held bill {}', en: 'remove held bill', gu: 'હોલ્ડ બિલ કાઢો', hi: 'होल्ड बिल हटाएँ', also: 'delete held bill; hold bill kadho; hold bill hatao', hint: 'held' },
  { id: 'removed', does: 'look:removed', say: 'who removed items today', en: 'items taken off bills', gu: 'બિલમાંથી કાઢેલું', hi: 'बिल से हटाया गया', also: 'who removed items; removed items; bill mathi kadhelu; bill se hataya' },
  { id: 'price', does: 'look:item:price', say: 'price of {}', en: 'price of', gu: 'ભાવ જુઓ', hi: 'कीमत देखें', also: 'find price; bhav juo; kimat dekho', hint: 'name' },
  { id: 'change-price', does: 'change:price', say: 'change price of {}', en: 'change price', gu: 'ભાવ બદલો', hi: 'कीमत बदलें', also: 'new price; price change; bhav badlo; kimat badlo; rate badlo', hint: 'newPrice' },
  { id: 'stock', does: 'look:item:stock', say: 'stock of {}', en: 'stock of', gu: 'સ્ટોક જુઓ', hi: 'स्टॉक देखें', also: 'how much is left; find stock; stock juo; stock dekho', hint: 'name' },
  { id: 'set-stock', does: 'change:stock', say: 'set stock of {}', en: 'set stock', gu: 'સ્ટોક સુધારો', hi: 'स्टॉक ठीक करें', also: 'correct stock; counted stock; stock sudharo; stock theek karo', hint: 'newStock' },
  { id: 'sold-out', does: 'change:soldout', say: 'mark {} sold out', en: 'sold out', gu: 'ખલાસ કરો', hi: 'ख़त्म करें', also: 'mark sold out; khalas karo; khatam karo', hint: 'dish' },
  { id: 'available', does: 'change:available', say: 'make {} available', en: 'available again', gu: 'ફરી ચાલુ કરો', hi: 'फिर चालू करें', also: 'make available; fari chalu karo; phir chalu karo', hint: 'name' },
  { id: 'take-off', does: 'change:remove', say: 'remove {}', en: 'take out of the list', gu: 'યાદીમાંથી કાઢો', hi: 'सूची से हटाएँ', also: 'remove dish; remove product; yadi mathi kadho; list se hatao', hint: 'name' },
  { id: 'expense', does: 'change:expense', say: 'correct expense {}', en: 'correct expense', gu: 'ખર્ચ સુધારો', hi: 'ख़र्च ठीक करें', also: 'change expense; expense correct; kharch sudharo; kharcha theek karo', hint: 'expense' },
  { id: 'expense-remove', does: 'change:expense-remove', say: 'delete expense {}', en: 'delete expense', gu: 'ખર્ચ કાઢો', hi: 'ख़र्च हटाएँ', also: 'remove expense; kharch kadho; kharcha hatao', hint: 'expenseName' },
  { id: 'khata', does: 'change:khata-takeback', say: 'take back khata payment of {}', en: 'take back khata payment', gu: 'ખાતાનું પેમેન્ટ પાછું લો', hi: 'खाते का भुगतान वापस लें', also: 'khata payment back; khata payment pachhu; khata payment wapas', hint: 'customer' },
  { id: 'supplier-bill', does: 'change:purchase-cancel', say: 'cancel supplier bill {}', en: 'cancel supplier bill', gu: 'સપ્લાયરનું બિલ રદ કરો', hi: 'सप्लायर का बिल रद्द करें', also: 'supplier bill cancel; delete purchase bill; supplier bill rad karo', hint: 'supplierBill' },
  { id: 'cash-in', does: 'change:cash-in', say: 'cash in {}', en: 'cash in', gu: 'ગલ્લામાં રોકડા મૂકો', hi: 'गल्ले में नकद डालें', also: 'put cash in drawer; galla ma paisa; galle me paise', hint: 'cashIn' },
  { id: 'cash-out', does: 'change:cash-out', say: 'cash out {}', en: 'cash out', gu: 'ગલ્લામાંથી રોકડા લો', hi: 'गल्ले से नकद निकालें', also: 'take cash out; galla mathi paisa; galle se paise', hint: 'cashOut' },
  { id: 'undo', does: 'list', say: 'undo', en: 'undo', gu: 'પાછું લાવો', hi: 'वापस लाएँ', also: 'changes made here; my changes; pachhu lavo; wapas lao' },
  { id: 'feedback', does: 'feedback:other', say: '{}', en: 'feedback', gu: 'ફીડબેક', hi: 'फ़ीडबैक', also: 'send feedback; tell us; amne kaho; hame batao', hint: 'feedback' },
  { id: 'problem', does: 'feedback:problem', say: '{}', en: 'problem', gu: 'સમસ્યા', hi: 'समस्या', also: 'report a problem; bug; samasya; taklif; dikkat', hint: 'problem' },
  { id: 'idea', does: 'feedback:idea', say: '{}', en: 'idea', gu: 'આઇડિયા', hi: 'सुझाव', also: 'suggestion; suchan; sujhav; aaidiya', hint: 'idea' },
];

export const HINTS = {
  order: { en: 'order number, like 45, or table 5', gu: 'ઓર્ડર નંબર, જેમ કે 45, કે table 5', hi: 'ऑर्डर नंबर, जैसे 45, या table 5' },
  orderNumber: { en: 'order number, like 45', gu: 'ઓર્ડર નંબર, જેમ કે 45', hi: 'ऑर्डर नंबर, जैसे 45' },
  move: { en: 'from and to, like table 5 to 7', gu: 'ક્યાંથી ક્યાં, જેમ કે table 5 to 7', hi: 'कहाँ से कहाँ, जैसे table 5 to 7' },
  quantity: { en: 'order, dish and number, like 45 tea 3', gu: 'ઓર્ડર, વાનગી અને સંખ્યા, જેમ કે 45 tea 3', hi: 'ऑर्डर, व्यंजन और संख्या, जैसे 45 tea 3' },
  table: { en: 'table number, like 5', gu: 'ટેબલ નંબર, જેમ કે 5', hi: 'टेबल नंबर, जैसे 5' },
  bill: { en: 'bill number or mobile number', gu: 'બિલ નંબર કે મોબાઇલ નંબર', hi: 'बिल नंबर या मोबाइल नंबर' },
  billNumber: { en: 'bill number, like 120', gu: 'બિલ નંબર, જેમ કે 120', hi: 'बिल नंबर, जैसे 120' },
  payment: { en: 'bill number, like 120 upi not cash', gu: 'બિલ નંબર, જેમ કે 120 upi not cash', hi: 'बिल नंबर, जैसे 120 upi not cash' },
  held: { en: 'name on the held bill', gu: 'હોલ્ડ બિલનું નામ', hi: 'होल्ड बिल का नाम' },
  name: { en: 'name, like paneer tikka', gu: 'નામ, જેમ કે પનીર ટિક્કા', hi: 'नाम, जैसे पनीर टिक्का' },
  dish: { en: 'dish, like paneer tikka', gu: 'વાનગી, જેમ કે પનીર ટિક્કા', hi: 'व्यंजन, जैसे पनीर टिक्का' },
  newPrice: { en: 'name and new price, like paneer 220', gu: 'નામ અને નવો ભાવ, જેમ કે પનીર 220', hi: 'नाम और नई कीमत, जैसे पनीर 220' },
  newStock: { en: 'product and how many, like sugar 40', gu: 'પ્રોડક્ટ અને કેટલું, જેમ કે ખાંડ 40', hi: 'प्रोडक्ट और कितना, जैसे चीनी 40' },
  expense: { en: 'what and right amount, like milk 50 not 500', gu: 'શું અને સાચી રકમ, જેમ કે milk 50 not 500', hi: 'क्या और सही रक़म, जैसे milk 50 not 500' },
  expenseName: { en: 'what it was for, like gas', gu: 'શેનો ખર્ચ, જેમ કે ગેસ', hi: 'किसका ख़र्च, जैसे गैस' },
  customer: { en: 'customer, like Ramesh', gu: 'ગ્રાહક, જેમ કે રમેશ', hi: 'ग्राहक, जैसे रमेश' },
  supplierBill: { en: 'bill number, like ST-7', gu: 'બિલ નંબર, જેમ કે ST-7', hi: 'बिल नंबर, जैसे ST-7' },
  cashIn: { en: 'amount and what for, like 500 for change', gu: 'રકમ અને શા માટે, જેમ કે 500 for change', hi: 'रक़म और किसलिए, जैसे 500 for change' },
  feedback: { en: 'what you want to tell us', gu: 'અમને જે કહેવું હોય તે', hi: 'हमें जो बताना हो' },
  problem: { en: 'what goes wrong, in your own words', gu: 'શું ખોટું થાય છે, તમારા શબ્દોમાં', hi: 'क्या ग़लत होता है, अपने शब्दों में' },
  idea: { en: 'what would help you, in your own words', gu: 'તમને શું મદદ કરે, તમારા શબ્દોમાં', hi: 'आपको क्या मदद करेगा, अपने शब्दों में' },
  cashOut: { en: 'amount and what for, like 200 for milk', gu: 'રકમ અને શા માટે, જેમ કે 200 for milk', hi: 'रक़म और किसलिए, जैसे 200 for milk' },
};
