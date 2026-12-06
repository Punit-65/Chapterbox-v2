// Cloudflare Pages Function: /api/ai asks Claude for 🧠 quiz questions and 🏷 topic names with the site's Anthropic API
// key (ANTHROPIC_API_KEY, a Secret in the Pages project's settings), for the accounts listed in AI_USERS. GET says
// whether you may use it. The rest of the site is static files.
import { handleAI, type Env } from '../../lib/aiapi';

export const onRequest = ({ request, env }: { request: Request; env: Env }) => handleAI(request, env);
