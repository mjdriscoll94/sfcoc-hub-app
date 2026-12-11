import { Timestamp } from 'firebase-admin/firestore';
import {
  attachmentsFromFormData, MAX_ATTACHMENT_BYTES_PER_FILE, MAX_EMAIL_ATTACHMENTS,
} from '@/lib/email/attachments';
import { getAdminDb } from '@/lib/firebase/admin';
import { readText, StaffError } from './server';

const chunkSize = 700_000;
const maximumParts = Math.ceil(MAX_ATTACHMENT_BYTES_PER_FILE * 4 / 3 / chunkSize);
const uploadId = /^[A-Za-z0-9]{20}$/;
const collection = (uid: string, id: string) =>
  getAdminDb().collection('mobileBroadcastUploads').doc(uid + '_' + id).collection('mobileBroadcastChunks');

type Chunk = { file: number; part: number; parts: number; name: string; mime: string; data: string };

export async function writeEmailChunk(uid: string, input: Record<string, unknown>) {
  const { id, file, part, parts, data } = input;
  const name = readText(input.name, 200);
  const mime = readText(input.mime, 200);
  if (typeof id !== 'string' || !uploadId.test(id) || typeof file !== 'number' || !Number.isInteger(file)
    || file < 0 || file >= MAX_EMAIL_ATTACHMENTS || typeof part !== 'number' || !Number.isInteger(part) || part < 0
    || typeof parts !== 'number' || !Number.isInteger(parts) || parts > maximumParts || part >= parts
    || typeof data !== 'string' || !data.length || data.length > chunkSize || !/^[A-Za-z0-9+/=]+$/.test(data) || !name) {
    throw new StaffError('Couldn’t upload the attachment. Choose the file again.');
  }
  await collection(uid, id).doc(file + '-' + part).set({
    file, part, parts, data, name, mime, expiresAt: Timestamp.fromMillis(Date.now() + 60 * 60 * 1000),
  });
}

export async function readEmailAttachments(uid: string, id: string, form: FormData) {
  if (!id) return { attachments: await attachmentsFromFormData(form), cleanup: async () => {} };
  if (!uploadId.test(id)) throw new StaffError('Couldn’t read the staged attachments.');
  const db = getAdminDb();
  const snapshot = await collection(uid, id).get();
  if (snapshot.empty) throw new StaffError('Upload the attachments again before sending.');
  const chunks = snapshot.docs.map(doc => doc.data() as Chunk);
  const files = new Map<number, Chunk[]>();
  for (const chunk of chunks) {
    const parts = files.get(chunk.file) ?? [];
    parts.push(chunk);
    files.set(chunk.file, parts);
  }
  const staged = new FormData();
  for (const parts of Array.from(files.values())) {
    parts.sort((a, b) => a.part - b.part);
    const first = parts[0];
    if (first.parts !== parts.length || parts.some((part, index) => part.part !== index
      || part.parts !== first.parts || part.name !== first.name || part.mime !== first.mime)) {
      throw new StaffError('An attachment upload was incomplete. Try again.');
    }
    const bytes = Uint8Array.from(Buffer.from(parts.map(part => part.data).join(''), 'base64'));
    staged.append('attachments', new File([bytes], first.name, { type: first.mime }));
  }
  return {
    attachments: await attachmentsFromFormData(staged),
    cleanup: async () => {
      const batch = db.batch();
      snapshot.docs.forEach(doc => batch.delete(doc.ref));
      await batch.commit();
    },
  };
}
