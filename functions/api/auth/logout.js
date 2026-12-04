import { jsonResponse } from '../../_lib/r2Media.js';

export async function onRequestPost() {
  return jsonResponse({ ok: true });
}
