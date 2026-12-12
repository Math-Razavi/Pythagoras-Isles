import type { CharacterDef, CharacterId } from './types';

export const CHARACTERS: Record<CharacterId, CharacterDef> = {
  ava: {
    id: 'ava',
    name: { fa: 'آوا', en: 'Ava' },
    title: { fa: 'مساحِ اخترتاب', en: 'Starlight Surveyor' },
    desc: {
      fa: 'کاوشگر سریع با فانوسِ طلایی و شنل فیروزه‌ای؛ مسلط بر اندازه‌گیری فواصل تاریک.',
      en: 'Nimble surveyor with a golden lantern-staff and teal cloak; built for twilight crossings.',
    },
    accentHex: '#ffd166',
    speed: 175,
    heightPx: 48,
  },
  kian: {
    id: 'kian',
    name: { fa: 'کیان', en: 'Kian' },
    title: { fa: 'معمارِ مرجانی', en: 'Coral Architect' },
    desc: {
      fa: 'مهندس دقیق با پرگار کریستالی و زره سرمه‌ای؛ متخصص پل‌های چندضلعی و زاویه قائمه.',
      en: 'Steady architect with a cyan crystal caliper; specialist in structural right angles.',
    },
    accentHex: '#5ef2e6',
    speed: 165,
    heightPx: 48,
  },
  tara: {
    id: 'tara',
    name: { fa: 'تارا', en: 'Tara' },
    title: { fa: 'مهندسِ جزرومد', en: 'Tide Engineer' },
    desc: {
      fa: 'مخترعِ اسطرلاب برنجی با کیفِ جرقه؛ آمادهٔ محاسبهٔ کابل‌های سه‌بعدی و جذرهای گنگ.',
      en: 'Astrolabe inventor with an amber spark-satchel; tuned for irrational roots and 3D rigging.',
    },
    accentHex: '#ff9f43',
    speed: 170,
    heightPx: 48,
  },
};

export const CHARACTER_IDS: CharacterId[] = ['ava', 'kian', 'tara'];
