// SPDX-License-Identifier: Apache-2.0
// Durable Daily Intel Suite job contract (Trigger.dev v3 compatible + Termux local idempotency fallback).

import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface DailyIntelPayload {
  readonly runDateIso: string; // YYYY-MM-DD (used as idempotency key)
  readonly storeDomain: string;
  readonly sheetsWebhookUrl?: string;
}

export interface DailyIntelResult {
  readonly idempotencyKey: string;
  readonly skippedDuplicate: boolean;
  readonly dispatchedToWebhook: boolean;
  readonly recordedLocally: boolean;
}

async function hasRunCompleted(ledgerPath: string, key: string): Promise<boolean> {
  try {
    const content = await readFile(ledgerPath, 'utf8');
    return content.split('\n').some((line) => line.includes(`"idempotencyKey":"${key}"`));
  } catch {
    return false;
  }
}

export async function runDailyIntelSuite(
  payload: DailyIntelPayload,
  ledgerPath = '.futureos/intel-runs.jsonl'
): Promise<DailyIntelResult> {
  const idempotencyKey = `daily-intel:${payload.storeDomain}:${payload.runDateIso}`;
  if (await hasRunCompleted(ledgerPath, idempotencyKey)) {
    return { idempotencyKey, skippedDuplicate: true, dispatchedToWebhook: false, recordedLocally: true };
  }

  const summary = {
    idempotencyKey,
    storeDomain: payload.storeDomain,
    runDateIso: payload.runDateIso,
    completedAt: new Date().toISOString(),
  };

  let dispatchedToWebhook = false;
  if (payload.sheetsWebhookUrl) {
    try {
      const res = await fetch(payload.sheetsWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
        body: JSON.stringify(summary),
        signal: AbortSignal.timeout(8_000),
      });
      dispatchedToWebhook = res.ok;
    } catch {
      dispatchedToWebhook = false;
    }
  }

  await mkdir(dirname(ledgerPath), { recursive: true });
  await appendFile(ledgerPath, `${JSON.stringify({ ...summary, dispatchedToWebhook })}\n`, 'utf8');

  return { idempotencyKey, skippedDuplicate: false, dispatchedToWebhook, recordedLocally: true };
}
