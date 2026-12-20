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

/** A link a browser can open. `s3://` cannot be. */
export const openable = (url: string) => /^https?:\/\//.test(url);

// A presigned S3 link carries its signature in the query, and stops working when it expires.
const PRESIGNED = /[?&](X-Amz-Signature|X-Amz-Credential|X-Amz-Expires|AWSAccessKeyId|Signature)=/i;

// NOTE: forge takes up to 1 MB of content
const MAX_CONTENT = 1_048_576;

/** The form's text as the body of POST /v1/artifacts, or what is wrong with it. */
export function toCreateArtifact(form: Record<string, string>): CreateArtifact | Invalid {
  const name = form.name?.trim() ?? '';
  const content = form.content?.trim() ?? '';
  const type = form.type;
  const link = type === 'link';
  const invalid = invalidIf({
    ...(!isArtifactType(type) && { type: 'Pick a type.' }),
    ...(!name && { name: 'Give it a name.' }),
    ...(name.length > 300 && { name: 'The name can be at most 300 characters.' }),
    ...(!content && { content: link ? 'Paste its link.' : 'Write or paste its content.' }),
    ...(content.length > MAX_CONTENT && { content: 'The content can be at most 1 MB.' }),
    ...(link &&
      content &&
      !/^(https|http|s3):\/\/\S+$/.test(content) && {
        content: 'A link must start with https://, http:// or s3://.',
      }),
    ...(link &&
      PRESIGNED.test(content) && {
        content: 'That is a presigned link, which expires. Use the permanent link.',
      }),
  });
  if (invalid) return invalid;
  // NOTE: no problem means isArtifactType held above.
  return { type: type as ArtifactType, name, content };
}
