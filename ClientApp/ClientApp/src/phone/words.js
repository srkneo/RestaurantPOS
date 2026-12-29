import { useCallback } from 'react';
import { useI18n } from '../i18n/I18nContext';

// The texts of the offline app only, beside the code that uses them: English, Gujarati, Hindi.
const WORDS = {
  here: ['On this phone', 'આ ફોનમાં', 'इस फ़ोन में'],
  welcome: ['Your POS on this phone', 'આ ફોનમાં તમારું POS', 'इस फ़ोन में आपका POS'],
  welcomeHint: ['Ready in 2 minutes. No PC and no internet needed.', '2 મિનિટમાં તૈયાર. PC કે ઇન્ટરનેટની જરૂર નથી.', '2 मिनट में तैयार। PC या इंटरनेट की ज़रूरत नहीं।'],
  name: ['Name of your business', 'તમારા ધંધાનું નામ', 'आपके व्यवसाय का नाम'],
  nameHint: ['It is printed on your bills.', 'તે બિલ પર છપાય છે.', 'यह बिल पर छपता है।'],
  type: ['What do you sell?', 'તમે શું વેચો છો?', 'आप क्या बेचते हैं?'],
  mobile: ['Mobile number', 'મોબાઇલ નંબર', 'मोबाइल नंबर'],
  mobileError: ['Enter a 10-digit mobile number.', '10 આંકડાનો મોબાઇલ નંબર લખો.', '10 अंकों का मोबाइल नंबर लिखें।'],
  pin: ['Choose a PIN', 'PIN પસંદ કરો', 'PIN चुनें'],
  pinHint: ['4 to 6 digits. It opens this app. Do not use your bank or UPI PIN.', '4 થી 6 આંકડા. તેનાથી એપ ખુલે છે. બેંક કે UPI નો PIN ન વાપરો.', '4 से 6 अंक। इससे ऐप खुलता है। बैंक या UPI का PIN न रखें।'],
  pinAgain: ['Type the PIN again', 'PIN ફરી લખો', 'PIN दोबारा लिखें'],
  pinDiffers: ['The two PINs are not the same.', 'બંને PIN સરખા નથી.', 'दोनों PIN एक जैसे नहीं हैं।'],
  sample: ['Start with a few usual items; I change them later', 'થોડી સામાન્ય આઇટમથી શરૂ કરો; પછી હું બદલીશ', 'कुछ आम आइटम से शुरू करें; मैं बाद में बदल लूँगा'],
  start: ['Start selling', 'વેચાણ શરૂ કરો', 'बिक्री शुरू करें'],
  enterPin: ['Enter your PIN', 'તમારો PIN નાખો', 'अपना PIN डालें'],
  open: ['Open', 'ખોલો', 'खोलें'],
  wrongPin: ['Wrong PIN. Try again.', 'ખોટો PIN. ફરી પ્રયાસ કરો.', 'गलत PIN। फिर कोशिश करें।'],
  wait: ['Too many wrong PINs. Wait {seconds} seconds.', 'ઘણી વાર ખોટો PIN. {seconds} સેકન્ડ રાહ જુઓ.', 'कई बार गलत PIN। {seconds} सेकंड रुकें।'],
  forgot: ['I forgot the PIN', 'PIN ભૂલી ગયા', 'PIN भूल गए'],
  forgotHint: ['Your phone asks for its own fingerprint or lock. Then you choose a new PIN.', 'ફોન પોતાની ફિંગરપ્રિન્ટ કે લોક માંગશે. પછી નવો PIN પસંદ કરો.', 'फ़ोन अपना फ़िंगरप्रिंट या लॉक माँगेगा। फिर नया PIN चुनें।'],
  noLock: ['This phone has no screen lock, so it cannot check that you are the owner. Set a screen lock in the settings of the phone, then try again.', 'આ ફોનમાં સ્ક્રીન લોક નથી, એટલે તમે માલિક છો તે ચકાસી શકાતું નથી. ફોનના સેટિંગમાં સ્ક્રીન લોક મૂકો, પછી ફરી પ્રયાસ કરો.', 'इस फ़ोन में स्क्रीन लॉक नहीं है, इसलिए जाँच नहीं हो सकती कि आप मालिक हैं। फ़ोन की सेटिंग में स्क्रीन लॉक लगाएँ, फिर कोशिश करें।'],
  newPin: ['Choose a new PIN', 'નવો PIN પસંદ કરો', 'नया PIN चुनें'],
  save: ['Save', 'સાચવો', 'सेव करें'],
  back: ['Back', 'પાછા', 'वापस'],
  failed: ['That did not work. Please try again.', 'તે ન થયું. ફરી પ્રયાસ કરો.', 'यह नहीं हुआ। फिर कोशिश करें।'],
  noPrinter: ['Choose a printer', 'પ્રિન્ટર પસંદ કરો', 'प्रिंटर चुनें'],
};
const PLACE = { en: 0, gu: 1, hi: 2 };

export const phoneWord = (lang, key, vars = {}) => (WORDS[key]?.[PLACE[lang] ?? 0] ?? key).replace(/\{(\w+)\}/g, (all, name) => vars[name] ?? all);
export function usePhoneWords() {
  const { lang } = useI18n();
  return useCallback((key, vars) => phoneWord(lang, key, vars), [lang]);
}
export const ALL_WORDS = WORDS;
