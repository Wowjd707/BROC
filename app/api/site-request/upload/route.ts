import { NextRequest, NextResponse } from 'next/server';
import { createUploadSlot } from '@/lib/site-requests';

/**
 * POST { token, lineKey, fileName, contentType, sizeBytes } — a site contact
 * attaching a bill to a figure. Returns a one-time slot to upload the file to,
 * straight from the browser into the request's own storage folder; the file
 * never passes through this server. Public, keyed by the link's token.
 */
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const result = await createUploadSlot({
    token: body.token,
    lineKey: body.lineKey,
    fileName: body.fileName,
    contentType: body.contentType,
    sizeBytes: body.sizeBytes,
  });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.data);
}
