// World clock and time zone converter.
//
// Everything here is derived from Intl: there is no time zone data file and
// no network. The offset of a zone at an instant comes from formatting that
// instant in the zone and reading the parts back; a wall-clock time in a zone
// is turned into an instant by trying the offsets in force around it.
//
// The city data lives in this file (not a separate module) on purpose: the
// service worker pre-caches tool.js, so the tool opens offline even if it was
// never opened while online.

import { h, field, select, segmented, icon, clear, copyButton } from '../../assets/js/ui.js';

const LANGS = ['en', 'ja', 'zh', 'es', 'fr', 'de', 'pt', 'ko', 'ar', 'hi'];

// id|IANA zone|country|en|ja|zh|es|fr|de|pt|ko|ar|hi — ordered west to east.
// Between them the cities cover every inhabited UTC offset, including the
// half-hour and 45-minute ones.
const CITY_ROWS = `
pago-pago|Pacific/Pago_Pago|AS|Pago Pago|パゴパゴ|帕果帕果|Pago Pago|Pago Pago|Pago Pago|Pago Pago|파고파고|باغو باغو|पागो पागो
honolulu|Pacific/Honolulu|US|Honolulu|ホノルル|檀香山|Honolulu|Honolulu|Honolulu|Honolulu|호놀룰루|هونولولو|होनोलूलू
marquesas|Pacific/Marquesas|PF|Marquesas Islands|マルキーズ諸島|马克萨斯群岛|Islas Marquesas|Îles Marquises|Marquesas-Inseln|Ilhas Marquesas|마르키즈 제도|جزر ماركيساس|मार्केसस द्वीप
anchorage|America/Anchorage|US|Anchorage|アンカレッジ|安克雷奇|Anchorage|Anchorage|Anchorage|Anchorage|앵커리지|أنكوريج|एंकरेज
los-angeles|America/Los_Angeles|US|Los Angeles|ロサンゼルス|洛杉矶|Los Ángeles|Los Angeles|Los Angeles|Los Angeles|로스앤젤레스|لوس أنجلوس|लॉस एंजिल्स
san-francisco|America/Los_Angeles|US|San Francisco|サンフランシスコ|旧金山|San Francisco|San Francisco|San Francisco|São Francisco|샌프란시스코|سان فرانسيسكو|सैन फ़्रांसिस्को
vancouver|America/Vancouver|CA|Vancouver|バンクーバー|温哥华|Vancouver|Vancouver|Vancouver|Vancouver|밴쿠버|فانكوفر|वैंकूवर
denver|America/Denver|US|Denver|デンバー|丹佛|Denver|Denver|Denver|Denver|덴버|دنفر|डेनवर
phoenix|America/Phoenix|US|Phoenix|フェニックス|菲尼克斯|Phoenix|Phoenix|Phoenix|Phoenix|피닉스|فينيكس|फ़ीनिक्स
chicago|America/Chicago|US|Chicago|シカゴ|芝加哥|Chicago|Chicago|Chicago|Chicago|시카고|شيكاغو|शिकागो
mexico-city|America/Mexico_City|MX|Mexico City|メキシコシティ|墨西哥城|Ciudad de México|Mexico|Mexiko-Stadt|Cidade do México|멕시코시티|مكسيكو سيتي|मेक्सिको सिटी
new-york|America/New_York|US|New York|ニューヨーク|纽约|Nueva York|New York|New York|Nova York|뉴욕|نيويورك|न्यूयॉर्क
toronto|America/Toronto|CA|Toronto|トロント|多伦多|Toronto|Toronto|Toronto|Toronto|토론토|تورونتو|टोरंटो
bogota|America/Bogota|CO|Bogotá|ボゴタ|波哥大|Bogotá|Bogota|Bogotá|Bogotá|보고타|بوغوتا|बोगोटा
lima|America/Lima|PE|Lima|リマ|利马|Lima|Lima|Lima|Lima|리마|ليما|लीमा
havana|America/Havana|CU|Havana|ハバナ|哈瓦那|La Habana|La Havane|Havanna|Havana|아바나|هافانا|हवाना
caracas|America/Caracas|VE|Caracas|カラカス|加拉加斯|Caracas|Caracas|Caracas|Caracas|카라카스|كاراكاس|काराकास
santiago|America/Santiago|CL|Santiago|サンティアゴ|圣地亚哥|Santiago de Chile|Santiago|Santiago de Chile|Santiago|산티아고|سانتياغو|सैंटियागो
la-paz|America/La_Paz|BO|La Paz|ラパス|拉巴斯|La Paz|La Paz|La Paz|La Paz|라파스|لاباز|ला पाज़
halifax|America/Halifax|CA|Halifax|ハリファックス|哈利法克斯|Halifax|Halifax|Halifax|Halifax|핼리팩스|هاليفاكس|हैलिफ़ैक्स
st-johns|America/St_Johns|CA|St. John’s|セントジョンズ|圣约翰斯|San Juan de Terranova|Saint-Jean de Terre-Neuve|St. John’s|St. John’s|세인트존스|سانت جونز|सेंट जॉन्स
sao-paulo|America/Sao_Paulo|BR|São Paulo|サンパウロ|圣保罗|São Paulo|São Paulo|São Paulo|São Paulo|상파울루|ساو باولو|साओ पाउलो
rio|America/Sao_Paulo|BR|Rio de Janeiro|リオデジャネイロ|里约热内卢|Río de Janeiro|Rio de Janeiro|Rio de Janeiro|Rio de Janeiro|리우데자네이루|ريو دي جانيرو|रियो डी जनेरियो
buenos-aires|America/Argentina/Buenos_Aires|AR|Buenos Aires|ブエノスアイレス|布宜诺斯艾利斯|Buenos Aires|Buenos Aires|Buenos Aires|Buenos Aires|부에노스아이레스|بوينس آيرس|ब्यूनस आयर्स
nuuk|America/Nuuk|GL|Nuuk|ヌーク|努克|Nuuk|Nuuk|Nuuk|Nuuk|누크|نوك|नूक
azores|Atlantic/Azores|PT|Azores|アゾレス諸島|亚速尔群岛|Azores|Açores|Azoren|Açores|아조레스 제도|جزر الأزور|अज़ोरेस
praia|Atlantic/Cape_Verde|CV|Praia|プライア|普拉亚|Praia|Praia|Praia|Praia|프라이아|برايا|प्राया
utc|UTC||UTC|UTC|UTC|UTC|UTC|UTC|UTC|UTC|UTC|UTC
london|Europe/London|GB|London|ロンドン|伦敦|Londres|Londres|London|Londres|런던|لندن|लंदन
dublin|Europe/Dublin|IE|Dublin|ダブリン|都柏林|Dublín|Dublin|Dublin|Dublin|더블린|دبلن|डबलिन
lisbon|Europe/Lisbon|PT|Lisbon|リスボン|里斯本|Lisboa|Lisbonne|Lissabon|Lisboa|리스본|لشبونة|लिस्बन
reykjavik|Atlantic/Reykjavik|IS|Reykjavík|レイキャビク|雷克雅未克|Reikiavik|Reykjavik|Reykjavík|Reykjavik|레이캬비크|ريكيافيك|रेक्याविक
accra|Africa/Accra|GH|Accra|アクラ|阿克拉|Acra|Accra|Accra|Acra|아크라|أكرا|अक्रा
casablanca|Africa/Casablanca|MA|Casablanca|カサブランカ|卡萨布兰卡|Casablanca|Casablanca|Casablanca|Casablanca|카사블랑카|الدار البيضاء|कैसाब्लांका
paris|Europe/Paris|FR|Paris|パリ|巴黎|París|Paris|Paris|Paris|파리|باريس|पेरिस
berlin|Europe/Berlin|DE|Berlin|ベルリン|柏林|Berlín|Berlin|Berlin|Berlim|베를린|برلين|बर्लिन
madrid|Europe/Madrid|ES|Madrid|マドリード|马德里|Madrid|Madrid|Madrid|Madri|마드리드|مدريد|मैड्रिड
rome|Europe/Rome|IT|Rome|ローマ|罗马|Roma|Rome|Rom|Roma|로마|روما|रोम
amsterdam|Europe/Amsterdam|NL|Amsterdam|アムステルダム|阿姆斯特丹|Ámsterdam|Amsterdam|Amsterdam|Amsterdã|암스테르담|أمستردام|एम्स्टर्डम
zurich|Europe/Zurich|CH|Zurich|チューリッヒ|苏黎世|Zúrich|Zurich|Zürich|Zurique|취리히|زيورخ|ज़्यूरिख़
stockholm|Europe/Stockholm|SE|Stockholm|ストックホルム|斯德哥尔摩|Estocolmo|Stockholm|Stockholm|Estocolmo|스톡홀름|ستوكهولم|स्टॉकहोम
warsaw|Europe/Warsaw|PL|Warsaw|ワルシャワ|华沙|Varsovia|Varsovie|Warschau|Varsóvia|바르샤바|وارسو|वारसॉ
lagos|Africa/Lagos|NG|Lagos|ラゴス|拉各斯|Lagos|Lagos|Lagos|Lagos|라고스|لاغوس|लागोस
athens|Europe/Athens|GR|Athens|アテネ|雅典|Atenas|Athènes|Athen|Atenas|아테네|أثينا|एथेंस
helsinki|Europe/Helsinki|FI|Helsinki|ヘルシンキ|赫尔辛基|Helsinki|Helsinki|Helsinki|Helsinque|헬싱키|هلسنكي|हेलसिंकी
kyiv|Europe/Kyiv|UA|Kyiv|キーウ|基辅|Kiev|Kiev|Kiew|Kiev|키이우|كييف|कीव
cairo|Africa/Cairo|EG|Cairo|カイロ|开罗|El Cairo|Le Caire|Kairo|Cairo|카이로|القاهرة|काहिरा
johannesburg|Africa/Johannesburg|ZA|Johannesburg|ヨハネスブルグ|约翰内斯堡|Johannesburgo|Johannesburg|Johannesburg|Joanesburgo|요하네스버그|جوهانسبرغ|जोहान्सबर्ग
tel-aviv|Asia/Jerusalem|IL|Tel Aviv|テルアビブ|特拉维夫|Tel Aviv|Tel-Aviv|Tel Aviv|Tel Aviv|텔아비브|تل أبيب|तेल अवीव
moscow|Europe/Moscow|RU|Moscow|モスクワ|莫斯科|Moscú|Moscou|Moskau|Moscou|모스크바|موسكو|मॉस्को
istanbul|Europe/Istanbul|TR|Istanbul|イスタンブール|伊斯坦布尔|Estambul|Istanbul|Istanbul|Istambul|이스탄불|إسطنبول|इस्तांबुल
riyadh|Asia/Riyadh|SA|Riyadh|リヤド|利雅得|Riad|Riyad|Riad|Riade|리야드|الرياض|रियाद
nairobi|Africa/Nairobi|KE|Nairobi|ナイロビ|内罗毕|Nairobi|Nairobi|Nairobi|Nairóbi|나이로비|نيروبي|नैरोबी
baghdad|Asia/Baghdad|IQ|Baghdad|バグダッド|巴格达|Bagdad|Bagdad|Bagdad|Bagdá|바그다드|بغداد|बग़दाद
addis-ababa|Africa/Addis_Ababa|ET|Addis Ababa|アディスアベバ|亚的斯亚贝巴|Adís Abeba|Addis-Abeba|Addis Abeba|Adis Abeba|아디스아바바|أديس أبابا|अदीस अबाबा
doha|Asia/Qatar|QA|Doha|ドーハ|多哈|Doha|Doha|Doha|Doha|도하|الدوحة|दोहा
tehran|Asia/Tehran|IR|Tehran|テヘラン|德黑兰|Teherán|Téhéran|Teheran|Teerã|테헤란|طهران|तेहरान
dubai|Asia/Dubai|AE|Dubai|ドバイ|迪拜|Dubái|Dubaï|Dubai|Dubai|두바이|دبي|दुबई
baku|Asia/Baku|AZ|Baku|バクー|巴库|Bakú|Bakou|Baku|Baku|바쿠|باكو|बाकू
kabul|Asia/Kabul|AF|Kabul|カブール|喀布尔|Kabul|Kaboul|Kabul|Cabul|카불|كابل|काबुल
karachi|Asia/Karachi|PK|Karachi|カラチ|卡拉奇|Karachi|Karachi|Karatschi|Karachi|카라치|كراتشي|कराची
tashkent|Asia/Tashkent|UZ|Tashkent|タシケント|塔什干|Taskent|Tachkent|Taschkent|Tashkent|타슈켄트|طشقند|ताशकंद
almaty|Asia/Almaty|KZ|Almaty|アルマトイ|阿拉木图|Almaty|Almaty|Almaty|Almaty|알마티|ألماتي|अल्माटी
delhi|Asia/Kolkata|IN|Delhi|デリー|德里|Delhi|Delhi|Delhi|Délhi|델리|دلهي|दिल्ली
mumbai|Asia/Kolkata|IN|Mumbai|ムンバイ|孟买|Bombay|Mumbai|Mumbai|Mumbai|뭄바이|مومباي|मुंबई
kolkata|Asia/Kolkata|IN|Kolkata|コルカタ|加尔各答|Calcuta|Calcutta|Kalkutta|Calcutá|콜카타|كولكاتا|कोलकाता
bengaluru|Asia/Kolkata|IN|Bengaluru|ベンガルール|班加罗尔|Bangalore|Bangalore|Bengaluru|Bangalore|벵갈루루|بنغالور|बेंगलुरु
colombo|Asia/Colombo|LK|Colombo|コロンボ|科伦坡|Colombo|Colombo|Colombo|Colombo|콜롬보|كولومبو|कोलंबो
kathmandu|Asia/Kathmandu|NP|Kathmandu|カトマンズ|加德满都|Katmandú|Katmandou|Kathmandu|Katmandu|카트만두|كاتماندو|काठमांडू
dhaka|Asia/Dhaka|BD|Dhaka|ダッカ|达卡|Daca|Dacca|Dhaka|Daca|다카|دكا|ढाका
yangon|Asia/Yangon|MM|Yangon|ヤンゴン|仰光|Rangún|Rangoun|Rangun|Yangon|양곤|يانغون|यांगून
bangkok|Asia/Bangkok|TH|Bangkok|バンコク|曼谷|Bangkok|Bangkok|Bangkok|Bangkok|방콕|بانكوك|बैंकॉक
jakarta|Asia/Jakarta|ID|Jakarta|ジャカルタ|雅加达|Yakarta|Jakarta|Jakarta|Jacarta|자카르타|جاكرتا|जकार्ता
ho-chi-minh|Asia/Ho_Chi_Minh|VN|Ho Chi Minh City|ホーチミン|胡志明市|Ciudad Ho Chi Minh|Hô Chi Minh-Ville|Ho-Chi-Minh-Stadt|Cidade de Ho Chi Minh|호찌민|مدينة هو تشي منه|हो ची मिन्ह सिटी
hanoi|Asia/Bangkok|VN|Hanoi|ハノイ|河内|Hanói|Hanoï|Hanoi|Hanói|하노이|هانوي|हनोई
beijing|Asia/Shanghai|CN|Beijing|北京|北京|Pekín|Pékin|Peking|Pequim|베이징|بكين|बीजिंग
shanghai|Asia/Shanghai|CN|Shanghai|上海|上海|Shanghái|Shanghai|Shanghai|Xangai|상하이|شنغهاي|शंघाई
hong-kong|Asia/Hong_Kong|HK|Hong Kong|香港|香港|Hong Kong|Hong Kong|Hongkong|Hong Kong|홍콩|هونغ كونغ|हांगकांग
singapore|Asia/Singapore|SG|Singapore|シンガポール|新加坡|Singapur|Singapour|Singapur|Singapura|싱가포르|سنغافورة|सिंगापुर
taipei|Asia/Taipei|TW|Taipei|台北|台北|Taipéi|Taipei|Taipeh|Taipei|타이베이|تايبيه|ताइपे
manila|Asia/Manila|PH|Manila|マニラ|马尼拉|Manila|Manille|Manila|Manila|마닐라|مانيلا|मनीला
kuala-lumpur|Asia/Kuala_Lumpur|MY|Kuala Lumpur|クアラルンプール|吉隆坡|Kuala Lumpur|Kuala Lumpur|Kuala Lumpur|Kuala Lumpur|쿠알라룸푸르|كوالالمبور|कुआलालंपुर
perth|Australia/Perth|AU|Perth|パース|珀斯|Perth|Perth|Perth|Perth|퍼스|بيرث|पर्थ
eucla|Australia/Eucla|AU|Eucla|ユークラ|尤克拉|Eucla|Eucla|Eucla|Eucla|유클라|يوكلا|यूक्ला
tokyo|Asia/Tokyo|JP|Tokyo|東京|东京|Tokio|Tokyo|Tokio|Tóquio|도쿄|طوكيو|टोक्यो
seoul|Asia/Seoul|KR|Seoul|ソウル|首尔|Seúl|Séoul|Seoul|Seul|서울|سول|सियोल
adelaide|Australia/Adelaide|AU|Adelaide|アデレード|阿德莱德|Adelaida|Adélaïde|Adelaide|Adelaide|애들레이드|أديلايد|एडिलेड
darwin|Australia/Darwin|AU|Darwin|ダーウィン|达尔文|Darwin|Darwin|Darwin|Darwin|다윈|داروين|डार्विन
sydney|Australia/Sydney|AU|Sydney|シドニー|悉尼|Sídney|Sydney|Sydney|Sydney|시드니|سيدني|सिडनी
melbourne|Australia/Melbourne|AU|Melbourne|メルボルン|墨尔本|Melbourne|Melbourne|Melbourne|Melbourne|멜버른|ملبورن|मेलबर्न
brisbane|Australia/Brisbane|AU|Brisbane|ブリスベン|布里斯班|Brisbane|Brisbane|Brisbane|Brisbane|브리즈번|بريزبان|ब्रिस्बेन
lord-howe|Australia/Lord_Howe|AU|Lord Howe Island|ロード・ハウ島|豪勋爵岛|Isla de Lord Howe|Île Lord Howe|Lord-Howe-Insel|Ilha de Lord Howe|로드하우섬|جزيرة لورد هاو|लॉर्ड होवे द्वीप
noumea|Pacific/Noumea|NC|Nouméa|ヌメア|努美阿|Numea|Nouméa|Nouméa|Nouméa|누메아|نوميا|नूमिया
auckland|Pacific/Auckland|NZ|Auckland|オークランド|奥克兰|Auckland|Auckland|Auckland|Auckland|오클랜드|أوكلاند|ऑकलैंड
suva|Pacific/Fiji|FJ|Suva|スバ|苏瓦|Suva|Suva|Suva|Suva|수바|سوفا|सुवा
chatham|Pacific/Chatham|NZ|Chatham Islands|チャタム諸島|查塔姆群岛|Islas Chatham|Îles Chatham|Chathaminseln|Ilhas Chatham|채텀 제도|جزر تشاتام|चैथम द्वीप
nukualofa|Pacific/Tongatapu|TO|Nukuʻalofa|ヌクアロファ|努库阿洛法|Nukualofa|Nuku’alofa|Nukuʻalofa|Nuku’alofa|누쿠알로파|نوكو ألوفا|नुकुअलोफ़ा
apia|Pacific/Apia|WS|Apia|アピア|阿皮亚|Apia|Apia|Apia|Apia|아피아|أبيا|आपिया
kiritimati|Pacific/Kiritimati|KI|Kiritimati|キリスィマスィ島|基里蒂马蒂岛|Kiritimati|Kiritimati|Kiritimati|Kiritimati|키리티마티|كيريتيماتي|किरीतिमाती
`;

export const CITIES = CITY_ROWS.trim()
  .split('\n')
  .map((row) => {
    const [id, zone, country, ...names] = row.split('|');
    return { id, zone, country, names: Object.fromEntries(LANGS.map((lang, i) => [lang, names[i]])) };
  });

const CITY_BY_ID = new Map(CITIES.map((city) => [city.id, city]));

// Other things people type when they look for a place: older names, kana
// readings for names written in kanji, the region a remote zone belongs to.
const ALSO = {
  utc: 'gmt greenwich zulu グリニッジ 格林尼治 그리니치 غرينتش ग्रीनविच',
  'new-york': 'nyc manhattan',
  'san-francisco': 'silicon valley シリコンバレー 硅谷 실리콘밸리',
  'mexico-city': 'cdmx',
  honolulu: 'hawaii ハワイ 夏威夷 hawai hawaï 하와이 هاواي हवाई',
  anchorage: 'alaska アラスカ 阿拉斯加 알래스카 ألاسكا अलास्का',
  phoenix: 'arizona 凤凰城',
  'st-johns': 'newfoundland ニューファンドランド 纽芬兰 terranova terre-neuve neufundland terra nova 뉴펀들랜드 نيوفاوندلاند न्यूफ़ाउंडलैंड',
  nuuk: 'godthab',
  azores: 'ponta delgada',
  tokyo: 'とうきょう',
  beijing: 'peking ぺきん',
  shanghai: 'しゃんはい',
  'hong-kong': 'ほんこん hongkong',
  taipei: 'たいぺい 臺北',
  delhi: 'new delhi ニューデリー 新德里 nueva delhi neu-delhi nova delhi 뉴델리 نيودلهي नई दिल्ली',
  mumbai: 'bombay ボンベイ बंबई',
  kolkata: 'calcutta カルカッタ कलकत्ता',
  bengaluru: 'bangalore バンガロール 방갈로르 बैंगलोर',
  kyiv: 'kiev キエフ 키예프',
  yangon: 'rangoon ラングーン',
  'ho-chi-minh': 'saigon サイゴン 西贡 사이공 hcmc',
  dubai: 'abu dhabi アブダビ 阿布扎比 아부다비 أبوظبي अबू धाबी',
  seoul: 'سيول',
  kiritimati: 'christmas island line islands クリスマス島 圣诞岛',
};

// Short names for countries that Intl's display names spell out in full.
const COUNTRY_ALSO = { US: 'usa america', GB: 'uk britain england', AE: 'uae', KR: 'korea', RU: 'russia', CN: 'prc' };

// English country names for browsers without Intl.DisplayNames (before 2021),
// so that typing a country still finds its cities there. Only searched, and
// shown in the English interface; other languages show no country rather
// than an English one.
const COUNTRY_EN = Object.fromEntries(
  `AS:American Samoa|US:United States|PF:French Polynesia|CA:Canada|MX:Mexico|CO:Colombia|PE:Peru|CU:Cuba|VE:Venezuela|CL:Chile|BO:Bolivia|BR:Brazil|AR:Argentina|GL:Greenland|PT:Portugal|CV:Cape Verde|GB:United Kingdom|IE:Ireland|IS:Iceland|GH:Ghana|MA:Morocco|FR:France|DE:Germany|ES:Spain|IT:Italy|NL:Netherlands|CH:Switzerland|SE:Sweden|PL:Poland|NG:Nigeria|GR:Greece|FI:Finland|UA:Ukraine|EG:Egypt|ZA:South Africa|IL:Israel|RU:Russia|TR:Turkey|SA:Saudi Arabia|KE:Kenya|IQ:Iraq|ET:Ethiopia|QA:Qatar|IR:Iran|AE:United Arab Emirates|AZ:Azerbaijan|AF:Afghanistan|PK:Pakistan|UZ:Uzbekistan|KZ:Kazakhstan|IN:India|LK:Sri Lanka|NP:Nepal|BD:Bangladesh|MM:Myanmar Burma|TH:Thailand|ID:Indonesia|VN:Vietnam|CN:China|HK:Hong Kong|SG:Singapore|TW:Taiwan|PH:Philippines|MY:Malaysia|AU:Australia|JP:Japan|KR:South Korea|NC:New Caledonia|NZ:New Zealand|FJ:Fiji|TO:Tonga|WS:Samoa|KI:Kiribati`
    .split('|')
    .map((pair) => pair.split(':')),
);

// Zones that were renamed: browsers with older data only know the old name.
const LEGACY_ZONE = {
  'America/Nuuk': 'America/Godthab',
  'Europe/Kyiv': 'Europe/Kiev',
  'Asia/Kolkata': 'Asia/Calcutta',
  'Asia/Kathmandu': 'Asia/Katmandu',
  'Asia/Yangon': 'Asia/Rangoon',
  'Asia/Ho_Chi_Minh': 'Asia/Saigon',
  'America/Argentina/Buenos_Aires': 'America/Buenos_Aires',
};

export const DEFAULT_CITY_IDS = ['new-york', 'london', 'tokyo', 'sydney'];
const MAX_CITIES = 40;

const MINUTE = 60000;
const HOUR = 3600000;
const DAY = 86400000;

// ------------------------------------------------------------ zone maths ----

const partsFormatters = new Map();

/** The formatter used to read a zone's wall clock, or null if the zone is unknown here. */
function partsFormatter(zone) {
  if (!partsFormatters.has(zone)) {
    let formatter = null;
    try {
      formatter = new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
        timeZone: zone,
        // hour12 rather than hourCycle: every browser with time zone support
        // understands it. (Some then print midnight as 24; see zoneParts.)
        hour12: false,
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
    } catch {
      formatter = null;
    }
    partsFormatters.set(zone, formatter);
  }
  return partsFormatters.get(zone);
}

/** The id to hand to Intl for this zone (its older name on older browsers), or null. */
export function resolveZone(zone) {
  if (typeof zone !== 'string' || !zone) return null;
  if (partsFormatter(zone)) return zone;
  const legacy = LEGACY_ZONE[zone];
  return legacy && partsFormatter(legacy) ? legacy : null;
}

// Date.UTC() treats years 0-99 as 1900-1999, so build the value by hand.
function utcMs(year, month, day, hour = 0, minute = 0, second = 0) {
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, 0);
  return d.getTime();
}

/** The wall clock in `zone` at the instant `epochMs`. */
export function zoneParts(zone, epochMs) {
  const out = {};
  for (const part of partsFormatter(zone).formatToParts(new Date(epochMs))) {
    if (part.type !== 'literal') out[part.type] = Number(part.value);
  }
  // Some engines print midnight as 24 (still the start of that same date).
  return { year: out.year, month: out.month, day: out.day, hour: out.hour % 24, minute: out.minute, second: out.second };
}

function partsToMs(p) {
  return utcMs(p.year, p.month, p.day, p.hour, p.minute, p.second);
}

/** Minutes east of UTC in `zone` at the instant `epochMs` (India: 330). */
export function zoneOffset(zone, epochMs) {
  const whole = Math.floor(epochMs / 1000) * 1000;
  return (partsToMs(zoneParts(zone, whole)) - whole) / MINUTE;
}

/**
 * The instant at which the clocks in `zone` read `wall` ({ year, month, day,
 * hour, minute }).
 *
 * Two kinds of wall time have no single answer, and both are handled the way
 * calendars and Temporal's "compatible" mode do:
 *  - `gap`: the time is skipped when clocks jump forward (02:30 on a
 *    spring-forward night). The same amount of time after the jump is used, so
 *    02:30 becomes 03:30. `wall` in the result is the time actually used.
 *  - `overlap`: the time happens twice when clocks go back. The first
 *    occurrence is used unless `prefer` is 'later'. Both are returned.
 */
export function wallToInstant(zone, wall, { prefer = 'earlier' } = {}) {
  const wallMs = utcMs(wall.year, wall.month, wall.day, wall.hour || 0, wall.minute || 0);
  // The true instant is within a day of wallMs, so the offsets a day either
  // side bracket any change; the offset at wallMs itself covers a zone that
  // changed twice in that window.
  const before = zoneOffset(zone, wallMs - DAY);
  const after = zoneOffset(zone, wallMs + DAY);
  const offsets = [...new Set([before, after, zoneOffset(zone, wallMs), zoneOffset(zone, wallMs - before * MINUTE), zoneOffset(zone, wallMs - after * MINUTE)])];
  const matches = offsets
    .map((offset) => wallMs - offset * MINUTE)
    .filter((epochMs) => partsToMs(zoneParts(zone, epochMs)) === wallMs)
    .sort((a, b) => a - b);

  if (matches.length === 0) {
    // In a gap the offset grows, so the smaller (earlier) offset gives the later instant.
    const epochMs = wallMs - Math.min(before, after) * MINUTE;
    return { epochMs, kind: 'gap', wall: zoneParts(zone, epochMs) };
  }
  if (matches.length > 1) {
    const earlier = matches[0];
    const later = matches[matches.length - 1];
    return { epochMs: prefer === 'later' ? later : earlier, kind: 'overlap', earlier, later, wall: { ...wall } };
  }
  return { epochMs: matches[0], kind: 'exact', wall: { ...wall } };
}

/** Whole calendar days from date `b` to date `a` (each { year, month, day }). */
export function dayDelta(a, b) {
  return Math.round((utcMs(a.year, a.month, a.day) - utcMs(b.year, b.month, b.day)) / DAY);
}

/** "UTC+5:30", "UTC−8", "UTC+0". Uses a real minus sign. */
export function formatOffset(minutes) {
  const totalSeconds = Math.round(Math.abs(minutes) * 60);
  const hours = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  let text = `UTC${minutes < 0 && totalSeconds > 0 ? '\u2212' : '+'}${hours}`;
  if (mins || secs) text += `:${String(mins).padStart(2, '0')}`;
  // Before standard time, places kept local mean time: Amsterdam was UTC+0:19:32 until 1937.
  if (secs) text += `:${String(secs).padStart(2, '0')}`;
  return text;
}

// --------------------------------------------------------------- parsing ----

// Browsers without a date or time picker hand over whatever was typed, which
// may be in Arabic-Indic, Persian, Devanagari or full-width digits.
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966];
function asciiDigits(text) {
  return String(text ?? '')
    .normalize('NFKC') // full-width digits, colon, slash, full stop and hyphen
    .replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f]/g, (ch) => {
      const cp = ch.charCodeAt(0);
      return String(cp - DIGIT_ZEROS.find((zero) => cp >= zero && cp <= zero + 9));
    })
    .replace(/[\u2010-\u2015\u2212]/g, '-');
}

/** "2026-12-19" (also 2026/12/19 and 2026.12.19) -> { year, month, day }, or null. */
export function parseDate(text) {
  const m = /^\s*(\d{4,6})[-/.](\d{1,2})[-/.](\d{1,2})\s*$/.exec(asciiDigits(text));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return null;
  if (day > new Date(utcMs(year, month + 1, 0)).getUTCDate()) return null;
  return { year, month, day };
}

/** "09:30", "9:30", "09:30:15", "9.30", "9h30" -> { hour, minute }, or null. */
export function parseTime(text) {
  const m = /^\s*(\d{1,2})[:.h](\d{2})(?::\d{2}(?:\.\d+)?)?\s*$/i.exec(asciiDigits(text));
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) return null;
  return { hour, minute };
}

const pad2 = (n) => String(n).padStart(2, '0');
const isoDate = (p) => `${String(p.year).padStart(4, '0')}-${pad2(p.month)}-${pad2(p.day)}`;
const isoTime = (p) => `${pad2(p.hour)}:${pad2(p.minute)}`;

// ------------------------------------------------------- meeting planner ----

export const WORK_START = 9 * 60;
export const WORK_END = 18 * 60;
export const AWAKE_START = 8 * 60;
export const AWAKE_END = 22 * 60;

/**
 * What a one-hour slot starting at `minuteOfDay` (local) is for someone there:
 * 'work' if the whole hour is inside 09:00-18:00, 'awake' if it is inside
 * 08:00-22:00, otherwise 'asleep'.
 */
export function hourKind(minuteOfDay) {
  if (minuteOfDay >= WORK_START && minuteOfDay + 60 <= WORK_END) return 'work';
  if (minuteOfDay >= AWAKE_START && minuteOfDay + 60 <= AWAKE_END) return 'awake';
  return 'asleep';
}

/**
 * One row per hour of the calendar day `date` in `baseZone` (23 or 25 rows on
 * a day the clocks change), with the local time in each of `zones`.
 */
export function meetingRows(baseZone, date, zones) {
  const rows = [];
  let t = wallToInstant(baseZone, { ...date, hour: 0, minute: 0 }).epochMs;
  // 23 to 25 rows on any ordinary day; 47 the one time a place moved back
  // across the date line and lived the same date twice.
  for (let i = 0; i < 50; i += 1) {
    const base = zoneParts(baseZone, t);
    if (dayDelta(base, date) !== 0) break;
    const cells = zones.map((zone) => {
      const p = zone === baseZone ? base : zoneParts(zone, t);
      return { hour: p.hour, minute: p.minute, kind: hourKind(p.hour * 60 + p.minute), dayDelta: dayDelta(p, base) };
    });
    rows.push({
      epochMs: t,
      cells,
      allWork: cells.every((c) => c.kind === 'work'),
      allAwake: cells.every((c) => c.kind !== 'asleep'),
    });
    t += HOUR;
  }
  return rows;
}

/** Runs of consecutive rows that pass `test`, as [startMs, endMs] pairs. */
export function hourRanges(rows, test) {
  const ranges = [];
  for (const row of rows) {
    if (!test(row)) continue;
    const last = ranges[ranges.length - 1];
    if (last && last[1] === row.epochMs) last[1] = row.epochMs + HOUR;
    else ranges.push([row.epochMs, row.epochMs + HOUR]);
  }
  return ranges;
}

// ---------------------------------------------------------------- search ----

/**
 * Fold text for matching: no accents, no case, hiragana as katakana, Arabic
 * and Devanagari spelling variants merged, punctuation as spaces.
 */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u0640\u064b-\u065f\u0670\u093c]/g, '')
    .toLowerCase()
    .replace(/[\u3041-\u3096]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) + 0x60))
    .replace(/\u0649/g, '\u064a') // alef maksura typed for ya
    .replace(/\u0629/g, '\u0647') // ta marbuta typed as ha
    .replace(/[.'’‘ʻ`´]/g, '')
    .replace(/[\s\-_/,・·()（）]+/g, ' ')
    .trim();
}

const localeForLang = (lang) => (lang === 'zh' ? 'zh-Hans' : lang);

const regionNames = new Map();
/** A country's name in `lang` ("JP" -> "Japan", "日本"), or '' when Intl cannot say. */
export function countryName(code, lang = 'en') {
  if (!code) return '';
  if (!regionNames.has(lang)) {
    let names = null;
    try {
      names = new Intl.DisplayNames([localeForLang(lang)], { type: 'region' });
    } catch {
      names = null;
    }
    regionNames.set(lang, names);
  }
  let name = '';
  try {
    name = regionNames.get(lang)?.of(code) || '';
  } catch {
    name = '';
  }
  if (name && name !== code) return name;
  return lang === 'en' ? COUNTRY_EN[code] || '' : '';
}

/** "America/Argentina/Buenos_Aires" -> "Buenos Aires". */
export function zoneCityName(zone) {
  return String(zone).split('/').pop().replace(/_/g, ' ');
}

const searchIndex = new Map();
function cityIndex(lang) {
  if (!searchIndex.has(lang)) {
    const cityNames = new Set(CITIES.map((city) => normalize(city.names.en)));
    searchIndex.set(
      lang,
      CITIES.map((city) => {
        const zone = normalize(zoneCityName(city.zone));
        return {
          city,
          names: [city.names[lang], city.names.en, ...(ALSO[city.id] ? [ALSO[city.id]] : [])].map(normalize),
          countries: [countryName(city.country, lang), countryName(city.country, 'en'), COUNTRY_ALSO[city.country] || ''].map(normalize).filter(Boolean),
          code: city.country.toLowerCase(),
          // The zone's own name finds a city listed under another name
          // ("Jerusalem" for Tel Aviv). A zone named after a city that has
          // its own entry would only add noise: "Bangkok" is not Hanoi.
          zone: cityNames.has(zone) ? '' : zone,
        };
      }),
    );
  }
  return searchIndex.get(lang);
}

function matchRank(texts, q) {
  let best = Infinity;
  for (const text of texts) {
    if (text.startsWith(q)) return 0;
    if (text.includes(` ${q}`)) best = Math.min(best, 1);
    else if (text.includes(q)) best = Math.min(best, 2);
  }
  return best;
}

let otherZones;
/** IANA zones the browser knows that are not behind one of the curated cities. */
function extraZones() {
  if (otherZones === undefined) {
    otherZones = [];
    try {
      // Missing in browsers from before 2022: the curated list still works.
      if (typeof Intl.supportedValuesOf === 'function') {
        const curated = new Set(CITIES.flatMap((c) => [c.zone, LEGACY_ZONE[c.zone]]));
        otherZones = Intl.supportedValuesOf('timeZone')
          .filter((zone) => zone.includes('/') && !zone.startsWith('Etc/') && !curated.has(zone))
          .map((zone) => ({ zone, text: normalize(zoneCityName(zone)) }));
      }
    } catch {
      otherZones = [];
    }
  }
  return otherZones;
}

/**
 * Places matching what someone typed, best first. Looks at the city's name in
 * `lang` and in English, other well-known names, and the country in both
 * languages. Returns [{ id, zone, city }] where `city` is null for a plain
 * IANA zone that is not in the curated list (its id is the zone id).
 */
export function searchPlaces(query, lang = 'en') {
  const q = normalize(query);
  if (!q) return [];
  const found = [];
  cityIndex(lang).forEach((entry, order) => {
    const byName = matchRank(entry.names, q);
    const byCountry = q === entry.code ? 0 : matchRank(entry.countries, q);
    const byZone = q.length >= 3 && entry.zone ? matchRank([entry.zone], q) : Infinity;
    // City names first, then countries, then the time zone's own name.
    const rank = Math.min(byName, 3 + byCountry, 6 + byZone);
    if (rank !== Infinity) found.push({ rank, order, place: { id: entry.city.id, zone: entry.city.zone, city: entry.city } });
  });
  if (q.length >= 2) {
    extraZones().forEach((entry, order) => {
      // Only the start of a word: "tok" should not find Vladivostok.
      const rank = matchRank([entry.text], q);
      if (rank <= 1) found.push({ rank: 10 + rank, order, place: { id: entry.zone, zone: entry.zone, city: null } });
    });
  }
  return found.sort((a, b) => a.rank - b.rank || a.order - b.order).map((f) => f.place);
}

// ------------------------------------------------------------- local zone ----

/** The device's time zone as an id Intl accepts. Never throws; falls back to UTC. */
export function detectLocalZone() {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zone && resolveZone(zone)) return zone;
  } catch {
    /* fall through */
  }
  try {
    // Very old browsers do not report a zone: a fixed-offset zone still gives
    // the right time today. (Etc/GMT signs are reversed: Etc/GMT-9 is UTC+9.)
    const minutes = -new Date().getTimezoneOffset();
    if (minutes % 60 === 0 && minutes !== 0) {
      const zone = `Etc/GMT${minutes > 0 ? '-' : '+'}${Math.abs(minutes) / 60}`;
      if (resolveZone(zone)) return zone;
    }
  } catch {
    /* fall through */
  }
  return 'UTC';
}

/** Does this language and region normally write 14:00 or 2:00 PM? */
function defaultHourCycle(lang, locale) {
  let tag = locale;
  try {
    // "English" covers both 2:00 PM (US) and 14:00 (UK): let the browser's
    // regional setting decide when it is the same language.
    const prefs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    const regional = prefs.find((p) => p && p.includes('-') && p.toLowerCase().split('-')[0] === lang);
    if (regional) tag = regional;
  } catch {
    /* keep the site locale */
  }
  for (const candidate of [tag, locale]) {
    try {
      const options = new Intl.DateTimeFormat(candidate, { hour: 'numeric' }).resolvedOptions();
      const cycle = options.hourCycle || (options.hour12 ? 'h12' : 'h23');
      return cycle === 'h23' || cycle === 'h24' ? 'h23' : 'h12';
    } catch {
      /* try the next one */
    }
  }
  return 'h23';
}

// --------------------------------------------------------------------- UI ----

const ICON = {
  up: 'm6 15 6-6 6 6',
  down: 'm6 9 6 6 6-6',
  remove: ['M6 6l12 12', 'M18 6 6 18'],
  swap: ['M7 20V4', 'm3 8 4-4 4 4', 'M17 4v16', 'm13 16 4 4 4-4'],
  now: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 8v4l2.500 2.500'],
};

const KIND_MARK = { work: '\u25cf', awake: '\u25cb', asleep: '\u2013' }; // ● ○ –

// A saved place that is only a zone must look like "Europe/Oslo". The
// POSIX-style "Etc/GMT+5" names are refused: their signs read backwards (that
// one is UTC−5), so as a label they would mislead.
const PLAIN_ZONE_ID = /^(?!Etc\/)[A-Z][A-Za-z]+(?:\/[A-Za-z0-9_+-]+)+$/;

const CONVERT_KEEP_MS = 12 * HOUR;

function setText(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

// A translated sentence with elements dropped into its {placeholders}, so that
// an offset inside a right-to-left sentence can still be its own ltr span.
function fill(parent, template, vars) {
  for (const piece of template.split(/(\{\w+\})/)) {
    const key = /^\{(\w+)\}$/.exec(piece)?.[1];
    if (key && key in vars) parent.append(vars[key]);
    else if (piece) parent.append(piece);
  }
  return parent;
}

// Element.append() would print null as the word "null"; this skips it.
function put(parent, ...children) {
  parent.append(...children.flat().filter((child) => child != null && child !== false));
  return parent;
}

export default {
  mount(root, ctx) {
    const { t, tc, fmt, store, lang, locale } = ctx;

    const CSS = new URL('./tool.css', import.meta.url).href;
    if (!document.querySelector(`link[href="${CSS}"]`)) document.head.append(h('link', { rel: 'stylesheet', href: CSS }));

    // ------------------------------------------------------------ places ----

    const local = { id: 'local', zone: detectLocalZone(), city: null, local: true };

    function getEntry(id) {
      if (id === 'local') return local;
      const city = CITY_BY_ID.get(id);
      if (city) {
        const zone = resolveZone(city.zone);
        return zone ? { id, zone, city } : null;
      }
      if (typeof id === 'string' && PLAIN_ZONE_ID.test(id) && resolveZone(id)) return { id, zone: id, city: null };
      return null;
    }

    const nameOf = (entry) => (entry.local ? t('yourTime') : entry.city ? entry.city.names[lang] : zoneCityName(entry.zone));

    function zoneLongName(zone, epochMs) {
      for (const style of ['longGeneric', 'long']) {
        try {
          const parts = new Intl.DateTimeFormat(locale, { timeZone: zone, timeZoneName: style }).formatToParts(new Date(epochMs));
          const name = parts.find((p) => p.type === 'timeZoneName')?.value;
          // A bare "GMT+1" adds nothing to the offset already on screen.
          if (name && !/^(GMT|UTC)\s*[+\u2212-]?\s*[\d:]*$/.test(name)) return name;
        } catch {
          /* older browsers do not know 'longGeneric' */
        }
      }
      return '';
    }
    // Intl writes zone names for the middle of a sentence ("heure d’Europe
    // centrale"); standing alone they start with a capital.
    const capFirst = (text) => {
      const [first = '', ...rest] = text;
      return first.toLocaleUpperCase(lang) + rest.join('');
    };
    // The device's zone in words. "Etc/GMT+12" and its kind get none: the name
    // would contradict the offset shown beside it (that zone is UTC−12).
    const localZoneWords = /^Etc\//.test(local.zone) ? '' : zoneLongName(local.zone, Date.now());
    const localZoneId = !localZoneWords && local.zone.includes('/') && !/^Etc\//.test(local.zone) ? local.zone.replace(/_/g, ' ') : '';
    const localZoneName = localZoneWords || localZoneId;
    const localZoneLabel = localZoneWords ? capFirst(localZoneWords) : localZoneId;

    // -------------------------------------------------------------- state ----

    function loadCities() {
      const saved = store.get('cities', null);
      const ids = Array.isArray(saved) ? saved : DEFAULT_CITY_IDS.filter((id) => resolveZone(CITY_BY_ID.get(id).zone) !== local.zone);
      const seen = new Set();
      return ids.filter((id) => typeof id === 'string' && id !== 'local' && !seen.has(id) && seen.add(id) && getEntry(id)).slice(0, MAX_CITIES);
    }

    const state = {
      view: store.get('view', 'clocks') === 'convert' ? 'convert' : 'clocks',
      cities: loadCities(),
      hourCycle: ['h12', 'h23'].includes(store.get('hourCycle')) ? store.get('hourCycle') : defaultHourCycle(lang, locale),
    };
    const listEntries = () => state.cities.map(getEntry).filter(Boolean);
    const saveCities = () => store.set('cities', state.cities);

    // ---------------------------------------------------------- formatting ----

    const formatters = new Map();
    function formatter(key, options) {
      if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat(locale, options));
      return formatters.get(key);
    }
    const clockOptions = () => (state.hourCycle === 'h12' ? { hour: 'numeric', minute: '2-digit', hour12: true } : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

    const fmtTime = (zone, ms, seconds = false) =>
      formatter(`t|${zone}|${seconds}|${state.hourCycle}`, { ...clockOptions(), ...(seconds ? { second: '2-digit' } : {}), timeZone: zone }).format(ms);
    const fmtDateLong = (zone, ms) => formatter(`dl|${zone}`, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone: zone }).format(ms);
    const fmtDateShort = (zone, ms) => formatter(`ds|${zone}`, { weekday: 'short', month: 'short', day: 'numeric', timeZone: zone }).format(ms);
    const fmtDateTime = (zone, ms) =>
      formatter(`dt|${zone}|${state.hourCycle}`, { ...clockOptions(), weekday: 'short', year: 'numeric', month: 'short', day: 'numeric', timeZone: zone }).format(ms);

    // A plain "09:00" on the clock, for wall times that are not instants.
    const fmtWall = (p) => fmtTime('UTC', utcMs(2000, 1, 1, p.hour, p.minute));

    // Not Intl's formatRange: it spells times out differently from the rest of
    // the page in some languages and adds dates when a range crosses midnight.
    const fmtRange = (zone, startMs, endMs) => `${fmtTime(zone, startMs)} \u2013 ${fmtTime(zone, endMs)}`;

    // Intl directly, not ctx.fmt: the shared formatter never throws for options
    // a browser lacks (it would print "5 hour" in every language), and here the
    // tool has its own wording for that case, phrased so no plural is needed.
    const unitFormats = new Map();
    function unitText(value, unit, fallbackKey) {
      if (!unitFormats.has(unit)) {
        let format = null;
        try {
          format = new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' });
        } catch {
          format = null; // Safari before 14.1
        }
        unitFormats.set(unit, format);
      }
      const format = unitFormats.get(unit);
      return format ? format.format(value) : t(fallbackKey, { n: fmt.number(value) });
    }

    const durations = new Map();
    function fmtDuration(minutes) {
      const total = Math.round(Math.abs(minutes));
      if (!durations.has(total)) {
        const hours = Math.floor(total / 60);
        const mins = total % 60;
        const parts = [];
        if (hours) parts.push(unitText(hours, 'hour', 'hoursShort'));
        if (mins || !hours) parts.push(unitText(mins, 'minute', 'minutesShort'));
        durations.set(total, parts.join(' '));
      }
      return durations.get(total);
    }

    // How far another place's calendar is from the one being compared with.
    // Written out rather than formatted as "+1 day": Arabic's unit patterns
    // print "يوم" for +1 and for −1 alike, dropping the sign and the number.
    // No two zones are ever more than two calendar days apart.
    function dayShiftText(days) {
      if (days === 1) return t('dayNext');
      if (days === -1) return t('dayPrev');
      if (days === 2) return t('dayNext2');
      if (days === -2) return t('dayPrev2');
      return signedNumber(days);
    }
    const signedNumber = (n) => `${n > 0 ? '+' : '\u2212'}${fmt.number(Math.abs(n))}`;

    // "6 hr behind you", with the duration kept on one line.
    function setDifference(el, minutes) {
      clear(el);
      if (Math.abs(minutes) < 0.5) el.append(t('sameTime'));
      else fill(el, t(minutes > 0 ? 'ahead' : 'behind'), { duration: h('span', { class: 'wc-nobr' }, fmtDuration(minutes)) });
    }

    // On the clocks the comparison is with today, so the everyday words fit.
    function dayTagText(days) {
      if (days === 1) return t('tomorrow');
      if (days === -1) return t('yesterday');
      return dayShiftText(days);
    }

    // The country for a city; the zone id for a place that is only a zone.
    const placeDetail = (entry) => (entry.city ? countryName(entry.city.country, lang) : entry.local ? localZoneLabel : entry.zone.replace(/_/g, ' '));
    // Zone ids are Latin text whatever the language: keep them left to right.
    const detailIsId = (entry) => (entry.local ? !localZoneWords : !entry.city);

    // --------------------------------------------------------------- shell ----

    // "Japan ·" as one piece of a details line: a line may break between
    // pieces, never between a figure and its unit or before the dot (which
    // hangs on to its word with a no-break space).
    const piece = (content, more) => h('span', { class: 'wc-piece' }, content, more ? '\u00a0\u00b7' : null);

    const viewHost = h('div', { class: 'stack' });
    const liveStatus = h('p', { class: 'visually-hidden', role: 'status' });
    let stopView = null;

    // One polite announcement at a time, made once the typing pauses. A later
    // call, an empty one or leaving the view drops whatever was still waiting,
    // so nothing is read out about a screen that is no longer there.
    let sayTimer = 0;
    function say(text, delay = 0) {
      clearTimeout(sayTimer);
      sayTimer = 0;
      if (!text || !delay) liveStatus.textContent = text || '';
      else
        sayTimer = setTimeout(() => {
          sayTimer = 0;
          liveStatus.textContent = text;
        }, delay);
    }

    function renderView() {
      if (stopView) stopView();
      stopView = null;
      say('');
      clear(viewHost);
      stopView = state.view === 'convert' ? renderConvert() : renderClocks();
    }

    root.append(
      h(
        'div',
        { class: 'stack' },
        h(
          'div',
          { class: 'row row--between wc-top' },
          segmented(
            t('viewLabel'),
            [
              { value: 'clocks', label: t('viewClocks') },
              { value: 'convert', label: t('viewConvert') },
            ],
            {
              value: state.view,
              onchange: (value) => {
                state.view = value;
                store.set('view', value);
                renderView();
              },
            },
          ),
          segmented(
            t('formatLabel'),
            [
              { value: 'h12', label: t('format12') },
              { value: 'h23', label: t('format24') },
            ],
            {
              value: state.hourCycle,
              onchange: (value) => {
                state.hourCycle = value;
                store.set('hourCycle', value);
                renderView();
              },
            },
          ),
        ),
        viewHost,
        liveStatus,
      ),
    );

    // -------------------------------------------------------------- clocks ----

    function renderClocks() {
      const localTime = h('p', { class: 'result__value wc-now', dataset: { wc: 'local-time' } });
      const localDate = h('p', { class: 'wc-sub', dataset: { wc: 'local-date' } });
      const localOffset = h('span', { class: 'ltr', dataset: { wc: 'local-offset' } });
      const list = h('ul', { class: 'wc-list', dataset: { wc: 'list' } });
      const empty = h('p', { class: 'note', hidden: true }, t('emptyList'));
      let rows = [];

      function buildRows() {
        clear(list);
        const entries = listEntries();
        rows = entries.map((entry, index) => {
          const name = nameOf(entry);
          const detail = placeDetail(entry);
          const row = {
            entry,
            time: h('span', { class: 'wc-city__time' }),
            tag: h('span', { class: 'wc-tag' }),
            date: h('span', { class: 'wc-city__date' }),
            offset: h('span', { class: 'ltr' }),
            diff: h('span', { class: 'wc-piece' }),
            diffMinutes: null,
          };
          row.day = h('span', { class: 'wc-city__day', hidden: true }, row.tag, ' ', row.date);
          const move = (step) => {
            const from = state.cities.indexOf(entry.id);
            const to = from + step;
            if (from < 0 || to < 0 || to >= state.cities.length) return;
            state.cities.splice(to, 0, state.cities.splice(from, 1)[0]);
            saveCities();
            buildRows();
            tick();
            const moved = list.querySelector(`[data-city="${CSS_ESCAPE(entry.id)}"]`);
            const wanted = moved?.querySelector(`[data-act="${step < 0 ? 'up' : 'down'}"]`);
            (wanted && !wanted.disabled ? wanted : moved?.querySelector('button:not([disabled])'))?.focus();
            say(t('movedTo', { city: name, position: fmt.number(to + 1), total: fmt.number(state.cities.length) }));
          };
          const iconButton = (act, label, onclick, disabled) =>
            h('button', { type: 'button', class: 'btn btn--quiet btn--icon', dataset: { act }, 'aria-label': label, title: label, disabled, onclick }, icon(ICON[act], { size: 20 }));
          row.el = h(
            'li',
            { class: 'wc-city', dataset: { city: entry.id } },
            h(
              'div',
              { class: 'wc-city__info' },
              h('span', { class: 'wc-city__name', lang: entry.city ? null : 'en' }, name),
              h('span', { class: 'wc-city__meta note' }, detail ? piece(h('span', { class: detailIsId(entry) ? 'ltr' : null }, detail), true) : null, detail ? ' ' : null, piece(row.offset, true), ' ', row.diff),
            ),
            h('div', { class: 'wc-city__clock' }, row.time, row.day),
            h(
              'div',
              { class: 'wc-city__actions' },
              iconButton('up', t('moveUp', { city: name }), () => move(-1), index === 0),
              iconButton('down', t('moveDown', { city: name }), () => move(1), index === entries.length - 1),
              iconButton('remove', t('removeCity', { city: name }), () => {
                const at = state.cities.indexOf(entry.id);
                if (at < 0) return;
                state.cities.splice(at, 1);
                saveCities();
                buildRows();
                tick();
                refreshResults();
                ctx.toast(t('removed', { city: name }));
                const next = list.children[Math.min(at, list.children.length - 1)];
                (next?.querySelector('[data-act="remove"]') || search).focus();
              }),
            ),
          );
          list.append(row.el);
          return row;
        });
        list.hidden = rows.length === 0;
        empty.hidden = rows.length > 0;
      }

      function tick() {
        const now = Date.now();
        const here = zoneParts(local.zone, now);
        const hereOffset = (partsToMs(here) - Math.floor(now / 1000) * 1000) / MINUTE;
        setText(localTime, fmtTime(local.zone, now, true));
        setText(localDate, fmtDateLong(local.zone, now));
        setText(localOffset, formatOffset(hereOffset));
        for (const row of rows) {
          const zone = row.entry.zone;
          const there = zoneParts(zone, now);
          const offset = (partsToMs(there) - Math.floor(now / 1000) * 1000) / MINUTE;
          const days = dayDelta(there, here);
          setText(row.time, fmtTime(zone, now));
          setText(row.offset, formatOffset(offset));
          if (row.diffMinutes !== offset - hereOffset) {
            row.diffMinutes = offset - hereOffset;
            setDifference(row.diff, row.diffMinutes);
          }
          row.day.hidden = days === 0;
          if (days !== 0) {
            setText(row.tag, dayTagText(days));
            setText(row.date, fmtDateShort(zone, now));
          }
        }
      }

      // The big clock must stay on one line: "오전 12:34:56" does not fit a narrow
      // panel at full size, and wrapped it reads as two things. The stylesheet
      // sizes it from the room there is and from this, its widest text in ems.
      function fitLocalClock() {
        try {
          const probe = h('span', { 'aria-hidden': 'true', style: { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap', fontSize: '100px' } });
          localTime.append(probe);
          let widest = 0;
          for (const hour of [0, 12, 22]) {
            probe.textContent = fmtTime('UTC', utcMs(2000, 1, 1, hour, 38, 58), true);
            widest = Math.max(widest, probe.getBoundingClientRect().width);
          }
          probe.remove();
          if (widest > 0) localTime.style.setProperty('--wc-fit', String(Math.ceil(widest + 20) / 100));
        } catch {
          /* the stylesheet has a safe default */
        }
      }

      // --- add a city ---

      const search = h('input', {
        type: 'search',
        class: 'input',
        placeholder: t('addPlaceholder'),
        autocomplete: 'off',
        autocapitalize: 'off',
        spellcheck: 'false',
        enterkeyhint: 'done',
        dataset: { wc: 'search' },
      });
      const results = h('ul', { class: 'wc-results', 'aria-label': t('resultsLabel'), dataset: { wc: 'results' }, hidden: true });
      // Not a live region itself: it would be read out again at every keystroke.
      // What a screen reader hears goes through say(), once typing pauses.
      const searchNote = h('p', { class: 'note', dataset: { wc: 'search-note' } });
      const RESULT_LIMIT = 8;
      const listIsFull = () => state.cities.length >= MAX_CITIES;

      function addPlace(place) {
        if (state.cities.includes(place.id) || listIsFull()) return;
        const entry = getEntry(place.id);
        if (!entry) return;
        state.cities.push(place.id);
        saveCities();
        buildRows();
        tick();
        search.value = '';
        refreshResults();
        search.focus();
        ctx.toast(t('added', { city: nameOf(entry) }));
      }

      function refreshResults({ announce = false } = {}) {
        const query = search.value.trim();
        clear(results);
        const found = query ? searchPlaces(query, lang).filter((place) => resolveZone(place.zone)) : [];
        const now = Date.now();
        const full = listIsFull();
        for (const place of found.slice(0, RESULT_LIMIT)) {
          const entry = getEntry(place.id);
          if (!entry) continue;
          const onList = state.cities.includes(place.id);
          const detail = placeDetail(entry);
          results.append(
            h(
              'li',
              null,
              h(
                'button',
                {
                  type: 'button',
                  class: 'btn wc-result',
                  disabled: onList || full,
                  dataset: { place: place.id },
                  onclick: () => addPlace(place),
                  onkeydown: (e) => {
                    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Escape') return;
                    e.preventDefault();
                    const buttons = [...results.querySelectorAll('button:not([disabled])')];
                    const at = buttons.indexOf(e.currentTarget);
                    if (e.key === 'Escape') {
                      search.value = '';
                      refreshResults();
                      search.focus();
                    } else if (e.key === 'ArrowDown') (buttons[at + 1] || buttons[at]).focus();
                    else (buttons[at - 1] || search).focus();
                  },
                },
                h('span', { class: 'wc-result__name', lang: entry.city ? null : 'en' }, nameOf(entry)),
                h(
                  'span',
                  { class: 'wc-result__meta' },
                  detail ? piece(h('span', { class: detailIsId(entry) ? 'ltr' : null }, detail), true) : null,
                  detail ? ' ' : null,
                  piece(h('span', { class: 'ltr' }, formatOffset(zoneOffset(entry.zone, now))), onList),
                  onList ? ' ' : null,
                  onList ? piece(t('onList')) : null,
                ),
              ),
            ),
          );
        }
        const shown = results.children.length;
        results.hidden = shown === 0;
        // A full list says so before anyone wonders why nothing can be added.
        const fullNote = full ? t('listFull', { max: fmt.number(MAX_CITIES) }) : '';
        let note = fullNote;
        let spoken = '';
        if (query && found.length === 0) note = spoken = t('noMatch', { query });
        else if (query) {
          const more = found.length > RESULT_LIMIT ? t('moreMatches') : '';
          note = fullNote || more;
          spoken = [t('matchCount', { count: fmt.number(shown) }), more, fullNote].filter(Boolean).join(' ');
        }
        searchNote.textContent = note;
        if (announce) say(spoken, 700);
      }

      search.addEventListener('input', () => refreshResults({ announce: true }));
      search.addEventListener('keydown', (e) => {
        const first = results.querySelector('button:not([disabled])');
        if (e.key === 'ArrowDown' && first) {
          e.preventDefault();
          first.focus();
        } else if (e.key === 'Enter' && first) {
          e.preventDefault();
          first.click();
        }
      });

      viewHost.append(
        h(
          'div',
          { class: 'tool-grid' },
          h(
            'section',
            { class: 'panel stack stack--tight', 'aria-live': 'off' },
            h('div', { class: 'result wc-local' }, h('p', { class: 'result__label' }, t('yourTime')), localTime),
            localDate,
            h(
              'p',
              { class: 'note' },
              localZoneLabel ? piece(h('span', { class: localZoneWords ? null : 'ltr', dataset: { wc: 'local-zone' } }, localZoneLabel), true) : null,
              localZoneLabel ? ' ' : null,
              piece(localOffset),
            ),
          ),
          h(
            'section',
            { class: 'panel stack' },
            h('h2', { class: 'panel__title' }, t('citiesTitle')),
            list,
            empty,
            h('hr', { class: 'divider' }),
            h('div', { class: 'stack stack--tight' }, field(t('addLabel'), search, { hint: t('addHint') }), results, searchNote),
          ),
        ),
      );

      buildRows();
      tick();
      fitLocalClock();
      refreshResults();

      // Tick on the second boundary, re-aiming every time so that late timers
      // (a busy phone, a background tab) never add up to drift.
      let timer = 0;
      const schedule = () => {
        timer = setTimeout(
          () => {
            tick();
            schedule();
          },
          1000 - (Date.now() % 1000) + 4,
        );
      };
      const onVisible = () => {
        if (!document.hidden) tick();
      };
      schedule();
      document.addEventListener('visibilitychange', onVisible);

      return () => {
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', onVisible);
      };
    }

    // ------------------------------------------------------------- convert ----

    function renderConvert() {
      const saved = store.get('convert', null) || {};
      const fresh = typeof saved.at === 'number' && Date.now() - saved.at >= 0 && Date.now() - saved.at < CONVERT_KEEP_MS;
      const firstCity = listEntries()[0];
      const conv = {
        from: getEntry(saved.from) ? saved.from : 'local',
        to: getEntry(saved.to) ? saved.to : firstCity ? firstCity.id : 'utc',
        later: fresh && saved.later === true,
        date: '',
        time: '',
      };
      if (conv.to === conv.from) conv.to = conv.from === 'local' ? (firstCity ? firstCity.id : 'utc') : 'local';

      function setToNow() {
        const now = zoneParts(getEntry(conv.from).zone, Date.now());
        conv.date = isoDate(now);
        conv.time = isoTime(now);
        conv.later = false;
      }
      // Only a date and a time that still read as such are brought back: a
      // damaged entry would otherwise reopen the page on two error messages.
      if (fresh && typeof saved.date === 'string' && typeof saved.time === 'string' && parseDate(saved.date) && parseTime(saved.time)) {
        conv.date = saved.date;
        conv.time = saved.time;
      } else setToNow();

      const persist = () => store.set('convert', { ...conv, at: Date.now() });

      // --- controls ---

      const dateInput = h('input', { type: 'date', class: 'input', min: '1900-01-01', max: '2100-12-31', value: conv.date, dataset: { wc: 'date' } });
      const timeInput = h('input', { type: 'time', class: 'input', value: conv.time, dataset: { wc: 'time' } });
      const dateError = h('p', { class: 'error', id: 'wc-date-error', hidden: true });
      const timeError = h('p', { class: 'error', id: 'wc-time-error', hidden: true });

      const collator = new Intl.Collator(locale);
      function zoneOptions() {
        const mine = [local, ...listEntries()];
        const mineIds = new Set(mine.map((e) => e.id));
        // A place chosen earlier and since removed from the list stays choosable.
        for (const id of [conv.from, conv.to]) {
          const entry = getEntry(id);
          if (entry && !entry.city && !mineIds.has(id)) {
            mine.push(entry);
            mineIds.add(id);
          }
        }
        const others = CITIES.filter((city) => !mineIds.has(city.id) && resolveZone(city.zone))
          .map((city) => ({ value: city.id, label: city.names[lang] }))
          .sort((a, b) => collator.compare(a.label, b.label));
        return [
          { label: t('groupMine'), options: mine.map((e) => ({ value: e.id, label: e.local ? t('localOption', { zone: localZoneName || formatOffset(zoneOffset(local.zone, Date.now())) }) : nameOf(e) })) },
          { label: t('groupAll'), options: others },
        ];
      }
      const fromSelect = select(zoneOptions(), { value: conv.from, dataset: { wc: 'from' } });
      const toSelect = select(zoneOptions(), { value: conv.to, dataset: { wc: 'to' } });

      const notice = h('p', { class: 'wc-notice', dataset: { wc: 'notice' }, hidden: true });
      const laterBox = h('input', { type: 'checkbox', checked: conv.later, dataset: { wc: 'later' } });
      const laterRow = h('label', { class: 'check', hidden: true }, laterBox, h('span', null, t('useSecond')));

      // --- outputs ---

      const resultLabel = h('p', { class: 'result__label' });
      const resultValue = h('p', { class: 'result__value', dataset: { wc: 'result' } });
      const resultDate = h('p', { class: 'wc-sub', dataset: { wc: 'result-date' } });
      const resultMeta = h('p', { class: 'note', dataset: { wc: 'result-meta' } });
      let copyText = '';
      const copy = copyButton(() => copyText, { label: t('copyResult') });
      const elsewhere = h('tbody', { dataset: { wc: 'elsewhere' } });
      const meetHost = h('div', { class: 'stack', dataset: { wc: 'meet' } });
      const details = h('div', { class: 'stack' });

      // Nothing is read out while the view draws itself: arriving, reloading,
      // changing language or clock format is not a new result.
      let quiet = true;
      const announce = (text) => {
        if (!quiet) say(text, 700);
      };

      function setError(input, errorEl, message) {
        errorEl.hidden = !message;
        errorEl.textContent = message || '';
        if (message) {
          input.setAttribute('aria-invalid', 'true');
          input.setAttribute('aria-describedby', errorEl.id);
        } else {
          input.removeAttribute('aria-invalid');
          input.removeAttribute('aria-describedby');
        }
      }

      function update() {
        const from = getEntry(conv.from) || local;
        const to = getEntry(conv.to) || local;
        const date = parseDate(conv.date);
        const time = parseTime(conv.time);
        const dateTyped = conv.date.trim() !== '';
        const timeTyped = conv.time.trim() !== '';

        let dateMessage = '';
        if (dateTyped && !date) dateMessage = t('dateFormat', { example: '2026-03-28' });
        else if (date && (date.year < 1900 || date.year > 2100)) dateMessage = t('dateRange');
        const timeMessage = timeTyped && !time ? t('timeFormat', { example: '14:30' }) : '';
        setError(dateInput, dateError, dateMessage);
        setError(timeInput, timeError, timeMessage);

        notice.hidden = true;
        laterRow.hidden = true;

        if (!date || !time || dateMessage) {
          // Nothing to convert yet: a neutral result, not an error.
          resultLabel.textContent = t('timeIn', { city: nameOf(to) });
          if (to.local) resultLabel.textContent = t('yourTime');
          resultValue.textContent = '\u2014';
          resultDate.textContent = !dateTyped || !timeTyped ? t('needDateTime') : '';
          resultMeta.textContent = '';
          copyText = '';
          copy.disabled = true;
          details.hidden = true;
          // The messages are beside their boxes; this is how they get heard.
          announce([dateMessage, timeMessage].filter(Boolean).join(' '));
          return;
        }

        const found = wallToInstant(from.zone, { ...date, ...time }, { prefer: conv.later ? 'later' : 'earlier' });
        const ms = found.epochMs;
        const typed = fmtWall(time);
        if (found.kind !== 'overlap') conv.later = false;

        if (found.kind === 'gap') {
          notice.hidden = false;
          // Usually the clocks skip an hour. Where they skip past midnight, or
          // skip a whole day (Samoa had no 30 December 2011), say which day.
          const sameDay = isoDate(found.wall) === isoDate(date);
          notice.textContent = t('gapNote', { city: nameOf(from), time: typed, used: sameDay ? fmtWall(found.wall) : fmtDateTime(from.zone, ms) });
        } else if (found.kind === 'overlap') {
          notice.hidden = false;
          laterRow.hidden = false;
          laterBox.checked = conv.later;
          fill(clear(notice), t(conv.later ? 'overlapSecond' : 'overlapFirst'), {
            city: nameOf(from),
            time: typed,
            offset: h('span', { class: 'ltr' }, formatOffset(zoneOffset(from.zone, ms))),
          });
        }

        // --- the answer ---
        const fromParts = zoneParts(from.zone, ms);
        const toParts = zoneParts(to.zone, ms);
        const shift = dayDelta(toParts, fromParts);
        resultLabel.textContent = to.local ? t('yourTime') : t('timeIn', { city: nameOf(to) });
        resultValue.textContent = fmtTime(to.zone, ms);
        put(clear(resultDate), fmtDateLong(to.zone, ms), shift ? ' ' : null, shift ? h('span', { class: 'wc-tag' }, dayShiftText(shift)) : null);
        const toOffset = zoneOffset(to.zone, ms);
        const fromOffset = zoneOffset(from.zone, ms);
        const toDetail = placeDetail(to);
        put(clear(resultMeta), toDetail ? piece(h('span', { class: detailIsId(to) ? 'ltr' : null }, toDetail), true) : null, toDetail ? ' ' : null, piece(h('span', { class: 'ltr' }, formatOffset(toOffset))));

        // What is copied gets pasted for someone else to read, so "your time"
        // is named by its zone.
        const line = (place, entry, offset) => t('copyLine', { place, when: fmtDateTime(entry.zone, ms), offset: formatOffset(offset) });
        const plainName = (entry, offset) => (entry.local ? localZoneLabel || formatOffset(offset) : nameOf(entry));
        copyText = `${line(plainName(from, fromOffset), from, fromOffset)} = ${line(plainName(to, toOffset), to, toOffset)}`;
        copy.disabled = false;
        details.hidden = false;

        // --- the same moment elsewhere ---
        const seen = new Set();
        const places = [from, to, local, ...listEntries()].filter((e) => !seen.has(e.id) && seen.add(e.id));
        clear(elsewhere);
        for (const place of places) {
          const offset = zoneOffset(place.zone, ms);
          const days = dayDelta(zoneParts(place.zone, ms), fromParts);
          elsewhere.append(
            h(
              'tr',
              { dataset: { place: place.id } },
              h('th', { scope: 'row', class: 'wc-place' }, h('span', { class: 'wc-place__name', lang: place.city || place.local ? null : 'en' }, nameOf(place)), ' ', h('span', { class: 'note ltr' }, formatOffset(offset))),
              h(
                'td',
                null,
                h('span', { class: 'wc-strong' }, fmtTime(place.zone, ms)),
                ' ',
                h('span', { class: 'wc-when note' }, h('span', { class: 'wc-when__date' }, fmtDateShort(place.zone, ms)), days ? ' ' : null, days ? h('span', { class: 'wc-tag' }, dayShiftText(days)) : null),
              ),
            ),
          );
        }

        renderMeeting(from, date, found.wall, places);

        // The answer with its date, after any warning about the typed time.
        announce(`${notice.hidden ? '' : `${notice.textContent} `}${line(nameOf(to), to, toOffset)}`);
      }

      function renderMeeting(from, date, usedDate, places) {
        clear(meetHost);
        const zones = places.map((p) => p.zone);
        let rows = meetingRows(from.zone, date, zones);
        // A day the calendar skipped has no hours: show the day used instead.
        if (!rows.length) rows = meetingRows(from.zone, usedDate, zones);
        if (!rows.length) return;
        const dayMs = rows[0].epochMs;

        const summary = h('div', { class: 'stack stack--tight', dataset: { wc: 'meet-summary' } });
        if (places.length < 2) summary.append(h('p', { class: 'note' }, t('meetOnlyOne')));
        else {
          const list = (ranges) => {
            const texts = ranges.map(([a, b]) => fmtRange(from.zone, a, b));
            try {
              return fmt.list(texts);
            } catch {
              return texts.join(', '); // browsers from before Intl.ListFormat
            }
          };
          const work = hourRanges(rows, (r) => r.allWork);
          const awake = hourRanges(rows, (r) => r.allAwake);
          if (work.length) summary.append(h('p', { class: 'wc-best' }, t('bestWork', { ranges: list(work) })));
          if (awake.length) summary.append(h('p', { class: work.length ? null : 'wc-best' }, t('bestAwake', { ranges: list(awake) })));
          else summary.append(h('p', { class: 'wc-best' }, t('bestNone')));
        }

        const clockRange = (startMin, endMin) => fmtRange('UTC', utcMs(2000, 1, 1, 0, startMin), utcMs(2000, 1, 1, 0, endMin));
        const legendItem = (kind, text) => h('li', null, h('span', { class: `wc-mark wc-mark--${kind}`, 'aria-hidden': 'true' }, KIND_MARK[kind]), ' ', text);
        const legend = h(
          'ul',
          { class: 'wc-legend note' },
          legendItem('work', t('legendWork', { range: clockRange(WORK_START, WORK_END) })),
          legendItem('awake', t('legendAwake', { range: clockRange(AWAKE_START, AWAKE_END) })),
          legendItem('asleep', t('legendAsleep')),
        );

        const kindLabel = { work: t('kindWork'), awake: t('kindAwake'), asleep: t('kindAsleep') };
        const cell = (c, zone, ms, first) =>
          h(
            first ? 'th' : 'td',
            { class: `wc-cell wc-cell--${c.kind}`, scope: first ? 'row' : null },
            h('span', { class: `wc-mark wc-mark--${c.kind}`, 'aria-hidden': 'true' }, KIND_MARK[c.kind]),
            ' ',
            h('span', { class: 'wc-cell__time' }, fmtTime(zone, ms)),
            // Seen as "+1"; heard as "next day".
            c.dayDelta ? h('sup', { class: 'ltr wc-cell__shift', 'aria-hidden': 'true' }, signedNumber(c.dayDelta)) : null,
            h('span', { class: 'visually-hidden' }, `${c.dayDelta ? `, ${dayShiftText(c.dayDelta)}` : ''}, ${kindLabel[c.kind]}`),
          );
        const shifted = rows.some((row) => row.cells.some((c) => c.dayDelta));
        const ltr = (text) => h('span', { class: 'ltr' }, text);

        const table = h(
          'table',
          { class: 'table wc-meet' },
          h(
            'thead',
            null,
            h(
              'tr',
              null,
              places.map((p) => h('th', { scope: 'col', lang: p.city || p.local ? null : 'en' }, nameOf(p))),
              places.length > 1 ? h('th', { scope: 'col', class: 'wc-meet__all' }, t('colEveryone')) : null,
            ),
          ),
          h(
            'tbody',
            null,
            rows.map((row) => {
              const all = row.allWork ? 'work' : row.allAwake ? 'awake' : 'asleep';
              return h(
                'tr',
                { class: `wc-meet__row wc-meet__row--${all}`, dataset: { all } },
                row.cells.map((c, i) => cell(c, zones[i], row.epochMs, i === 0)),
                places.length > 1
                  ? h(
                      'td',
                      { class: 'wc-meet__all' },
                      all === 'asleep' ? null : h('span', { class: `wc-mark wc-mark--${all}`, 'aria-hidden': 'true' }, KIND_MARK[all]),
                      all === 'asleep' ? null : h('span', { class: 'visually-hidden' }, kindLabel[all]),
                    )
                  : null,
              );
            }),
          ),
        );

        put(
          meetHost,
          h('h2', { class: 'panel__title' }, t('meetTitle')),
          summary,
          h('p', { class: 'note' }, t('meetIntro', { date: fmtDateLong(from.zone, dayMs) })),
          legend,
          shifted ? fill(h('p', { class: 'note', dataset: { wc: 'legend-shift' } }), t('legendShift'), { plus: ltr(signedNumber(1)), minus: ltr(signedNumber(-1)) }) : null,
          places.length > 1 ? h('p', { class: 'note' }, t('legendAll')) : null,
          // position: relative keeps the hidden cell labels inside the scrolling box,
          // so they cannot widen the page.
          h('div', { class: 'table-wrap', style: { position: 'relative' }, tabindex: '0', role: 'group', 'aria-label': t('meetTitle') }, table),
        );
      }

      // --- wiring ---

      const changed = () => {
        persist();
        update();
      };
      const onDate = () => {
        conv.date = dateInput.value;
        conv.later = false;
        changed();
      };
      const onTime = () => {
        conv.time = timeInput.value;
        conv.later = false;
        changed();
      };
      dateInput.addEventListener('input', onDate);
      dateInput.addEventListener('change', onDate);
      timeInput.addEventListener('input', onTime);
      timeInput.addEventListener('change', onTime);
      fromSelect.addEventListener('change', () => {
        conv.from = fromSelect.value;
        conv.later = false;
        changed();
      });
      toSelect.addEventListener('change', () => {
        conv.to = toSelect.value;
        changed();
      });
      laterBox.addEventListener('change', () => {
        conv.later = laterBox.checked;
        changed();
      });

      const nowButton = h(
        'button',
        {
          type: 'button',
          class: 'btn',
          dataset: { wc: 'now' },
          onclick: () => {
            setToNow();
            dateInput.value = conv.date;
            timeInput.value = conv.time;
            changed();
          },
        },
        icon(ICON.now, { size: 18 }),
        h('span', null, t('now')),
      );

      const swapButton = h(
        'button',
        {
          type: 'button',
          class: 'btn',
          dataset: { wc: 'swap' },
          onclick: () => {
            // Keep the same moment: the answer becomes the question.
            const date = parseDate(conv.date);
            const time = parseTime(conv.time);
            const from = getEntry(conv.from) || local;
            const to = getEntry(conv.to) || local;
            if (date && time) {
              const ms = wallToInstant(from.zone, { ...date, ...time }, { prefer: conv.later ? 'later' : 'earlier' }).epochMs;
              const there = zoneParts(to.zone, ms);
              conv.date = isoDate(there);
              conv.time = isoTime(there);
              // If that time is one that happens twice over there, keep the same one.
              const back = wallToInstant(to.zone, there);
              conv.later = back.kind === 'overlap' && back.later === ms;
              dateInput.value = conv.date;
              timeInput.value = conv.time;
            }
            [conv.from, conv.to] = [conv.to, conv.from];
            fromSelect.value = conv.from;
            toSelect.value = conv.to;
            changed();
          },
        },
        icon(ICON.swap, { size: 18 }),
        h('span', null, tc('swap')),
      );

      const dateField = field(t('dateLabel'), dateInput);
      dateField.append(dateError);
      const timeField = field(t('timeLabel'), timeInput);
      timeField.append(timeError);

      details.append(
        h(
          'section',
          { class: 'panel stack' },
          h('h2', { class: 'panel__title' }, t('elsewhereTitle')),
          h(
            'div',
            { class: 'table-wrap', style: { position: 'relative' } },
            h(
              'table',
              { class: 'table wc-elsewhere' },
              h('thead', null, h('tr', null, h('th', { scope: 'col' }, t('colPlace')), h('th', { scope: 'col' }, t('colTime')))),
              elsewhere,
            ),
          ),
        ),
        h('section', { class: 'panel' }, meetHost),
      );

      viewHost.append(
        h(
          'div',
          { class: 'tool-grid' },
          h(
            'section',
            { class: 'panel stack' },
            h('div', { class: 'row' }, dateField, timeField),
            field(t('fromLabel'), fromSelect),
            notice,
            laterRow,
            field(t('toLabel'), toSelect),
            h('div', { class: 'btn-row' }, nowButton, swapButton),
          ),
          h('section', { class: 'panel stack' }, h('div', { class: 'result' }, resultLabel, resultValue), resultDate, resultMeta, h('div', { class: 'btn-row' }, copy)),
        ),
        details,
      );

      update();
      quiet = false;
      return null;
    }

    renderView();

    return () => {
      if (stopView) stopView();
      stopView = null;
      clearTimeout(sayTimer);
    };
  },
};

// CSS.escape for the ids used in attribute selectors (zone ids contain "/").
function CSS_ESCAPE(value) {
  return typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(value) : String(value).replace(/["\\]/g, '\\$&');
}
