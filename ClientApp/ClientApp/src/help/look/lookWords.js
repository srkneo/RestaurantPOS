import { norm } from '../helpSearch';
import { SAME_WORDS } from '../helpWords';

// HELP3: the words by which the Help box knows that somebody asks about something real ("is bill 120 paid?") and not how the
// software works. In three languages, and as people type Gujarati and Hindi in English letters.
const words = (text) => new Set(text.split(/\s+/).filter(Boolean).map(norm));

// "How" alone is a question about the software; "how much" and "how many" are not (MANY).
export const HOW = words('how kaise kaisa kevi kevu rite rit કેવી કેવું રીતે રીત कैसे कैसा तरीका');
// "How much" and "how many" ask for a number.
export const MANY = words('much many ketla ketlo ketli ketlu ketlanu kitna kitne kitni kitneka કેટલા કેટલો કેટલી કેટલું કેટલાનું कितना कितने कितनी');
export const WHO = words('who whose whom kone kon kona kaun kisne kiska kisko કોણે કોણ કોના कौन किसने किसका');
export const WHY = words('why kem kyu kyun kyon kyo karan reason કેમ શા કારણ क्यों क्यूँ कारण वजह');
export const WHICH = words('which list show all kaya kai kayu konsa konse konsi kaunsa kaunse kaunsi sab badha badhi કયા કઈ કયું બધા બધી कौनसा कौनसे कौनसी सब सारे dikhao batao batavo બતાવો दिखाओ बताओ');
// Somebody can not do something: that is a question about the software.
export const ABLE = words('can cant cannot could able unable allow allowed let shaku shakto shakti shaktu shakay sakta sakti sakte શકું શકતો શકતી શકાય सकता सकती सकते i we');
export const ON_HOLD = words('hold held onhold parked હોલ્ડ होल्ड');
export const OPEN = words('open waiting pending running ખુલ્લા પેન્ડિંગ खुले पेंडिंग');
export const TOKEN = words('order token kot tokan ટોકન टोकन');
export const VOID = words('void voided વોઇડ वॉइड');
export const REJECTED = words('rejected refused accepted taken lidho lidhu levayo levayu liya સ્વીકાર્યો લેવાયો लिया');
export const UNPAID = words('unpaid pending');
export const PAID = words('ચૂકવાયું ચૂકવાયુ ચૂકવાઈ ચૂકવ્યું ચૂકવાયા bharai bharayu bharyu chukvayu chukvai settled चुकाया चुकता');
export const LEFT = words('left remaining bacha bachi bache bachyu bachyo vadhyu બચ્યું વધ્યું बचा बची बचे');
export const SOLD_OUT = words('available unavailable stockout finished khatam khalas ખલાસ खत्म');
export const NUMBER = words('no num number nambar nambr nbr નંબર नंबर नं');

// What stands behind a number that is not the number of an order or a bill.
export const UNITS = words('kg kgs kilo g gm gms gram grams l ltr litre ml mm cm inch copy copies percent pct times time rupee rupees rs minute minutes min hour hours day days din divas guests people pcs piece pieces staff month months year years કિલો ગ્રામ લિટર ટકા દિવસ રૂપિયા किलो ग्राम लीटर प्रतिशत दिन रुपये');

// Words around the name of a dish or product. They are not part of the name.
export const AROUND = words('a an the is are was of for in on my our me tell what whats hows kya che chhe chhu hai h ka ki ke ko nu no ni na nathi shu shun su ye aa abhi now today aaje aaj please pls bhai ben sir currently current get does do cost costs costing right '
  + 'છે નું નો ની ના શું આ ને હાલ અત્યારે है का की के को क्या यह ये अभी एक ek per one still any we have there thayo thayu thai thay hua hui hue gaya gayi gayo khali vacant busy occupied somebody anybody થયો થયું થઈ ખાલી हुआ हुई गया गई खाली');
// The words that the search knows (bill, sale, change, finish ...) belong to the software too; "item" stands for samosa, soap and the like.
export const KNOWN = new Set(SAME_WORDS.map(([, keep]) => keep).filter((w) => w !== 'item'));
export const REMOVED = words('removed remove deleted delete kadhyu kadhyo kadhi hatavyu hataya hatayi nikala kadhyo કાઢ્યું કાઢી હટાવ્યું हटाया हटाई निकाला');

// Words of the software. A question with one of these is not about the price or the stock of one product.
export const APP = words('label labels list lists wrong rule rules scale report reports bill bills menu category categories discount discounts offer offers online plan plans software app pos subscription month monthly year yearly setup licence license '
  + 'printer scanner screen button page setting settings import excel csv add change edit update set enter type print show hide remove delete move transfer count take taking low alert minimum entry value purchase purchases supplier recipe recipes batch expiry damage damaged report item items dish dishes product products goods material '
  + 'gst tax mrp hsn include included including inclusive exclude different difference customer group size sizes extra extras display same two new old barcode code photo negative zero minus manage management module feature work works working not '
  + 'mehnga mehngi mehngo sasta sasti sasto karni karna karvu karvo karvi sheet tag tags shelf window paper roll moves opening closing check mismatch correction increase decrease reduce raise addon point points uses finish finished daily juno roj total tip tips job wallet balance bank salary rent each every worker page kagaj kagad kagal કાગળ કાગળનો પેજ पेज कागज लाइसेंस सब्सक्रिप्शन લાઇસન્સ vadharvo vadharvu વધારવો વધારવું बढाना ghatadvo ટોકન ટિપ टिप at us only for is in from to more most highest lowest than about get gets when auto automatically '
  + 'order orders table tables token tokens shop pc internet khata due cash upi card money day shift staff pin password');
