import { norm } from '../helpSearch';

// HELP4: the words by which the Help box knows that somebody wants a change done ("cancel order 45") and not a way to do it.
export const setOf = (text) => new Set(text.split(/\s+/).filter(Boolean).map(norm));

// Asked, told or refused, but not wanted: "how do I cancel", "why is it cancelled", "order 45 cancel nathi thatu".
export const ASKS = setOf('how why who whose whom which what when where whether is was were are did does has have had if can cant cannot could able unable allowed should would '
  + 'kaise kaisa kevi kevu kem kyu kyun kyon kyo kone kon kona kaun kisne kiska kya kab kyare shu shun su કેવી કેવું કેમ કોણે કોણ શું ક્યારે कैसे कैसा क्यों किसने कौन क्या कब '
  + 'shaku shakto shakti shaktu shakay sakta sakti sakte શકું શકતો શકતી શકાય सकता सकती सकते '
  + 'thayo thayu thai hua hui hue gaya gayi gayo થયો થયું થઈ ગયો ગયું हुआ हुई गया गई never not nathi nahi nahin nai na mat નથી નહીં નહિ नहीं नही मत');
// "Can you", "I want to", "please": said to us, so it is a wish.
export const POLITE = /\b(?:can|could|would|will) you\b|\bi (?:want|need|have|would like|wish) to\b|\b(?:please|pls|plz|kindly|jara|zara|mujhe|muje|mare|mane)\b|મારે|મને|જરા|મહેરબાની કરીને|मुझे|ज़रा|जरा|कृपया/gi;

// "Do it", behind the other words in Gujarati and Hindi.
export const DO = setOf('karo kardo kar kari karvu karvo karvi karva karna karne karni karwana karavo do de deva dejo dijiye dena nakho nakhvu nakhvo nakhvi nakh muko mukvu mukvo rakho rakhvo rakhvu rakhna kijiye chahiye joie jove joiye che chhe hai '
  + 'કરો કરવો કરવું કરવી કરવા કરી કર દો દે નાખો નાખવું નાખવો નાખ મૂકો મુકો મૂકવું રાખો રાખવો રાખવું જોઈએ છે આપો करो करें कर करना करनी करने कीजिए दो दें दे देना दीजिए रखो रखें रखना डालो चाहिए है');
export const SET = setOf('set put update keep adjust correct fix');
export const TO = setOf('to par pe ma mein me sudhi પર માં में पर');
export const MOVE = setOf('move shift transfer shifting ફેરવો ફેરવવો ખસેડો ખસેડવો fervo fervavo khasedo khasedvo शिफ्ट ट्रांसफर શિફ્ટ ટ્રાન્સફર');
// The past or a state: "cancelled order 45" is a question about it.
export const DONE = setOf('cancelled canceled deleted removed changed moved updated');
export const RELATIVE = setOf('add added more extra another by less increase decrease reduce raise plus minus aur vadhare vadharo biju bijo bija ghatado ochhu ochha umero jodo badhao ghatao received aavyu aavyo vechyu વધારે વધારો ઘટાડો ઓછું ઉમેરો બીજું આવ્યું और बढ़ाओ बढाओ घटाओ कम ज्यादा जोड़ो जोडो आया');
// Many things at once are never offered.
export const MANY = setOf('all every each both everything badha badhi badhu badhaj sab sabhi saare sare whole entire બધા બધી બધું તમામ सब सभी सारे सारी दोनों');
export const AND = setOf('and ane & અને और');
export const HOLD = setOf('hold held onhold parked હોલ્ડ होल्ड');
export const OFF = setOf('off');
export const ON = setOf('on');
export const SOLD_OUT = setOf('soldout stockout unavailable khatam khalas khallas ખલાસ खत्म ख़त्म');
export const AVAILABLE = setOf('available chalu chaalu ચાલુ चालू available અવેલેબલ');
export const TURN = setOf('switch turn');

// What the Help box never changes, however it is asked. The way to do it on its own page is in the ready answers.
export const NEVER = new Set(['pay', 'paid', 'refund', 'gst', 'password', 'signin', 'signout', 'staff', 'waiter', 'cashier', 'manager', 'owner', 'discount', 'offer', 'coupon', 'khata', 'udhar', 'owe', 'advance', 'expense', 'supplier',
  'printer', 'print', 'scale', 'scanner', 'backup', 'data', 'language', 'report', 'label', 'photo', 'shift', 'cash', 'drawer', 'money', 'point', 'credit', 'phone', 'whatsapp', 'message', 'internet', 'app', 'shop', 'expiry', 'barcode', 'screen', 'support']);
export const NEVER_RAW = setOf('tax taxes hsn mrp cgst sgst igst invoice salary user users role roles right rights permission permissions pin setting settings plan subscription licence license category categories rule rules feature features order orders recipe recipes batch reservation booking return returns '
  + 'cost purchase ટેક્સ કર टैक्स सेटिंग સેટિંગ પગાર वेतन लाइसेंस લાઇસન્સ પરમિશન परमिशन કેટેગરી कैटेगरी');

// Words of the software that are no dish and no product: "delete customer", "band karo din".
export const NOT_A_THING = setOf('customer day days table pc kitchen device window screen line history loyalty charge charges sound otp qr button goods counter undo tap startup bogo saman સામાન सामान');

// Words around a name that are not part of it.
export const AROUND = setOf('a an the of for in on from at it this that my our me us now today again back it\'s its please item items dish dishes product products menu selling sell rs rupee rupees rate price bhav number no num nambar nu ni no na ne ka ki ke ko se thi mathi maathi wala vala walo valo '
  + 'aa aaje aaj abhi have hamna fari pachhu pachu pacho pachho firse phir wapas vapas waapas up down counted count as marked mark '
  + 'નો ની નું ના ને થી માંથી આ હમણાં હવે ફરી ફરીથી પાછું પાછો આઇટમ વાનગી મેનુ મેનૂ પ્રોડક્ટ નંબર રૂપિયા का की के को से यह अभी अब फिर वापस आइटम डिश मेन्यू मेनू प्रोडक्ट नंबर रुपये रुपए वाला वाली');
// The name of the thing keeps no ending: "પનીરનો ભાવ" is the price of પનીર.
export const ENDING = /(?<=.{3})(?:માંથી|નો|ની|નું|ના|ને|માં|થી)$/u;
// "... because the customer left": the reason, as typed.
export const BECAUSE = /\s(?:because|since|reason|karan ke|karan|kem ke|kyonki|kyunki|કારણ કે|કારણ|કેમ કે|क्योंकि|कारण)[\s:]+(.{3,})$/i;
