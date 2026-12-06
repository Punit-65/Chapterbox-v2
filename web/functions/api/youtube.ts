// Cloudflare Pages Function: GET /api/youtube?url=… reads a playlist or video with your YouTube API key
// (YOUTUBE_API_KEY, a Secret in the Pages project's settings). The rest of the site is static files.
import { handleYouTube, type Env } from '../../lib/ytapi';

export const onRequestGet = ({ request, env }: { request: Request; env: Env }) => handleYouTube(request, env);
