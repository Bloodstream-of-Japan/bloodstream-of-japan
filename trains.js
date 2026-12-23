// ===== 実車風の電車アイコン =====
// 路線ごとに、いま走っている代表的な形式の色・帯・顔つき・ドア数を描く。
// 写真や鉄道会社のロゴは使わず、すべてこのファイルで一から描いている。
//
// 1両の側面は上端 0 ～ 下端 1 の高さで指定する。
//   model  形式名 [日本語, 英語]      cars  標準的な両数
//   shape  先頭の形（SHAPES を参照）  body  車体の色
//   bands  帯 [上端, 下端, 色]        face  先頭部の色     mask  前面窓まわりの色
//   doors  片側のドア数               door  ドアの色（省略時は車体と同じ）
//   chin   前面下部の帯の色（chinTall で太く）           nose / noseEdge  長い鼻の色とふちの色
//   doorEdge  ドア両わきの縦線の色    endDoor  連結側の端に片開きドアがあるか
//   faceEdge  先頭部のふちの色        endPanel  運転台のすぐ後ろの塗り分け { color, edge, from }
//   coupling  連結面のふちの色        deck  2階建て（窓が上下2列）で、窓の間に入る帯の色 [左, 中, 右]
//   doorPanel  ドア両脇の窓まわりの色（panelW はその幅）
//   strip  窓をつなぐ帯の色（黒い連続窓など）  roof 屋根  skirt 床下
const STEEL = "#c8ced6";
const WHITE = "#f5f7f9";
const GLASS = "#1b2735";

// 先頭の形: 鼻の長さ、下端の引っ込み、屋根の丸み
const SHAPES = {
  flat: { nose: 1.2, chin: 0, round: 1.5 },
  slant: { nose: 3.6, chin: 0.6, round: 2 },
  round: { nose: 4, chin: 1, round: 5 },
  tube: { nose: 2, chin: 0.4, round: 7 },
  sharp: { nose: 13, chin: 1.5, round: 4 },
  duck: { nose: 17, chin: 1, round: 4 },
  long: { nose: 23, chin: 1, round: 4 }
};

// 腰の帯と、窓上の帯
const waist = (...colors) => colors.map((c, i) => [0.64 + (i * 0.17) / colors.length, 0.64 + ((i + 1) * 0.17) / colors.length, c]);
const upper = color => [0.09, 0.17, color];

const jrEast = (model, cars, colors, extra) => ({
  model, cars, shape: "flat", body: STEEL, doors: 4, mask: "#2c3a4f",
  face: WHITE, chin: colors[0], bands: [upper(colors[0]), ...waist(...colors)], ...extra
});
const osakaMetro = (model, cars, colors, extra) => ({
  model, cars, shape: "flat", body: STEEL, doors: 4, mask: "#2c3a4f",
  face: STEEL, chin: colors[0], bands: waist(...colors), ...extra
});
const nycSubway = (model, cars, extra) => ({
  model, cars, shape: "flat", body: "#bfc6ce", doors: 3, mask: "#2c3a4f", face: "#aeb6bf",
  bands: [[0.68, 0.7, "#8d969f"], [0.76, 0.78, "#8d969f"]], ...extra
});
// 新しい地下鉄車両は、黒い前面の下側だけ色が付く
const nycBlackFace = (model, cars, chin, extra) => nycSubway(model, cars, { face: "#15181d", chin, chinTall: true, bands: [], ...extra });
const MAROON = "#8c2632";
const tubeStock = (model, cars, extra) => ({
  model, cars, shape: "tube", body: WHITE, doors: 2, endDoor: true, door: "#dc241f", mask: "#2c3a4f", face: "#dc241f",
  bands: [[0.8, 1, "#113b92"]], ...extra
});

const R211 = nycSubway(["R211", "R211"], 10, {
  doors: 4, face: "#2348a8", faceEdge: WHITE, bands: [], endPanel: { color: "#2b3f86", edge: "#e8c62c", from: 0 }
});

const N700S = {
  model: ["N700S", "N700S"], cars: 16, shape: "duck", body: WHITE, doors: 2, face: WHITE, mask: GLASS,
  bands: [[0.6, 0.68, "#0b3f9c"], [0.72, 0.75, "#0b3f9c"]]
};
const N700_SAKURA = {
  model: ["N700系7000・8000番台", "N700-7000/8000 series"], cars: 8, shape: "duck", body: "#e3edef", doors: 2, face: "#e3edef", mask: GLASS,
  bands: [[0.6, 0.67, "#1c2f63"], [0.67, 0.69, "#b99a55"]]
};
const E5 = {
  model: ["E5系・H5系", "E5/H5 series"], cars: 10, shape: "long", body: "#e8edf0", doors: 2, face: "#17918c", mask: GLASS,
  bands: [[0, 0.6, "#17918c"], [0.6, 0.66, "#e8388a"]]
};
const KEIKYU = {
  model: ["新1000形", "N1000 series"], cars: 8, shape: "slant", body: "#d8101f", doors: 3, face: "#d8101f", mask: "#2c3a4f", chin: "#f6f1e6",
  bands: [[0.24, 0.62, "#f6f1e6"]]
};
const JRW_223 = {
  model: ["223系・225系", "223/225 series"], cars: 8, shape: "slant", body: "#d3d5d6", doors: 3, face: "#8d949c", mask: "#2c3a4f",
  bands: [[0.63, 0.67, "#6b4a35"], [0.67, 0.7, WHITE], [0.7, 0.75, "#2b62b4"], [0.75, 0.78, "#c9a27a"]]
};
const JRW_221 = {
  model: ["221系", "221 series"], cars: 8, shape: "slant", body: "#f1ead6", doors: 3, face: "#f1ead6", mask: "#2c3a4f",
  bands: [[0.64, 0.68, "#7a4a35"], [0.7, 0.75, "#2a63ad"]]
};
const JRW_321 = {
  model: ["207系・321系", "207/321 series"], cars: 7, shape: "slant", body: "#bfc3c6", doors: 4, face: "#1a2236", mask: "#2c3a4f",
  bands: [[0.63, 0.7, "#1d2b4f"], [0.7, 0.73, WHITE], [0.73, 0.78, "#f08a1d"]]
};
const HANKYU = {
  shape: "flat", body: "#64182c", doors: 3, face: "#64182c", mask: "#2c3a4f", bands: [[0, 0.1, "#efe6cf"]], sill: "#c9b79a"
};
const KINTETSU_8A = {
  model: ["8A系", "8A series"], cars: 4, shape: "slant", body: "#c4122f", doors: 4, face: "#c4122f", mask: "#2c3a4f",
  bands: [[0.62, 0.9, WHITE]]
};
const KINTETSU_RED = {
  shape: "flat", body: "#f3efe6", doors: 4, face: "#f3efe6", mask: "#7d1a28", bands: [[0.16, 0.64, "#a01c2e"]]
};
const NANKAI_8300 = {
  model: ["8300系", "8300 series"], cars: 4, shape: "slant", body: STEEL, doors: 4, face: "#23358f", mask: "#2c3a4f", chin: "#f08300",
  bands: [[0.1, 0.13, "#23358f"], [0.13, 0.17, "#f08300"], [0.65, 0.69, "#23358f"], [0.69, 0.74, "#f08300"]]
};
const S7 = tubeStock(["S7形", "S7 Stock"], 7, { shape: "slant", doors: 3, endDoor: false });

const TRAIN_LIVERIES = {
  tokyo: {
    tokaido_shinkansen: N700S,
    tohoku_shinkansen: E5,
    joetsu_shinkansen: {
      model: ["E7系・W7系", "E7/W7 series"], cars: 12, shape: "duck", body: "#f5f1e8", doors: 2, face: "#2348d8", mask: GLASS, nose: "#2348d8", noseEdge: "#b5733c",
      bands: [[0, 0.16, "#2a62c0"], [0.63, 0.69, "#2348d8"], [0.69, 0.72, "#b5733c"]]
    },
    yamanote: {
      model: ["E235系0番台", "E235-0 series"], cars: 11, shape: "flat", body: STEEL, doors: 4, door: "#80c241", mask: "#2c3a4f",
      face: "#80c241", bands: []
    },
    chuo_rapid: jrEast(["E233系0番台", "E233-0 series"], 12, ["#f15a22"]),
    sobu_rapid: jrEast(["E235系1000番台", "E235-1000 series"], 11, ["#1f45c8", "#f0e2bb"], { face: "#1f45c8", chin: "#f0e2bb" }),
    keihin_tohoku: jrEast(["E233系1000番台", "E233-1000 series"], 10, ["#00b2e5"]),
    saikyo: jrEast(["E233系7000番台", "E233-7000 series"], 10, ["#00ac7f"]),
    tokaido_local: jrEast(["E233系3000番台", "E233-3000 series"], 15, ["#f68b1e", "#00863f"]),
    keiyo: jrEast(["E233系5000番台", "E233-5000 series"], 10, ["#c9242f"]),
    joban: jrEast(["E231系0番台", "E231-0 series"], 10, ["#00a968", "#a9cc38"], { face: "#d5dade" }),
    nex: {
      model: ["E259系", "E259 series"], cars: 6, shape: "slant", body: "#d3d7db", doors: 2, face: "#d3d7db", mask: "#2c3a4f",
      strip: "#20252c", bands: [[0, 0.14, "#dd3a55"]]
    },
    tokyu_toyoko: {
      model: ["5050系", "5050 series"], cars: 8, shape: "slant", body: STEEL, doors: 4, face: WHITE, mask: "#2c3a4f", chin: "#e0243c",
      bands: [upper("#e8687c"), [0.63, 0.77, "#e8546c"]]
    },
    tokyu_denentoshi: {
      model: ["2020系", "2020 series"], cars: 10, shape: "round", body: STEEL, doors: 4, face: WHITE, mask: "#2c3a4f", chin: "#00a088",
      bands: [[0.06, 0.13, "#00a088"], [0.13, 0.17, WHITE]]
    },
    tokyu_meguro: {
      model: ["3000系", "3000 series"], cars: 8, shape: "slant", body: STEEL, doors: 4, face: WHITE, mask: "#2c3a4f", chin: "#e0301e",
      bands: [[0.09, 0.14, "#e0301e"], [0.62, 0.72, "#e0301e"], [0.72, 0.74, WHITE], [0.74, 0.79, "#1d2c6b"]]
    },
    odakyu: {
      model: ["5000形", "5000 series"], cars: 10, shape: "slant", body: STEEL, doors: 4, face: "#10151c", mask: "#2c3a4f", chin: "#1f7fe0",
      bands: [[0.62, 0.66, "#0c3f9e"], [0.66, 0.75, "#1f8ae6"]]
    },
    keio: {
      model: ["8000系", "8000 series"], cars: 10, shape: "slant", body: STEEL, doors: 4, face: "#f4efe2", mask: "#2c3a4f", chin: "#b5104f",
      bands: [[0.09, 0.14, "#d9187c"], [0.64, 0.74, "#d9187c"], [0.74, 0.78, "#1b2f8a"]]
    },
    seibu_ikebukuro: {
      model: ["40000系", "40000 series"], cars: 10, shape: "round", body: STEEL, doors: 4, door: "#a9cfe8", face: "#1583cf", mask: "#2c3a4f", chin: "#4fd08a",
      bands: []
    },
    tobu_tojo: {
      model: ["50000系", "50000 series"], cars: 10, shape: "slant", body: STEEL, doors: 4, face: "#f58a1f", mask: "#2c3a4f",
      bands: []
    },
    tobu_skytree: {
      model: ["10000系", "10000 series"], cars: 6, shape: "flat", body: STEEL, doors: 4, face: STEEL, mask: "#2c3a4f", chin: "#a3123f",
      bands: [[0.64, 0.75, "#a3123f"]]
    },
    keisei_skyliner: {
      model: ["AE形", "AE series"], cars: 8, shape: "sharp", body: "#eef0f4", doors: 2, face: "#1f3f9e", mask: GLASS, nose: "#1f3f9e",
      bands: [[0, 0.1, "#2b2f45"]]
    },
    keikyu_main: KEIKYU,
    keikyu_yokohama: KEIKYU,
    tsukuba_express: {
      model: ["TX-2000系", "TX-2000 series"], cars: 6, shape: "slant", body: "#d3d7dc", doors: 4, face: STEEL, mask: "#1c4a63",
      bands: [[0.08, 0.17, "#d9516a"]]
    },
    ginza: {
      model: ["1000系", "1000 series"], cars: 6, shape: "flat", body: "#fbc916", doors: 3, face: "#fbc916", mask: "#2c3a4f",
      bands: [[0, 0.13, "#9b2c22"]]
    },
    marunouchi: {
      model: ["2000系", "2000 series"], cars: 6, shape: "round", body: "#e0182a", doors: 3, face: "#e0182a", mask: "#2c3a4f",
      bands: [], wave: WHITE
    },
    hibiya: {
      model: ["13000系", "13000 series"], cars: 7, shape: "slant", body: "#ccd2d9", doors: 4, face: "#8f98a3", mask: "#2c3a4f",
      bands: [[0.09, 0.13, WHITE], [0.64, 0.7, WHITE], [0.7, 0.76, "#8f9aa6"]]
    },
    tozai_tokyo: {
      model: ["15000系・05系", "15000/05 series"], cars: 10, shape: "slant", body: STEEL, doors: 4, face: "#1ea7dd", mask: "#2c3a4f",
      bands: [[0.09, 0.16, "#1ea7dd"], [0.61, 0.69, "#1ea7dd"], [0.69, 0.72, WHITE], [0.72, 0.76, "#143f8a"]]
    },
    toei_asakusa: {
      model: ["5500形", "5500 series"], cars: 8, shape: "slant", body: "#9ea3a8", doors: 3, doorEdge: "#e8475f", face: WHITE, faceEdge: "#e8475f", mask: "#1b222b",
      bands: [[0.03, 0.12, "#e8475f"]]
    },
    toei_mita: {
      model: ["6500形", "6500 series"], cars: 8, shape: "flat", body: "#c3c7cc", doors: 4, doorPanel: "#2f62dc", panelW: 2.3, face: "#2f7fe8", mask: "#1b222b",
      bands: []
    },
    toei_shinjuku: {
      model: ["10-300形", "10-300 series"], cars: 10, shape: "flat", body: "#aeb3b6", doors: 4, face: WHITE, mask: "#2c3a4f", chin: "#8fdc3c",
      bands: [[0.61, 0.65, "#23358f"], [0.65, 0.76, "#8fdc3c"]]
    },
    oedo: {
      model: ["12-600形・12-000形", "12-600/12-000 series"], cars: 8, shape: "round", body: "#d5d9dd", doors: 3, face: "#d5d9dd", mask: "#2c3a4f", chin: "#c4123f",
      bands: [[0.62, 0.72, "#c4123f"], [0.74, 0.78, "#7a1f4a"]]
    },
    yurikamome: {
      model: ["7300系・7500系", "7300/7500 series"], cars: 6, shape: "round", body: "#c3cbd6", doors: 2, face: WHITE, mask: "#1b2538",
      bands: [[0.08, 0.26, WHITE], [0.62, 0.68, "#2f6fd0"]], track: "agt"
    },
    monorail: {
      model: ["10000形", "10000 series"], cars: 6, shape: "round", body: "#d9dee6", doors: 2, door: "#2f55d4", face: "#3fbf4f", mask: "#2c3a4f",
      bands: [[0, 0.12, "#3fbf4f"], [0.12, 0.24, "#4aa8e8"], [0.24, 0.6, "#8fb6ee"]], track: "monorail"
    }
  },
  kansai: {
    tokaido_shinkansen: N700S,
    sanyo_shinkansen: N700_SAKURA,
    osaka_loop: {
      model: ["323系", "323 series"], cars: 8, shape: "slant", body: "#b9bdc0", doors: 3, face: "#4a4f57", mask: "#1b2030", chin: "#ee7326",
      doorPanel: "#ee7326", bands: [[0.68, 0.74, "#ee7326"]]
    },
    jr_kyoto: JRW_223,
    jr_biwako: JRW_223,
    jr_kobe: JRW_223,
    jr_tozai_gakkentoshi: JRW_321,
    jr_takarazuka: JRW_321,
    jr_yamatoji: JRW_221,
    jr_hanwa: {
      model: ["223系0番台・225系5000番台", "223-0/225-5000 series"], cars: 8, shape: "slant", body: STEEL, doors: 3, face: "#4a525a", mask: "#2c3a4f",
      bands: [[0.6, 0.67, "#164a9c"], [0.67, 0.74, "#3f86cf"], [0.74, 0.8, "#9cc8ea"]]
    },
    jr_nara: { ...JRW_221, cars: 6 },
    jr_sagano: { ...JRW_221, cars: 4 },
    jr_kosei: { ...JRW_223, cars: 4 },
    hankyu_kyoto: { ...HANKYU, model: ["9300系", "9300 series"], cars: 8 },
    hankyu_kobe: { ...HANKYU, model: ["1000系", "1000 series"], cars: 8 },
    hankyu_takarazuka: { ...HANKYU, model: ["1000系", "1000 series"], cars: 8 },
    hanshin_main: {
      model: ["8000系", "8000 series"], cars: 6, shape: "flat", body: "#f2ede2", doors: 3, face: "#e8501e", mask: "#2c3a4f",
      bands: [[0, 0.6, "#e8501e"], [0.6, 0.66, WHITE], [0.66, 1, "#d9d6cd"]]
    },
    keihan_main: {
      model: ["13000系", "13000 series"], cars: 7, shape: "round", body: WHITE, doors: 3, face: "#0f5b41", mask: "#2c3a4f", chin: "#9fc93a",
      bands: [[0, 0.62, "#0f5b41"], [0.62, 0.68, "#9fc93a"]]
    },
    kintetsu_nara: KINTETSU_8A,
    kintetsu_kyoto: KINTETSU_8A,
    kintetsu_osaka: { ...KINTETSU_RED, model: ["1400系・1620系など", "1400/1620 series"], cars: 4 },
    kintetsu_minamiosaka: { ...KINTETSU_RED, model: ["6400系・6620系など", "6400/6620 series"], cars: 4 },
    kintetsu_keihanna: {
      model: ["7000系・7020系", "7000/7020 series"], cars: 6, shape: "round", body: WHITE, doors: 4, face: "#f58a1f", mask: "#2c3a4f",
      bands: [[0.62, 0.73, "#f58a1f"], [0.75, 0.8, "#2a8fd0"]]
    },
    nankai_main: NANKAI_8300,
    nankai_koya: NANKAI_8300,
    sanyo_electric: {
      model: ["6000系", "6000 series"], cars: 6, shape: "slant", body: STEEL, doors: 3, door: "#ee4a35", face: "#d5dadf", mask: "#2c3a4f", chin: "#ee3a2c",
      bands: []
    },
    midosuji: osakaMetro(["30000系", "30000 series"], 10, ["#e5171f", WHITE]),
    tanimachi: osakaMetro(["30000系", "30000 series"], 6, ["#8a3c94", WHITE]),
    yotsubashi: osakaMetro(["23系", "23 series"], 6, ["#0078ba", WHITE]),
    chuo_subway: {
      model: ["400系", "400 series"], cars: 6, shape: "round", body: STEEL, doors: 4, face: STEEL, faceEdge: "#22b25a", mask: "#151a20",
      door: "#22b25a", bands: []
    },
    sennichimae: osakaMetro(["25系", "25 series"], 4, ["#e44d93", WHITE]),
    sakaisuji: osakaMetro(["66系", "66 series"], 8, ["#f08a24", WHITE, "#7a3a20"]),
    nagahori: {
      model: ["70系", "70 series"], cars: 4, shape: "slant", body: "#f0eee0", doors: 3, face: "#a5d032", mask: "#2c3a4f",
      bands: [[0.62, 0.73, "#a5d032"], [0.75, 0.79, "#1aa0a0"]]
    },
    karasuma: {
      model: ["20系", "20 series"], cars: 6, shape: "slant", body: "#ccd3d6", doors: 4, door: "#2ccfae", face: "#4a525a", mask: "#1b2538",
      bands: [[0.04, 0.17, "#2ccfae"], [0.88, 0.94, "#2ccfae"]]
    },
    kyoto_tozai: {
      model: ["50系", "50 series"], cars: 6, shape: "slant", body: STEEL, doors: 3, face: "#1a2030", mask: "#2c3a4f", chin: "#ee6a1e",
      bands: [[0.62, 0.69, "#ee7a1e"], [0.69, 0.75, "#d8261e"], [0.75, 0.78, "#f2b233"]]
    },
    kobe_kaigan: {
      model: ["5000形", "5000 series"], cars: 4, shape: "slant", body: "#ece8da", doors: 3, face: "#ece8da", mask: "#2c3a4f", chin: "#24756f",
      bands: [[0.63, 0.67, "#23408f"], [0.68, 0.76, "#24756f"]]
    },
    kobe_subway: {
      model: ["6000形", "6000 series"], cars: 6, shape: "slant", body: "#c9d0cf", doors: 3, face: "#139c80", mask: "#2c3a4f",
      bands: [[0.08, 0.17, "#139c80"], [0.62, 0.7, "#139c80"], [0.9, 1, "#139c80"]]
    },
    osaka_monorail: {
      model: ["3000系", "3000 series"], cars: 4, shape: "round", body: "#e9ecef", doors: 2, face: "#2a62c8", mask: "#2c3a4f", chin: "#e0307a",
      bands: [[0, 0.08, "#e0307a"], [0.66, 0.75, "#2a62c8"]], track: "monorail"
    },
    portliner: {
      model: ["2000型・2020型", "2000/2020 series"], cars: 6, shape: "flat", body: "#ccd0cf", doors: 1, face: "#ccd0cf", mask: "#2c3a4f",
      bands: [[0.84, 0.91, "#1f8a5a"]], track: "agt"
    }
  },
  japan: {
    tokaido_sanyo_shinkansen: N700S,
    tohoku_hokkaido_shinkansen: E5,
    kyushu_shinkansen: N700_SAKURA
  },
  ny: {
    mta_1: nycSubway(["R62A", "R62A"], 10),
    mta_2_3: nycBlackFace(["R142", "R142"], 10, MAROON),
    mta_4_5: nycBlackFace(["R142・R142A", "R142/R142A"], 10, MAROON),
    mta_6: nycSubway(["R62A", "R62A"], 10),
    mta_7: nycBlackFace(["R188", "R188"], 11, MAROON),
    mta_a: { ...R211, model: ["R211A", "R211A"], cars: 10 },
    mta_e: nycBlackFace(["R160", "R160"], 10, WHITE, { doors: 4 }),
    mta_f: nycBlackFace(["R160", "R160"], 10, WHITE, { doors: 4 }),
    mta_l: nycBlackFace(["R143", "R143"], 8, WHITE, { doors: 4 }),
    mta_n_q: nycSubway(["R68・R68A", "R68/R68A"], 8, { doors: 4 }),
    mta_g: { ...R211, model: ["R211T", "R211T"], cars: 5 },
    lirr: nycBlackFace(["M7", "M7"], 10, "#f5b81c", { doors: 2 }),
    metro_north: nycSubway(["M7A", "M7A"], 8, { doors: 2, face: "#23408f", chin: WHITE, bands: [] }),
    nj_transit: nycSubway(["2階建て客車", "MultiLevel Coach"], 10, {
      doors: 2, bands: [], deck: ["#2a4fc0", "#c2387e", "#f0683c"]
    }),
    airtrain_jfk: {
      model: ["ART Mark II", "ART Mark II"], cars: 2, shape: "round", body: "#eef0f1", doors: 2, face: "#eef0f1", mask: "#2c3a4f",
      bands: [[0.74, 0.77, "#4a5560"]]
    },
    path: nycSubway(["PA-5", "PA-5"], 8, { doors: 3, face: "#2b5fd0", chin: STEEL, coupling: "#2b5fd0", bands: [] })
  },
  london: {
    circle: S7,
    district: S7,
    central: tubeStock(["1992形", "1992 Stock"], 8),
    piccadilly: tubeStock(["1973形", "1973 Stock"], 6),
    jubilee: tubeStock(["1996形", "1996 Stock"], 7),
    northern: tubeStock(["1995形", "1995 Stock"], 6),
    victoria: tubeStock(["2009形", "2009 Stock"], 8),
    elizabeth: {
      model: ["345形", "Class 345"], cars: 9, shape: "slant", body: "#f1efe8", doors: 3, door: "#f1efe8", face: "#f1efe8", mask: "#20262e",
      strip: "#20252c", bands: [[0.64, 0.92, "#5d5f9e"]], endPanel: { color: "#6a2fa0", from: 0.64 }
    },
    dlr: {
      model: ["B92形など", "B92 Stock"], cars: 3, shape: "slant", body: "#d8232a", doors: 4, door: "#eceae6", face: "#d8232a", mask: "#2c3a4f",
      bands: [], endPanel: { color: "#2a4fa0", from: 0.5 }
    },
    overground_e: {
      model: ["378形", "Class 378"], cars: 5, shape: "flat", body: WHITE, doors: 2, door: "#ee7c0e", face: "#f2c21c", mask: "#2c3a4f",
      bands: [[0.06, 0.11, "#ee7c0e"], [0.76, 0.81, "#ee7c0e"], [0.81, 1, "#1d3f9c"]]
    },
    thameslink: {
      model: ["700形", "Class 700"], cars: 12, shape: "slant", body: "#eceeed", doors: 2, door: "#4f8db3", face: "#eceeed", chin: "#f5b81c", mask: "#2c3a4f",
      bands: [[0.9, 1, "#c3cad1"]]
    },
    heathrow_exp: {
      model: ["387形", "Class 387"], cars: 8, shape: "slant", body: "#adb0b6", doors: 2, face: "#a3a7ad", mask: "#20262e", chin: "#f2cf1f", chinTall: true,
      bands: [[0.66, 0.86, "#74505f"]]
    }
  }
};

// 表にない路線は、銀色の車体に路線の色の帯を巻く
function trainLivery(region, line) {
  const known = (TRAIN_LIVERIES[region] || {})[line.id];
  if (known) return known;
  return { shape: "slant", body: STEEL, doors: 4, face: line.color, mask: "#2c3a4f", bands: waist(line.color) };
}

const TRAIN_IMAGE_RATIO = 2;
const CAR_W = 46, CAR_H = 17, CAR_PAD = 10;

// 先頭車の側面の輪郭（右向き・右端が先頭）
function carOutline(ctx, x, y, w, h, shape, nose) {
  const r = Math.min(shape.round, h / 2);
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + 1);
  ctx.quadraticCurveTo(x, y, x + 1, y);
  ctx.lineTo(x + w - nose - r, y);
  if (nose > 10) {
    // 新幹線などの長い鼻
    ctx.bezierCurveTo(x + w - nose * 0.62, y + h * 0.02, x + w - nose * 0.4, y + h * 0.42, x + w - nose * 0.12, y + h * 0.62);
    ctx.quadraticCurveTo(x + w, y + h * 0.7, x + w - shape.chin, y + h);
  } else {
    ctx.quadraticCurveTo(x + w - nose, y, x + w - nose * 0.55, y + r);
    ctx.lineTo(x + w, y + h * 0.62);
    ctx.lineTo(x + w - shape.chin, y + h);
  }
  ctx.closePath();
}

// 2階建て車: 上下2列の窓、その間の帯、両端の低い位置のドア
function drawDoubleDeck(ctx, usable, h, colors, simple) {
  const from = 7, to = usable - 6;
  const g = ctx.createLinearGradient(from, 0, to, 0);
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
  ctx.fillStyle = g; ctx.fillRect(from, h * 0.41, to - from, h * 0.12);
  ctx.fillStyle = GLASS;
  for (let x = from; x + 2.4 <= to; x += 3.2) [0.17, 0.59].forEach(y => ctx.fillRect(x, h * y, 2.4, h * 0.18));
  [1.6, usable - 3.6].forEach(x => {
    ctx.fillRect(x + 0.6, h * 0.36, 1.8, h * 0.24);
    ctx.strokeStyle = "rgba(15,23,42,0.45)"; ctx.lineWidth = 0.4;
    if (!simple) ctx.strokeRect(x, h * 0.28, 3, h * 0.72);
  });
}

// 1両を描く（右端が運転台。flip で左右反転）
function drawCar(ctx, x, y, livery, { flip, tail, simple }) {
  const shape = SHAPES[livery.shape];
  const w = CAR_W, h = CAR_H, nose = shape.nose;
  ctx.save();
  ctx.translate(x + (flip ? w : 0), y);
  if (flip) ctx.scale(-1, 1);

  // 床下と台車（モノレール・新交通は形が違う）
  ctx.fillStyle = "#2a323c";
  if (livery.track === "monorail") {
    ctx.fillRect(1, h - 1, w - nose * 0.6 - 2, 4);
  } else if (livery.track === "agt") {
    [5, w - 14].forEach(bx => ctx.fillRect(bx, h, 7, 2.4));
  } else {
    ctx.fillRect(2, h - 0.5, w - nose - 3, 1.6);
    [4, w - nose - 13].forEach(bx => {
      [0, 6].forEach(dx => { ctx.beginPath(); ctx.arc(bx + dx + 1.5, h + 1.5, 1.7, 0, Math.PI * 2); ctx.fill(); });
    });
  }

  carOutline(ctx, 0, 0, w, h, shape, nose);
  ctx.save();
  ctx.clip();
  ctx.fillStyle = livery.body;
  ctx.fillRect(0, 0, w, h);
  const faceX = w - nose - (nose > 10 ? 0 : 4);
  const paintBands = () => (livery.bands || []).forEach(([a, b, color]) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, h * a, w, h * (b - a));
  });
  paintBands();
  if (livery.wave) {
    const mid = h * 0.13;
    ctx.strokeStyle = livery.wave; ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let i = 0; i <= faceX; i += 0.5) ctx.lineTo(i, mid + Math.sin(i * 1.1) * 0.8);
    ctx.stroke();
  }

  // 窓とドア
  const winY = h * 0.3, winH = h * 0.29;
  const usable = faceX - 2;
  if (livery.endPanel) {
    const { color, edge, from } = livery.endPanel;
    ctx.fillStyle = color; ctx.fillRect(faceX - 3.2, h * from, 3.2, h);
    if (edge) { ctx.fillStyle = edge; ctx.fillRect(faceX - 0.7, h * from, 0.7, h); }
  }
  if (livery.coupling) { ctx.fillStyle = livery.coupling; ctx.fillRect(0, 0, 1.1, h); }
  if (livery.strip) { ctx.fillStyle = livery.strip; ctx.fillRect(1, winY - 0.6, usable, winH + 1.2); }
  const panelW = livery.panelW || 1.4, gap = livery.panelW || 0.8; // gap はドアと窓の間
  const doors = livery.doors, pitch = usable / doors, doorW = nose > 10 ? 2.6 : 4;
  if (livery.deck) drawDoubleDeck(ctx, usable, h, livery.deck, simple);
  for (let i = 0; i < (livery.deck ? 0 : doors); i++) {
    const cx = nose > 10 ? (i === 0 ? 3 : usable - 2) : 1 + pitch * (i + 0.5);
    if (livery.doorPanel) { ctx.fillStyle = livery.doorPanel; ctx.fillRect(cx - doorW / 2 - panelW, h * 0.2, doorW + panelW * 2, h * 0.42); ctx.fillStyle = livery.body; ctx.fillRect(cx - doorW / 2, h * 0.2, doorW, h * 0.42); }
    if (livery.door) { ctx.fillStyle = livery.door; ctx.fillRect(cx - doorW / 2, h * 0.2, doorW, h * 0.8); }
    ctx.strokeStyle = "rgba(15,23,42,0.45)"; ctx.lineWidth = 0.4;
    if (!simple) ctx.strokeRect(cx - doorW / 2, h * 0.2, doorW, h * 0.8);
    if (livery.doorEdge) {
      ctx.fillStyle = livery.doorEdge;
      [cx - doorW / 2 - 0.5, cx + doorW / 2 - 0.3].forEach(ex => ctx.fillRect(ex, h * 0.2, 0.8, h * 0.8));
    }
    ctx.fillStyle = GLASS;
    if (nose <= 10) {
      ctx.fillRect(cx - doorW / 2 + 0.6, winY, doorW / 2 - 0.9, winH);
      ctx.fillRect(cx + 0.3, winY, doorW / 2 - 0.9, winH);
      const next = i + 1 < doors ? 1 + pitch * (i + 1.5) - doorW / 2 : usable + 1;
      const from = cx + doorW / 2 + gap;
      if (next - from > 2) ctx.fillRect(from, winY, next - from - gap, winH);
      if (i === 0 && cx - doorW / 2 > 3) { const left = livery.endDoor ? 4 : 1.2; ctx.fillRect(left, winY, cx - doorW / 2 - gap - left, winH); }
    }
  }
  if (livery.endDoor) {
    ctx.fillStyle = livery.door; ctx.fillRect(0.8, h * 0.2, 2.4, h * 0.8);
    ctx.fillStyle = GLASS; ctx.fillRect(1.4, winY, 1.2, winH);
  }
  if (nose > 10) {
    ctx.fillStyle = GLASS;
    for (let wx = 6; wx < usable - 5; wx += 2.6) ctx.fillRect(wx, winY + 1, 1.6, winH - 1.6);
  }
  if (livery.sill) { ctx.fillStyle = livery.sill; ctx.fillRect(0, winY + winH + 0.2, faceX, 0.4); }

  // 先頭部
  if (nose > 10) {
    if (livery.nose) {
      ctx.beginPath();
      ctx.moveTo(w - nose - 3, 0);
      ctx.quadraticCurveTo(w - nose * 0.8, h * 0.5, w - nose * 0.35, h);
      ctx.lineTo(w, h); ctx.lineTo(w, 0); ctx.closePath();
      ctx.fillStyle = livery.nose; ctx.fill();
      if (livery.noseEdge) { ctx.strokeStyle = livery.noseEdge; ctx.lineWidth = 1.4; ctx.stroke(); }
    }
    ctx.fillStyle = livery.mask;
    ctx.beginPath();
    ctx.moveTo(w - nose * 0.98, h * 0.1);
    ctx.quadraticCurveTo(w - nose * 0.62, h * 0.1, w - nose * 0.48, h * 0.4);
    ctx.lineTo(w - nose * 0.86, h * 0.36);
    ctx.closePath(); ctx.fill();
  } else {
    ctx.fillStyle = livery.face;
    ctx.fillRect(faceX, 0, w, h);
    ctx.fillStyle = livery.mask;
    ctx.fillRect(faceX + 1.6, h * 0.16, w, h * 0.46);
    if (livery.chin) { ctx.fillStyle = livery.chin; ctx.fillRect(faceX + 1.6, h * (livery.chinTall ? 0.64 : 0.68), w, h * (livery.chinTall ? 0.28 : 0.12)); }
    if (livery.faceEdge) { ctx.fillStyle = livery.faceEdge; ctx.fillRect(faceX, 0, 1.1, h); }
  }

  // 屋根の陰と光沢で立体感を出す
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, "rgba(255,255,255,0.28)");
  shade.addColorStop(0.18, "rgba(255,255,255,0)");
  shade.addColorStop(0.75, "rgba(0,0,0,0)");
  shade.addColorStop(1, "rgba(0,0,0,0.25)");
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  if (livery.roof) { ctx.fillStyle = livery.roof; ctx.fillRect(0, 0, w, h * 0.06); }
  ctx.restore();

  carOutline(ctx, 0, 0, w, h, shape, nose);
  ctx.strokeStyle = "rgba(226,232,240,0.35)"; ctx.lineWidth = 0.6; ctx.stroke();

  // 進行方向は白い前照灯、後ろは赤い尾灯
  const lampX = nose > 10 ? w - nose * 0.2 : w - 1.4, lampY = h * 0.76;
  ctx.fillStyle = tail ? "#ff3b3b" : "#fffbe0";
  ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 5;
  ctx.beginPath(); ctx.arc(lampX, lampY, 1.3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

// 足元の線路にだけ、路線の色をほんのり映す（車体は光らせない）
function drawFootGlow(ctx, color, width, simple) {
  const rx = width / 2, ry = 9;
  ctx.save();
  ctx.translate(width / 2, CAR_PAD + CAR_H + 2);
  ctx.scale(rx, ry);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color); g.addColorStop(0.55, color + "99"); g.addColorStop(1, color + "00");
  ctx.globalAlpha = simple ? 0.75 : 0.6;
  ctx.fillStyle = g;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

// 地図に登録する画像を作る。simple は遠くから見る用の1両だけの絵。
function createTrainImage(livery, { simple = false, glow = null } = {}) {
  const cars = simple ? 1 : 2;
  const scale = simple ? 1 : TRAIN_IMAGE_RATIO;
  const c = document.createElement("canvas");
  c.width = (CAR_W * cars + (cars - 1) + CAR_PAD * 2) * scale;
  c.height = (CAR_H + 4 + CAR_PAD * 2) * scale;
  const ctx = c.getContext("2d");
  ctx.scale(scale, scale);
  if (glow) drawFootGlow(ctx, glow, c.width / scale, simple);
  if (!simple) drawCar(ctx, CAR_PAD, CAR_PAD, livery, { flip: true, tail: true });
  drawCar(ctx, CAR_PAD + (cars - 1) * (CAR_W + 1), CAR_PAD, livery, { simple });
  return ctx.getImageData(0, 0, c.width, c.height);
}
