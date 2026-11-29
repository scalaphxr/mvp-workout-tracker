import { at, type WorkoutLog } from '../data/workout-log';

/**
 * «Фулбоди_эстетика.numbers» as data: the program A → B → C, its workouts from 3 to 11
 * November 2026 and two more on 17 and 19 November, the four workouts of the program
 * before it (26 October – 1 November) and the
 * morning weights. The spreadsheet gives no dates for the old workouts and for the first C:
 * they are put every other day, as the program asks (26.10, 28.10, 30.10, 01.11 and 05.11).
 */
export const fullbodyAesthetics: WorkoutLog = {
  program: {
    title: 'Фулбоди – эстетика',
    description:
      '3 тренировки в неделю: A → B → C, между ними день отдыха. Приоритеты: ширина плеч (махи ' +
      'каждый день и задняя дельта), верх груди, ширина спины, узкая талия. Везде 3 рабочих ' +
      'подхода с запасом 1–2 повтора.',
    goal: null,
    level: 'intermediate',
    days_per_week: 3,
    days: [
      {
        title: 'A – верх груди, ширина спины, квадрицепс',
        items: [
          { slug: 'incline-dumbbell-press', sets: 3, rep_min: 6, rep_max: 10, rest_sec: 150, target_rir: 1, increment_kg: 2, notes: 'Наклон 30°' },
          { slug: 'lat-pulldown', sets: 3, rep_min: 8, rep_max: 12, rest_sec: 120, target_rir: 1, increment_kg: 5, notes: 'Хват чуть шире плеч' },
          { slug: 'leg-press', sets: 3, rep_min: 10, rep_max: 12, rest_sec: 150, target_rir: 1, increment_kg: 10, notes: '' },
          { slug: 'leg-press-calf-raise', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: 10, notes: '' },
          { slug: 'seated-leg-curl', sets: 3, rep_min: 10, rep_max: 12, rest_sec: 90, target_rir: 1, increment_kg: 5, notes: 'Seated Leg Curl' },
          { slug: 'dumbbell-lateral-raise', sets: 3, rep_min: 12, rep_max: 20, rest_sec: 60, target_rir: 1, increment_kg: 2, notes: 'Стоя' },
          { slug: 'machine-crunch', sets: 3, rep_min: 10, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: 5, notes: 'Abdominal Crunch' },
          { slug: 'dumbbell-hammer-curl', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 0, target_rir: 1, increment_kg: 2, notes: 'Суперсет с канатом' },
          { slug: 'cable-rope-pushdown', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: 5, notes: '', superset: true },
        ],
      },
      {
        title: 'B – грудь, толщина спины, задняя дельта',
        items: [
          { slug: 'chest-press-machine', sets: 3, rep_min: 8, rep_max: 12, rest_sec: 120, target_rir: 1, increment_kg: 5, notes: 'Chest Press (Matrix)' },
          { slug: 'lever-machine-row', sets: 3, rep_min: 8, rep_max: 12, rest_sec: 120, target_rir: 1, increment_kg: 5, notes: 'Seated Row (Matrix), по одной руке' },
          { slug: 'leg-extension', sets: 3, rep_min: 10, rep_max: 15, rest_sec: 90, target_rir: 1, increment_kg: 5, notes: 'Leg Extension' },
          { slug: 'pec-deck-fly', sets: 3, rep_min: 10, rep_max: 15, rest_sec: 90, target_rir: 1, increment_kg: 5, notes: 'Pec Fly (Matrix)' },
          { slug: 'dumbbell-lateral-raise', sets: 3, rep_min: 12, rep_max: 20, rest_sec: 60, target_rir: 1, increment_kg: 2, notes: 'Стоя' },
          { slug: 'reverse-pec-deck-fly', sets: 3, rep_min: 15, rep_max: 20, rest_sec: 60, target_rir: 1, increment_kg: 5, notes: 'Rear Delt (Matrix). Обязательно' },
          { slug: 'hanging-leg-raise', sets: 3, rep_min: 10, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: null, notes: '' },
          { slug: 'dumbbell-curl', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 0, target_rir: 1, increment_kg: 2, notes: 'Сидя, по одной руке. Суперсет с канатом' },
          { slug: 'cable-rope-pushdown', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: 5, notes: '', superset: true },
        ],
      },
      {
        title: 'C – верх груди, вертикальные тяги, бицепс бедра',
        items: [
          { slug: 'incline-dumbbell-press', sets: 3, rep_min: 8, rep_max: 12, rest_sec: 150, target_rir: 1, increment_kg: 2, notes: 'Низкая наклонная 15–20°' },
          { slug: 'pull-up', sets: 3, rep_min: 5, rep_max: 12, rest_sec: 150, target_rir: 2, increment_kg: null, notes: 'Хват чуть шире плеч, на максимум с запасом 2' },
          { slug: 'romanian-deadlift', sets: 3, rep_min: 8, rep_max: 10, rest_sec: 120, target_rir: 1, increment_kg: 5, notes: 'Со штангой' },
          { slug: 'single-arm-cable-row', sets: 3, rep_min: 10, rep_max: 12, rest_sec: 90, target_rir: 1, increment_kg: 7, notes: 'С колена, начинай с левой' },
          { slug: 'dumbbell-lateral-raise', sets: 3, rep_min: 12, rep_max: 20, rest_sec: 60, target_rir: 1, increment_kg: 2, notes: 'Стоя' },
          { slug: 'leg-press-calf-raise', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: 10, notes: '' },
          { slug: 'decline-crunch', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: 2.5, notes: 'С блином' },
          { slug: 'incline-dumbbell-curl', sets: 3, rep_min: 10, rep_max: 15, rest_sec: 0, target_rir: 1, increment_kg: 2, notes: 'Сидя на наклонной. Суперсет с канатом' },
          { slug: 'cable-rope-pushdown', sets: 3, rep_min: 12, rep_max: 15, rest_sec: 60, target_rir: 1, increment_kg: 5, notes: '', superset: true },
        ],
      },
    ],
  },

  workouts: [
    // --- The program before (archive), workouts without a program ---
    {
      date: '2026-10-26',
      notes: 'Прошлая программа, день A. Махи: первый подход был 8 × 12. Ноги не делал.',
      exercises: [
        { slug: 'barbell-bench-press', sets: at(80, 3, 4, 4) },
        { slug: 'incline-dumbbell-press', sets: at(20, 12, 10, 10) },
        { slug: 'lat-pulldown', sets: at(66, 12, 10, 9) },
        { slug: 'dumbbell-lateral-raise', sets: at(10, 10, 10, 10) },
        { slug: 'machine-crunch', sets: at(59, 15, 15, 15) },
        { slug: 'dumbbell-hammer-curl', sets: at(14, 15, 12, 11) },
        { slug: 'cable-rope-pushdown', sets: at(18, 12, 12, 10) },
      ],
    },
    {
      date: '2026-10-28',
      notes: 'Прошлая программа, день B. Вместо болгарских – разгибания ног. В конце 1000 шагов на ле…',
      exercises: [
        { slug: 'chest-press-machine', sets: [...at(59, 15), ...at(63, 13, 12)] },
        { slug: 'lever-machine-row', sets: [...at(63, 12), ...at(68, 12), ...at(63, 12)] },
        { slug: 'leg-extension', sets: [...at(59, 12), ...at(63, 12, 12)] },
        { slug: 'incline-dumbbell-fly', sets: at(10, 12, 12, 12) },
        { slug: 'dumbbell-lateral-raise', sets: at(8, 12, 12, 12) },
        { slug: 'hanging-leg-raise', sets: at(null, 12, 12, 10) },
        { slug: 'dumbbell-hammer-curl', sets: at(14, 12, 13, 12) },
        { slug: 'cable-rope-pushdown', sets: at(23, 12, 12, 10) },
      ],
    },
    {
      date: '2026-10-30',
      notes: 'Прошлая программа, день C. Тяга одной рукой не зашла: спину не почувствовал. Заменена н…',
      exercises: [
        { slug: 'incline-dumbbell-press', sets: at(22, 12, 12, 11) },
        { slug: 'pull-up', sets: at(null, 9, 6, 5) },
        { slug: 'leg-press', sets: [...at(100, 10), ...at(140, 12, 12)] },
        { slug: 'romanian-deadlift', sets: at(60, 12, 12, 12) },
        { slug: 'straight-arm-pulldown', sets: at(30, 10, 8) },
        { slug: 'dumbbell-lateral-raise', sets: at(8, 12, 17, 17) },
        { slug: 'decline-crunch', sets: at(null, 15, 15, 15) },
        { slug: 'dumbbell-curl', sets: at(14, 12, 12) },
        { slug: 'cable-rope-pushdown', sets: [...at(18, 15), ...at(23, 12)] },
      ],
    },
    {
      date: '2026-11-01',
      notes: 'Прошлая программа, день A.',
      exercises: [
        { slug: 'barbell-bench-press', sets: at(75, 6, 4, 5) },
        { slug: 'incline-dumbbell-press', sets: at(22, 8, 10, 9) },
        { slug: 'lat-pulldown', sets: [...at(59, 12), ...at(66, 11, 10)] },
        { slug: 'leg-press', sets: at(140, 12, 12, 12) },
        { slug: 'seated-leg-curl', sets: at(63, 12, 12, 12) },
        { slug: 'dumbbell-lateral-raise', sets: at(8, 20, 16, 15) },
        { slug: 'machine-crunch', sets: [...at(63, 15), ...at(68, 11), ...at(63, 15)] },
        { slug: 'dumbbell-hammer-curl', sets: at(14, 15, 15, 15) },
        { slug: 'cable-rope-pushdown', sets: [...at(18, 15), ...at(23, 12, 12)] },
      ],
    },

    // --- Фулбоди – эстетика ---
    {
      date: '2026-11-03',
      day: 1,
      notes: 'Тяга сидя: все подходы по одной руке. Обратная бабочка и канат не сделаны.',
      exercises: [
        { item: 0, sets: at(68, 12, 12, 8) },
        { item: 1, sets: [...at(68, 12, 12), ...at(72, 12)] },
        { item: 2, sets: at(63, 15, 15, 12) },
        { item: 3, sets: at(63, 12, 12, 10) },
        { item: 4, sets: at(8, 20, 20, 12) },
        { item: 6, sets: at(null, 12, 10, 9) },
        { item: 7, sets: at(14, 12, 10, 10) },
      ],
    },
    {
      date: '2026-11-05',
      day: 2,
      notes: 'Тяга гантели: в 3-м подходе левая 8, правая 12 – начинай с левой. Носки: 120 × 20 была разминка.',
      exercises: [
        { item: 0, sets: at(22, 12, 12, 12) },
        { item: 1, sets: at(null, 11, 7, 6) },
        { item: 2, sets: at(70, 10, 10, 10) },
        // In place of the cable row: the dumbbell row the program had then.
        { item: 3, slug: 'one-arm-dumbbell-row', sets: at(24, 12, 12, 8) },
        { item: 4, sets: at(8, 20, 14, 14) },
        { item: 5, sets: [...at(160, 15, 15), ...at(180, 15)] },
        { item: 6, sets: at(10, 20, 13, 13) },
        { item: 7, sets: at(14, 12, 12, 12) },
        { item: 8, sets: at(23, 15, 13, 11) },
      ],
    },
    {
      date: '2026-11-07',
      day: 0,
      notes: 'Ушёл раньше: дрожь в руках и ногах, на завтрак почти не было углеводов. Жим на наклонной: 3-й подход 6, не чувствовал грудь.',
      exercises: [
        { item: 0, sets: at(22, 12, 11, 6) },
        { item: 1, sets: at(66, 12, 12, 11) },
        { item: 2, sets: at(160, 12, 11, 10) },
        { item: 5, sets: at(8, 15) },
      ],
    },
    {
      date: '2026-11-09',
      day: 1,
      notes: 'Обратная бабочка не сделана, канат – 1 подход из 3.',
      exercises: [
        { item: 0, sets: at(68, 12, 12, 12) },
        { item: 1, sets: at(72, 12, 12, 12) },
        { item: 2, sets: at(63, 12, 15, 15) },
        { item: 3, sets: at(63, 12, 15, 10) },
        { item: 4, sets: at(8, 20, 20, 16) },
        { item: 6, sets: at(null, 12, 9, 10) },
        { item: 7, sets: at(14, 12, 10, 12) },
        { item: 8, sets: at(23, 12) },
      ],
    },
    {
      date: '2026-11-11',
      day: 2,
      notes:
        'Скамьи заняты, замены: жим лёжа 80 × 4/5/4 (новая техника: глубже, хват шире, подконтрольно) ' +
        'вместо низкой наклонной; узкий жим ногами 180 × 12/12/12 вместо румынской; молот стоя ' +
        '14 × 15, 16 × 12, 16 × 10 вместо сгибаний на наклонной. Тяга блока одной рукой – по 10 на ' +
        'каждую руку. Махи: в 1-м подходе заболело правое плечо.',
      exercises: [
        { item: 0, slug: 'barbell-bench-press', sets: at(80, 4, 5, 4) },
        { item: 1, sets: at(null, 8, 7, 5) },
        { item: 2, slug: 'leg-press', sets: at(180, 12, 12, 12) },
        { item: 3, sets: [...at(66, 10, 10), ...at(59, 10)] },
        { item: 4, sets: at(8, 16, 20, 20) },
        { item: 5, sets: at(180, 20, 15, 15) },
        { item: 6, sets: at(10, 20, 15, 12) },
        { item: 7, slug: 'dumbbell-hammer-curl', sets: [...at(14, 15), ...at(16, 12, 10)] },
        { item: 8, sets: at(23, 12, 12, 10) },
      ],
    },
    {
      date: '2026-11-17',
      day: 0,
      notes: 'Тренажёр для пресса был занят: скручивания на скамье с блином 10 кг. Сгибания на бицепс в тренажёре по одной руке: 54 × 12, 54 × 12, 50 × 10.',
      exercises: [
        { item: 0, sets: at(24, 10, 10, 10) },
        { item: 1, sets: at(66, 12, 12, 10) },
        { item: 2, sets: [...at(180, 12), ...at(160, 12, 13)] },
        { item: 4, sets: at(68, 15, 12, 12) },
        { item: 5, sets: at(8, 20, 18, 17) },
        { item: 6, slug: 'decline-crunch', sets: at(10, 17, 17, 15) },
        { item: 7, slug: 'preacher-curl', sets: [...at(54, 12, 12), ...at(50, 10)] },
        { item: 8, sets: at(23, 12, 12, 12) },
      ],
    },
    {
      date: '2026-11-19',
      day: 1,
      notes: 'Тяга сидя: по 12 повторов на каждую руку в каждом из трёх подходов. Молот сидя по одной руке, с максимальным растяжением и выводом локтя вперёд.',
      exercises: [
        { item: 0, sets: at(72, 12, 11, 9) },
        { item: 1, sets: at(77, 12, 12, 12) },
        { item: 2, sets: at(63, 15, 15, 15) },
        { item: 3, sets: at(63, 12, 12, 12) },
        { item: 4, sets: at(8, 20, 16, 16) },
        { item: 5, sets: at(45, 12, 12, 12) },
        { item: 6, sets: at(null, 10) },
        { item: 7, slug: 'dumbbell-hammer-curl', sets: at(14, 12, 10, 9) },
      ],
    },
  ],

  weights: [
    { date: '2026-10-27', weight_kg: 82.5 },
    { date: '2026-10-28', weight_kg: 83.2 },
    { date: '2026-10-29', weight_kg: 85 },
    { date: '2026-10-30', weight_kg: 85.8 },
    { date: '2026-11-01', weight_kg: 84 },
    { date: '2026-11-02', weight_kg: 83.6 },
    { date: '2026-11-04', weight_kg: 83.3 },
    { date: '2026-11-05', weight_kg: 82.7 },
  ],
};
