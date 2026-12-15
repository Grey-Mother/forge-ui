import { invalidIf, type Invalid } from '../components/Field';
import type { ArtifactType, CreateArtifact } from '../api/types';
import { ARTIFACT_TYPES } from '../api/types';

export const ARTIFACT_LABEL: Record<ArtifactType, string> = {
  plan: 'Plan',
  design: 'Design',
  data: 'Data',
  link: 'Link',
};

export const isArtifactType = (v: unknown): v is ArtifactType =>
  (ARTIFACT_TYPES as readonly unknown[]).includes(v);

/** Where a url points, in a word: the kinds worth recognising, else its host. */
export function urlSource(url: string): {
  kind: 'claude' | 'figma' | 'github' | 's3' | 'web';
  label: string;
} {
  let host: string;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 's3:') return { kind: 's3', label: `s3 · ${parsed.hostname}` };
    host = parsed.hostname.replace(/^www\./, '');
  } catch {
    return { kind: 'web', label: url };
  }
  if (/(^|\.)claude\.ai$/.test(host)) return { kind: 'claude', label: 'Claude artifact' };
  if (/(^|\.)figma\.com$/.test(host)) return { kind: 'figma', label: 'Figma' };
  if (/(^|\.)github\.com$/.test(host)) return { kind: 'github', label: 'GitHub' };
  return { kind: 'web', label: host };
}

/** A link a browser can open. `s3://` cannot be. */
export const openable = (url: string) => /^https?:\/\//.test(url);

// A presigned S3 link carries its signature in the query, and stops working when it expires.
const PRESIGNED = /[?&](X-Amz-Signature|X-Amz-Credential|X-Amz-Expires|AWSAccessKeyId|Signature)=/i;

/** The form's text as the body of POST /v1/artifacts, or what is wrong with it. */
export function toCreateArtifact(form: Record<string, string>): CreateArtifact | Invalid {
  const name = form.name?.trim() ?? '';
  const url = form.url?.trim() ?? '';
  const type = form.type;
  const invalid = invalidIf({
    ...(!isArtifactType(type) && { type: 'Pick a type.' }),
    ...(!name && { name: 'Give it a name.' }),
    ...(name.length > 300 && { name: 'The name can be at most 300 characters.' }),
    ...(!url && { url: 'Paste its link.' }),
    ...(url &&
      !/^(https|http|s3):\/\/\S+$/.test(url) && {
        url: 'The link must start with https://, http:// or s3://.',
      }),
    ...(url.length > 512 && { url: 'The link can be at most 512 characters.' }),
    ...(PRESIGNED.test(url) && {
      url: 'That is a presigned link, which expires. Use the permanent link.',
    }),
  });
  if (invalid) return invalid;
  // NOTE: no problem means isArtifactType held above.
  return { type: type as ArtifactType, name, url };
}
