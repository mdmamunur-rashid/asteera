const DISTRICT_ALIASES: [string, string[]][] = [
  ["Dhaka", ["dhaka", "ঢাকা", "dhk", "mirpur", "মিরপুর", "uttara", "uttora", "উত্তরা", "dhanmondi", "ধানমন্ডি", "gulshan", "গুলশান", "banani", "বনানী", "mohammadpur", "মোহাম্মদপুর", "badda", "বাড্ডা", "moghbazar", "মগবাজার", "khilkhet", "খিলক্ষেত", "nikunja", "নিকুঞ্জ", "bashundhara", "boshundhora", "বসুন্ধরা", "motijheel", "মতিঝিল", "jatrabari", "যাত্রাবাড়ী", "rampura", "রামপুরা", "banasree", "বনশ্রী", "aftabnagar", "tejgaon", "তেজগাঁও", "farmgate", "ফার্মগেট", "panthapath", "kalabagan", "lalbagh", "লালবাগ", "wari", "ওয়ারী", "demra", "ডেমরা", "shyamoli", "শ্যামলী", "adabor", "kafrul", "pallabi", "cantonment", "baridhara", "বারিধারা", "savar", "সাভার", "ashulia", "আশুলিয়া", "keraniganj", "কেরানীগঞ্জ", "dohar", "nawabganj", "basabo", "khilgaon", "খিলগাঁও", "mugda", "malibagh", "মালিবাগ", "eskaton", "elephant road", "new market", "azimpur", "hazaribagh", "kamrangirchar", "kollanpur", "kallyanpur", "kalyanpur", "কল্যাণপুর", "mohakhali", "মহাখালী", "kakrail", "shantinagar", "paltan", "পল্টন", "shahbagh", "lalmatia", "gabtoli", "গাবতলী", "bosila", "postogola", "shyampur", "saedabad", "sayedabad", "যাত্রাবাড়ী", "dholpur", "dohs", "gulistan", "চকবাজার", "chawkbazar"]],
  ["Chattogram", ["chattogram", "chittagong", "চট্টগ্রাম", "ctg", "fatikchhari", "fatikchari", "hathazari", "raozan", "rangunia", "patiya", "satkania", "lohagara", "banskhali", "anwara", "boalkhali", "chandanaish", "mirsharai", "sitakunda", "sandwip", "agrabad", "nasirabad", "halishahar", "pahartali", "patenga", "panchlaish", "kotwali"]],
  ["Gazipur", ["gazipur", "গাজীপুর", "tongi", "টঙ্গী", "joydebpur", "kaliakair", "kaliganj", "kapasia", "sreepur", "konabari", "board bazar"]],
  ["Narayanganj", ["narayanganj", "narayangonj", "নারায়ণগঞ্জ", "fatullah", "siddhirganj", "rupganj", "sonargaon", "araihazar", "bandar", "chasara", "chashara"]],
  ["Cumilla", ["cumilla", "comilla", "কুমিল্লা", "daudkandi", "chandina", "debidwar", "muradnagar", "laksam", "laksham", "chauddagram", "burichang", "barura", "homna", "meghna", "titas", "nangalkot"]],
  ["Sylhet", ["sylhet", "সিলেট", "beanibazar", "bishwanath", "compani", "fenchuganj", "golapganj", "gowainghat", "jaintiapur", "kanaighat", "zakiganj", "osmani nagar", "zindabazar", "amberkhana"]],
  ["Rajshahi", ["rajshahi", "রাজশাহী", "bagha", "bagmara", "charghat", "durgapur", "godagari", "mohanpur", "paba", "puthia", "tanore"]],
  ["Khulna", ["khulna", "খুলনা", "batiaghata", "dacope", "dumuria", "dighalia", "koyra", "paikgachha", "phultala", "rupsha", "terokhada", "sonadanga", "daulatpur"]],
  ["Barishal", ["barishal", "barisal", "বরিশাল", "agailjhara", "babuganj", "bakerganj", "banaripara", "gaurnadi", "hizla", "mehendiganj", "muladi", "wazirpur"]],
  ["Rangpur", ["rangpur", "রংপুর", "badarganj", "gangachara", "kaunia", "mithapukur", "pirgachha", "pirganj", "taraganj"]],
  ["Mymensingh", ["mymensingh", "ময়মনসিংহ", "ময়মনসিংহ", "bhaluka", "trishal", "fulbaria", "gaffargaon", "gauripur", "haluaghat", "ishwarganj", "muktagachha", "nandail", "phulpur", "tarakanda"]],
  ["Bogura", ["bogura", "bogra", "বগুড়া", "adamdighi", "dhunat", "dupchanchia", "gabtali", "kahaloo", "nandigram", "sariakandi", "shajahanpur", "sherpur", "shibganj", "sonatala"]],
  ["Jashore", ["jashore", "jessore", "যশোর", "abhaynagar", "bagherpara", "chaugachha", "jhikargachha", "keshabpur", "manirampur", "sharsha", "benapole"]],
  ["Cox's Bazar", ["cox's bazar", "coxs bazar", "coxsbazar", "cox bazar", "কক্সবাজার", "chakaria", "teknaf", "ukhiya", "ramu", "maheshkhali", "pekua", "kutubdia"]],
  ["Dinajpur", ["dinajpur", "দিনাজপুর", "birampur", "birganj", "biral", "bochaganj", "chirirbandar", "fulbari", "ghoraghat", "hakimpur", "kaharole", "khansama", "parbatipur"]],
  ["Tangail", ["tangail", "টাঙ্গাইল", "basail", "bhuapur", "delduar", "dhanbari", "ghatail", "gopalpur", "kalihati", "madhupur", "mirzapur", "nagarpur", "sakhipur"]],
  ["Narsingdi", ["narsingdi", "নরসিংদী", "belabo", "monohardi", "palash", "raipura", "shibpur", "madhabdi"]],
  ["Brahmanbaria", ["brahmanbaria", "ব্রাহ্মণবাড়িয়া", "b.baria", "akhaura", "ashuganj", "bancharampur", "bijoynagar", "kasba", "nabinagar", "nasirnagar", "sarail"]],
  ["Noakhali", ["noakhali", "নোয়াখালী", "begumganj", "chatkhil", "companiganj", "hatiya", "kabirhat", "senbagh", "sonaimuri", "subarnachar", "maijdee", "chowmuhani"]],
  ["Feni", ["feni", "ফেনী", "chhagalnaiya", "daganbhuiyan", "fulgazi", "parshuram", "sonagazi"]],
  ["Chandpur", ["chandpur", "চাঁদপুর", "faridganj", "haimchar", "hajiganj", "kachua", "matlab", "shahrasti"]],
  ["Lakshmipur", ["lakshmipur", "laxmipur", "লক্ষ্মীপুর", "kamalnagar", "raipur", "ramganj", "ramgati"]],
  ["Rangamati", ["rangamati", "baghaichhari", "barkal", "kaptai", "juraichhari", "langadu", "naniarchar", "rajasthali"]],
  ["Bandarban", ["bandarban", "alikadam", "lama", "naikhongchhari", "rowangchhari", "ruma", "thanchi"]],
  ["Khagrachhari", ["khagrachhari", "khagrachari", "dighinala", "lakshmichhari", "mahalchhari", "manikchhari", "matiranga", "panchhari", "ramgarh"]],
  ["Faridpur", ["faridpur", "alfadanga", "bhanga", "boalmari", "charbhadrasan", "madhukhali", "nagarkanda", "sadarpur", "saltha"]],
  ["Gopalganj", ["gopalganj", "kashiani", "kotalipara", "muksudpur", "tungipara"]],
  ["Madaripur", ["madaripur", "kalkini", "rajoir", "shibchar"]],
  ["Shariatpur", ["shariatpur", "bhedarganj", "damudya", "gosairhat", "naria", "zajira"]],
  ["Rajbari", ["rajbari", "baliakandi", "goalanda", "kalukhali", "pangsha"]],
  ["Kishoreganj", ["kishoreganj", "austagram", "bajitpur", "bhairab", "hossainpur", "itna", "karimganj", "katiadi", "kuliarchar", "mithamain", "nikli", "pakundia", "tarail"]],
  ["Manikganj", ["manikganj", "daulatpur", "ghior", "harirampur", "saturia", "shivalaya", "singair"]],
  ["Munshiganj", ["munshiganj", "gazaria", "lohajang", "sirajdikhan", "sreenagar", "tongibari"]],
  ["Chapainawabganj", ["chapainawabganj", "chapai nawabganj", "chapai", "nawabganj", "bholahat", "gomastapur", "nachole", "shibganj"]],
  ["Naogaon", ["naogaon", "atrai", "badalgachhi", "dhamoirhat", "manda", "mahadebpur", "niamatpur", "patnitala", "porsha", "raninagar", "sapahar"]],
  ["Natore", ["natore", "bagatipara", "baraigram", "gurudaspur", "lalpur", "singra"]],
  ["Pabna", ["pabna", "atgharia", "bera", "bhangura", "chatmohar", "faridpur", "ishwardi", "santhia", "sujanagar"]],
  ["Sirajganj", ["sirajganj", "belkuchi", "chauhali", "kamarkhanda", "kazipur", "raiganj", "shahjadpur", "tarash", "ullapara"]],
  ["Joypurhat", ["joypurhat", "akkelpur", "kalai", "khetlal", "panchbibi"]],
  ["Kushtia", ["kushtia", "bheramara", "daulatpur", "khoksa", "kumarkhali", "mirpur"]],
  ["Satkhira", ["satkhira", "assasuni", "debhata", "kalaroa", "kaliganj", "shyamnagar", "tala"]],
  ["Bagerhat", ["bagerhat", "chitalmari", "fakirhat", "kachua", "mollahat", "mongla", "morrelganj", "rampal", "sarankhola"]],
  ["Jhenaidah", ["jhenaidah", "harinakunda", "kaliganj", "kotchandpur", "maheshpur", "shailkupa"]],
  ["Magura", ["magura", "mohammadpur", "shalikha", "sreepur"]],
  ["Narail", ["narail", "kalia", "lohagara"]],
  ["Chuadanga", ["chuadanga", "alamdanga", "damurhuda", "jibannagar"]],
  ["Meherpur", ["meherpur", "gangni", "mujibnagar"]],
  ["Bhola", ["bhola", "burhanuddin", "char fasson", "daulatkhan", "lalmohan", "manpura", "tazumuddin"]],
  ["Patuakhali", ["patuakhali", "bauphal", "dashmina", "dumki", "galachipa", "kalapara", "mirzaganj", "rangabali"]],
  ["Pirojpur", ["pirojpur", "bhandaria", "kawkhali", "mathbaria", "nazirpur", "nesarabad", "indurkani"]],
  ["Jhalokathi", ["jhalokathi", "jhalokati", "kathalia", "nalchity", "rajapur"]],
  ["Barguna", ["barguna", "amtali", "bamna", "betagi", "patharghata", "taltali"]],
  ["Habiganj", ["habiganj", "ajmiriganj", "bahubal", "baniachong", "chunarughat", "lakhai", "madhabpur", "nabiganj"]],
  ["Moulvibazar", ["moulvibazar", "maulvibazar", "barlekha", "juri", "kamalganj", "kulaura", "rajnagar", "sreemangal"]],
  ["Sunamganj", ["sunamganj", "bishwamvarpur", "chhatak", "derai", "dharampasha", "dowarabazar", "jagannathpur", "jamalganj", "sullah", "tahirpur"]],
  ["Jamalpur", ["jamalpur", "baksiganj", "dewanganj", "islampur", "madarganj", "melandaha", "sarishabari"]],
  ["Netrokona", ["netrokona", "netrakona", "atpara", "barhatta", "durgapur", "khaliajuri", "kalmakanda", "kendua", "madan", "mohanganj", "purbadhala"]],
  ["Sherpur", ["sherpur", "jhenaigati", "nakla", "nalitabari", "sreebardi"]],
  ["Gaibandha", ["gaibandha", "fulchhari", "gobindaganj", "palashbari", "sadullapur", "saghata", "sundarganj"]],
  ["Kurigram", ["kurigram", "bhurungamari", "char rajibpur", "chilmari", "phulbari", "nagerswari", "rajarhat", "raumari", "ulipur"]],
  ["Lalmonirhat", ["lalmonirhat", "aditmari", "hatibandha", "kaliganj", "patgram"]],
  ["Nilphamari", ["nilphamari", "dimla", "domar", "jaldhaka", "kishoreganj", "saidpur"]],
  ["Panchagarh", ["panchagarh", "atwari", "boda", "debiganj", "tetulia"]],
  ["Thakurgaon", ["thakurgaon", "baliadangi", "haripur", "pirganj", "ranisankail"]],
];

export function detectDistrict(address: string): string {
  const lower = address.toLowerCase();
  if (!lower.trim()) return "";
  // Check exact district names first so "Chattogram" beats sub-areas, and "Dhaka" is checked accurately
  for (const [district] of DISTRICT_ALIASES) {
    if (lower.includes(district.toLowerCase())) return district;
  }
  for (const [district, aliases] of DISTRICT_ALIASES) {
    for (const kw of aliases) {
      if (lower.includes(kw)) return district;
    }
  }
  return "";
}
