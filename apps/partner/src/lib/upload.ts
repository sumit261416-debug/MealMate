import { File } from 'expo-file-system';

/** A file on the phone to upload: its file:// address, the name to send, and its MIME type. */
export type PhoneFile = { uri: string; name: string; type: string };

/**
 * A phone file as a part of a FormData upload.
 *
 * The app's fetch is Expo's (since SDK 58), which reads a part's bytes itself. React Native's old
 * { uri, name, type } part makes it throw "Unsupported FormDataPart implementation".
 */
export function filePart({ uri, name, type }: PhoneFile): Blob {
  const file = new File(uri);
  return { name, type, bytes: () => file.bytes() } as unknown as Blob;
}
