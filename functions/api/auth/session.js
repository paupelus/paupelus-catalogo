import { jsonResponse } from '../../_lib/r2Media.js';
import { verifyAdminRequest } from '../../_lib/adminAuth.js';

export async function onRequestGet(context) {
  const auth = await verifyAdminRequest(context.request, context.env);
  if (!auth.ok) {
    return jsonResponse({ session: null, error: auth.error }, auth.status);
  }
  return jsonResponse({
    session: {
      user: auth.user
    }
  });
}
