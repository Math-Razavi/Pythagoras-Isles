import type { BridgeDef, IslandDef, StageSpec } from './types';

export const WORLD_SIZE = 2560;

/**
 * 13 archipelago islands arranged in a continuous clockwise spiral / winding journey
 * across 4 visual biome chapters (coral -> amber -> crystal -> grand beacon).
 */
const ORIGINAL_ISLANDS: IslandDef[] = [
  { id: 0, name: { fa: 'بندرگاه آغازین', en: 'Home Pier' }, cx: 360, cy: 2050, rx: 165, ry: 150, biome: 'coral', elevationZ: 0 },
  { id: 1, name: { fa: 'جزیرهٔ مربع‌ها', en: 'Isle of Squares' }, cx: 690, cy: 1850, rx: 150, ry: 140, biome: 'coral', elevationZ: 0 },
  { id: 2, name: { fa: 'تنگهٔ هم‌نسبت', en: 'Twin Causeway' }, cx: 1050, cy: 1630, rx: 150, ry: 140, biome: 'coral', elevationZ: 0 },
  { id: 3, name: { fa: 'آب‌سنگ مرجانی', en: 'Reef Terrace' }, cx: 1410, cy: 1900, rx: 160, ry: 145, biome: 'coral', elevationZ: 0 },
  { id: 4, name: { fa: 'کانال سنگ‌غرق', en: 'Sunken Channel' }, cx: 1790, cy: 1710, rx: 155, ry: 145, biome: 'amber', elevationZ: 0 },
  { id: 5, name: { fa: 'اسکلهٔ شکسته', en: 'Broken Pier' }, cx: 2070, cy: 1360, rx: 155, ry: 145, biome: 'amber', elevationZ: 0 },
  { id: 6, name: { fa: 'خلیج دوقلو', en: 'Dual-Span Cove' }, cx: 1750, cy: 1040, rx: 155, ry: 145, biome: 'amber', elevationZ: 0 },
  { id: 7, name: { fa: 'صخرهٔ جذر گنگ', en: 'Irrational Ridge' }, cx: 1380, cy: 860, rx: 155, ry: 140, biome: 'crystal', elevationZ: 0 },
  { id: 8, name: { fa: 'گذرگاه بلورین', en: 'Twin Crystal' }, cx: 990, cy: 990, rx: 150, ry: 140, biome: 'crystal', elevationZ: 0 },
  { id: 9, name: { fa: 'گودال آبی ژرف', en: 'Abyssal Trench' }, cx: 620, cy: 820, rx: 150, ry: 140, biome: 'crystal', elevationZ: 0 },
  { id: 10, name: { fa: 'دژ بازرسی', en: 'Timber Bastion' }, cx: 580, cy: 470, rx: 155, ry: 145, biome: 'beacon', elevationZ: 0 },
  { id: 11, name: { fa: 'دروازهٔ طوفان', en: 'Storm Gate' }, cx: 990, cy: 390, rx: 155, ry: 145, biome: 'beacon', elevationZ: 0 },
  { id: 12, name: { fa: 'فانوس بزرگ فیثاغورس', en: 'Grand Beacon Spire' }, cx: 1480, cy: 420, rx: 195, ry: 175, biome: 'beacon', elevationZ: 18 },
];

export const CHAPTERS = [
  { fa: 'ساحلِ مربع‌ها', en: 'The Square Coast', color: '#62d6bd' },
  { fa: 'درهٔ کهربایی', en: 'Amber Reach', color: '#efbe6b' },
  { fa: 'قلمرو بلورها', en: 'Crystal Expanse', color: '#8abfe9' },
  { fa: 'طوفانِ فانوس', en: 'The Beacon Storm', color: '#f19986' },
];

export const GUARDIAN_ISLANDS = [6, 12, 18, 24];
export const ISLANDS: IslandDef[] = Array.from({ length: 25 }, (_, id) => {
  const row = Math.floor(id / 5);
  const col = row % 2 === 0 ? id % 5 : 4 - id % 5;
  const chapter = Math.min(3, Math.floor(Math.max(0, id - 1) / 6));
  const biome = (['coral', 'amber', 'crystal', 'beacon'] as const)[chapter];
  const guardian = GUARDIAN_ISLANDS.includes(id);
  const name = id === 0 ? ORIGINAL_ISLANDS[0].name : id === 24 ? ORIGINAL_ISLANDS[12].name : {
    fa: `${CHAPTERS[chapter].fa} · ${id}`,
    en: `${CHAPTERS[chapter].en} · ${id}`,
  };
  return { id, name, cx: 320 + col * 480 + Math.round(Math.sin(id * 2.3) * 24),
    cy: 2240 - row * 480 + Math.round(Math.sin(id * 1.7) * 28),
    rx: guardian ? 184 : 162, ry: guardian ? 169 : 150, biome, elevationZ: id === 24 ? 18 : 0 };
});

function edgePoint(from: IslandDef, to: IslandDef, inset = 16): { x: number; y: number } {
  const dx = to.cx - from.cx;
  const dy = to.cy - from.cy;
  const ang = Math.atan2(dy, dx);
  // Parametric ellipse intersection guarantees the pier sits inside the island boundary for any rx/ry
  const ex = Math.cos(ang) * Math.max(40, from.rx - inset);
  const ey = Math.sin(ang) * Math.max(40, from.ry - inset);
  return {
    x: Math.round(from.cx + ex),
    y: Math.round(from.cy + ey),
  };
}

export const BRIDGES: BridgeDef[] = Array.from({ length: ISLANDS.length - 1 }, (_, i) => {
  const from = ISLANDS[i];
  const to = ISLANDS[i + 1];
  const pA = edgePoint(from, to, 12);
  const pB = edgePoint(to, from, 12);
  return {
    stageIndex: i,
    fromIsland: i,
    toIsland: i + 1,
    ax: pA.x,
    ay: pA.y,
    bx: pB.x,
    by: pB.y,
    width: 48,
  };
});

const FOUNDATION_STAGES: StageSpec[] = [
  // Chapter 1: Geometric Intuition (Square Tiling)
  {
    id: 'ch1_s1',
    index: 0,
    chapter: 1,
    mode: 'square-tiling',
    islandFrom: 0,
    islandTo: 1,
    title: { fa: 'گذرگاه نخست (ساق‌های ۳ و ۴)', en: 'First Crossing (Legs 3 and 4)' },
    lessonTitle: { fa: 'فصل ۱ · شهودِ مربع‌های فیثاغورس', en: 'Ch. 1 · Area of Squares Intuition' },
    prompt: {
      fa: 'دو ساق مثلث قائم‌الزاویه ۳ و ۴ واحدند. دکمهٔ مربع هر ساق را بزن تا توان دوم آن نمایش داده شود. سپس مجموع مساحت دو مربع را پیدا کن و طول پل روی وتر را حساب کن.',
      en: 'The right triangle has legs of 3 and 4 units. Press each leg’s square button to reveal its squared value. Then add the square areas and find the bridge length across the hypotenuse.',
    },
    formulaHint: [
      { fa: 'مساحت مربع روی ضلع اول = ۳ × ۳ = ۹ و روی ضلع دوم = ۴ × ۴ = ۱۶.', en: 'Square on leg a = 3×3 = 9; square on leg b = 4×4 = 16.' },
      { fa: 'مجموع دو مربع: ۹ + ۱۶ = ۲۵. کدام عدد در خودش ضرب شود ۲۵ می‌شود؟', en: 'Sum of squares: 9 + 16 = 25. Which length squared equals 25?' },
      { fa: 'جذر ۲۵ برابر ۵ است؛ پس طول پل دقیقاً ۵ است.', en: '√25 = 5, so the diagonal bridge length is 5.' },
    ],
    a: 3,
    b: 4,
    c: 5,
    targetValue: 5,
    tolerance: 0.01,
  },
  {
    id: 'ch1_s2',
    index: 1,
    chapter: 1,
    mode: 'square-tiling',
    islandFrom: 1,
    islandTo: 2,
    title: { fa: 'تنگهٔ هم‌نسبت (ساق‌های ۶ و ۸)', en: 'Twin Causeway (Legs 6 and 8)' },
    lessonTitle: { fa: 'فصل ۱ · دو برابر شدن مثلث ۳-۴-۵', en: 'Ch. 1 · Scaling the 3-4-5 Triple' },
    prompt: {
      fa: 'این بار طول ساق‌ها ۶ و ۸ واحد است. با دکمه‌ها هر ساق را مربع کن و از مجموع مساحت‌ها طول وتر جدید را پیدا کن.',
      en: 'The legs now measure 6 and 8 units. Use the buttons to square each leg, then use their combined areas to find the new hypotenuse.',
    },
    formulaHint: [
      { fa: '۶² = ۳۶ و ۸² = ۶۴ است.', en: '6² = 36 and 8² = 64.' },
      { fa: '۳۶ + ۶۴ = ۱۰۰.', en: '36 + 64 = 100.' },
      { fa: 'چون ۱۰ × ۱۰ = ۱۰۰، پس طول وتر ۱۰ است.', en: 'Since 10 × 10 = 100, the hypotenuse is 10.' },
    ],
    a: 6,
    b: 8,
    c: 10,
    targetValue: 10,
    tolerance: 0.01,
  },
  {
    id: 'ch1_s3',
    index: 2,
    chapter: 1,
    mode: 'square-tiling',
    islandFrom: 2,
    islandTo: 3,
    title: { fa: 'آب‌سنگ مرجانی (ساق‌های ۵ و ۱۲)', en: 'Reef Terrace (Legs 5 and 12)' },
    lessonTitle: { fa: 'فصل ۱ · کشف رابطهٔ کلی a² + b² = c²', en: 'Ch. 1 · Generalizing a² + b² = c²' },
    prompt: {
      fa: 'یک مثلث کشیده‌تر با ساق‌های ۵ و ۱۲! کاشی‌های ۵² و ۱۲² را فعال کن تا مربعِ وتر کامل شود و طول پل را وارد کن.',
      en: 'A stretched right triangle with legs 5 and 12! Fill both leg squares (5² + 12²) and enter the resulting bridge length.',
    },
    formulaHint: [
      { fa: '۵² = ۲۵ و ۱۲² = ۱۴۴.', en: '5² = 25 and 12² = 144.' },
      { fa: '۲۵ + ۱۴۴ = ۱۶۹.', en: '25 + 144 = 169.' },
      { fa: '۱۳ × ۱۳ = ۱۶۹، پس طول پل ۱۳ واحد است.', en: '13 × 13 = 169, so the bridge length is 13.' },
    ],
    a: 5,
    b: 12,
    c: 13,
    targetValue: 13,
    tolerance: 0.01,
  },

  // Chapter 2: Calculating Hypotenuse & Unknown Leg
  {
    id: 'ch2_s4',
    index: 3,
    chapter: 2,
    mode: 'solve-side',
    islandFrom: 3,
    islandTo: 4,
    title: { fa: 'کانال سنگ‌غرق (پیدا کردن وتر)', en: 'Sunken Channel (Find Hypotenuse)' },
    lessonTitle: { fa: 'فصل ۲ · محاسبهٔ وتر با c = √(a² + b²)', en: 'Ch. 2 · Solving c = √(a² + b²)' },
    prompt: {
      fa: 'بویهٔ نقشه‌برداری فاصلهٔ افقی a = ۸ و عمودی b = ۱۵ را ثبت کرده است. طول دقیق تیر پل (c) را حساب کن تا به ساحل برسد.',
      en: 'Survey buoys measure horizontal Δx = 8 and vertical Δy = 15. Cut the exact bridge beam length c.',
    },
    formulaHint: [
      { fa: 'فرمول وتر: c² = a² + b² = ۸² + ۱۵².', en: 'Formula: c² = 8² + 15².' },
      { fa: '۶۴ + ۲۲۵ = ۲۸۹.', en: '64 + 225 = 289.' },
      { fa: 'جذر ۲۸۹ برابر ۱۷ است (۱۷ × ۱۷ = ۲۸۹).', en: '√289 = 17 (17 × 17 = 289).' },
    ],
    a: 8,
    b: 15,
    c: null,
    targetValue: 17,
    tolerance: 0.01,
  },
  {
    id: 'ch2_s5',
    index: 4,
    chapter: 2,
    mode: 'solve-side',
    islandFrom: 4,
    islandTo: 5,
    title: { fa: 'اسکلهٔ شکسته (پیدا کردن ساق مجهول)', en: 'Broken Pier (Find Missing Leg)' },
    lessonTitle: { fa: 'فصل ۲ · تفریقِ مربع‌ها: b = √(c² − a²)', en: 'Ch. 2 · Subtracting Squares: b = √(c² − a²)' },
    prompt: {
      fa: 'دقت کن! این بار طول وتر پل معلوم است (c = ۱۵) و یکی از ضلع‌های قائمه برابر ۹ است. طول ضلعِ مجهول b چقدر است؟ (مراقب باش جمع نکنی!)',
      en: 'Careful! Here the diagonal c = 15 and leg a = 9 are known. Find the missing leg b (remember to subtract, not add!).',
    },
    formulaHint: [
      { fa: 'چون بزرگ‌ترین ضلع (وتر = ۱۵) معلوم است: b² = c² − a².', en: 'Since hypotenuse c = 15 is known: b² = c² − a².' },
      { fa: '۱۵² − ۹² = ۲۲۵ − ۸۱ = ۱۴۴.', en: '15² − 9² = 225 − 81 = 144.' },
      { fa: '√۱۴۴ = ۱۲.', en: '√144 = 12.' },
    ],
    a: 9,
    b: null,
    c: 15,
    targetValue: 12,
    tolerance: 0.01,
  },
  {
    id: 'ch2_s6',
    index: 5,
    chapter: 2,
    mode: 'solve-side',
    islandFrom: 5,
    islandTo: 6,
    title: { fa: 'خلیج دوقلو (پیدا کردن ساق دوم)', en: 'Dual-Span Cove (Missing Leg II)' },
    lessonTitle: { fa: 'فصل ۲ · تسلط بر یافتن ضلع قائمه', en: 'Ch. 2 · Mastering Unknown Leg' },
    prompt: {
      fa: 'کابلِ مورب به طول c = ۲۶ کشیده شده و فاصلهٔ عمودی b = ۲۴ است. اندازهٔ پایهٔ افقی a را محاسبه کن.',
      en: 'A diagonal beam spans c = 26 with vertical leg b = 24. Calculate the missing horizontal leg a.',
    },
    formulaHint: [
      { fa: 'a² = c² − b² = ۲۶² − ۲۴².', en: 'a² = 26² − 24².' },
      { fa: '۶۷۶ − ۵۷۶ = ۱۰۰.', en: '676 − 576 = 100.' },
      { fa: '√۱۰۰ = ۱۰.', en: '√100 = 10.' },
    ],
    a: null,
    b: 24,
    c: 26,
    targetValue: 10,
    tolerance: 0.01,
  },

  // Chapter 3: Irrational Square Roots & Estimation
  {
    id: 'ch3_s7',
    index: 6,
    chapter: 3,
    mode: 'radical-tuner',
    islandFrom: 6,
    islandTo: 7,
    title: { fa: 'گذرگاهِ رادیکالِ ۲۰ (۲، ۴، √۲۰)', en: 'Irrational Ridge (2, 4, √20)' },
    lessonTitle: { fa: 'فصل ۳ · اعداد گنگ و محصورکردن جذر', en: 'Ch. 3 · Bounding Irrational Square Roots' },
    prompt: {
      fa: 'برای a = ۲ و b = ۴، داریم c² = ۴ + ۱۶ = ۲۰. اما ۲۰ مربع کامل نیست! ابتدا مشخص کن √۲۰ بین کدام دو عدد صحیح است و سپس پل تلسکوپی را روی مقدار تقریبی تنظیم کن.',
      en: 'With a = 2 and b = 4, c² = 20 — not a perfect square! First bracket √20 between two consecutive integers, then tune the telescopic bridge.',
    },
    formulaHint: [
      { fa: '۴² = ۱۶ و ۵² = ۲۵. چون ۱۶ < ۲۰ < ۲۵، پس ۴ < √۲۰ < ۵.', en: '4² = 16 and 5² = 25. Since 16 < 20 < 25, we have 4 < √20 < 5.' },
      { fa: '۲۰ به ۱۶ نزدیک‌تر است تا ۲۵؛ پس √۲۰ کمی کمتر از ۴٫۵ است.', en: '20 is slightly closer to 16 than 25, so √20 is just under 4.5.' },
      { fa: '۴٫۴۷² ≈ ۱۹٫۹۸؛ مقدار ۴٫۴۷ را روی تنظیم‌گر قفل کن.', en: '4.47² ≈ 19.98 — tune near 4.47!' },
    ],
    a: 2,
    b: 4,
    c: null,
    radicand: 20,
    targetValue: Math.sqrt(20),
    tolerance: 0.08,
  },
  {
    id: 'ch3_s8',
    index: 7,
    chapter: 3,
    mode: 'radical-tuner',
    islandFrom: 7,
    islandTo: 8,
    title: { fa: 'گذرگاه بلورین (۴، ۴، √۳۲)', en: 'Twin Crystal (4, 4, √32)' },
    lessonTitle: { fa: 'فصل ۳ · قطر مربع و جذر تقریبی', en: 'Ch. 3 · Square Diagonal √32' },
    prompt: {
      fa: 'دو ساق برابرند: a = ۴ و b = ۴. مجموع مربع‌ها ۳۲ می‌شود (c = √۳۲). بازهٔ صحیح را انتخاب و طول تقریبی را تنظیم کن.',
      en: 'Both legs are equal: a = 4 and b = 4, so c² = 32 (c = √32). Bracket the integers and tune the decimal length.',
    },
    formulaHint: [
      { fa: '۵² = ۲۵ و ۶² = ۳۶؛ پس ۵ < √۳۲ < ۶.', en: '5² = 25 and 6² = 36, so 5 < √32 < 6.' },
      { fa: '۳۲ بین ۲۵ و ۳۶ کمی به ۳۶ نزدیک‌تر است (حدود ۵٫۶ تا ۵٫۷).', en: '32 is slightly closer to 36 than 25 (around 5.6–5.7).' },
      { fa: '۵٫۶۶² ≈ ۳۲٫۰۳؛ روی حدود ۵٫۶۶ قفل کن.', en: '5.66² ≈ 32.03 — tune near 5.66!' },
    ],
    a: 4,
    b: 4,
    c: null,
    radicand: 32,
    targetValue: Math.sqrt(32),
    tolerance: 0.08,
  },
  {
    id: 'ch3_s9',
    index: 8,
    chapter: 3,
    mode: 'radical-tuner',
    islandFrom: 8,
    islandTo: 9,
    title: { fa: 'گودال آبی ژرف (۳، ۶، √۴۵)', en: 'Abyssal Trench (3, 6, √45)' },
    lessonTitle: { fa: 'فصل ۳ · تقریب دقیق جذر تا یک دهم', en: 'Ch. 3 · Precision Root Estimation' },
    prompt: {
      fa: 'فاصلهٔ دو سکو a = ۳ و b = ۶ است؛ پس c² = ۹ + ۳۶ = ۴۵. √۴۵ بین کدام دو عدد صحیح قرار دارد و مقدار تقریبی‌اش چقدر است؟',
      en: 'The channel measures a = 3, b = 6, giving c² = 45. Bracket √45 between consecutive integers and tune its approximate value.',
    },
    formulaHint: [
      { fa: '۶² = ۳۶ و ۷² = ۴۹؛ پس ۶ < √۴۵ < ۷.', en: '6² = 36 and 7² = 49, so 6 < √45 < 7.' },
      { fa: '۴۵ خیلی به ۴۹ نزدیک‌تر است تا به ۳۶! پس از ۶٫۵ بزرگ‌تر است.', en: '45 is much closer to 49 than 36, so it is above 6.5.' },
      { fa: '۶٫۷۱² ≈ ۴۵٫۰۲؛ روی حدود ۶٫۷۱ تنظیم کن.', en: '6.71² ≈ 45.02 — tune near 6.71!' },
    ],
    a: 3,
    b: 6,
    c: null,
    radicand: 45,
    targetValue: Math.sqrt(45),
    tolerance: 0.08,
  },

  // Chapter 4: Converse of Pythagoras & 3D Grand Beacon
  {
    id: 'ch4_s10',
    index: 9,
    chapter: 4,
    mode: 'converse',
    islandFrom: 9,
    islandTo: 10,
    title: { fa: 'دژ بازرسی (عکس قضیهٔ فیثاغورس)', en: 'Timber Bastion (Converse Test)' },
    lessonTitle: { fa: 'فصل ۴ · تشخیص مثلث قائم‌الزاویه با a² + b² = c²', en: 'Ch. 4 · Converse of Pythagoras' },
    prompt: {
      fa: 'سه سازهٔ چوبی آمادهٔ نصب‌اند، اما فقط یکی از آن‌ها زاویهٔ ۹۰ درجهٔ واقعی دارد و فرونمی‌ریزد! سازهٔ قائم‌الزاویه را با بررسی a² + b² = c² انتخاب کن.',
      en: 'Three pre-cut frames await inspection, but only one forms a true 90° angle! Verify a² + b² = c² to approve the safe frame.',
    },
    formulaHint: [
      { fa: 'برای هر سه‌تایی (a, b, c) حساب کن آیا مربعِ دو ضلع کوچک‌تر برابر مربع بزرگ‌ترین ضلع هست یا نه.', en: 'For each triple (a, b, c), test whether a² + b² equals c².' },
      { fa: '۶² + ۸² = ۱۰۰ ≠ ۱۲۱ (۱۱²). ۸² + ۱۰² = ۱۶۴ ≠ ۱۴۴ (۱۲²).', en: '6² + 8² = 100 ≠ 11². 8² + 10² = 164 ≠ 12².' },
      { fa: '۷² + ۲۴² = ۴۹ + ۵۷۶ = ۶۲۵ = ۲۵²! پس (۷، ۲۴، ۲۵) قائم‌الزاویه است.', en: '7² + 24² = 49 + 576 = 625 = 25²! So (7, 24, 25) is right-angled.' },
    ],
    a: 7,
    b: 24,
    c: 25,
    targetValue: 0,
    tolerance: 0.01,
    triples: [
      { a: 6, b: 8, c: 11, isRight: false },
      { a: 7, b: 24, c: 25, isRight: true },
      { a: 8, b: 10, c: 12, isRight: false },
    ],
  },
  {
    id: 'ch4_s11',
    index: 10,
    chapter: 4,
    mode: 'converse',
    islandFrom: 10,
    islandTo: 11,
    title: { fa: 'دروازهٔ طوفان (آزمون تلهٔ مربع‌ها)', en: 'Storm Gate (Converse II)' },
    lessonTitle: { fa: 'فصل ۴ · کشف زاویهٔ باز و بسته در سازه', en: 'Ch. 4 · Rejecting Non-Right Frames' },
    prompt: {
      fa: 'باد طوفانی سازهٔ کج را می‌شکند! از بین سه مجموعه تیرچوب، تنها ترکیبی که شرط a² + b² = c² را برقرار می‌کند تأیید کن.',
      en: 'Storm winds will shatter any skewed frame! Inspect the three timber sets and approve the only exact Pythagorean triple.',
    },
    formulaHint: [
      { fa: 'بزرگ‌ترین عدد را c بگذار و c² را با a² + b² مقایسه کن.', en: 'Let c be the longest side and compare c² against a² + b².' },
      { fa: '۹² + ۱۲² = ۲۲۵ ≠ ۲۵۶ (۱۶²). ۵² + ۱۰² = ۱۲۵ ≠ ۱۴۴ (۱۲²).', en: '9² + 12² = 225 ≠ 16². 5² + 10² = 125 ≠ 12².' },
      { fa: '۱۲² + ۱۶² = ۱۴۴ + ۲۵۶ = ۴۰۰ = ۲۰²! پس (۱۲، ۱۶، ۲۰) ایمن است.', en: '12² + 16² = 144 + 256 = 400 = 20²! So (12, 16, 20) is safe.' },
    ],
    a: 12,
    b: 16,
    c: 20,
    targetValue: 1,
    tolerance: 0.01,
    triples: [
      { a: 9, b: 12, c: 16, isRight: false },
      { a: 12, b: 16, c: 20, isRight: true },
      { a: 5, b: 10, c: 12, isRight: false },
    ],
  },
  {
    id: 'ch4_s12',
    index: 11,
    chapter: 4,
    mode: 'beacon-3d',
    islandFrom: 11,
    islandTo: 12,
    title: { fa: 'فانوس بزرگ (فیثاغورس سه‌بعدی)', en: 'Grand Beacon (3D Pythagoras)' },
    lessonTitle: { fa: 'فصل ۴ · دو مرحله‌ای: قطر کف + ارتفاع برج', en: 'Ch. 4 · 2-Step 3D Diagonal Rigging' },
    prompt: {
      fa: 'مأموریت نهایی! پایهٔ کابل روی زمین به اندازهٔ Δx = ۳ و Δy = ۴ از برج فاصله دارد و ارتفاع برج z = ۱۲ واحد است. اول قطر کفِ زمین (d) را حساب کن، سپس طول کابلِ مورب تا نوک فانوس (L) را به دست بیاور!',
      en: 'Final mission! The ground anchor sits Δx = 3, Δy = 4 from the tower base, and the beacon rises z = 12 units high. First find the ground diagonal d, then the 3D cable length L to the top!',
    },
    formulaHint: [
      { fa: 'گام اول (روی زمین): d = √(۳² + ۴²) = √۲۵ = ۵.', en: 'Step 1 (ground plane): d = √(3² + 4²) = √25 = 5.' },
      { fa: 'گام دوم (مثلث قائم سه‌بعدی با d و ارتفاع z = ۱۲): L = √(d² + z²) = √(۵² + ۱۲²).', en: 'Step 2 (vertical right triangle with d and z = 12): L = √(5² + 12²).' },
      { fa: '۵² + ۱۲² = ۲۵ + ۱۴۴ = ۱۶۹ → L = ۱۳!', en: '5² + 12² = 25 + 144 = 169 → L = 13!' },
    ],
    a: 3,
    b: 4,
    c: null,
    baseHyp: 5,
    towerZ: 12,
    targetValue: 13,
    tolerance: 0.01,
  },
];

function sideStage(chapter: 1 | 2, a: number | null, b: number | null, c: number, titleFa: string, titleEn: string): StageSpec {
  const target = a === null ? Math.sqrt(c * c - b! * b!) : b === null ? Math.sqrt(c * c - a * a) : c;
  const missing = a === null || b === null;
  const formula = missing ? `√(${c}² − ${(a ?? b)}²)` : `√(${a}² + ${b}²)`;
  return { id: '', index: 0, chapter, mode: chapter === 1 ? 'square-tiling' : 'solve-side', islandFrom: 0, islandTo: 1,
    title: { fa: titleFa, en: titleEn }, lessonTitle: { fa: `فصل ${chapter} · ${missing ? 'ضلع گمشده' : 'ساخت پل با مربع‌ها'}`, en: `Chapter ${chapter} · ${missing ? 'The Missing Leg' : 'A Bridge of Squares'}` },
    prompt: { fa: `برای تکمیل مسیر، ${missing ? `وتر ${c} و یک ساق ${a ?? b}` : `ساق‌های ${a} و ${b}`} را بررسی کن و طول مجهول را پیدا کن.`, en: `Survey ${missing ? `hypotenuse ${c} and leg ${a ?? b}` : `legs ${a} and ${b}`} and find the missing length to complete the crossing.` },
    a, b, c: chapter === 2 && !missing ? null : c, targetValue: target, tolerance: 0.01,
    formulaHint: [{ fa: `رابطهٔ درست: ${formula}`, en: `Use ${formula}.` }, { fa: `مربع طول مجهول ${target * target} است.`, en: `The missing length squared is ${target * target}.` }, { fa: `طول مورد نیاز ${target} واحد است.`, en: `The required length is ${target} units.` }] };
}

function rootStage(a: number, b: number): StageSpec {
  const n = a * a + b * b;
  const target = Math.sqrt(n), lo = Math.floor(target);
  return { ...FOUNDATION_STAGES[6], title: { fa: `پلِ بلورین √${n}`, en: `The √${n} Crossing` },
    prompt: { fa: `ساق‌ها ${a} و ${b} واحدند. مربع‌هایشان ${n} می‌شود. ابتدا بازهٔ جذر را مشخص کن و سپس پل را تنظیم کن.`, en: `The legs measure ${a} and ${b}. Their squares add to ${n}. Find the integer bounds, then tune the bridge.` },
    a, b, radicand: n, targetValue: target,
    formulaHint: [{ fa: `${lo}² < ${n} < ${lo + 1}²`, en: `${lo}² < ${n} < ${lo + 1}²` }, { fa: `${lo} < √${n} < ${lo + 1}`, en: `${lo} < √${n} < ${lo + 1}` }, { fa: `تقریب مناسب ${target.toFixed(2)} است.`, en: `Tune near ${target.toFixed(2)}.` }] };
}

function spaceStage(a: number, b: number, z: number): StageSpec {
  const d = Math.hypot(a, b), length = Math.hypot(d, z);
  return { ...FOUNDATION_STAGES[11], a, b, towerZ: z, baseHyp: d, targetValue: length,
    title: { fa: `دکلِ ${length} واحدی`, en: `The ${length}-Unit Spire` },
    prompt: { fa: `فاصلهٔ کف ${a} در ${b} و ارتفاع دکل ${z} است. ابتدا قطر کف و سپس طول کابل فضایی را حساب کن.`, en: `The base measures ${a} by ${b}, and the tower rises ${z}. Compute the ground diagonal, then the spatial cable.` },
    formulaHint: [{ fa: `d = √(${a}² + ${b}²)`, en: `d = √(${a}² + ${b}²)` }, { fa: `L = √(${d}² + ${z}²)`, en: `L = √(${d}² + ${z}²)` }, { fa: `d = ${d} , L = ${length}`, en: `d = ${d}, L = ${length}` }] };
}

export const STAGES: StageSpec[] = [
  ...FOUNDATION_STAGES.slice(0, 3),
  sideStage(1, 8, 15, 17, 'کاشی‌های مرجانی', 'Coral Mosaic'),
  sideStage(1, 9, 12, 15, 'گذرگاهِ مروارید', 'The Pearl Crossing'),
  sideStage(1, 7, 24, 25, 'دروازهٔ نگهبانِ ساحل', 'Gate of the Reef Warden'),
  ...FOUNDATION_STAGES.slice(3, 6),
  sideStage(2, 12, 35, 37, 'دهانهٔ بلند', 'The Long Span'),
  sideStage(2, null, 20, 29, 'پایهٔ گمشده', 'The Lost Anchor'),
  sideStage(2, 20, 21, 29, 'دروازهٔ کهربا', 'The Amber Gate'),
  ...FOUNDATION_STAGES.slice(6, 9), rootStage(5, 5), rootStage(4, 7), rootStage(6, 7),
  ...FOUNDATION_STAGES.slice(9, 11),
  { ...FOUNDATION_STAGES[9], title: { fa: 'سازهٔ طوفان', en: 'Storm Assembly' }, a: 20, b: 21, c: 29,
    triples: [{ a: 10, b: 12, c: 16, isRight: false }, { a: 20, b: 21, c: 29, isRight: true }, { a: 8, b: 11, c: 14, isRight: false }],
    formulaHint: [{ fa: 'مربع دو ضلع کوتاه‌تر را جمع کن.', en: 'Add the squares of the two shorter sides.' }, { fa: '۲۰² + ۲۱² = ۸۴۱', en: '20² + 21² = 841.' }, { fa: '۲۹² = ۸۴۱، پس سازهٔ دوم درست است.', en: '29² = 841, so choose the second frame.' }] },
  spaceStage(6, 8, 24), spaceStage(5, 12, 84), FOUNDATION_STAGES[11],
].map((stage, index) => ({ ...stage, id: `expedition_${index + 1}`, index, islandFrom: index, islandTo: index + 1 }));
