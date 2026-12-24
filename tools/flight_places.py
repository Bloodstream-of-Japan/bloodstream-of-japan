"""行き先の空港の名前。tools/flights_regional.py が使う。

PLACES: IATA コード → (日本語, 英語)。位置は OurAirports から取る。
CAA: 英国民間航空局（CAA）の表での空港名 → IATA コード。MLIT: 国土交通省の表での都市名 → IATA コード。
"""

NAMES = """
TIA ティラナ/Tirana|ALG アルジェ/Algiers|ANU アンティグア/Antigua|EZE ブエノスアイレス/Buenos Aires|PER パース/Perth|SYD シドニー/Sydney|INN インスブルック/Innsbruck
SZG ザルツブルク/Salzburg|VIE ウィーン/Vienna|GYD バクー/Baku|NAS ナッソー/Nassau|BAH バーレーン/Bahrain|ZYL シレット/Sylhet|BGI バルバドス/Barbados|BRU ブリュッセル/Brussels
BDA バミューダ/Bermuda|SJJ サラエボ/Sarajevo|GIG リオデジャネイロ/Rio de Janeiro|GRU サンパウロ/São Paulo|BOJ ブルガス/Burgas|PDV プロヴディフ/Plovdiv|SOF ソフィア/Sofia|VAR ヴァルナ/Varna
YYC カルガリー/Calgary|YHZ ハリファックス/Halifax|YUL モントリオール/Montréal|YOW オタワ/Ottawa|YYZ トロント/Toronto|YVR バンクーバー/Vancouver|YTZ トロント（ビリー・ビショップ）/Toronto (Billy Bishop)|YQB ケベック/Québec
BVC ボアビスタ島/Boa Vista|SID サル島/Sal|GCM グランドケイマン/Grand Cayman|SCL サンティアゴ/Santiago|PEK 北京/Beijing|PKX 北京（大興）/Beijing (Daxing)|TFU 成都/Chengdu|CAN 広州/Guangzhou
TAO 青島/Qingdao|PVG 上海/Shanghai|SZX 深圳/Shenzhen|BOG ボゴタ/Bogotá|DBV ドゥブロヴニク/Dubrovnik|SPU スプリト/Split|ZAD ザダル/Zadar|ZAG ザグレブ/Zagreb|LCA ラルナカ/Larnaca|PFO パフォス/Paphos
BRQ ブルノ/Brno|OSR オストラバ/Ostrava|PRG プラハ/Prague|AAR オーフス/Aarhus|BLL ビルン/Billund|CPH コペンハーゲン/Copenhagen|PUJ プンタカナ/Punta Cana|CAI カイロ/Cairo|HRG ハルガダ/Hurghada
SSH シャルム・エル・シェイク/Sharm El Sheikh|SPX カイロ（スフィンクス）/Cairo (Sphinx)|TLL タリン/Tallinn|ADD アディスアベバ/Addis Ababa|HEL ヘルシンキ/Helsinki|RVN ロヴァニエミ/Rovaniemi
EGC ベルジュラック/Bergerac|BIQ ビアリッツ/Biarritz|BOD ボルドー/Bordeaux|CCF カルカソンヌ/Carcassonne|CMF シャンベリ/Chambéry|GNB グルノーブル/Grenoble|LIG リモージュ/Limoges|LYS リヨン/Lyon
MRS マルセイユ/Marseille|MPL モンペリエ/Montpellier|NTE ナント/Nantes|NCE ニース/Nice|CDG パリ/Paris|ORY パリ（オルリー）/Paris (Orly)|PIS ポワティエ/Poitiers|RNS レンヌ/Rennes|SXB ストラスブール/Strasbourg
LDE ルルド/Lourdes|TLS トゥールーズ/Toulouse|TBS トビリシ/Tbilisi|BER ベルリン/Berlin|BRE ブレーメン/Bremen|CGN ケルン・ボン/Cologne Bonn|DUS デュッセルドルフ/Düsseldorf|FRA フランクフルト/Frankfurt
HHN フランクフルト（ハーン）/Frankfurt Hahn|HAM ハンブルク/Hamburg|HAJ ハノーファー/Hanover|FKB カールスルーエ/Karlsruhe|LBC リューベック/Lübeck|FMM メミンゲン/Memmingen|MUC ミュンヘン/Munich|FMO ミュンスター/Münster
NUE ニュルンベルク/Nuremberg|STR シュトゥットガルト/Stuttgart|ACC アクラ/Accra|GIB ジブラルタル/Gibraltar|ATH アテネ/Athens|CHQ ハニア/Chania|CFU コルフ島/Corfu|HER イラクリオン/Heraklion|EFL ケファロニア島/Kefalonia
KGS コス島/Kos|JMK ミコノス島/Mykonos|PVK プレヴェザ/Preveza|RHO ロードス島/Rhodes|SKG テッサロニキ/Thessaloniki|JSI スキアトス島/Skiathos|JTR サントリーニ島/Santorini|ZTH ザキントス島/Zakynthos
HKG 香港/Hong Kong|BUD ブダペスト/Budapest|DEB デブレツェン/Debrecen|KEF レイキャビク/Reykjavík|AMD アーメダバード/Ahmedabad|ATQ アムリトサル/Amritsar|BLR ベンガルール/Bengaluru|MAA チェンナイ/Chennai
DEL デリー/Delhi|GOI ゴア/Goa|HYD ハイデラバード/Hyderabad|BOM ムンバイ/Mumbai|ORK コーク/Cork|DUB ダブリン/Dublin|NOC ノック/Knock|KIR ケリー/Kerry|SNN シャノン/Shannon|TLV テルアビブ/Tel Aviv
AOI アンコーナ/Ancona|BRI バーリ/Bari|BGY ベルガモ/Bergamo|BLQ ボローニャ/Bologna|BDS ブリンディジ/Brindisi|CAG カリアリ/Cagliari|CTA カターニア/Catania|FLR フィレンツェ/Florence|GOA ジェノバ/Genoa
SUF ラメーツィア・テルメ/Lamezia Terme|LIN ミラノ（リナーテ）/Milan (Linate)|MXP ミラノ/Milan|NAP ナポリ/Naples|OLB オルビア/Olbia|PMO パレルモ/Palermo|PEG ペルージャ/Perugia|PSR ペスカーラ/Pescara
PSA ピサ/Pisa|CIA ローマ（チャンピーノ）/Rome (Ciampino)|FCO ローマ/Rome|TRS トリエステ/Trieste|TRN トリノ/Turin|VCE ベネチア/Venice|VRN ヴェローナ/Verona|KIN キングストン/Kingston|MBJ モンテゴベイ/Montego Bay
HND 東京（羽田）/Tokyo (Haneda)|NRT 東京（成田）/Tokyo (Narita)|AMM アンマン/Amman|NBO ナイロビ/Nairobi|PRN プリシュティナ/Pristina|KWI クウェート/Kuwait|RIX リガ/Riga|BEY ベイルート/Beirut
KUN カウナス/Kaunas|PLQ パランガ/Palanga|VNO ビリニュス/Vilnius|LUX ルクセンブルク/Luxembourg|SKP スコピエ/Skopje|KUL クアラルンプール/Kuala Lumpur|MLE マレ/Malé|MLA マルタ/Malta|MRU モーリシャス/Mauritius
CUN カンクン/Cancún|MEX メキシコシティ/Mexico City|AGA アガディール/Agadir|CMN カサブランカ/Casablanca|FEZ フェズ/Fez|RAK マラケシュ/Marrakesh|RBA ラバト/Rabat|TNG タンジェ/Tangier|AMS アムステルダム/Amsterdam
EIN アイントホーフェン/Eindhoven|RTM ロッテルダム/Rotterdam|ABV アブジャ/Abuja|LOS ラゴス/Lagos|BGO ベルゲン/Bergen|OSL オスロ/Oslo|TRF サンネフヨル/Sandefjord|SVG スタヴァンゲル/Stavanger|TOS トロムソ/Tromsø
TRD トロンハイム/Trondheim|MCT マスカット/Muscat|ISB イスラマバード/Islamabad|BZG ビドゴシュチ/Bydgoszcz|GDN グダニスク/Gdańsk|KTW カトヴィツェ/Katowice|KRK クラクフ/Kraków|LCJ ウッチ/Łódź|LUZ ルブリン/Lublin
POZ ポズナン/Poznań|RZE ジェシュフ/Rzeszów|SZZ シュチェチン/Szczecin|WAW ワルシャワ/Warsaw|WMI ワルシャワ（モドリン）/Warsaw (Modlin)|WRO ヴロツワフ/Wrocław|FAO ファロ/Faro|LIS リスボン/Lisbon|OPO ポルト/Porto
FNC マデイラ島/Madeira|DOH ドーハ/Doha|ICN ソウル（仁川）/Seoul (Incheon)|GMP ソウル（金浦）/Seoul (Gimpo)|RMO キシナウ/Chișinău|TGD ポドゴリツァ/Podgorica|TIV ティヴァト/Tivat|BEG ベオグラード/Belgrade
CPT ケープタウン/Cape Town|JNB ヨハネスブルグ/Johannesburg|BCM バカウ/Bacău|GHV ブラショフ/Brașov|BBU ブカレスト（バネアサ）/Bucharest (Băneasa)|OTP ブカレスト/Bucharest|CLJ クルージュ・ナポカ/Cluj-Napoca
CND コンスタンツァ/Constanța|CRA クラヨーヴァ/Craiova|IAS ヤシ/Iași|SUJ サトゥ・マーレ/Satu Mare|SBZ シビウ/Sibiu|SCV スチャヴァ/Suceava|TSR ティミショアラ/Timișoara|KGL キガリ/Kigali|JED ジェッダ/Jeddah
MED メディナ/Medina|RUH リヤド/Riyadh|SIN シンガポール/Singapore|BTS ブラチスラバ/Bratislava|KSC コシツェ/Košice|TAT ポプラド/Poprad|LJU リュブリャナ/Ljubljana|LCG ア・コルーニャ/A Coruña|ALC アリカンテ/Alicante
LEI アルメリア/Almería|OVD アストゥリアス/Asturias|BCN バルセロナ/Barcelona|BIO ビルバオ/Bilbao|CDT カステリョン/Castellón|GRO ジローナ/Girona|IBZ イビサ島/Ibiza|MAD マドリード/Madrid|MAH メノルカ島/Menorca
AGP マラガ/Málaga|RMU ムルシア/Murcia|PMI マヨルカ島/Mallorca|REU レウス/Reus|SDR サンタンデール/Santander|SCQ サンティアゴ・デ・コンポステーラ/Santiago de Compostela|SVQ セビリア/Seville|VLC バレンシア/Valencia
VGO ビーゴ/Vigo|ZAZ サラゴサ/Zaragoza|ACE ランサローテ島/Lanzarote|FUE フエルテベントゥラ島/Fuerteventura|LPA グラン・カナリア島/Gran Canaria|TFS テネリフェ島/Tenerife|CMB コロンボ/Colombo|UVF セントルシア/St Lucia
GOT ヨーテボリ/Gothenburg|ARN ストックホルム/Stockholm|BSL バーゼル/Basel|GVA ジュネーブ/Geneva|ZRH チューリッヒ/Zurich|TPE 台北/Taipei|TSA 台北（松山）/Taipei (Songshan)|BKK バンコク/Bangkok|DMK バンコク（ドンムアン）/Bangkok (Don Mueang)
POS ポートオブスペイン/Port of Spain|NBE エンフィダ/Enfidha|TUN チュニス/Tunis|ESB アンカラ/Ankara|AYT アンタルヤ/Antalya|BJV ボドルム/Bodrum|DLM ダラマン/Dalaman|IST イスタンブール/Istanbul
SAW イスタンブール（サビハ・ギョクチェン）/Istanbul (Sabiha Gökçen)|ADB イズミル/İzmir|AUH アブダビ/Abu Dhabi|DXB ドバイ/Dubai|HAN ハノイ/Hanoi|SGN ホーチミン/Ho Chi Minh City
ATL アトランタ/Atlanta|AUS オースティン/Austin|BWI ボルチモア/Baltimore|BOS ボストン/Boston|CLT シャーロット/Charlotte|ORD シカゴ/Chicago|CVG シンシナティ/Cincinnati|DFW ダラス/Dallas|DEN デンバー/Denver
DTW デトロイト/Detroit|IAH ヒューストン/Houston|LAS ラスベガス/Las Vegas|LAX ロサンゼルス/Los Angeles|MIA マイアミ/Miami|MSP ミネアポリス/Minneapolis|BNA ナッシュビル/Nashville|MSY ニューオーリンズ/New Orleans
JFK ニューヨーク（JFK）/New York (JFK)|EWR ニューアーク/Newark|MCO オーランド/Orlando|PHL フィラデルフィア/Philadelphia|PHX フェニックス/Phoenix|PIT ピッツバーグ/Pittsburgh|PDX ポートランド/Portland
RDU ローリー・ダーラム/Raleigh-Durham|SLC ソルトレイクシティ/Salt Lake City|SAN サンディエゴ/San Diego|SFO サンフランシスコ/San Francisco|SEA シアトル/Seattle|TPA タンパ/Tampa|IAD ワシントン（ダレス）/Washington (Dulles)
BFS ベルファスト（国際）/Belfast (International)|NCL ニューカッスル/Newcastle|BHD ベルファスト（シティ）/Belfast (City)|INV インヴァネス/Inverness|ABZ アバディーン/Aberdeen|IOM マン島/Isle of Man|LDY デリー（北アイルランド）/Derry
GCI ガーンジー島/Guernsey|GLA グラスゴー/Glasgow|JER ジャージー島/Jersey|DND ダンディー/Dundee|EDI エディンバラ/Edinburgh|NQY ニューキー/Newquay|MAN マンチェスター/Manchester
LHR ロンドン（ヒースロー）/London (Heathrow)|LGW ロンドン（ガトウィック）/London (Gatwick)|STI サンティアゴ（ドミニカ共和国）/Santiago (Dominican Republic)|SDQ サントドミンゴ/Santo Domingo|AUA アルバ/Aruba
PTY パナマシティ/Panama City|SAL サンサルバドル/San Salvador|GYE グアヤキル/Guayaquil|SXM シント・マールテン/Sint Maarten|PLS タークス・カイコス/Turks and Caicos|SJO サンホセ/San José|GEO ジョージタウン/Georgetown
LIM リマ/Lima|LIR リベリア（コスタリカ）/Liberia (Costa Rica)|GUA グアテマラシティ/Guatemala City|SJD ロスカボス/Los Cabos|MDE メデジン/Medellín|POP プエルトプラタ/Puerto Plata|AKL オークランド/Auckland
CUR キュラソー/Curaçao|UIO キト/Quito|GND グレナダ/Grenada|CTG カルタヘナ/Cartagena|SAP サンペドロスーラ/San Pedro Sula|GDL グアダラハラ/Guadalajara|SKB セントキッツ/St Kitts|PVR プエルトバジャルタ/Puerto Vallarta
SVD セントビンセント/St Vincent|PDL ポンタ・デルガダ/Ponta Delgada|TAS タシケント/Tashkent|DSS ダカール/Dakar|BZE ベリーズシティ/Belize City|LGG リエージュ/Liège|MNL マニラ/Manila|TQO トゥルム/Tulum|FOC 福州/Fuzhou
MTY モンテレイ/Monterrey|PEI ペレイラ/Pereira|DOM ドミニカ国/Dominica|AXA アンギラ/Anguilla|CLO カリ/Cali|BON ボネール/Bonaire|TAB トバゴ/Tobago|PBC プエブラ/Puebla
ABQ アルバカーキ/Albuquerque|ACK ナンタケット/Nantucket|AVL アッシュビル/Asheville|BDL ハートフォード/Hartford|BGR バンゴー/Bangor|BQN アグアディーヤ/Aguadilla|BTV バーリントン/Burlington|BUF バッファロー/Buffalo
BUR バーバンク/Burbank|BZN ボーズマン/Bozeman|CAE コロンビア/Columbia|CHO シャーロッツビル/Charlottesville|CHS チャールストン/Charleston|CLE クリーブランド/Cleveland|CMH コロンバス/Columbus
DAL ダラス（ラブフィールド）/Dallas (Love Field)|DCA ワシントン/Washington|DJT ウェストパームビーチ/West Palm Beach|DSM デモイン/Des Moines|EYW キーウェスト/Key West|FLL フォートローダーデール/Fort Lauderdale
GRR グランドラピッズ/Grand Rapids|GSO グリーンズボロ/Greensboro|GSP グリーンビル/Greenville|HHH ヒルトンヘッド/Hilton Head|HNL ホノルル/Honolulu|HOU ヒューストン（ホビー）/Houston (Hobby)|ILM ウィルミントン/Wilmington
IND インディアナポリス/Indianapolis|JAC ジャクソンホール/Jackson Hole|JAX ジャクソンビル/Jacksonville|LEX レキシントン/Lexington|LIT リトルロック/Little Rock|MCI カンザスシティ/Kansas City|MDW シカゴ（ミッドウェー）/Chicago (Midway)
MEM メンフィス/Memphis|MKE ミルウォーキー/Milwaukee|MSN マディソン/Madison|MVY マーサズ・ヴィニヤード島/Martha's Vineyard|MYR マートルビーチ/Myrtle Beach|OKC オクラホマシティ/Oklahoma City|OMA オマハ/Omaha
ONT オンタリオ（カリフォルニア）/Ontario (California)|ORF ノーフォーク/Norfolk|PVD プロビデンス/Providence|PWM ポートランド（メイン）/Portland (Maine)|RIC リッチモンド/Richmond|ROA ロアノーク/Roanoke|ROC ロチェスター/Rochester
RSW フォートマイヤーズ/Fort Myers|SAT サンアントニオ/San Antonio|SAV サバンナ/Savannah|SBN サウスベンド/South Bend|SDF ルイビル/Louisville|SJU サンフアン/San Juan|SMF サクラメント/Sacramento|SNA サンタアナ/Santa Ana
SRQ サラソータ/Sarasota|STL セントルイス/St. Louis|STT セントトーマス島/St. Thomas|STX セントクロイ島/St. Croix|SYR シラキュース/Syracuse|TUL タルサ/Tulsa|TYS ノックスビル/Knoxville|VPS デスティン/Destin|XNA フェイエットビル/Fayetteville
CRK クラーク/Clark|CEB セブ/Cebu|PUS 釜山/Busan|CJJ 清州/Cheongju|TAE 大邱/Daegu|CJU 済州/Jeju|KHH 高雄/Kaohsiung|RMQ 台中/Taichung|CGK ジャカルタ/Jakarta|DPS デンパサール/Denpasar|KTM カトマンズ/Kathmandu|DAC ダッカ/Dhaka
BWN バンダルスリブガワン/Bandar Seri Begawan|DAD ダナン/Da Nang|MFM マカオ/Macau|UBN ウランバートル/Ulaanbaatar|HRB ハルビン/Harbin|HAK 海口/Haikou|HGH 杭州/Hangzhou|CKG 重慶/Chongqing|DLC 大連/Dalian|CGQ 長春/Changchun
TSN 天津/Tianjin|XMN 厦門/Xiamen|SHE 瀋陽/Shenyang|TNA 済南/Jinan|NKG 南京/Nanjing|WUX 無錫/Wuxi|CNX チェンマイ/Chiang Mai|CNS ケアンズ/Cairns|BNE ブリスベン/Brisbane|MEL メルボルン/Melbourne
POM ポートモレスビー/Port Moresby|ROR コロール/Koror|NAN ナンディ/Nadi|GUM グアム/Guam|SPN サイパン/Saipan|PPT パペーテ/Papeete
"""
PLACES = {}
for item in NAMES.replace("\n", "|").split("|"):
    if item:
        code, names = item.split(" ", 1)
        PLACES[code] = tuple(names.split("/"))

CAA = dict(item.rsplit("=", 1) for item in """
PERTH (AUSTRALIA)=PER|BAKU (HEYDER ALIYEV INT'L)=GYD|BRIDGETOWN=BGI|RIO DE JANEIRO (GALEAO)=GIG|SAO PAULO (GUARULHOS)=GRU|HALIFAX INT=YHZ|MONTREAL (DORVAL)=YUL|OTTAWA INTERNATIONAL=YOW
BOA VISTA (RABIL)=BVC|ILHA DO SAL C.VERDE=SID|SANTIAGO DE CHILE=SCL|BEIJING DAXING INTERNATIONAL AIRPORT=PKX|CHENGDU TIANFU=TFU|GUANGZHOU BAIYUN INTERNATIONAL=CAN|SHANGHAI (PU DONG)=PVG
SHENZHEN (HUANGTIAN)=SZX|BOGOTA=BOG|BRNO (TURANY)=BRQ|AARHUS (TIRSTRUP)=AAR|SHARM EL SHEIKH (OPHIRA)=SSH|SPHINX INTERNATIONAL=SPX|TALLIN=TLL|CHAMBERY=CMF|PARIS (CHARLES DE GAULLE)=CDG
TARBES-LOURDES INTERNATIONAL=LDE|TOULOUSE (BLAGNAC)=TLS|BERLIN BRANDENBURG=BER|DUSSELDORF=DUS|FRANKFURT MAIN=FRA|HAHN=HHN|KARLSRUHE/BADEN BADEN=FKB|LUBECK=LBC|MEMMINGEN ALLGAU=FMM|MUNSTER-OSNABRUCK=FMO
KEFALLINIA=EFL|MIKONOS=JMK|SALONIKA=SKG|THIRA (SANTORINI)=JTR|ZAKINTHOS=ZTH|HONG KONG (CHEK LAP KOK)=HKG|KEFLAVIK=KEF|BANGALORE (BENGALURU)=BLR|GOA INTERNATIONAL=GOI|HYDERABAD ( RAJIV GHANDI )=HYD
IRELAND WEST(KNOCK)=NOC|KERRY COUNTY=KIR|BARI (PALESE)=BRI|CAGLIARI (ELMAS)=CAG|CATANIA (FONTANAROSSA)=CTA|LAMETIA-TERME=SUF|MILAN (LINATE)=LIN|MILAN (MALPENSA)=MXP|ROME (CIAMPINO)=CIA|ROME (FIUMICINO)=FCO
TRIESTE (RONCHI DEI LEGIONARI)=TRS|VERONA VILLAFRANCA=VRN|TOKYO (HANEDA)=HND|KUALA LUMPUR (SEPANG)=KUL|MALE INTERNATIONAL=MLE|AGADIR (AL MASSIRA)=AGA|CASABLANCA MOHAMED V=CMN|TANGIERS (IBN BATUTA)=TNG
OSLO (GARDERMOEN)=OSL|SANDEFJORD(TORP)=TRF|TROMSOE=TOS|TRONDHEIM (VAERNES)=TRD|ISLAMABAD INTERNATIONAL AIRPORT=ISB|LODZ LUBLINEK=LCJ|LUBLIN (PORT LOTNICZY)=LUZ|SZCZECIN (GOLENOW)=SZZ|WARSAW (CHOPIN)=WAW
WARSAW (MODLIN MASOVIA)=WMI|OPORTO (PORTUGAL)=OPO|FUNCHAL=FNC|DOHA HAMAD=DOH|SEOUL (INCHEON)=ICN|CHISINAU INTERNATIONAL=RMO|BACAU=BCM|BRASOV-GHIMBAV=GHV|BUCHAREST (BANEASA)=BBU|BUCHAREST (OTOPENI)=OTP
CLUJ NAPOCA=CLJ|CONSTANTA=CND|IASI=IAS|TIMISOARA=TSR|KOSICE=KSC|TATRY-POPRAD=TAT|A CORUNA=LCG|ALMERIA=LEI|CASTELLON COSTA AZAHAR=CDT|IBIZA=IBZ|MADRID=MAD|MAHON=MAH|MALAGA=AGP|MURCIA INTERNATIONAL=RMU
PALMA DE MALLORCA=PMI|SANTIAGO DE COMPOSTELA (SPAIN)=SCQ|ARRECIFE=ACE|FUERTEVENTURA=FUE|LAS PALMAS=LPA|TENERIFE (SURREINA SOFIA)=TFS|ST LUCIA (HEWANORRA)=UVF|GOTEBORG (LANDVETTER)=GOT
STOCKHOLM (ARLANDA)=ARN|BALE MULHOUSE=BSL|BANGKOK SUVARNABHUMI=BKK|ENFIDHA - HAMMAMET INTL=NBE|ANKARA (ESENBOGA)=ESB|BODRUM (MILAS)=BJV|ISTANBUL (SABIHA GOKCEN)=SAW|IZMIR (ADNAN MENDERES)=ADB
ABU DHABI INTERNATIONAL=AUH|AUSTIN (BERGSTROM)=AUS|CHICAGO (O'HARE)=ORD|DALLAS/FORT WORTH=DFW|DENVER INTERNATIONAL=DEN|LOS ANGELES INTERNATIONAL=LAX|MIAMI INTERNATIONAL=MIA|MINNEAPOLIS-ST PAUL=MSP
NASHVILLE METROPOLITAN=BNA|NEW YORK (JF KENNEDY)=JFK|NEW YORK (NEWARK)=EWR|PHILADELPHIA INTERNATIONAL=PHL|PORTLAND (OREGON)=PDX|RALEIGH=RDU|SEATTLE (TACOMA)=SEA|WASHINGTON (DULLES)=IAD
BELFAST INTERNATIONAL=BFS|BELFAST CITY (GEORGE BEST)=BHD|CITY OF DERRY (EGLINTON)=LDY|BUENOS AIRES=EZE|MILAN=MXP|MONTREAL=YUL|KINGSTON=KIN|GDANSK=GDN|WROCLAW=WRO|KRAKOW=KRK|POZNAN=POZ|RZESZOW=RZE
CANCUN=CUN|SEVILLE=SVQ|FEZ=FEZ|PARIS (ORLY)=ORY|ANTIGUA=ANU|SAN JUAN=SJU
""".strip().replace("\n", "|").split("|"))

ENGLISH = {en.upper(): code for code, (_, en) in PLACES.items()}


def from_caa(name):
    name = name.strip()
    return CAA.get(name) or ENGLISH.get(name)


# 国土交通省の表の都市名。空港が2つある都市は、便の多いほうか、羽田・関空からの便が使うほうにしている
MLIT = {ja: code for code, (ja, _) in PLACES.items()}
MLIT |= {"ソウル": "ICN", "深セン": "SZX", "マドリッド": "MAD", "ニューヨーク": "JFK", "ワシントンD.C.": "IAD"}
