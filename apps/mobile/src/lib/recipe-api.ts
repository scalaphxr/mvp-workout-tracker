import { RecipeDetailSchema, RecipeListSchema, type RecipeInput } from '@mvp/schemas';
import { z } from 'zod';
import { authedRequest } from './api';

export const recipeApi = {
  search: (account: string, scope: 'catalog' | 'mine', q: string, page: number, signal?: AbortSignal) =>
    authedRequest('/api/recipes?' + new URLSearchParams({ q, scope, page: String(page) }),
      { schema: RecipeListSchema, signal }, account),
  detail: (account: string, id: string, signal?: AbortSignal) =>
    authedRequest('/api/recipes/' + id, { schema: RecipeDetailSchema, signal }, account),
  save: (account: string, body: RecipeInput, id?: string) =>
    authedRequest('/api/recipes' + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body, schema: RecipeDetailSchema }, account),
  remove: (account: string, id: string) =>
    authedRequest('/api/recipes/' + id, { method: 'DELETE', schema: z.object({ id: z.uuid() }) }, account),
};
