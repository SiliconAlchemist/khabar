import { isEnglish } from '../../server/language.mjs';

const maxPages = 3;
const youtubeApi = 'https://www.googleapis.com/youtube/v3/';
const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;
const channelIdPattern = /^UC[A-Za-z0-9_-]{22}$/;

async function requestYouTube(fetchImpl, apiKey, endpoint, params) {
  const url = new URL(endpoint, youtubeApi);
  url.search = new URLSearchParams(params);

  let response;
  try {
    response = await fetchImpl(url, {
      headers: { 'x-goog-api-key': apiKey },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error('Could not reach the YouTube Data API. Check your connection and try again.');
  }

  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const reason = result?.error?.errors?.[0]?.reason ?? result?.error?.status ?? '';
    const detail = /^[A-Za-z][A-Za-z0-9_]{0,59}$/.test(reason) ? ` (${reason})` : '';
    throw new Error(`YouTube ${endpoint} request failed with HTTP ${response.status}${detail}.`);
  }
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    throw new Error(`YouTube ${endpoint} returned an invalid response.`);
  }
  return result;
}

function toCandidate(video) {
  const { status, snippet, contentDetails } = video;
  if (status?.privacyStatus !== 'public' || status.embeddable !== true) {
    return null;
  }
  if (snippet?.liveBroadcastContent !== 'none' || typeof snippet.title !== 'string' || !snippet.title.trim()) return null;
  if (!isEnglish(snippet.defaultAudioLanguage) || status.madeForKids === true) return null;

  if (contentDetails?.regionRestriction?.allowed?.length === 0) return null;
  const duration = /^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(contentDetails?.duration ?? '');
  if (!duration) return null;

  const [, days = '0', hours = '0', minutes = '0', seconds = '0'] = duration;
  const durationSeconds = Number(days) * 86400 + Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
  if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1) return null;

  return {
    id: video.id,
    image: snippet.thumbnails?.high ?? snippet.thumbnails?.medium ?? snippet.thumbnails?.default,
    title: snippet.title,
    language: 'en',
    url: `https://www.youtube.com/watch?v=${video.id}`,
    durationSeconds,
    sourcePublishedAt: typeof snippet.publishedAt === 'string' ? snippet.publishedAt : null,
    madeForKids: status.madeForKids === true,
  };
}

async function videoDetails(request, ids) {
  const result = await request('videos', {
    part: 'snippet,status,contentDetails',
    id: ids.join(','),
    fields: 'items(id,snippet(title,thumbnails,liveBroadcastContent,publishedAt,defaultLanguage,defaultAudioLanguage),status(privacyStatus,embeddable,madeForKids),contentDetails(duration,regionRestriction))',
  });
  if (!Array.isArray(result.items)) throw new Error('YouTube returned an incomplete video list.');
  return new Map(result.items.map(video => [video.id, toCandidate(video)]));
}

export async function discoverYouTube({
  apiKey,
  channel,
  limit = 10,
  fetchImpl = fetch,
  cursor,
  pages = maxPages,
}) {
  const channelFilter = channelIdPattern.test(channel) ? 'id' : 'forHandle';
  if (channelFilter === 'forHandle' && !/^@[^\s/@?#&]+$/.test(channel)) {
    throw new Error('Provide a YouTube channel handle such as @Fireship or a UC channel ID.');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new Error('--limit must be an integer from 1 to 50.');
  }
  const key = apiKey?.trim();
  if (!key) throw new Error('Set YOUTUBE_API_KEY for channel collection.');

  const request = (endpoint, params) => requestYouTube(fetchImpl, key, endpoint, params);
  const lookup = await request('channels', {
    part: 'contentDetails',
    [channelFilter]: channel,
    fields: 'items(contentDetails(relatedPlaylists(uploads)))',
  });
  const uploads = lookup.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
  if (!uploads) throw new Error(`Could not find an uploads playlist for ${channel}.`);

  const candidates = [];
  const seen = new Set();
  let pageToken = cursor;
  let next = null;
  for (let page = 0; page < pages && candidates.length < limit; page += 1) {
    const playlist = await request('playlistItems', {
      part: 'contentDetails',
      playlistId: uploads,
      maxResults: 50,
      fields: 'nextPageToken,items(contentDetails(videoId))',
      ...(pageToken ? { pageToken } : {}),
    });
    const uniqueIds = new Set((playlist.items ?? []).map(item => item.contentDetails?.videoId));
    const ids = [...uniqueIds].filter(id => videoIdPattern.test(id ?? '') && !seen.has(id));
    for (const id of ids) seen.add(id);

    if (ids.length) {
      const byId = await videoDetails(request, ids);
      for (const id of ids) {
        if (candidates.length === limit) break;
        const candidate = byId.get(id);
        if (candidate) candidates.push(candidate);
      }
    }

    next = playlist.nextPageToken ?? null;
    if (!next || pageToken === next) break;
    pageToken = playlist.nextPageToken;
  }

  return { channel, discoveredAt: new Date().toISOString(), candidates, next };
}
