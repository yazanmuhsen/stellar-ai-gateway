// Calls to the gateway's own HTTP interface.

export class GatewayUnreachable extends Error {}

/** `asset` is the code of the asset to pay an answer in. Without it, the gateway takes dollars. */
export async function call(path, { token, body, asset } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (asset) headers['X-Payment-Asset'] = asset;
  if (body) headers['Content-Type'] = 'application/json';
  let response;
  let reply;
  try {
    response = await fetch(path, {
      method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
    });
    // Every answer of the gateway is JSON. A plain file server answers with HTML.
    reply = await response.json();
  } catch {
    throw new GatewayUnreachable('The gateway cannot be reached. Check that it is running.');
  }
  if (!response.ok) {
    const { message, code } = reply.error;
    throw Object.assign(new Error(message), { status: response.status, code });
  }
  return reply;
}
