import Constants from 'expo-constants';

import {
  AdoptResponseSchema,
  ApiErrorSchema,
  AuthResponseSchema,
  CatalogResponseSchema,
  CatalogVersionResponseSchema,
  EmailStartResponseSchema,
  type FoodRecognitionRequest,
  FoodRecognitionResponseSchema,
  FoodRecognitionStatusSchema,
  type Locale,
  MeResponseSchema,
  type MeUpdate,
  ShareCodeListResponseSchema,
  ShareCodePreviewResponseSchema,
  ShareCodeSchema,
  type SupportRequest,
  type SyncChange,
  SyncPullResponseSchema,
  SyncPushResponseSchema,
  TokensSchema,
} from '@mvp/schemas';
import type { z } from 'zod';

import { nutritionAccount, type Session, useAuthStore } from './auth-store';

// Use the API advertised by the same launcher session as the QR code.
const expoGoApiUrl: unknown = Constants.expoGoConfig && Constants.expoConfig?.extra?.expoGoApiUrl;
const API_URL = typeof expoGoApiUrl === 'string' && expoGoApiUrl
  ? expoGoApiUrl
  : process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

/** `code` is an error code of the API, or `network` when the server could not be reached. */
export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

interface RequestOptions<S extends z.ZodType | null> {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  accessToken?: string;
  signal?: AbortSignal;
  /** Schema of the response body, `null` for responses without a body. */
  schema: S;
}

export async function request<S extends z.ZodType | null>(
  path: string,
  options: RequestOptions<S>,
): Promise<S extends z.ZodType ? z.output<S> : void> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
        ...(options.accessToken && { Authorization: `Bearer ${options.accessToken}` }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
    });
  } catch {
    throw new ApiRequestError('network', 'The server is unreachable');
  }

  if (!response.ok) {
    const parsed = ApiErrorSchema.safeParse(await response.json().catch(() => undefined));
    const retryAfter = Number(response.headers.get('Retry-After'));
    throw new ApiRequestError(
      parsed.success ? parsed.data.error.code : 'internal',
      parsed.success ? parsed.data.error.message : `HTTP ${response.status}`,
      retryAfter > 0 ? retryAfter : undefined,
    );
  }

  type Result = S extends z.ZodType ? z.output<S> : void;
  if (options.schema === null) return undefined as Result;
  return options.schema.parse(await response.json()) as Result;
}

const refreshing = new Map<string, Promise<string>>();

/** Several requests may hit an expired token at once: they share one refresh. */
function refreshAccessToken(session: Session): Promise<string> {
  const { refreshToken } = session;
  const inFlight = refreshing.get(refreshToken);
  if (inFlight) return inFlight;
  const pending = request('/v1/auth/refresh', {
    method: 'POST',
    body: { refresh_token: refreshToken },
    schema: TokensSchema,
  })
    .then((tokens) => {
      if (useAuthStore.getState().session !== session) throw new ApiRequestError('unauthorized', 'Session changed');
      useAuthStore.getState().setSession(tokens);
      return tokens.access_token;
    })
    .catch((error: unknown) => {
      // The session is over for good; a network failure is not a reason to sign out.
      if (error instanceof ApiRequestError && error.code === 'invalid_refresh_token' && useAuthStore.getState().session === session) {
        useAuthStore.getState().clearSession();
      }
      throw error;
    })
    .finally(() => {
      refreshing.delete(refreshToken);
    });
  refreshing.set(refreshToken, pending);
  return pending;
}

/** A request on behalf of the signed-in user; an expired access token is refreshed once. */
export async function authedRequest<S extends z.ZodType | null>(
  path: string,
  options: Omit<RequestOptions<S>, 'accessToken'>,
  account?: string,
) {
  const session = useAuthStore.getState().session;
  if (!session || (account !== undefined && nutritionAccount(session) !== account)) {
    throw new ApiRequestError('unauthorized', 'Session changed');
  }

  try {
    return await request(path, { ...options, accessToken: session.accessToken });
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.code !== 'unauthorized') throw error;
    const current = useAuthStore.getState().session;
    if (current !== session && (account === undefined || nutritionAccount(current) !== account)) throw error;
    const accessToken = current === session ? await refreshAccessToken(session) : current!.accessToken;
    if (account !== undefined && nutritionAccount(useAuthStore.getState().session) !== account) throw error;
    return request(path, { ...options, accessToken });
  }
}

export const api = {
  startEmailLogin: (email: string, locale: Locale) =>
    request('/v1/auth/email/start', {
      method: 'POST',
      body: { email, locale },
      schema: EmailStartResponseSchema,
    }),

  verifyEmailCode: (email: string, code: string) =>
    request('/v1/auth/email/verify', {
      method: 'POST',
      body: { email, code },
      schema: AuthResponseSchema,
    }),

  logout: (refreshToken: string) =>
    request('/v1/auth/logout', {
      method: 'POST',
      body: { refresh_token: refreshToken },
      schema: null,
    }),

  me: () => authedRequest('/v1/me', { schema: MeResponseSchema }),

  /** Settings of the account kept on the server too: units, the default rest. */
  updateMe: (body: MeUpdate) =>
    authedRequest('/v1/me', { method: 'PATCH', body, schema: MeResponseSchema }),

  /** A message of the support form; a guest may send one too. */
  support: (body: SupportRequest) =>
    useAuthStore.getState().session
      ? authedRequest('/v1/support', { method: 'POST', body, schema: null })
      : request('/v1/support', { method: 'POST', body, schema: null }),

  /** Deletes the account and all its data on the server, for good. */
  deleteAccount: () => authedRequest('/v1/me', { method: 'DELETE', schema: null }),

  catalogVersion: () => request('/v1/catalog/version', { schema: CatalogVersionResponseSchema }),

  /** `since` – the version the phone already has. */
  catalog: (since: number) =>
    request(`/v1/catalog?since=${since}`, { schema: CatalogResponseSchema }),

  foodRecognitionStatus: () =>
    request('/v1/nutrition/status', { schema: FoodRecognitionStatusSchema }),

  recognizeFood: (body: FoodRecognitionRequest, signal: AbortSignal, account?: string) =>
    authedRequest('/v1/nutrition/recognize', { method: 'POST', body, signal, schema: FoodRecognitionResponseSchema }, account),

  syncPush: (deviceId: string, changes: SyncChange[]) =>
    authedRequest('/v1/sync/push', {
      method: 'POST',
      body: { device_id: deviceId, session_position_outcomes: '1', changes },
      schema: SyncPushResponseSchema,
    }),

  syncPull: (cursor: string | null, outcomeCursor: string | null) =>
    authedRequest(`/v1/sync/pull?custom_exercises=1&session_position_outcomes=1${cursor ? `&cursor=${cursor}` : ''}${outcomeCursor ? `&outcome_cursor=${outcomeCursor}` : ''}`, {
      schema: SyncPullResponseSchema,
    }),

  shareCodes: (programId: string) =>
    authedRequest(`/v1/programs/${programId}/share-codes`, { schema: ShareCodeListResponseSchema }),

  createShareCode: (programId: string, expiresInDays: 1 | 7 | 30 | null, maxUses: number | null) =>
    authedRequest(`/v1/programs/${programId}/share-codes`, {
      method: 'POST',
      body: { expires_in_days: expiresInDays, max_uses: maxUses },
      schema: ShareCodeSchema,
    }),

  revokeShareCode: (code: string) =>
    authedRequest(`/v1/share-codes/${code}`, { method: 'DELETE', schema: null }),

  /** `code` – whatever the user typed; the server normalises it. */
  previewShareCode: (code: string) =>
    authedRequest(`/v1/share-codes/${encodeURIComponent(code.trim())}`, {
      schema: ShareCodePreviewResponseSchema,
    }),

  adoptShareCode: (code: string, gymProfileId: string) =>
    authedRequest(`/v1/share-codes/${encodeURIComponent(code.trim())}/adopt`, {
      method: 'POST',
      body: { gym_profile_id: gymProfileId },
      schema: AdoptResponseSchema,
    }),
};
