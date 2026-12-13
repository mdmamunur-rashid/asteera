const DISTRICT_ALIASES: [string, string[]][] = [
  ["Dhaka", ["dhaka", "mirpur", "uttara", "dhanmondi", "gulshan", "banani", "mohammadpur", "badda", "moghbazar", "khilkhet", "bashundhara", "motijheel", "jatrabari", "rampura", "banasree", "aftabnagar", "tejgaon", "farmgate", "panthapath", "kalabagan", "lalbagh", "wari", "demra", "shyamoli", "adabor", "kafrul", "pallabi", "cantonment", "baridhara", "nikunja", "savar", "ashulia", "keraniganj", "dohar", "nawabganj", "basabo", "khilgaon", "mugda", "malibagh", "eskaton", "elephant road", "new market", "azimpur", "hazaribagh", "kamrangirchar"]],
  ["Chattogram", ["chattogram", "chittagong", "ctg", "fatikchhari", "fatikchari", "hathazari", "raozan", "rangunia", "patiya", "satkania", "lohagara", "banskhali", "anwara", "boalkhali", "chandanaish", "mirsharai", "sitakunda", "sandwip", "agrabad", "nasirabad", "halishahar", "pahartali", "patenga", "panchlaish", "kotwali"]],
  ["Gazipur", ["gazipur", "tongi", "joydebpur", "kaliakair", "kaliganj", "kapasia", "sreepur", "konabari", "board bazar"]],
  ["Narayanganj", ["narayanganj", "narayangonj", "fatullah", "siddhirganj", "rupganj", "sonargaon", "araihazar", "bandar", "chasara"]],
  ["Cumilla", ["cumilla", "comilla", "daudkandi", "chandina", "debidwar", "muradnagar", "laksam", "laksham", "chauddagram", "burichang", "barura", "homna", "meghna", "titas", "nangalkot"]],
  ["Sylhet", ["sylhet", "beanibazar", "bishwanath", "compani", "fenchuganj", "golapganj", "gowainghat", "jaintiapur", "kanaighat", "zakiganj", "osmani nagar", "zindabazar", "amberkhana"]],
  ["Rajshahi", ["rajshahi", "bagha", "bagmara", "charghat", "durgapur", "godagari", "mohanpur", "paba", "puthia", "tanore"]],
  ["Khulna", ["khulna", "batiaghata", "dacope", "dumuria", "dighalia", "koyra", "paikgachha", "phultala", "rupsha", "terokhada", "sonadanga", "daulatpur"]],
  ["Barishal", ["barishal", "barisal", "agailjhara", "babuganj", "bakerganj", "banaripara", "gaurnadi", "hizla", "mehendiganj", "muladi", "wazirpur"]],
  ["Rangpur", ["rangpur", "badarganj", "gangachara", "kaunia", "mithapukur", "pirgachha", "pirganj", "taraganj"]],
  ["Mymensingh", ["mymensingh", "bhaluka", "trishal", "fulbaria", "gaffargaon", "gauripur", "haluaghat", "ishwarganj", "muktagachha", "nandail", "phulpur", "tarakanda"]],
  ["Bogura", ["bogura", "bogra", "adamdighi", "dhunat", "dupchanchia", "gabtali", "kahaloo", "nandigram", "sariakandi", "shajahanpur", "sherpur", "shibganj", "sonatala"]],
  ["Jashore", ["jashore", "jessore", "abhaynagar", "bagherpara", "chaugachha", "jhikargachha", "keshabpur", "manirampur", "sharsha", "benapole"]],
  ["Cox's Bazar", ["cox's bazar", "coxs bazar", "coxsbazar", "cox bazar", "chakaria", "teknaf", "ukhiya", "ramu", "maheshkhali", "pekua", "kutubdia"]],
  ["Dinajpur", ["dinajpur", "birampur", "birganj", "biral", "bochaganj", "chirirbandar", "fulbari", "ghoraghat", "hakimpur", "kaharole", "khansama", "nawabganj", "parbatipur"]],
  ["Tangail", ["tangail", "basail", "bhuapur", "delduar", "dhanbari", "ghatail", "gopalpur", "kalihati", "madhupur", "mirzapur", "nagarpur", "sakhipur"]],
  ["Narsingdi", ["narsingdi", "belabo", "monohardi", "palash", "raipura", "shibpur", "madhabdi"]],
  ["Brahmanbaria", ["brahmanbaria", "b.baria", "akhaura", "ashuganj", "bancharampur", "bijoynagar", "kasba", "nabinagar", "nasirnagar", "sarail"]],
  ["Noakhali", ["noakhali", "begumganj", "chatkhil", "companiganj", "hatiya", "kabirhat", "senbagh", "sonaimuri", "subarnachar", "maijdee", "chowmuhani"]],
  ["Feni", ["feni", "chhagalnaiya", "daganbhuiyan", "fulgazi", "parshuram", "sonagazi"]],
  ["Chandpur", ["chandpur", "faridganj", "haimchar", "hajiganj", "kachua", "matlab", "shahrasti"]],
  ["Lakshmipur", ["lakshmipur", "laxmipur", "kamalnagar", "raipur", "ramganj", "ramgati"]],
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
