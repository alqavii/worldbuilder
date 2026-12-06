// /llms.txt and /llms-full.txt — the llms.txt convention for AI agents.
// Both are plain text, generated from the live store, so they never go stale.
import { loadContent, originOf, headers, llmsTxt, fullMarkdown } from '../lib/ai-content.js';

export async function GET(req) {
  try {
    const mode = new URL(req.url).searchParams.get('mode') === 'full' ? 'full' : 'index';
    const data = await loadContent(originOf(req));
    const body = mode === 'full' ? fullMarkdown(data) : llmsTxt(data);
    return new Response(body, { status: 200, headers: headers.txt });
  } catch (e) {
    console.error('llms', e);
    return new Response('# Server error\n\nCould not read the shared store.\n', { status: 500, headers: headers.txt });
  }
}
