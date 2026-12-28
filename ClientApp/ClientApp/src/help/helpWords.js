// HELP1a (24 Dec 2026): the same word in another language, in English letters or in a short form. Left: the word that the search
// keeps. Right: every way people write it. A word may stand in one line only (tested).
const LINES = `
not: nathi nahi nahin nai nhi nay cant cannot dont doesnt didnt wont isnt no without vagar bina નથી નહીં નહિ વગર ન नहीं नही बिना न
print: chhapatu chhaptu chapatu chaptu chhapvu chhapavvu chhapay chhapayu chapta chhapta chhapna chapna chhape chhapo chhapu prnt prints છાપવું છપાતું છાપું છપાય છાપે છપાયું છાપવા છાપ પ્રિન્ટ प्रिंट छापूँ छापना छपता छपा छापें छापने छप छपे छपते છપાતા chitthi chithi chitti chithhi parchi parchy ચિઠ્ઠી पर्ची
bill: bil bills biil બિલ બીલ बिल
printer: પ્રિન્ટર प्रिंटर printar
order: ઓર્ડર આર્ડર ऑर्डर आर्डर odar ordar
udhar: udhaar udhari udhaari ઉધાર उधार
khata: ખાતું ખાતા ખાતે खाता खाते khatu khaata khato ચોપડા ચોપડો खाताबही
message: sms msg સંદેશ મેસેજ संदेश मैसेज
whatsapp: whatsap watsapp whatsaap whatsup wa વોટ્સએપ व्हाट्सएप वाट्सएप
password: pswd pwd pasword passwrd પાસવર્ડ पासवर्ड
rupee: rs ₹ rupees rupaya rupiya રૂપિયા रुपये रुपए
signin: login લોગિન लॉगिन
signout: logout
price: rate rates bhav kimat kimmat daam dam ભાવ કિંમત दाम कीमत भाव रेट mehnga mehngi sasta sasti cheaper costlier
item: items item's આઇટમ आइटम vastu vastuo વસ્તુ vastuo chij chiz cheez cheej चीज चीज़ चीजें dish dishes dishe વાનગી વાનગીઓ डिश डिशें vangi product products પ્રોડક્ટ प्रोडक्ट saman samaan સામાન सामान poha samosa pizza burger dosa idli khaman dhokla fafda jalebi puri bhaji coffee maggi soap shampoo biscuit biscuits almond almonds
goods: mal maal માલ माल
pc: computer કમ્પ્યુટર कंप्यूटर कम्प्यूटर laptop
phone: fone mobile mobail મોબાઇલ ફોન मोबाइल फ़ोन फोन
internet: net ઇન્ટરનેટ इंटरनेट
refund: refunds રિફંડ रिफंड रिफ़ंड
new: navo navi navu nava naya nayi naye નવો નવી નવું નવા नया नई नए
add: added umervu umervi umervo umerva umero umeru umerine jodna jodu jodo jode jodvu dalna dalo daalna dalu daalo ઉમેરું ઉમેરવું ઉમેરવી ઉમેરવા ઉમેરી ઉમેરો जोडूँ जोडना जोड़ना डालूँ डालना डालें डाल जोडें add
change: changed badalvu badalvo badalvi badalva badlo badalna badle badalo badlavu badlvu badlvo badlvi badlva badlavo badalvanu badlana badlaya badalwana edit modify બદલું બદલવું બદલવો બદલવા બદલી બદલો સુધારું સુધારવું बदलूँ बदलना बदलें बदल बदलने बदलो sudharvu sudharna
remove: delete kadhvu kadhvo kadhvi kadhva kadhi kadho hatana hatao hatavvu hatavo hatavu nikalna hata hatade हटाऊँ हटाना हटाने हटाएँ हटाओ કાઢું કાઢવું કાઢવા કાઢી કાઢો હટાવવું ભૂંસી मिटा मिटाना delet
cancel: radd rad cancell kensal kainsal cancelled canceled રદ કેન્સલ रद्द कैंसल कैंसिल
wrong: galat galti khoto khotu khoti bhul bhulthi mistake error ખોટું ખોટો ખોટી ખોટા ભૂલ ભૂલથી गलत गलती
finish: finished khatam khatm khtm puru puro pur khalas khallas over ખલાસ પૂરું પૂરો પૂરી પતી खत्म ख़त्म पूरा sold
today: aaj aaje aajnu aajno aajni aajna aajka todays આજે આજનું આજનો આજની आज
yesterday: kaale gaikale gaikal gaikalnu ગઈકાલે ગઈકાલના ગઈકાલનું
tomorrow: kal kale aavtikale આવતીકાલે કાલે कल
sale: sales vakro vakaro vechan bikri vikri becha વકરો વેચાણ बिक्री earn earned earning earnings kamai kamani dhandho dhandha ધંધો કમાઈ કમાણી कमाई
sell: vechvu vechu vecho bechna bechu beche વેચું વેચવું વેચાય बेचूँ बेचना बिकने
money: paisa paise paiso paesa rupya પૈસા પૈસો पैसे पैसा
cash: rokda rokad rokdi nakad nagad રોકડ રોકડા રોકડી नकद कैश કેશ
customer: customers grahak graahak grahako gharak guest guests mehman maheman party ગ્રાહક ગ્રાહકો મહેમાન ग्राहक ग्राहकों मेहमान कस्टमर કસ્ટમર khatedar buyer buyers shopper
staff: karigar karmachari worker workers employee employees manas manaso સ્ટાફ કર્મચારી માણસ માણસો स्टाफ कर्मचारी आदमी boy girl ladka ladki chhokro chhokri chhokra છોકરો છોકરી लड़का लड़की
waiter: વેઇટર वेटर vetar veiter
kitchen: rasodu rasoda rasoda rasoi kichan રસોડું રસોડા રસોડાની રસોડાનું રસોડામાં કિચન किचन रसोई chef cooks rasoiyo rasoiya રસોઈયા રસોઇયા રસોઈયાને रसोइया रसोइये
table: tables tebal tebel ટેબલ टेबल
menu: મેનુ મેનૂ मेनू मेन्यू
discount: discounts vatav valtar chhoot chhut chhutchhat ડિસ્કાઉન્ટ વળતર छूट डिस्काउंट
stock: stok સ્ટોક स्टॉक jaththo
expense: expenses kharch kharcho kharcha kharche ખર્ચ ખર્ચો खर्च खर्चा
supplier: suppliers vepari vyapari dealer distributor વેપારી સપ્લાયર सप्लायर व्यापारी
manage: menej manej management managing handle maintain sambhalvu sambhalvo sambhalvi sambhalva sambhalu sambhalvanu sambhalna sambhale sambhalo sambhalun મેનેજ મેનેજમેન્ટ સંભાળું સંભાળવું સંભાળવો સંભાળવી સંભાળવા मैनेज मैनेजमेंट संभालना संभालें संभालूँ संभालूं सँभालना
shift: shifts શિફ્ટ शिफ्ट
report: reports hisab hisaab રિપોર્ટ હિસાબ रिपोर्ट हिसाब
scan: સ્કેન स्कैन
scanner: સ્કેનર स्कैनर
barcode: barcodes બારકોડ बारकोड
gst: જીએસટી जीएसटी
drawer: galla gallo galle ગલ્લો ગલ્લા ગલ્લામાં गल्ला दराज
gujarati: gujrati ગુજરાતી गुजराती
hindi: હિન્દી હિંદી हिंदी हिन्दी
english: angreji angrezi અંગ્રેજી अंग्रेजी इंग्लिश
language: bhasha bhasa ભાષા भाषा
letter: letters akshar અક્ષર અક્ષરો अक्षर text font
small: nanu nana nani chhota chota chhote chhoti નાના નાની નાનું छोटे छोटा छोटी
big: motu mota moti moto bada bade badi bigger large મોટું મોટા મોટી मोटा बड़ा बड़े बडे
parcel: takeaway takeway પાર્સલ ટેકઅવે पार्सल टेकअवे
advance: એડવાન્સ एडवांस
coupon: promo કૂપન कूपन
point: points પોઇન્ટ पॉइंट
return: returned returns parat pachhu pachho pachha pachhi vapas wapas wapis vapis vaapas પાછું પાછા પાછો પાછી પરત રિટર્ન वापस वापसी लौटाना लौटाऊँ रिटर्न
split: alag juda judu judi divide vahechvu vahechva baantna batna ભાગ અલગ જુદા अलग बांटना बाँटना separate share
join: bhega bhegu bhegi milana milavva combine merge joint ભેગું ભેગા ભેગી मिलाना मिलाऊँ
book: booking reserve reservation buking બુક બુકિંગ बुक बुकिंग रिजर्व
give: aapvu aapva aapvo aapvi aapu aapo aapi dena dedo dijiye deni આપું આપવું આપવા આપો આપી દીધું दूँ देना दें देने देता gave given
take: levu leva levo leta lena lelo lidha lidhu took taken લેવું લઉં લેવા લીધું લીધા लूँ लेना लें ले
pay: pays chukvu chukvi chukavvu chukavva bharvu bharva chukana ચૂકવું ચૂકવે ચૂકવવું भरना भरें चुकाना भुगतान payment payments chukvani chukavani પેમેન્ટ ચુકવણી पेमेंट
paid: chukvyu chukvela bharelu
count: ganvu ganva ganvo ginna gino ગણું ગણવું गिनूँ गिनना गिने गिनती
close: band bandh closed shut બંધ बंद
open: opened kholvu kholva kholo kholu kholna khole khulta khultu ખોલું ખોલવું ખોલો ખૂલે ખૂલતી खोलूँ खोलना खोलें खुलता खुलती
start: started chalu saru sharu shuru shru શરૂ ચાલુ शुरू चालू
work: works working chalta chaltu chaltu chalti chale chalto chalse chalega kaam ચાલે ચાલતું ચાલશે चलता चलती चले चलेगा
make: making made banavvu banavva banavo banavu banana banao banau banta bane banse banega banega banayu banyu banva banavvi બનાવું બનાવવું બનાવવા બને બનાવો बनाऊँ बनाना बनाएँ बने बन बनाओ create
come: comes coming aavtu aavti aavta aave aavi aavyo aavyu aavya avtu ave aata aati aate aaya aayi aa aave આવે આવતું આવતી આવ્યું આવ્યો आता आती आते आया nikalta nikaltu nikle nikal nikaltu nikalti nikltu નીકળે નીકળતું निकलता निकल निकले appear appearing
show: showing shown shows displayed display displaying visible dekhatu dekhatu dekhati dekhata dekhay dekhai dikhta dikhti dikhe dikh dikhai દેખાતું દેખાય દેખાતી दिखता दिखती दिखते दिखे
send: sent moklvu moklvo moklva moklu moklo bhejna bheju bhejo bhejne મોકલું મોકલવું મોકલો भेजूँ भेजना भेजें
write: writing lakhvu lakhva lakho lakhu likhna likho likhu likhvu likhvanu lakhvanu લખું લખવું લખો लिखूँ लिखना लिखें લખવા
find: search shodhvu shodhu dhundhna dhoondhna dhundu khojna શોધું શોધવું ढूँढूँ ढूंढना खोजना milta malto maltu maltu malti mile male મળતું મળે मिले मिलता
lost: lose khovai khovayu khovayo gum kho ખોવાઈ ખોવાયું खो
left: chhodi chhodine chhod chhodi chhodyu leave છોડી છોડ્યું छोड़ छोड़ा छोडकर छोडी
damaged: damage broken kharab bagdi bagdelu bagdyu tuteli tutelu bagad ખરાબ બગડી બગાડ ખરાબ खराब बर्बादी टूटा waste wastage spoiled spoilt rotten rot fell tuti tutyu tuta તૂટી તૂટ્યું તૂટેલું टूट ख़राब
expiry: expired expire expires expiring એક્સપાયરી એક્સપાયર एक्सपायरी एक्सपायर
free: mafat muft મફત मुफ्त मुफ़्त complimentary
owe: due owes baki baaki bakaya બાકી बाकी बकाया
total: kul kull kuul કુલ कुल ટોટલ टोटल
month: mahino mahina mahine monthly મહિનો મહિને મહિનાનું महीना महीने
day: days divas din દિવસ દિવસનો दिन
owner: malik maalik malek માલિક मालिक
shop: dukan dukaan store દુકાન દુકાનનું दुकान दुकानें
grocery: kirana kariyana kariyanu કરિયાણા કરિયાણાની કરિયાણાનું किराना ગ્રોસરી ग्रोसरी
restaurant: hotel hotal રેસ્ટોરન્ટ હોટેલ रेस्टोरेंट होटल
quantity: qty matra જથ્થો मात्रा
weight: vajan vajan weigh વજન वजन kilo kilos gram grams litre litres liter કિલો ગ્રામ લિટર किलो ग्राम लीटर
scale: kanto kaanta kata tarazu trajvu ત્રાજવું કાંટો तराजू काँटा
paper: kagal kagaj kagad roll કાગળ कागज
name: naam nam નામ नाम
number: nambar numbar નંબર नंबर
token: tokan ટોકન टोकन
time: samay samaya સમય समय
photo: photos foto picture pictures image ફોટો फोटो
data: deta ડેટા डेटा
backup: બેકઅપ बैकअप
offline: ઓફલાઇન ઑફલાઇન ऑफलाइन
label: labels sticker stickers લેબલ लेबल
offer: offers ઓફર ઑફર ऑफर
delivery: ડિલિવરી डिलीवरी
manager: menejar મેનેજર मैनेजर
cashier: keshiyar કેશિયર कैशियर
credit: ક્રેડિટ क्रेडिट
extra: extras topping toppings addon addons ટોપિંગ एक्स्ट्रा टॉपिंग
size: sizes saiz સાઇઝ साइज
half: adadhu adhu aadha addho અડધું અડધી आधा आधी
last: chhello chhelli chhellu aakhri છેલ્લો છેલ્લું आखिरी पिछले
help: madad sahay મદદ मदद
support: સપોર્ટ सपोर्ट
key: keys shortcut button buttons batan કી બટન बटन कुंजी
screen: skrin સ્ક્રીન स्क्रीन
stop: rokvu rokva rokna રોકું રોકવું रोकूँ रोकना
app: ઍપ એપ ऐप
hang: hung stuck atki atkyu atak atkelu atka અટકી અટક્યું अटक अटका freeze frozen
light: lait લાઇટ बिजली power
copy: copies kopi નકલ कॉपी कापी
many: ghana ghani bahut ketla ketlo ketli ketlu kitna kitne kitni much કેટલું કેટલા કેટલી કેટલો कितना कितने कितनी ઘણા बहुत
more: vadhare vadhu zyada jyada વધારે વધુ ज्यादा ज़्यादा
less: ochhu ochho ochha ochhi kam short ઓછા ઓછો ઓછું कम
one: ek એક एक
two: be do બે दो
all: badha badhu badhi sab sabhi saara બધા બધી બધું सब सभी
equal: equally sarkha sarkhu sarkho sarkhi barabar સરખા સરખું સરખો बराबर
friend: friends dost dosto mitra mitro મિત્ર મિત્રો दोस्त दोस्तों
old: older juna junu juno juni purana purani purane જૂના જૂનું જૂનો જૂની पुराना पुराने पुरानी
part: parts partly thoda thodu thodi thode થોડા થોડું થોડી थोड़ा थोड़े कुछ
date: dates tarikh tareekh tarik તારીખ तारीख
hold: aside wait waits waiting waited ruk ruka ruko ruki intezar rah રાહ रुका रुक रुको इंतज़ार इंतजार
morning: savar savare subah સવાર સવારે सुबह
tv: television ટીવી टीवी
loose: chhutu chhuto chhuti chhuta khullu khullo khuli khula છૂટું છૂટો છૂટી છૂટા खुला खुली
excel: sheet spreadsheet xls xlsx એક્સેલ एक्सेल
forgot: forget forgotten bhuli bhuly bhulya bhulo bhula remember yaad yad ભૂલી યાદ भूल याद
`;

export const SAME_WORDS = LINES.trim().split('\n').flatMap((line) => {
  const at = line.indexOf(':');
  return line.slice(at + 1).trim().split(/\s+/).map((w) => [w, line.slice(0, at)]);
});
