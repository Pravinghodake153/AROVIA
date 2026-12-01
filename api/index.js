// Vercel Serverless Function entrypoint for all /api/* routes.

import { createApp, HttpError, json } from '../server/app.js';

const { handleApi } = createApp(process.env);

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
  try {
    if (!['GET', 'POST', 'HEAD'].includes(req.method)) {
      throw new HttpError(405, 'Method not allowed');
    }
    return await handleApi(req, res, url);
  } catch (err) {
    if (err instanceof HttpError) return json(res, err.status, { error: err.message });
    console.error('[arovia-vercel] request failed:', err);
    return json(res, 500, { error: 'Something went wrong on our side. Please try again.' });
  }
}
