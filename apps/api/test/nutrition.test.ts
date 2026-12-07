import { randomUUID } from 'node:crypto';
import { createDb, users, type DbHandle } from '@mvp/db';
import { DiaryResponseSchema, FoodRecognitionResponseSchema, MAX_FOOD_MEDIA_BYTES } from '@mvp/schemas';
import { SignJWT } from 'jose';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app';
import { ApiError } from '../src/errors';
import { createFoodRecognizer, foodRecognitionLimit, type RecognizeFood } from '../src/nutrition';

const fixture = { query: 'Гречка варёная', grams: 150, estimated: false };
const photo = Buffer.from([255, 216, 255, ...Array<number>(18).fill(0)]).toString('base64');
const audio = Buffer.concat([Buffer.from('RIFF....WAVE'), Buffer.alloc(32)]).toString('base64');
const photoBody = { mode: 'photo', locale: 'ru', data: photo } as const;
const voiceBody = { mode: 'voice', locale: 'ru', format: 'wav', data: audio } as const;
const result = { items: [fixture], transcript: null };
type ProviderFetch = NonNullable<Parameters<typeof createFoodRecognizer>[1]>;
const modelResponse = (items: unknown[]) => Response.json({
  output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ items }) }] }],
});

describe('food recognition provider', () => {
  it('submits camera media with a catalog-constrained extraction prompt and flags estimated portions', async () => {
    const fetch = vi.fn<ProviderFetch>().mockResolvedValue(modelResponse([fixture]));
    const recognize = createFoodRecognizer('test-key', fetch);
    expect(await recognize(photoBody)).toEqual({ items: [{ ...fixture, estimated: true }], transcript: null });
    expect(fetch.mock.calls[0]?.[0]).toBe('https://api.openai.com/v1/responses');
    const body = JSON.parse(String(fetch.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe('gpt-5.4-mini');
    expect(body.store).toBe(false);
    expect(body.instructions).toContain('Гречка варёная');
    expect(body.input[0].content[1]).toMatchObject({ type: 'input_image', image_url: `data:image/jpeg;base64,${photo}` });
  });

  it('transcribes speech with language hints and preserves the stated weight', async () => {
    const transcript = 'Сто пятьдесят граммов гречки.';
    const fetch = vi.fn<ProviderFetch>()
      .mockResolvedValueOnce(Response.json({ text: transcript }))
      .mockResolvedValueOnce(modelResponse([fixture]));
    const recognize = createFoodRecognizer('test-key', fetch);
    expect(await recognize(voiceBody)).toEqual({ items: [fixture], transcript });
    const form = fetch.mock.calls[0]?.[1]?.body as unknown as FormData;
    expect(form.get('model')).toBe('gpt-transcribe');
    expect(form.getAll('languages[]')).toEqual(['ru', 'en']);
    expect((form.get('file') as File).name).toBe('meal.wav');
    expect(String(fetch.mock.calls[1]?.[1]?.body)).toContain(transcript);
  });

  it('keeps the transcript if the second stage fails and skips that stage for silence', async () => {
    const fetch = vi.fn<ProviderFetch>()
      .mockResolvedValueOnce(Response.json({ text: 'гречка' }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ text: '   ' }));
    const recognize = createFoodRecognizer('test-key', fetch);
    expect(await recognize(voiceBody)).toEqual({ items: [], transcript: 'гречка' });
    expect(await recognize(voiceBody)).toEqual({ items: [], transcript: '' });
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('rejects invalid media and provider output instead of producing invented nutrition', async () => {
    const fetch = vi.fn<ProviderFetch>().mockResolvedValue(modelResponse([{ ...fixture, grams: -1 }]));
    const recognize = createFoodRecognizer('test-key', fetch);
    await expect(recognize({ ...photoBody, data: 'dGVzdA==' })).rejects.toMatchObject({ status: 400 });
    expect(fetch).not.toHaveBeenCalled();
    await expect(recognize(photoBody)).rejects.toMatchObject({ status: 502 });
  });

  it('bounds recognition requests per account and resets the limit after a minute', async () => {
    let now = 0;
    const limit = foodRecognitionLimit(() => new Date(now));
    const action = async () => result;
    for (let i = 0; i < 6; i++) await limit('account', action);
    await expect(limit('account', action)).rejects.toMatchObject({ status: 429, code: 'rate_limited' });
    await expect(limit('other', action)).resolves.toEqual(result);
    now += 60_000;
    await expect(limit('account', action)).resolves.toEqual(result);
  });
});

describe('food recognition endpoints', () => {
  let db: DbHandle;
  const secret = 'test-nutrition-secret-with-enough-bytes';
  const date = () => new Date('2026-11-24T11:00:00Z');
  const account = randomUUID();
  let token: string;
  beforeAll(async () => {
    db = await createDb(process.env.FOOD_MEDIA_TEST_DATABASE_URL ?? 'pglite://memory');
    await db.migrate();
    await db.db.insert(users).values({ id: account });
    token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(account)
      .setExpirationTime(Math.floor(date().getTime() / 1000) + 60).sign(new TextEncoder().encode(secret));
  });
  afterAll(async () => db.close());

  function app(recognizeFood?: RecognizeFood) {
    return createApp({ db: db.db, jwtSecret: secret, adminToken: undefined, now: date, mailer: {
      async sendLoginCode() {},
    }, recognizeFood });
  }

  function post(server: ReturnType<typeof app>, body: unknown, authorized = true) {
    return server.request('/v1/nutrition/recognize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(authorized && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    });
  }

  it('reports availability, requires a login and enforces body limits before calling recognition', async () => {
    const unavailable = app();
    expect(await (await unavailable.request('/v1/nutrition/status')).json()).toEqual({ available: false });
    expect((await post(unavailable, photoBody, false)).status).toBe(503);

    const recognize = vi.fn<RecognizeFood>().mockResolvedValue(result);
    const enabled = app(recognize);
    expect(await (await enabled.request('/v1/nutrition/status')).json()).toEqual({ available: true });
    expect((await post(enabled, photoBody, false)).status).toBe(401);
    expect((await post(enabled, { ...photoBody, data: 'invalid!!' })).status).toBe(400);
    expect((await post(enabled, { ...photoBody, data: 'A'.repeat(MAX_FOOD_MEDIA_BYTES * 2) })).status).toBe(413);
    expect(recognize).not.toHaveBeenCalled();
    expect(await (await post(enabled, photoBody)).json()).toEqual(result);
    expect(recognize).toHaveBeenCalledExactlyOnceWith(photoBody);
  });

  it('saves corrected mocked photo and voice results only after confirmation and preserves them on replay', async () => {
    const mock = vi.fn<RecognizeFood>()
      .mockResolvedValueOnce({ ...result, items: [{ ...fixture, estimated: true }] })
      .mockResolvedValueOnce({ items: [{ query: 'Spoken dish', grams: 100, estimated: false }], transcript: 'One hundred grams' })
      .mockResolvedValueOnce({ items: [], transcript: null })
      .mockRejectedValueOnce(new ApiError(502, 'food_ai_failed', 'Mock provider failed'));
    const server = app(mock);
    const photoDraft = FoodRecognitionResponseSchema.parse(await (await post(server, photoBody)).json());
    const voiceDraft = FoodRecognitionResponseSchema.parse(await (await post(server, voiceBody)).json());
    expect(photoDraft.items[0]?.estimated).toBe(true);
    expect(voiceDraft.transcript).toBe('One hundred grams');
    expect(await (await post(server, photoBody)).json()).toEqual({ items: [], transcript: null });
    expect((await post(server, voiceBody)).status).toBe(502);
    const selectedDate = '2026-11-22';
    const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
    const day = async () => DiaryResponseSchema.parse(await (await server.request('/api/diary?date=' + selectedDate, { headers })).json());
    expect((await day()).totals.kcal).toBe(0);
    async function add(name: string, grams: number, kcal: number, meal_type: 'lunch' | 'dinner', suffix: string) {
      return server.request('/api/diary', { method: 'POST', headers, body: JSON.stringify({
        date: selectedDate, meal_type, grams, source_id: 'media-confirm:submission:' + suffix,
        snapshot: { name, unit: 'g', amounts: { kcal, protein: 10, fat: 5, carbs: 20 } },
      }) });
    }
    const corrected = () => add('Replacement selected by user', 180, 240, 'lunch', 'photo');
    const parallel = await Promise.all([corrected(), corrected()]);
    expect(parallel.map(({ status }) => status).sort()).toEqual([200, 201]);
    // Discard the first voice response to simulate expiry after the database commit.
    expect((await add(voiceDraft.items[0]!.query, 75, 120, 'dinner', 'voice')).status).toBe(201);
    expect((await add(voiceDraft.items[0]!.query, 75, 120, 'dinner', 'voice')).status).toBe(200);
    const reloaded = await day();
    expect(reloaded.meals.lunch).toMatchObject([{ date: selectedDate, grams: 180, food_name_snapshot: 'Replacement selected by user', kcal: 240 }]);
    expect(reloaded.meals.dinner).toMatchObject([{ date: selectedDate, grams: 75, food_name_snapshot: 'Spoken dish', kcal: 120 }]);
    expect(reloaded.totals).toMatchObject({ kcal: 360, protein: 20, fat: 10, carbs: 40 });
  });
});
