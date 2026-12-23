import { createClient } from 'npm:@supabase/supabase-js@2';

// Public share page for an event. Link-preview bots (WhatsApp, Instagram, etc.) read the
// meta tags below without running JavaScript; people are sent straight on to the event.
const SITE_URL = 'https://xanctus16.github.io/tagline';
const FALLBACK_IMAGE = `${SITE_URL}/icons/icon-512.png`;
const TZ = 'Africa/Lagos';

function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(raw: unknown): string {
  const str = String(raw ?? '').trim();
  if (!str) return '';
  const dt = new Date(/^\d{4}-\d{2}-\d{2}$/.test(str) ? `${str}T12:00:00` : str);
  if (isNaN(dt.getTime())) return '';
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ }).format(dt);
}

function page(opts: { title: string; description: string; image: string; target: string }): Response {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title)}</title>
<meta name="description" content="${esc(opts.description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Tag Line">
<meta property="og:title" content="${esc(opts.title)}">
<meta property="og:description" content="${esc(opts.description)}">
<meta property="og:image" content="${esc(opts.image)}">
<meta property="og:url" content="${esc(opts.target)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(opts.title)}">
<meta name="twitter:description" content="${esc(opts.description)}">
<meta name="twitter:image" content="${esc(opts.image)}">
<meta http-equiv="refresh" content="0; url=${esc(opts.target)}">
<link rel="canonical" href="${esc(opts.target)}">
</head>
<body>
<p>Opening Tag Line… <a href="${esc(opts.target)}">Continue</a></p>
<script>location.replace(${JSON.stringify(opts.target)});</script>
</body>
</html>`;
  return new Response(html, {
    status: 200,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });

  const id = new URL(req.url).searchParams.get('id')?.trim() ?? '';
  if (!id || id.length > 100) return Response.redirect(`${SITE_URL}/index.html`, 302);

  const target = `${SITE_URL}/index.html?event=${encodeURIComponent(id)}`;
  const fallback = { title: 'Tag Line', description: 'Campus events, passes and tickets.', image: FALLBACK_IMAGE, target };

  try {
    const admin = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
      { auth: { persistSession: false } },
    );

    const { data, error } = await admin
      .from('events')
      .select('id, name, title, date, starts_at, campus, campus_name, category, image_url, status')
      .eq('id', id)
      .maybeSingle();

    if (error || !data || data.status !== 'approved') return page(fallback);

    const name = String(data.title || data.name || 'Campus event').trim();
    const when = formatDate(data.starts_at || data.date);
    const campus = String(data.campus_name || data.campus || '').trim();
    const description = [when, campus].filter(Boolean).join(' · ') || 'Get your pass on Tag Line';

    const img = typeof data.image_url === 'string' ? data.image_url.trim() : '';
    const image = /^https:\/\//.test(img) ? img : FALLBACK_IMAGE;

    return page({ title: `${name} · Tag Line`, description, image, target });
  } catch (_e) {
    return page(fallback);
  }
});
