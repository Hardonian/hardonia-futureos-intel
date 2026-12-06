// SPDX-License-Identifier: MIT
// Umami-compatible server/edge UTM & CRO event collector with offline JSONL fallback.

import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface UmamiCroEvent {
  readonly websiteId: string;
  readonly hostname: string;
  readonly urlPath: string;
  readonly eventName: 'view_item' | 'add_to_cart' | 'begin_checkout' | 'purchase';
  readonly utmSource?: string;
  readonly utmMedium?: string;
  readonly utmCampaign?: string;
  readonly revenueCad?: number;
}

export async function trackCroEvent(
  umamiEndpoint: string,
  event: UmamiCroEvent,
  fallbackQueue = '.futureos/umami-queue.jsonl'
): Promise<{ readonly sent: boolean; readonly queued: boolean }> {
  const body = {
    type: 'event',
    payload: {
      website: event.websiteId,
      hostname: event.hostname,
      url: event.urlPath,
      name: event.eventName,
      data: {
        utm_source: event.utmSource ?? 'direct',
        utm_medium: event.utmMedium ?? 'none',
        utm_campaign: event.utmCampaign ?? 'none',
        revenue_cad: event.revenueCad ?? 0,
      },
    },
  };

  try {
    const res = await fetch(`${umamiEndpoint.replace(/\/$/, '')}/api/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'Hardonia-FUTUREOS/1.0' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5_000),
    });
    if (res.ok) return { sent: true, queued: false };
  } catch {
    // Fall through to local offline queue
  }

  await mkdir(dirname(fallbackQueue), { recursive: true });
  await appendFile(fallbackQueue, `${JSON.stringify({ ts: new Date().toISOString(), ...body })}\n`, 'utf8');
  return { sent: false, queued: true };
}
