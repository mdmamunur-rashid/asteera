// Pathao-grade Bangladesh Address → District Auto-Detection Engine
// Supports all 64 districts in English & Bangla, alternate spellings, upazilas/thanas/Dhaka areas,
// explicit District/জেলা labels, and all 4-digit Bangladesh postal codes (1000–9499).

const BN_DIGITS: Record<string, string> = {
  "০": "0", "১": "1", "২": "2", "৩": "3", "৪": "4",
  "৫": "5", "৬": "6", "৭": "7", "৮": "8", "৯": "9",
};

function normalizeText(raw: string): string {
  return String(raw ?? "")
    .normalize("NFC")
    .replace(/[০-৯]/g, (ch) => BN_DIGITS[ch] ?? ch)
    .replace(/য়/g, "য়")
    .replace(/ড়/g, "ড়")
    .replace(/ঢ়/g, "ঢ়")
    .toLowerCase();
}

// Primary district names & direct district spellings (English + Bangla) — checked BEFORE sub-areas!
const DISTRICT_EXACT_NAMES: [string, string[]][] = [
  ["Dhaka", ["dhaka", "ঢাকা", "dhk"]],
  ["Chattogram", ["chattogram", "chittagong", "chottogram", "চট্টগ্রাম", "চট্রগ্রাম", "ctg"]],
  ["Gazipur", ["gazipur", "গাজীপুর"]],
  ["Narayanganj", ["narayanganj", "narayangonj", "নারায়ণগঞ্জ", "নারায়নগঞ্জ"]],
  ["Cumilla", ["cumilla", "comilla", "কুমিল্লা"]],
  ["Sylhet", ["sylhet", "সিলেট"]],
  ["Rajshahi", ["rajshahi", "রাজশাহী"]],
  ["Khulna", ["khulna", "খুলনা"]],
  ["Barishal", ["barishal", "barisal", "বরিশাল"]],
  ["Rangpur", ["rangpur", "রংপুর"]],
  ["Mymensingh", ["mymensingh", "ময়মনসিংহ", "ময়মনসিংহ"]],
  ["Bogura", ["bogura", "bogra", "বগুড়া", "বগুড়া"]],
  ["Jashore", ["jashore", "jessore", "যশোর"]],
  ["Cox's Bazar", ["cox's bazar", "coxs bazar", "coxsbazar", "cox bazar", "কক্সবাজার"]],
  ["Dinajpur", ["dinajpur", "দিনাজপুর"]],
  ["Tangail", ["tangail", "টাঙ্গাইল"]],
  ["Narsingdi", ["narsingdi", "নরসিংদী"]],
  ["Brahmanbaria", ["brahmanbaria", "b.baria", "b baria", "ব্রাহ্মণবাড়িয়া", "ব্রাহ্মণবাড়িয়া"]],
  ["Noakhali", ["noakhali", "নোয়াখালী", "নোয়াখালী"]],
  ["Feni", ["feni", "ফেনী"]],
  ["Chandpur", ["chandpur", "চাঁদপুর"]],
  ["Lakshmipur", ["lakshmipur", "laxmipur", "lokkhipur", "লক্ষ্মীপুর", "লক্ষীপুর"]],
  ["Rangamati", ["rangamati", "রাঙামাটি", "রাঙ্গামাটি"]],
  ["Bandarban", ["bandarban", "বান্দরবান"]],
  ["Khagrachhari", ["khagrachhari", "khagrachari", "খাগড়াছড়ি", "খাগড়াছড়ি"]],
  ["Faridpur", ["faridpur", "ফরিদপুর"]],
  ["Gopalganj", ["gopalganj", "gopalgonj", "গোপালগঞ্জ"]],
  ["Madaripur", ["madaripur", "মাদারীপুর"]],
  ["Shariatpur", ["shariatpur", "শরীয়তপুর", "শরীয়তপুর"]],
  ["Rajbari", ["rajbari", "রাজবাড়ী", "রাজবাড়ী"]],
  ["Kishoreganj", ["kishoreganj", "kishorganj", "kishoregonj", "কিশোরগঞ্জ"]],
  ["Manikganj", ["manikganj", "manikgonj", "মানিকগঞ্জ"]],
  ["Munshiganj", ["munshiganj", "munshigonj", "মুন্সীগঞ্জ", "মুন্সিগঞ্জ"]],
  ["Chapainawabganj", ["chapainawabganj", "chapai nawabganj", "chapai", "চাঁপাইনবাবগঞ্জ", "চাপাইনবাবগঞ্জ"]],
  ["Naogaon", ["naogaon", "নওগাঁ", "নওগা"]],
  ["Natore", ["natore", "নাটোর"]],
  ["Pabna", ["pabna", "পাবনা"]],
  ["Sirajganj", ["sirajganj", "sirajgonj", "সিরাজগঞ্জ"]],
  ["Joypurhat", ["joypurhat", "জয়পুরহাট", "জয়পুরহাট"]],
  ["Kushtia", ["kushtia", "কুষ্টিয়া", "কুষ্টিয়া"]],
  ["Satkhira", ["satkhira", "সাতক্ষীরা"]],
  ["Bagerhat", ["bagerhat", "বাগেরহাট"]],
  ["Jhenaidah", ["jhenaidah", "jhenaidaha", "ঝিনাইদহ"]],
  ["Magura", ["magura", "মাগুরা"]],
  ["Narail", ["narail", "নড়াইল", "নড়াইল"]],
  ["Chuadanga", ["chuadanga", "চুয়াডাঙ্গা", "চুয়াডাঙ্গা"]],
  ["Meherpur", ["meherpur", "মেহেরপুর"]],
  ["Bhola", ["bhola", "ভোলা"]],
  ["Patuakhali", ["patuakhali", "পটুয়াখালী", "পটুয়াখালী"]],
  ["Pirojpur", ["pirojpur", "পিরোজপুর"]],
  ["Jhalokathi", ["jhalokathi", "jhalokati", "ঝালকাঠি", "ঝালকাঠী"]],
  ["Barguna", ["barguna", "বরগুনা"]],
  ["Habiganj", ["habiganj", "hobiganj", "হবিগঞ্জ"]],
  ["Moulvibazar", ["moulvibazar", "maulvibazar", "মৌলভীবাজার"]],
  ["Sunamganj", ["sunamganj", "sunamgonj", "সুনামগঞ্জ"]],
  ["Jamalpur", ["jamalpur", "জামালপুর"]],
  ["Netrokona", ["netrokona", "netrakona", "নেত্রকোণা", "নেত্রকোনা"]],
  ["Sherpur", ["sherpur", "শেরপুর"]],
  ["Gaibandha", ["gaibandha", "গাইবান্ধা"]],
  ["Kurigram", ["kurigram", "কুড়িগ্রাম", "কুড়িগ্রাম"]],
  ["Lalmonirhat", ["lalmonirhat", "লালমনিরহাট"]],
  ["Nilphamari", ["nilphamari", "নীলফামারী"]],
  ["Panchagarh", ["panchagarh", "পঞ্চগড়", "পঞ্চগড়"]],
  ["Thakurgaon", ["thakurgaon", "ঠাকুরগাঁও"]],
];

export const BD_DISTRICTS: string[] = DISTRICT_EXACT_NAMES.map(([d]) => d);

// Sub-areas, Upazilas, Thanas, Towns & Landmarks (English + Bangla)
const SUBAREA_ALIASES: [string, string[]][] = [
  ["Dhaka", [
    "mirpur", "মিরপুর", "uttara", "uttora", "উত্তরা", "ajompur", "azampur", "dakshinkhan", "দক্ষিণখান", "uttarkhan", "উত্তরখান", "turag", "তুরাগ", "diabari", "দিয়াবাড়ি",
    "bashundhara", "boshundhora", "basundhara", "badhundhara", "বসুন্ধরা",
    "fakirapul", "fakirapool", "ফকিরাপুল",
    "dhanmondi", "ধানমন্ডি", "kalabagan", "কলাবাগান", "kathalbagan", "panthapath", "পান্থপথ", "green road", "elephant road", "c r datta", "cr datta", "hatirpool", "science lab", "new market", "নিউমার্কেট", "nilkhet", "নীলক্ষেত", "azimpur", "আজিমপুর",
    "gulshan", "গুলশান", "banani", "বনানী", "baridhara", "বারিধারা", "niketon", "নিকেতন", "nikunja", "নিকুঞ্জ", "khilkhet", "খিলক্ষেত", "kuril", "কুড়িল", "nadda", "vatara", "bhatara", "ভাটারা", "notun bazar", "natun bazar", "নতুন বাজার",
    "mohammadpur", "মোহাম্মদপুর", "lalmatia", "লালমাটিয়া", "adabor", "আদাবর", "shekhertek", "bosila", "boshila", "বসিলা", "shyamoli", "শ্যামলী",
    "mohakhali", "মহাখালী", "tejgaon", "তেজগাঁও", "farmgate", "ফার্মগেট", "karwan bazar", "kawran bazar", "কারওয়ান বাজার", "indira road",
    "motijheel", "মতিঝিল", "paltan", "polton", "পল্টন", "kakrail", "কাকরাইল", "shantinagar", "shanti nagar", "শান্তিনগর", "baily road", "bailey road", "বেইলি রোড", "segunbagicha", "সেগুনবাগিচা", "eskaton", "ইস্কাটন", "moghbazar", "মগবাজার", "malibagh", "মালিবাগ", "shahbagh", "শাহবাগ", "gulistan", "গুলিস্তান",
    "badda", "বাড্ডা", "rampura", "রামপুরা", "banasree", "বনশ্রী", "aftabnagar", "আফতাবনগর", "khilgaon", "খিলগাঁও", "basabo", "বাসাবো", "mugda", "মুগদা", "goran", "গোড়ান", "meradia",
    "jatrabari", "যাত্রাবাড়ী", "যাত্রাবাড়ী", "sayedabad", "saedabad", "সায়েদাবাদ", "dholpur", "shonir akhra", "shanir akhra", "শনির আখড়া", "demra", "ডেমরা", "matuail", "jurain", "জুরাইন", "kadamtali", "কদমতলী", "shyampur", "শ্যামপুর", "postogola", "পোস্তগোলা",
    "lalbagh", "লালবাগ", "chawkbazar", "চকবাজার", "hazaribagh", "হাজারীবাগ", "kamrangirchar", "kamrangir chor", "কামরাঙ্গীরচর", "bangshal", "বংশাল", "wari", "ওয়ারী", "tikatuli", "টিকাটুলি", "gandaria", "গেন্ডারিয়া", "narinda", "নারিন্দা", "sutrapur", "সূত্রাপুর", "sadarghat", "সদরঘাট", "islampur", "ইসলামপুর",
    "kafrul", "কাফরুল", "pallabi", "পল্লবী", "cantonment", "ক্যান্টনমেন্ট", "dohs", "shewrapara", "শেওড়াপাড়া", "kazipara", "কাজীপাড়া", "agargaon", "আগারগাঁও", "monipur", "taltola", "তালতলা", "ibrahimpur", "kochukhet", "কচুক্ষেত", "kollanpur", "kallyanpur", "kalyanpur", "কল্যাণপুর", "gabtoli", "গাবতলী", "darussalam",
    "savar", "সাভার", "ashulia", "আশুলিয়া", "hemayetpur", "হেমায়েতপুর", "aminbazar", "আমিনবাজার", "keraniganj", "কেরানীগঞ্জ", "dohar", "দোহার", "dhamrai", "ধামরাই", "nawabganj dhaka",
  ]],
  ["Chattogram", ["fatikchhari", "fatikchari", "ফটিকছড়ি", "hathazari", "হাটহাজারী", "raozan", "রাউজান", "rangunia", "রাঙ্গুনিয়া", "patiya", "পটিয়া", "satkania", "সাতকানিয়া", "lohagara", "লোহাগাড়া", "banskhali", "বাঁশখালী", "anwara", "আনোয়ারা", "boalkhali", "বোয়ালখালী", "chandanaish", "চন্দনাইশ", "mirsharai", "মিরসরাই", "sitakunda", "সীতাকুণ্ড", "sandwip", "সন্দ্বীপ", "agrabad", "আগ্রাবাদ", "nasirabad", "নাসিরাবাদ", "halishahar", "হালিশহর", "pahartali", "পাহাড়তলী", "patenga", "পতেঙ্গা", "panchlaish", "পাঁচলাইশ", "gec", "muradpur", "চকবাজার চট্টগ্রাম", "khulshi", "খুলশী", "kotwali ctg"]],
  ["Gazipur", ["tongi", "টঙ্গী", "joydebpur", "জয়দেবপুর", "kaliakair", "কালিয়াকৈর", "kaliganj gazipur", "kapasia", "কাপাসিয়া", "sreepur", "শ্রীপুর", "konabari", "কোনাবাড়ী", "board bazar", "বোর্ড বাজার", "chourasta gazipur", "mawona", "মাওনা"]],
  ["Narayanganj", ["fatullah", "ফতুল্লা", "siddhirganj", "সিদ্ধিরগঞ্জ", "rupganj", "রূপগঞ্জ", "sonargaon", "সোনারগাঁও", "araihazar", "আড়াইহাজার", "bandar", "বন্দর", "chasara", "chashara", "চাষাঢ়া", "kanchpur", "কাঁচপুর"]],
  ["Cumilla", ["daudkandi", "দাউদকান্দি", "chandina", "চান্দিনা", "debidwar", "দেবিদ্বার", "muradnagar", "মুরাদনগর", "laksam", "laksham", "লাকসাম", "chauddagram", "চৌদ্দগ্রাম", "burichang", "বুড়িচং", "barura", "বরুড়া", "homna", "হোমনা", "meghna", "মেঘনা", "titas", "তিতাস", "nangalkot", "নাঙ্গলকোট", "kandirpar", "কান্দিরপাড়"]],
  ["Sylhet", ["beanibazar", "বিয়ানীবাজার", "bishwanath", "বিশ্বনাথ", "companiganj sylhet", "fenchuganj", "ফেঞ্চুগঞ্জ", "golapganj", "গোলাপগঞ্জ", "gowainghat", "গোয়াইনঘাট", "jaintiapur", "জৈন্তাপুর", "kanaighat", "কানাইঘাট", "zakiganj", "জকিগঞ্জ", "osmani nagar", "ওসমানীনগর", "zindabazar", "জিন্দাবাজার", "amberkhana", "আম্বরখানা", "upashahar sylhet"]],
  ["Rajshahi", ["bagha", "বাঘা", "bagmara", "বাগমারা", "charghat", "চারঘাট", "durgapur rajshahi", "godagari", "গোদাগাড়ী", "mohanpur", "মোহনপুর", "paba", "পবা", "puthia", "পুঠিয়া", "tanore", "তানোর", "shaheb bazar"]],
  ["Khulna", ["batiaghata", "বটিয়াঘাটা", "dacope", "দাকোপ", "dumuria", "ডুমুরিয়া", "dighalia", "দিঘলিয়া", "koyra", "কয়রা", "paikgachha", "পাইকগাছা", "phultala", "ফুলতলা", "rupsha", "রূপসা", "terokhada", "তেরখাদা", "sonadanga", "সোনাডাঙ্গা", "daulatpur khulna", "khalishpur", "খালিশপুর"]],
  ["Barishal", ["agailjhara", "আগৈলঝাড়া", "babuganj", "বাবুগঞ্জ", "bakerganj", "বাকেরগঞ্জ", "banaripara", "বানারীপাড়া", "gaurnadi", "গৌরনদী", "hizla", "হিজলা", "mehendiganj", "মেহেন্দিগঞ্জ", "muladi", "মুলাদী", "wazirpur", "উজিরপুর"]],
  ["Rangpur", ["badarganj", "বদরগঞ্জ", "gangachara", "গঙ্গাচড়া", "kaunia", "কাউনিয়া", "mithapukur", "মিঠাপুকুর", "pirgachha", "পীরগাছা", "pirganj rangpur", "taraganj", "তারাগঞ্জ"]],
  ["Mymensingh", ["bhaluka", "ভালুকা", "trishal", "ত্রিশাল", "fulbaria", "ফুলবাড়িয়া", "gaffargaon", "গফরগাঁও", "gauripur", "গৌরীপুর", "haluaghat", "হালুয়াঘাট", "ishwarganj", "ঈশ্বরগঞ্জ", "muktagachha", "মুক্তাগাছা", "nandail", "নান্দাইল", "phulpur", "ফুলপুর", "tarakanda", "তারাকান্দা"]],
  ["Bogura", ["adamdighi", "আদমদীঘি", "dhunat", "ধুনট", "dupchanchia", "দুপচাঁচিয়া", "gabtali bogura", "kahaloo", "কাহালু", "nandigram", "নন্দীগ্রাম", "sariakandi", "সারিয়াকান্দি", "shajahanpur", "শাজাহানপুর", "sherpur bogura", "shibganj bogura", "sonatala", "সোনাতলা"]],
  ["Jashore", ["abhaynagar", "অভয়নগর", "bagherpara", "বাঘারপাড়া", "chaugachha", "চৌগাছা", "jhikargachha", "ঝিকরগাছা", "keshabpur", "কেশবপুর", "manirampur", "মণিরামপুর", "sharsha", "শার্শা", "benapole", "বেনাপোল"]],
  ["Cox's Bazar", ["chakaria", "চকরিয়া", "চকরিয়া", "teknaf", "টেকনাফ", "ukhiya", "উখিয়া", "ramu", "রামু", "maheshkhali", "মহেশখালী", "pekua", "পেকুয়া", "kutubdia", "কুতুবদিয়া", "eidgaon", "ঈদগাঁও"]],
  ["Dinajpur", ["birampur", "বিরামপুর", "birganj", "বীরগঞ্জ", "biral", "বিরল", "bochaganj", "বোচাগঞ্জ", "chirirbandar", "চিরিরবন্দর", "fulbari dinajpur", "ghoraghat", "ঘোড়াঘাট", "hakimpur", "হাকিমপুর", "kaharole", "কাহারোল", "khansama", "খানসামা", "parbatipur", "পার্বতীপুর", "hili", "হিলি"]],
  ["Tangail", ["basail", "বাসাইল", "bhuapur", "ভুয়াপুর", "delduar", "দেলদুয়ার", "dhanbari", "ধনবাড়ী", "ghatail", "ঘাটাইল", "gopalpur", "গোপালপুর", "kalihati", "কালিহাতী", "madhupur", "মধুপুর", "mirzapur", "মির্জাপুর", "nagarpur", "নাগরপুর", "sakhipur", "সখিপুর"]],
  ["Narsingdi", ["belabo", "বেলাবো", "monohardi", "মনোহরদী", "palash", "পলাশ", "raipura", "রায়পুরা", "shibpur", "শিবপুর", "madhabdi", "মাধবদী"]],
  ["Brahmanbaria", ["akhaura", "আখাউড়া", "ashuganj", "আশুগঞ্জ", "bancharampur", "বাঞ্ছারামপুর", "bijoynagar", "বিজয়নগর", "kasba", "কসবা", "nabinagar", "নবীনগর", "nasirnagar", "নাসিরনগর", "sarail", "সরাইল"]],
  ["Noakhali", ["begumganj", "বেগমগঞ্জ", "chatkhil", "চাটখিল", "companiganj", "কোম্পানীগঞ্জ", "hatiya", "হাতিয়া", "kabirhat", "কবিরহাট", "senbagh", "সেনবাগ", "sonaimuri", "সোনাইমুড়ী", "subarnachar", "সুবর্ণচর", "maijdee", "মাইজদী", "chowmuhani", "চৌমুহনী"]],
  ["Feni", ["chhagalnaiya", "ছাগলনাইয়া", "daganbhuiyan", "দাগনভূঞা", "fulgazi", "ফুলগাজী", "parshuram", "পরশুরাম", "sonagazi", "সোনাগাজী"]],
  ["Chandpur", ["faridganj", "ফরিদগঞ্জ", "haimchar", "হাইমচর", "hajiganj", "হাজীগঞ্জ", "kachua chandpur", "matlab", "মতলব", "shahrasti", "শাহরাস্তি"]],
  ["Lakshmipur", ["kamalnagar", "কমলনগর", "raipur", "রায়পুর", "ramganj", "রামগঞ্জ", "ramgati", "রামগতি"]],
  ["Rangamati", ["baghaichhari", "বাঘাইছড়ি", "barkal", "বরকল", "kaptai", "কাপ্তাই", "juraichhari", "langadu", "লংগদু", "naniarchar", "rajasthali"]],
  ["Bandarban", ["alikadam", "আলীকদম", "lama", "লামা", "naikhongchhari", "নাইক্ষ্যংছড়ি", "rowangchhari", "ruma", "রুমা", "thanchi", "থানচি"]],
  ["Khagrachhari", ["dighinala", "দীঘিনালা", "lakshmichhari", "mahalchhari", "মহালছড়ি", "manikchhari", "মানিকছড়ি", "matiranga", "মাটিরাঙ্গা", "panchhari", "পানছড়ি", "ramgarh", "রামগড়"]],
  ["Faridpur", ["alfadanga", "আলফাডাঙ্গা", "bhanga", "ভাঙ্গা", "boalmari", "বোয়ালমারী", "charbhadrasan", "madhukhali", "মধুখালী", "nagarkanda", "নগরকান্দা", "sadarpur", "সদরপুর", "saltha", "সালথা"]],
  ["Gopalganj", ["kashiani", "কাশিয়ানী", "kotalipara", "কোটালীপাড়া", "muksudpur", "মুকসুদপুর", "tungipara", "টুঙ্গিপাড়া"]],
  ["Madaripur", ["kalkini", "কালকিনি", "rajoir", "রাজৈর", "shibchar", "শিবচর"]],
  ["Shariatpur", ["bhedarganj", "ভেদরগঞ্জ", "damudya", "ডামুড্যা", "gosairhat", "গোসাইরহাট", "naria", "নড়িয়া", "zajira", "জাজিরা"]],
  ["Rajbari", ["baliakandi", "বালিয়াকান্দি", "goalanda", "গোয়ালন্দ", "kalukhali", "কালুখালী", "pangsha", "পাংশা"]],
  ["Kishoreganj", ["austagram", "অষ্টগ্রাম", "bajitpur", "বাজিতপুর", "bhairab", "ভৈরব", "hossainpur", "হোসেনপুর", "itna", "ইটনা", "karimganj", "করিমগঞ্জ", "katiadi", "কটিয়াদী", "kuliarchar", "কুলিয়ারচর", "mithamain", "মিঠামইন", "nikli", "নিকলী", "pakundia", "পাকুন্দিয়া", "tarail", "তাড়াইল"]],
  ["Manikganj", ["daulatpur manikganj", "ghior", "ঘিওর", "harirampur", "হরিরামপুর", "saturia", "সাটুরিয়া", "shivalaya", "শিবালয়", "singair", "সিংগাইর"]],
  ["Munshiganj", ["gazaria", "গজারিয়া", "lohajang", "লৌহজং", "sirajdikhan", "সিরাজদিখান", "sreenagar", "শ্রীনগর", "tongibari", "টঙ্গীবাড়ি"]],
  ["Chapainawabganj", ["bholahat", "ভোলাহাট", "gomastapur", "গোমস্তাপুর", "nachole", "নাচোল", "shibganj chapai", "nawabganj"]],
  ["Naogaon", ["atrai", "আত্রাই", "badalgachhi", "বদলগাছী", "dhamoirhat", "ধামইরহাট", "manda", "মান্দা", "mahadebpur", "মহাদেবপুর", "niamatpur", "নিয়ামতপুর", "patnitala", "পত্নীতলা", "porsha", "পোরশা", "raninagar", "রাণীনগর", "sapahar", "সাপাহার"]],
  ["Natore", ["bagatipara", "বাগাতিপাড়া", "baraigram", "বড়াইগ্রাম", "gurudaspur", "গুরুদাসপুর", "lalpur", "লালপুর", "singra", "সিংড়া"]],
  ["Pabna", ["atgharia", "আটঘরিয়া", "bera", "বেড়া", "bhangura", "ভাঙ্গুড়া", "chatmohar", "চাটমোহর", "ishwardi", "ঈশ্বরদী", "santhia", "সাঁথিয়া", "sujanagar", "সুজানগর"]],
  ["Sirajganj", ["belkuchi", "বেলকুচি", "chauhali", "চৌহালী", "kamarkhanda", "কামারখন্দ", "kazipur", "কাজীপুর", "raiganj", "রায়গঞ্জ", "shahjadpur", "শাহজাদপুর", "tarash", "তাড়াশ", "ullapara", "উল্লাপাড়া"]],
  ["Joypurhat", ["akkelpur", "আক্কেলপুর", "kalai", "কালাই", "khetlal", "ক্ষেতলাল", "panchbibi", "পাঁচবিবি"]],
  ["Kushtia", ["bheramara", "ভেড়ামারা", "khoksa", "খোকসা", "kumarkhali", "কুমারখালী"]],
  ["Satkhira", ["assasuni", "আশাশুনি", "debhata", "দেবহাটা", "kalaroa", "কলারোয়া", "shyamnagar", "শ্যামনগর", "tala", "তালা"]],
  ["Bagerhat", ["chitalmari", "চিতলমারী", "fakirhat", "ফকিরহাট", "mollahat", "মোল্লাহাট", "mongla", "মোংলা", "morrelganj", "মোড়েলগঞ্জ", "rampal", "রামপাল", "sarankhola", "শরণখোলা"]],
  ["Jhenaidah", ["harinakunda", "হরিণাকুণ্ডু", "kotchandpur", "কোটচাঁদপুর", "maheshpur", "মহেশপুর", "shailkupa", "শৈলকূপা"]],
  ["Magura", ["shalikha", "শালিখা"]],
  ["Narail", ["kalia", "কালিয়া"]],
  ["Chuadanga", ["alamdanga", "আলমডাঙ্গা", "damurhuda", "দামুড়হুদা", "jibannagar", "জীবননগর"]],
  ["Meherpur", ["gangni", "গাংনী", "mujibnagar", "মুজিবনগর"]],
  ["Bhola", ["burhanuddin", "বোরহানউদ্দিন", "char fasson", "চরফ্যাশন", "daulatkhan", "দৌলতখান", "lalmohan", "লালমোহন", "manpura", "মনপুরা", "tazumuddin", "তজুমদ্দিন"]],
  ["Patuakhali", ["bauphal", "বাউফল", "dashmina", "দশমিনা", "dumki", "দুমকি", "galachipa", "গলাচিপা", "kalapara", "কলাপাড়া", "mirzaganj", "মির্জাগঞ্জ", "rangabali", "রাঙ্গাবালী", "kuakata", "কুয়াকাটা"]],
  ["Pirojpur", ["bhandaria", "ভান্ডারিয়া", "kawkhali", "কাউখালী", "mathbaria", "মঠবাড়িয়া", "nazirpur", "নাজিরপুর", "nesarabad", "নেছারাবাদ", "indurkani"]],
  ["Jhalokathi", ["kathalia", "কাঁঠালিয়া", "nalchity", "নলছিটি", "rajapur", "রাজাপুর"]],
  ["Barguna", ["amtali", "আমতলী", "bamna", "বামনা", "betagi", "বেতাগী", "patharghata", "পাথরঘাটা", "taltali", "তালতলী"]],
  ["Habiganj", ["ajmiriganj", "আজমিরীগঞ্জ", "bahubal", "বাহুবল", "baniachong", "বানিয়াচং", "chunarughat", "চুনারুঘাট", "lakhai", "লাখাই", "madhabpur", "মাধবপুর", "nabiganj", "নবীগঞ্জ", "shaistaganj", "শায়েস্তাগঞ্জ"]],
  ["Moulvibazar", ["barlekha", "বড়লেখা", "juri", "জুড়ী", "kamalganj", "কমলগঞ্জ", "kulaura", "কুলাউড়া", "rajnagar", "রাজনগর", "sreemangal", "শ্রীমঙ্গল"]],
  ["Sunamganj", ["bishwamvarpur", "chhatak", "ছাতক", "derai", "দিরাই", "dharampasha", "ধর্মপাশা", "dowarabazar", "দোয়ারাবাজার", "jagannathpur", "জগন্নাথপুর", "jamalganj", "জামালগঞ্জ", "sullah", "শাল্লা", "tahirpur", "তাহিরপুর"]],
  ["Jamalpur", ["baksiganj", "বকশীগঞ্জ", "dewanganj", "দেওয়ানগঞ্জ", "madarganj", "মাদারগঞ্জ", "melandaha", "মেলান্দহ", "sarishabari", "সরিষাবাড়ী"]],
  ["Netrokona", ["atpara", "আটপাড়া", "barhatta", "বারহাট্টা", "khaliajuri", "খালিয়াজুরী", "kalmakanda", "কলমাকান্দা", "kendua", "কেন্দুয়া", "madan", "মদন", "mohanganj", "মোহনগঞ্জ", "purbadhala", "পূর্বধলা"]],
  ["Sherpur", ["jhenaigati", "ঝিনাইগাতী", "nakla", "নকলা", "nalitabari", "নালিতাবাড়ী", "sreebardi", "শ্রীবরদী"]],
  ["Gaibandha", ["fulchhari", "ফুলছড়ি", "gobindaganj", "গোবিন্দগঞ্জ", "palashbari", "পলাশবাড়ী", "sadullapur", "সাদুল্লাপুর", "saghata", "সাঘাটা", "sundarganj", "সুন্দরগঞ্জ"]],
  ["Kurigram", ["bhurungamari", "ভুরুঙ্গামারী", "char rajibpur", "chilmari", "চিলমারী", "nagerswari", "নাগেশ্বরী", "rajarhat", "রাজারহাট", "raumari", "রৌমারী", "ulipur", "উলিপুর"]],
  ["Lalmonirhat", ["aditmari", "আদিতমারী", "hatibandha", "হাতীবান্ধা", "patgram", "পাটগ্রাম"]],
  ["Nilphamari", ["dimla", "ডিমলা", "domar", "ডোমার", "jaldhaka", "জলঢাকা", "saidpur", "সৈয়দপুর"]],
  ["Panchagarh", ["atwari", "আটোয়ারী", "boda", "বোদা", "debiganj", "দেবীগঞ্জ", "tetulia", "তেঁতুলিয়া"]],
  ["Thakurgaon", ["baliadangi", "বালিয়াডাঙ্গী", "haripur", "হরিপুর", "ranisankail", "রাণীশংকৈল"]],
];

// Official Bangladesh 4-digit postal code ranges → District
const POSTCODE_RANGES: [number, number, string][] = [
  [1000, 1399, "Dhaka"],
  [1400, 1499, "Narayanganj"],
  [1500, 1599, "Munshiganj"],
  [1600, 1699, "Narsingdi"],
  [1700, 1799, "Gazipur"],
  [1800, 1899, "Manikganj"],
  [1900, 1999, "Tangail"],
  [2000, 2099, "Jamalpur"],
  [2100, 2199, "Sherpur"],
  [2200, 2299, "Mymensingh"],
  [2300, 2399, "Kishoreganj"],
  [2400, 2499, "Netrokona"],
  [3000, 3099, "Sunamganj"],
  [3100, 3199, "Sylhet"],
  [3200, 3299, "Moulvibazar"],
  [3300, 3399, "Habiganj"],
  [3400, 3499, "Brahmanbaria"],
  [3500, 3599, "Cumilla"],
  [3600, 3699, "Chandpur"],
  [3700, 3799, "Lakshmipur"],
  [3800, 3899, "Noakhali"],
  [3900, 3999, "Feni"],
  [4000, 4399, "Chattogram"],
  [4400, 4499, "Khagrachhari"],
  [4500, 4599, "Rangamati"],
  [4600, 4699, "Bandarban"],
  [4700, 4799, "Cox's Bazar"],
  [5000, 5099, "Panchagarh"],
  [5100, 5199, "Thakurgaon"],
  [5200, 5299, "Dinajpur"],
  [5300, 5399, "Nilphamari"],
  [5400, 5499, "Rangpur"],
  [5500, 5599, "Lalmonirhat"],
  [5600, 5699, "Kurigram"],
  [5700, 5799, "Gaibandha"],
  [5800, 5899, "Bogura"],
  [5900, 5999, "Joypurhat"],
  [6000, 6299, "Rajshahi"],
  [6300, 6399, "Chapainawabganj"],
  [6400, 6499, "Natore"],
  [6500, 6599, "Naogaon"],
  [6600, 6699, "Pabna"],
  [6700, 6799, "Sirajganj"],
  [7000, 7099, "Kushtia"],
  [7100, 7199, "Meherpur"],
  [7200, 7299, "Chuadanga"],
  [7300, 7399, "Jhenaidah"],
  [7400, 7499, "Jashore"],
  [7500, 7599, "Narail"],
  [7600, 7699, "Magura"],
  [7700, 7799, "Rajbari"],
  [7800, 7899, "Faridpur"],
  [7900, 7999, "Madaripur"],
  [8000, 8099, "Shariatpur"],
  [8100, 8199, "Gopalganj"],
  [8200, 8299, "Barishal"],
  [8300, 8399, "Bhola"],
  [8400, 8499, "Jhalokathi"],
  [8500, 8599, "Pirojpur"],
  [8600, 8699, "Patuakhali"],
  [8700, 8799, "Barguna"],
  [9000, 9299, "Khulna"],
  [9300, 9399, "Bagerhat"],
  [9400, 9499, "Satkhira"],
];

function detectByPostcode(norm: string): string {
  // Match standalone 4-digit BD postal codes (avoid matching phone numbers or house numbers like "House 1200")
  const matches = norm.match(/(?:^|[\s,\-–—(:])([1-9]\d{3})(?=$|[\s,.)])/g);
  if (!matches) return "";
  // Prefer the last 4-digit code (postal codes appear near the end of addresses)
  for (let i = matches.length - 1; i >= 0; i--) {
    const code = Number(matches[i].replace(/\D/g, ""));
    if (code >= 1950 && code <= 2035) continue; // skip years like 2025/2026
    for (const [min, max, dist] of POSTCODE_RANGES) {
      if (code >= min && code <= max) return dist;
    }
  }
  return "";
}

function findBestMatch(norm: string, table: [string, string[]][]): string {
  let bestDistrict = "";
  let bestPos = -1;
  let bestLen = 0;

  for (const [district, keywords] of table) {
    for (const rawKw of keywords) {
      const kw = normalizeText(rawKw);
      if (!kw) continue;
      const idx = norm.lastIndexOf(kw);
      if (idx === -1) continue;
      // For short ASCII keywords (<= 4 chars like "ctg", "dhk", "gec", "boda", "lama"), require word boundaries
      if (/^[a-z0-9.]+$/.test(kw) && kw.length <= 4) {
        const before = idx > 0 ? norm[idx - 1] : " ";
        const after = idx + kw.length < norm.length ? norm[idx + kw.length] : " ";
        if (/[a-z0-9]/.test(before) || /[a-z0-9]/.test(after)) continue;
      }
      // Prefer matches appearing later in the address (BD addresses end with Thana, District),
      // breaking ties by longer keyword match.
      if (idx > bestPos || (idx === bestPos && kw.length > bestLen)) {
        bestPos = idx;
        bestLen = kw.length;
        bestDistrict = district;
      }
    }
  }
  return bestDistrict;
}

export function detectDistrict(address: string): string {
  const norm = normalizeText(address);
  if (!norm.trim()) return "";

  // 1. Explicit label priority: "District: Cox's Bazar" or "জেলা: কক্সবাজার"
  const labelMatch = norm.match(/(?:district|city|জেলা)\s*[:ঃ\-–—=]+\s*([^\n,]+)/);
  if (labelMatch?.[1]) {
    const seg = labelMatch[1].trim();
    const fromLabel = findBestMatch(seg, DISTRICT_EXACT_NAMES) || findBestMatch(seg, SUBAREA_ALIASES);
    if (fromLabel) return fromLabel;
  }

  // 2. Exact district name anywhere in the address (prefers last/most-specific mention)
  const exact = findBestMatch(norm, DISTRICT_EXACT_NAMES);
  if (exact) return exact;

  // 3. Official 4-digit Bangladesh postal code (e.g. Dhaka 1216, Chattogram 4000, Cox's Bazar 4740)
  const byZip = detectByPostcode(norm);
  if (byZip) return byZip;

  // 4. Upazila / Thana / Area / Landmark match (English & Bangla)
  return findBestMatch(norm, SUBAREA_ALIASES);
}
