import { supabase } from '../supabaseClient';

const BUCKET = 'listing-photos';

function extensionFor(file: File): string {
  const fromName = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (fromName === 'png' || fromName === 'webp' || fromName === 'gif' || fromName === 'jpg' || fromName === 'jpeg') {
    return fromName === 'jpeg' ? 'jpg' : fromName;
  }
  if (file.type === 'image/png') return 'png';
  if (file.type === 'image/webp') return 'webp';
  return 'jpg';
}

async function fileToDataUrl(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const mime = file.type || 'image/jpeg';
  return `data:${mime};base64,${btoa(binary)}`;
}

export function isStoragePath(value: string): boolean {
  return value.startsWith('listing-photos:') || (!value.startsWith('http') && !value.startsWith('data:') && !value.startsWith('blob:'));
}

export function storagePathOf(value: string): string {
  return value.startsWith('listing-photos:') ? value.slice('listing-photos:'.length) : value;
}

/** Upload a listing photo. Falls back to a data URL when the bucket is not migrated yet. */
export async function storeListingPhoto(file: File, userId: string | null): Promise<string> {
  if (userId) {
    const path = `${userId}/${crypto.randomUUID()}.${extensionFor(file)}`;
    const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'image/jpeg',
    });
    if (!error) return `listing-photos:${path}`;
  }
  return fileToDataUrl(file);
}

export async function resolvePhotoUrl(value: string | null | undefined): Promise<string | null> {
  if (!value) return null;
  if (!isStoragePath(value)) return value;
  const path = storagePathOf(value);
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function resolvePhotoUrls(values: readonly string[]): Promise<string[]> {
  const resolved = await Promise.all(values.map((value) => resolvePhotoUrl(value)));
  return resolved.filter((value): value is string => Boolean(value));
}
